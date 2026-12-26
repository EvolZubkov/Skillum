/**
 * @module scorm/template/app/render/simulation
 *
 * «Сценарий в ИС» в пакете (этап Э4, docs/specs/sim-scenario/plan-tests.md). Вопрос-сценарий
 * играется НА МЕСТЕ экрана вопроса: плеер `shared/sim/player` (`TBTemplate.mountPlayer`, тот же
 * код, что у веба) монтируется слоем на всё окно, а по концу прогона пакет сразу идёт дальше сам —
 * в роутере обратно в хаб, в тесте «Сценарий» к итогам. Своего окна итога у плеера в тесте нет (шаг П4в,
 * П4в-1): итог показывают баннер вердикта экрана вопроса и подблок итогов теста.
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
 * экрана вопроса, а по концу прогона пакет идёт дальше сам. В обычном разделе (техдолг №5,
 * эскиз sim-scenario-learner.html) экран вопроса показывает обложку из общего `shared/sim/cover`;
 * «Пройти» открывает окно правил (`openRules`), «Старт» — плеер; конец прогона возвращает к экрану
 * вопроса, а ответ фиксируется обычными «Принять» и «Далее», как у любого типа. Поэтому в
 * разделе прогон НЕ ставит статус «отвечен» и не шлёт телеметрию сам: это делает фиксация, а полный
 * результат с протоколом она берёт из `fullResultFor`.
 *
 * Узкое окно (PLAN_sim_narrow_screen.md): плеер монтируется с `narrowScreen`, и если ни одно устройство
 * сценария не помещается по ширине, вместо прогона рисуется заглушка `learn-narrow` (`narrowScreenFor`).
 * Пропуск идёт штатным `skipQuestion`, плеер ничего не пишет.
 *
 * Отладчик теста (PRD-18) читает действия прогона через `protocolFor`: идущий прогон — прямо из
 * плеера, завершённый — из полного результата этой сессии. В попытку и в отчёт LMS отсюда ничего
 * нового не идёт: после перезагрузки окна действий нет, остаются исход и счётчики. Шаг П6: по
 * `collectTrace` отладчика след прогона пишется в память окна, `traceChunksFor` отдаёт его куски.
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
  function compact(result, q) {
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
    // Шаг П4в (П4в-7): факты прогона для подблока «Практические задания» — устройство, цена пути, финал и
    // их позиции в запечённом сценарии (`facts`): позиции уходят в ячейку `suspend_data`, имена по ним
    // восстанавливает общий `simRunCard`, так что итоги после перезагрузки печатают ту же карточку.
    if (result.device) out.device = result.device;
    if (typeof result.cost === 'number') out.cost = result.cost;
    if (result.finale) out.finale = { scene: result.finale.scene, title: result.finale.title, target: !!result.finale.target };
    try {
      var facts = TBTemplate.simCompactFacts((q && q.data && q.data.scenario) || null, result);
      if (facts) out.facts = facts;
    } catch (e) { /* без фактов уедут исход, счётчики и оси */ }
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
    var answer = compact(result, q);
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

  /**
   * Шаг П4в (П4в-9, П4в-11): надписи теста для панели и окон плеера — разрешённые при сборке пакета
   * (`designSettings.labels.question`); `null` — у шаблона надписей нет, ядро берёт свои слова.
   */
  function simLabels() {
    var ds = (typeof TEST_DATA !== 'undefined' && TEST_DATA.designSettings) || null;
    var labels = ds && ds.labels;
    return (labels && labels.question && typeof labels.question === 'object') ? labels.question : null;
  }

  /** Макет шаблона по ключу манифеста или `null`: без макета ядро рисует встроенную разметку. */
  function simLayout(key) {
    var layouts = (typeof state !== 'undefined' && state && state.templateLayouts) || null;
    var html = layouts && layouts[key];
    return (typeof html === 'string' && html) ? html : null;
  }

  /** Опция `chrome` плеера: панель и окна — макетами шаблона, тем же `renderScreenInto`, что у веба. */
  function simChrome() {
    return {
      panel: simLayout(TBTemplate.SIM_PANEL_LAYOUT),
      dialog: simLayout(TBTemplate.SIM_DIALOG_LAYOUT),
      labels: simLabels(),
      render: function (root, input) { TBTemplate.renderScreenInto(root, input); }
    };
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
    var rules = TBTemplate.simRules(scenario, penaltiesOf(q), simScoringOf(q), { recorded: traceRecorded(), labels: simLabels() });
    // Шаг П4в (П4в-9): окно правил — макет `sim.dialog` шаблона; без макета — встроенное окно ядра.
    var dialogLayout = simLayout(TBTemplate.SIM_DIALOG_LAYOUT);
    if (dialogLayout) {
      TBTemplate.renderScreenInto(host, {
        layout: dialogLayout,
        context: { sim: { dialog: TBTemplate.simRulesDialogView(rules, simLabels()) } }
      });
    } else {
      host.innerHTML = TBTemplate.renderSimRulesDialog(rules, simLabels());
    }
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
   * играется — пакет идёт дальше, как по концу прогона.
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

  /**
   * Шаг П6 (PLAN_sim_trace_analytics.md, П6-10): отладчик теста (PRD-18) просит писать след в память окна —
   * `collectTrace()`. Куски прогона лежат здесь по вопросу, пока жива сессия SCO, и никуда не уходят: автор не
   * участник. Новый прогон вопроса начинает их заново. Без вызова `collectTrace` поведение пакета прежнее.
   */
  var memoryTrace = false;
  var traceChunks = {};

  /**
   * Опция `trace` плеера: куски следа уходят телеметрией, своим буфером (telemetry.js, П2-13); без телеметрии, если
   * отладчик попросил, — в память окна.
   */
  function traceFor(q, inSection) {
    if (traceRecorded()) {
      return {
        send: function (chunk) { Telemetry.simTrace(q.id, chunk); },
        rulesShown: !!inSection
      };
    }
    if (!memoryTrace) return null;
    var kept = traceChunks[q.id] = [];
    return {
      send: function (chunk) { kept.push(chunk); },
      rulesShown: !!inSection
    };
  }

  /**
   * Смонтировать плеер. `inSection` — сценарий обычного раздела: конец прогона возвращает к экрану
   * вопроса, а не ведёт дальше.
   */
  function mountRun(fq, inSection) {
    var q = fq.question;
    var host = document.createElement('div');
    host.className = 'tb-sim-host';
    host.setAttribute('data-testid', 'scenario-player');
    host.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:#fff';
    document.body.appendChild(host);

    var finished = null;
    var player = TBTemplate.mountPlayer(host, {
      narrowScreen: narrowScreenFor(fq, inSection),
      scenario: playedScenario((q.data && q.data.scenario) || {}),
      // Адреса медиа уже переписаны упаковщиком на файлы внутри пакета.
      mediaUrl: function (file) { return file; },
      // Шаг П4: плеер оценивает прогон в конце — маршрут, оптимум и (по осям) оси уходят в ответ.
      // Оптимум запечён при сборке пакета. Окна итога нет (П4в-1): `onClose` идёт сразу за `onFinish`.
      scoring: simScoringOf(q),
      optimum: q.simOptimum || null,
      trace: traceFor(q, inSection),
      caption: TEST_DATA.title || '',
      chrome: simChrome(),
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
    collectTrace: function () { memoryTrace = true; },
    traceChunksFor: function (questionId) { return traceChunks[questionId] || null; },
  };
}());

if (typeof window !== 'undefined') window.TBSimRun = TBSimRun;
