/**
 * @module scorm/template/app/render/simulation
 *
 * «Сценарий в ИС» в пакете (этап Э4, docs/specs/sim-scenario/plan-tests.md). Вопрос-сценарий
 * играется НА МЕСТЕ экрана вопроса: плеер `shared/sim/player` (`TBTemplate.mountPlayer`, тот же
 * код, что у веба) монтируется слоем на всё окно, а после окна результата пакет идёт дальше сам —
 * в роутере обратно в хаб, в тесте «Сценарий» к итогам.
 *
 * Что пишется в попытку. В `state.answers` — КОМПАКТНЫЙ прогон: исход, доля цели и счётчики.
 * Ровно это читает оценка (`TBTemplate.simulationRatio`), и только это помещается в
 * `cmi.suspend_data` (кодек `TBRunState`, бюджет PRD-36). Протокол действий в `suspend_data` не
 * идёт: он уезжает телеметрией вместе с полным результатом, а в отчёт LMS — сжатым кодеком
 * `shared/sim/protocol-codec` (поле `protocol` ответа живёт одну сессию SCO).
 *
 * Перерисовки. `render()` пакета вызывается на каждом переходе, в том числе таймером. Плеер,
 * однажды смонтированный, держится, пока текущий экран — тот же вопрос-сценарий: перерисовка не
 * перезапускает прогон. Ушёл экран (истекло время теста, итоги) — слой снимается
 * (`TBSimRun.beginRender` / `endRender` обрамляют каждую отрисовку).
 *
 * Два режима. В тесте «Сценарий» и пунктом роутера (`isFullScreenItem`) плеер встаёт сразу на месте
 * экрана вопроса, а после окна результата пакет идёт дальше сам. В обычном разделе (техдолг №5,
 * эскиз sim-scenario-learner.html) экран вопроса показывает обложку из общего `shared/sim/cover`;
 * «Пройти» открывает окно правил (`openRules`), «Старт» — плеер; закрытие окна результата
 * возвращает к экрану вопроса, а ответ фиксируется обычным «Далее», как у любого типа. Поэтому в
 * разделе прогон НЕ ставит статус «отвечен» и не шлёт телеметрию сам: это делает фиксация, а полный
 * результат с протоколом она берёт из `fullResultFor`.
 *
 * Узкое окно (PLAN_sim_narrow_screen.md): плеер монтируется с `narrowScreen`, и если ни одно устройство
 * сценария не помещается по ширине, вместо прогона рисуется заглушка `learn-narrow` (`narrowScreenFor`).
 * Пропуск идёт штатным `skipQuestion`, плеер ничего не пишет.
 *
 * Отладчик теста (PRD-18) читает действия прогона через `protocolFor`: идущий прогон — прямо из
 * плеера, завершённый — из полного результата этой сессии. В попытку и в отчёт LMS отсюда ничего
 * нового не идёт: после перезагрузки окна действий нет, остаются исход и счётчики.
 */
/**
 * Перерисовать экран пакета — ГЛОБАЛЬНЫЙ `render()` из `mainRender.js`. Вынесено из `TBSimRun`:
 * внутри него своя `render(fq)`, и вызов оттуда попал бы в неё.
 */
function redrawQuestionScreen() {
  if (typeof render === 'function') render();
}

var TBSimRun = (function () {
  /** Слой плеера, его плеер и вопрос, для которого он смонтирован. */
  var mounted = null;
  /** Глубина вложенных `render()` и признак, что текущая отрисовка — экран сценария. */
  var depth = 0;
  var claimed = false;
  /** Полные результаты прогонов этой сессии SCO по вопросу — для телеметрии фиксации. */
  var fullRuns = {};
  /** Открытое окно правил. */
  var rulesHost = null;
  /** Пункты роутера, которым разрешён один повторный прогон (техдолг №7). */
  var rerunItems = {};

  /** Попросить у браузера полный экран — ТОЛЬКО из обработчика щелчка, иначе откажет. */
  function requestFullscreen() {
    try {
      var el = document.documentElement;
      if (el && el.requestFullscreen) {
        var p = el.requestFullscreen();
        if (p && typeof p.catch === 'function') p.catch(function () {});
      }
    } catch (e) { /* браузер отказал — плеер всё равно ляжет на всё окно */ }
  }

  function exitFullscreen() {
    try {
      if (document.fullscreenElement && document.exitFullscreen) {
        var p = document.exitFullscreen();
        if (p && typeof p.catch === 'function') p.catch(function () {});
      }
    } catch (e) { /* нечего выходить */ }
  }

  function unmount() {
    if (!mounted) return;
    try { mounted.player.destroy(); } catch (e) { /* уже разобран */ }
    if (mounted.host.parentNode) mounted.host.parentNode.removeChild(mounted.host);
    mounted = null;
    exitFullscreen();
  }

  /**
   * Компактный прогон: то, что читает оценка, и ничего больше. Шаг П4: оси оценки по осям (их читает
   * `simulationScore`, кодек `suspend_data` пишет их хвостом ячейки) и маршрут (шаг `route` в
   * `performance`, только в памяти — кодек его не пишет).
   */
  function compact(result) {
    var c = (result && result.counts) || {};
    var out = {
      outcome: result.outcome,
      goal: result.goal ? { share: result.goal.share } : null,
      counts: {
        misses: c.misses || 0,
        blocked: c.blocked || 0,
        wrongValues: c.wrongValues || 0,
        detours: c.detours || 0,
        traps: c.traps || 0,
        hints: c.hints || 0,
      },
      durationMs: result.durationMs || 0,
    };
    if (result.axes) out.axes = result.axes;
    if (result.route) out.route = { id: result.route.id, title: result.route.title };
    return out;
  }

  /** Сценарий вопроса, ограниченный остатком времени теста (как на вебе). */
  function playedScenario(scenario) {
    var left = (state.sectionTimer && typeof state.sectionTimer.remainingSeconds === 'number')
      ? state.sectionTimer.remainingSeconds
      : state.remainingSeconds;
    var own = scenario.settings && typeof scenario.settings.limitSeconds === 'number'
      ? scenario.settings.limitSeconds
      : null;
    if (typeof left !== 'number' || left <= 0 || (own !== null && own <= left)) return scenario;
    var settings = {};
    for (var k in (scenario.settings || {})) settings[k] = scenario.settings[k];
    settings.limitSeconds = Math.floor(left);
    var copy = {};
    for (var key in scenario) copy[key] = scenario[key];
    copy.settings = settings;
    return copy;
  }

  /** Куда идти после прогона: роутер — в хаб, иначе следующий экран или итоги. */
  function continueAfter() {
    if (typeof RouterFlow !== 'undefined' && RouterFlow.isRouterMode && RouterFlow.isRouterMode()) {
      RouterFlow.returnFromTopic();
      return;
    }
    if (state.currentIndex >= state.flatQuestions.length - 1) {
      submit(true);
      return;
    }
    advanceAfterCommit();
  }

  /**
   * Записать прогон в попытку: компактный ответ и сохранение. В тесте «Сценарий» и в роутере прогон
   * и есть фиксация — ещё статус и телеметрия; в разделе их делает «Далее».
   */
  function record(fq, result, inSection) {
    var q = fq.question;
    // Техдолг №7: досрочный выход из повторного прогона не затирает завершённый — ни в попытке,
    // ни в телеметрии (вторая строка того же вопроса была бы лишним наблюдением).
    if (!TBTemplate.simRunReplaces(state.answers[q.id], result)) return;
    var answer = compact(result);
    // Протокол для отчёта LMS (`sim_<id>_<n>`, `resultsPage.js`) — только в памяти: кодек
    // `suspend_data` его не пишет. Поэтому ответ лучшей попытки, восстановленный из
    // `suspend_data`, протокола не несёт, и чужой протокол к нему не приклеится.
    try {
      var encoded = TBTemplate.encodeSimProtocol(result && result.events, result && result.durationMs);
      if (encoded) answer.protocol = encoded;
    } catch (e) { /* без протокола уедут исход и счётчики */ }
    state.answers[q.id] = answer;
    fullRuns[q.id] = result;
    if (!inSection) {
      state.questionStatuses[q.id] = 'answered';
      if (typeof TBQuestionTime !== 'undefined') TBQuestionTime.leave();
      // Полный результат — с протоколом — только телеметрии: в попытку он не помещается.
      if (typeof reportAnswerTelemetry === 'function') reportAnswerTelemetry(fq, result);
    }
    if (typeof saveSessionState === 'function') saveSessionState();
  }

  /** Тест «Сценарий» или пункт роутера: плеер вместо экрана вопроса. */
  function isFullScreenItem(fq) {
    return TEST_DATA.mode === 'scenario' || String((fq && fq.topicId) || '').indexOf('scenario:') === 0;
  }

  /** Перерисовка во время прогона в разделе: экран остаётся за плеером. */
  function keep(fq) {
    if (!mounted || !fq || !fq.question || mounted.questionId !== fq.question.id) return false;
    claimed = true;
    return true;
  }

  function closeRules() {
    if (rulesHost && rulesHost.parentNode) rulesHost.parentNode.removeChild(rulesHost);
    rulesHost = null;
  }

  /** Разрешённая оценка вопроса-сценария в этом тесте (`{ kind: 'simulation', … }`) или `null`. */
  function simScoringOf(q) {
    return q && q.scoring && q.scoring.kind === 'simulation' ? q.scoring : null;
  }

  /** Штрафы вопроса в этом тесте — для строки о балле в окне правил. */
  function penaltiesOf(q) {
    var sim = simScoringOf(q);
    return sim && sim.penalties ? sim.penalties : null;
  }

  /** «Пройти» на обложке: окно правил; «Старт» — полный экран и плеер. */
  function openRules(fq) {
    closeRules();
    var q = fq.question;
    var scenario = (q.data && q.data.scenario) || null;
    if (!scenario) return;
    // Без класса `ou`: тему дизайн-системы задаёт `<html>` (`ou` + палитра, applyDsThemeClass).
    // Голый `.ou` заново объявил бы СВЕТЛЫЕ токены и цвет текста — в тёмной палитре окно
    // получало тёмный фон с тёмным текстом.
    var host = document.createElement('div');
    host.innerHTML = TBTemplate.renderSimRulesDialog(
      TBTemplate.simRules(scenario, penaltiesOf(q), simScoringOf(q), { recorded: traceRecorded() })
    );
    host.addEventListener('click', function (e) {
      var el = (e.target && e.target.closest) ? e.target.closest('[data-action]') : null;
      var a = el ? el.getAttribute('data-action') : '';
      if (a === 'sim-cancel') { closeRules(); return; }
      if (a === 'sim-start') {
        requestFullscreen();
        closeRules();
        mountRun(fq, true);
      }
    });
    document.body.appendChild(host);
    rulesHost = host;
  }

  /**
   * Экран вопроса-сценария. Уже отвеченный сценарий (возврат после перезагрузки) повторно не
   * играется — пакет идёт дальше, как после окна результата.
   */
  function render(fq) {
    claimed = true;
    var q = fq.question;
    var rerun = !!rerunItems[fq.topicId];
    if (state.questionStatuses[q.id] === 'answered' && !rerun) {
      unmount();
      continueAfter();
      return;
    }
    if (mounted && mounted.questionId === q.id) return;
    unmount();

    var app = document.getElementById('app');
    if (app) app.innerHTML = '';
    // Разрешение на повтор расходуется на этот прогон.
    delete rerunItems[fq.topicId];
    mountRun(fq, false);
  }

  /**
   * Заглушка узкого окна (PLAN_sim_narrow_screen.md, Н-6 — Н-10, Н-14), как на вебе. В разделе — «Вопрос N из M»
   * и штатный «Пропустить» PRD-19 (`skipQuestion`), если тест его разрешает и вопрос не зафиксирован; иначе —
   * «Вернуться к вопросу» к обложке, ничего не записав. В тесте «Сценарий» и в роутере кнопок нет: следующего
   * вопроса нет, а выход из пункта роутера замораживает его.
   */
  function narrowScreenFor(fq, inSection) {
    if (!inSection) return {};
    var q = fq.question;
    var canSkip = !!TEST_DATA.allowReturnToUnanswered && state.questionStatuses[q.id] !== 'answered' && !state.feedbackShown;
    return {
      subtitle: 'Вопрос ' + (state.currentIndex + 1) + ' из ' + state.flatQuestions.length,
      onSkip: canSkip
        ? function () {
          unmount();
          if (typeof skipQuestion === 'function') skipQuestion();
        }
        : undefined,
      onBack: function () {
        unmount();
        redrawQuestionScreen();
      },
    };
  }

  /**
   * Шаги П2 и П5 (PLAN_sim_trace.md, П2-9): полный след пишется только в пакете с телеметрией — ему есть куда
   * уходить. Без телеметрии (компактный профиль) и в «Тестовом прогоне» (пакет собран с выключенной
   * телеметрией) след не пишется, и окно правил о записи молчит.
   */
  function traceRecorded() {
    return typeof Telemetry !== 'undefined' && !!Telemetry.isEnabled && Telemetry.isEnabled() && !!Telemetry.simTrace;
  }

  /** Опция `trace` плеера: куски следа уходят телеметрией, своим буфером (telemetry.js, П2-13). */
  function traceFor(q, inSection) {
    if (!traceRecorded()) return null;
    return {
      send: function (chunk) { Telemetry.simTrace(q.id, chunk); },
      rulesShown: !!inSection
    };
  }

  /**
   * Смонтировать плеер. `inSection` — сценарий обычного раздела: окно результата возвращает к
   * экрану вопроса, а не ведёт дальше.
   */
  function mountRun(fq, inSection) {
    var q = fq.question;
    var host = document.createElement('div');
    host.className = 'tb-sim-host';
    host.setAttribute('data-testid', 'scenario-player');
    host.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:#fff';
    document.body.appendChild(host);

    var router = typeof RouterFlow !== 'undefined' && RouterFlow.isRouterMode && RouterFlow.isRouterMode();
    var finished = null;
    var closeLabel = inSection ? 'Вернуться к вопросу' : (router ? 'Вернуться к разделам' : 'Перейти к итогам');
    var player = TBTemplate.mountPlayer(host, {
      narrowScreen: narrowScreenFor(fq, inSection),
      scenario: playedScenario((q.data && q.data.scenario) || {}),
      // Адреса медиа уже переписаны упаковщиком на файлы внутри пакета.
      mediaUrl: function (file) { return file; },
      // Время, ошибки и подсказки в окне результата показываются по правилу показа результатов
      // теста (user-journey.md, 5.4 и 5.9) — так же, как на вебе.
      showDetails: !!TEST_DATA.showCorrectAnswers,
      // Шаг П4: плеер оценивает прогон в конце — маршрут, оптимум и (по осям) оси уходят в ответ,
      // окно результата говорит, как оценено задание. Оптимум запечён при сборке пакета.
      scoring: simScoringOf(q),
      optimum: q.simOptimum || null,
      trace: traceFor(q, inSection),
      caption: TEST_DATA.title || '',
      closeLabel: closeLabel,
      onFinish: function (result) {
        finished = result;
        if (mounted && mounted.player === player) mounted.finished = true;
        record(fq, result, inSection);
      },
      onClose: function (result) {
        if (!finished && result) record(fq, result, inSection);
        unmount();
        if (inSection) {
          // Назад к экрану вопроса: обложка покажет исход, «Далее» станет доступна.
          redrawQuestionScreen();
          return;
        }
        continueAfter();
      },
    });
    mounted = { host: host, player: player, questionId: q.id, finished: false };
  }

  /**
   * Прогон вопроса для отладчика теста: идущий — из плеера (`running: true`), завершённый в этой
   * сессии — полный результат. `null` — прогона в этой сессии не было (ответ восстановлен из
   * `suspend_data` или вопрос ещё не играли).
   */
  function protocolFor(questionId) {
    if (mounted && mounted.questionId === questionId && mounted.player && mounted.player.run) {
      try {
        return { running: !mounted.finished, result: mounted.player.run.result() };
      } catch (e) { /* плеер разобран — ниже полный результат */ }
    }
    var full = fullRuns[questionId];
    return full ? { running: false, result: full } : null;
  }

  /** Начало отрисовки экрана: пока экран не объявил себя сценарием, слой подлежит снятию. */
  function beginRender() {
    if (depth === 0) claimed = false;
    depth += 1;
  }

  /** Конец отрисовки: экран оказался не сценарием — слой снимается. */
  function endRender() {
    depth -= 1;
    if (depth === 0 && !claimed) unmount();
  }

  return {
    render: render,
    beginRender: beginRender,
    endRender: endRender,
    requestFullscreen: requestFullscreen,
    compact: compact,
    isFullScreenItem: isFullScreenItem,
    allowRerun: function (itemKey) { rerunItems[itemKey] = true; },
    keep: keep,
    openRules: openRules,
    fullResultFor: function (questionId) { return fullRuns[questionId] || null; },
    protocolFor: protocolFor,
  };
}());

if (typeof window !== 'undefined') window.TBSimRun = TBSimRun;
