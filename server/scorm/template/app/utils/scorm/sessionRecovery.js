// app/utils/scorm/sessionRecovery.js
//
// Manages saving and restoring mid-test session progress.
//
// Design:
//   - Save the current question index + answers on every question advance and restore
//     them on the next load (the learner continues where they left off).
//   - Linear modes checkpoint the PAGES too — from «Начать» on, before the first
//     question and between sections — and come back to the page the learner was on.
//     The attempt is counted on «Начать», so a reload on an intro page used to drop
//     the run and spend that attempt for nothing.
//   - Timed tests resume too (PRD-20 5.12): the remaining time comes back from the
//     active-time anchor, not from a fresh limit.
//   - Adaptive   → mid-session state is too complex to restore. Show last attempt.
//
// PRD-74 — return term. How long an unfinished attempt waits for its learner is a TEST
// SETTING (`TEST_DATA.attemptReturnTermHours`), not a constant of the package:
//   - no term: the saved session is never judged by its age — it lives as long as the LMS
//     assignment does (the former hard-coded 24 hours is gone);
//   - a term that has run out, or a session that cannot be resumed (the timer anchor was
//     lost): the attempt is CLOSED («close_attempt») with the answers saved so far and the
//     result goes to the LMS — it is never wiped silently while the attempt stays spent;
//   - an attempt that was counted but left no checkpoint at all («no-progress») is closed
//     with an empty set of answers, a zero result.
// Every decision carries a `reason` that is also written to the console.
//
// PRD-4 v1.1 §3.2 (Phase 4f) — sectional recovery:
//   - router_by_topics: completed sections + their results are persisted across
//     SCO reload, and PRD-20 (2e) resumes INSIDE an unfinished topic.
//   - Section time is persisted too (`suspend_data.sectionBudgets`, timer.js): a
//     re-entered section continues from its frozen remainder.
//   - PRD-67: under «Закрывать раздел при выходе» a section the previous session broke
//     off inside is CLOSED on load (timer.js closeInterruptedSectionOnLoad) and comes
//     back «Пройдена»; a test without sections is handed in.
//
// currentSession stored inside suspend_data object:
//   { attemptsUsed, attempts: [...], currentSession: { ... } | null }

/**
 * Техдолг №8: исходы пунктов роутера (`state.sectionPassed`) в `suspend_data` — `1` пройден, `0`
 * не пройден. Пункт без порога (`null`) не пишется: его нельзя не пройти, а бюджет `suspend_data`
 * не резиновый (PRD-36).
 */
function encodeSectionPassed(map) {
  var out = {};
  Object.keys(map || {}).forEach(function (key) {
    if (map[key] === true) out[key] = 1;
    else if (map[key] === false) out[key] = 0;
  });
  return out;
}

/** Обратное к {@link encodeSectionPassed}; сеанс до появления поля — пустая карта. */
function decodeSectionPassed(raw) {
  var out = {};
  Object.keys(raw || {}).forEach(function (key) {
    out[key] = raw[key] === 1;
  });
  return out;
}

function saveCurrentSession() {
  // PRD-4 v1.1: router mode persists sectional checkpoint even with a test
  // timer (the section progress itself doesn't depend on timer state).
  var isRouterMode =
    TEST_DATA.flowPolicy && TEST_DATA.flowPolicy.mode === 'router_by_topics';

  if (!isRouterMode) {
    // PRD-20 (5.12): timed non-router tests now persist progress (the timer is
    // restored separately from the active-time anchor). Adaptive mid-session
    // state stays non-restorable — keep skipping it.
    if (TEST_DATA.mode === 'adaptive') return;
    if (!state.flatQuestions || state.flatQuestions.length === 0) return;
  }

  var s = readSuspendObj();
  var questions = [], answers = [], statuses = [], shuffles = [];
  var fq = state.flatQuestions || [];
  for (var i = 0; i < fq.length; i++) {
    var q = fq[i].question;
    questions.push(q);
    answers.push((state.answers || {})[q.id]);
    statuses.push((state.questionStatuses || {})[q.id] || 'unanswered');
    shuffles.push((state.shuffleMappings || {})[q.id] || null);
  }
  s.currentSession = {
    // PRD-74: the same (portal) clock the return term is later measured against.
    at: (typeof nowIso === 'function') ? nowIso() : new Date().toISOString(),
    i: state.currentIndex,
    // PRD-36 FR-10: rows instead of question objects. The checkpoint used to carry a full
    // copy of every delivered question — one of the two copies that overflowed the budget.
    dl: TBRunState.encodeDelivery(state.deliveryPositions || []),
    an: TBRunState.encodeAnswers(answers, questions),
    // PRD-19 (Block B): per-question status travels with the checkpoint so a resumed
    // session restores skipped/answered marks.
    st: TBRunState.encodeStatuses(statuses),
    // PRD-36 §8: the option order survives the break. Without it the learner returns to a
    // screen whose options sit in the AUTHOR's order — answers stay right, the screen lies.
    sh: TBRunState.encodeShuffle(shuffles),
    // PRD-36 FR-19 / §8: the delivered PRD-17 variant. Without it `deliveredFormId` returns
    // null after a resume and a `by_variant` threshold silently degrades to the topic's own.
    f: JSON.parse(JSON.stringify(state.deliveredForms || {})),
    // PRD-4 v1.1 §3.2 / Phase 4f — sectional checkpoint. Only meaningful in
    // router mode; restored by restoreRouterSession to keep completed topics
    // marked as such after a SCO reload. sectionTimer is intentionally
    // not persisted (see module header).
    fm: (TEST_DATA.flowPolicy && TEST_DATA.flowPolicy.mode) || 'linear_flat',
    rt: JSON.parse(JSON.stringify(state.routerTopicStates || {})),
    sr: JSON.parse(JSON.stringify(state.sectionResults || {})),
    // Техдолг №8: исходы пунктов роутера для хаба — `1`/`0`, пункт без порога не пишется.
    sp: encodeSectionPassed(state.sectionPassed),
    rf: state.routerFinished === true,
    // PRD-20 (2e): in-progress router topic + position within its chunk, so a
    // reload resumes INSIDE the unfinished non-adaptive topic (not re-run).
    crt: state.currentRouterTopic || null,
    cpi: state.currentPageIndex || 0,
    sc: JSON.parse(JSON.stringify(state.sectionCommitted || {})),
    // Adaptive router: the ladders of the topics already taken (`undefined` — not stored).
    ad: (typeof AdaptiveSession !== 'undefined' && AdaptiveSession.encodeDone) ? AdaptiveSession.encodeDone() : undefined,
  };
  writeSuspendObj(s);
  console.log('💾 Session saved at question', state.currentIndex);
}

function clearCurrentSession() {
  var s = readSuspendObj();
  if (!s.currentSession) return;
  s.currentSession = null;
  writeSuspendObj(s);
  console.log('🗑️ Current session cleared');
}

/**
 * PRD-74: whether the return term of the test has run out for a saved session.
 *
 * ES5 twin of `isReturnTermExpired` in `shared/attempt/return-term.ts` (the SCORM runtime
 * cannot import it); `tests/return-term.test.ts` holds both copies to the same boundary values.
 * Fails open on every unknown — no term, no readable `at` — so a missing fact never closes an
 * attempt. The instant is read from the portal clock (`nowIso`) when the package has it.
 *
 * @param {object} session the stored checkpoint (`currentSession`)
 * @returns {boolean} true only when strictly more than the term passed since `session.at`
 */
function isReturnTermExpired(session) {
  var term = TEST_DATA.attemptReturnTermHours;
  if (typeof term !== 'number' || !(term > 0)) return false;
  if (!session) return false;
  var saved = new Date(session.at).getTime();
  if (isNaN(saved)) return false;
  var now = (typeof nowIso === 'function') ? new Date(nowIso()).getTime() : Date.now();
  if (isNaN(now)) return false;
  return now - saved > term * 60 * 60 * 1000;
}

/**
 * PRD-74 §3.4: a counted attempt with nothing to show for it — a limit on attempts, the counter
 * moved, no finished attempt and no checkpoint. This is what a learner sees when the checkpoint
 * was not saved on leaving.
 */
function isAttemptWithoutProgress(s) {
  return !!(TEST_DATA.maxAttempts && (s.attemptsUsed || 0) > 0 && !s.best && !s.currentSession);
}

/**
 * Decides what to do with the saved state at launch. Returns one of:
 *   { action: 'restore',           session: {...}, reason }
 *   { action: 'restore_router',    session: {...}, reason }   PRD-4 v1.1 §3.2
 *   { action: 'close_attempt',     session: {...}, reason }   PRD-74: 'term-expired' | 'anchor-lost'
 *   { action: 'show_last_attempt', attempt: {...}, reason }
 *   { action: 'start_fresh',       reason, noProgress? }      noProgress: PRD-74 §3.4
 * `reason` is one of: restored, router, adaptive, no-session, no-progress, term-expired,
 * anchor-lost. The decision is logged as `Recovery decision: <action> (<reason>)`.
 */
function determineRecovery() {
  var decision = decideRecovery();
  console.log('Recovery decision: ' + decision.action + ' (' + decision.reason + ')');
  return decision;
}

function decideRecovery() {
  var s = readSuspendObj();
  var session = s.currentSession || null;
  // PRD-36 FR-03: the state no longer keeps a list — «show the last attempt» reads the
  // stored last summary (`last: 0` means it is the same object as the best one).
  var last = s.best ? ((s.last === 0 || !s.last) ? s.best : s.last) : null;
  var isRouterMode =
    TEST_DATA.flowPolicy && TEST_DATA.flowPolicy.mode === 'router_by_topics';

  // PRD-4 v1.1 §3.2 / Phase 4f — router-mode recovery: restore the
  // routerTopicStates / sectionResults snapshot and re-render the router
  // page. In-progress section work is lost (learner re-enters that
  // section), but completed topics stay marked as «Пройдена». This is
  // safe under both standard and adaptive — completed sectionResults are
  // already frozen, in-flight adaptive state is dropped on save (we don't
  // persist adaptiveState).
  if (isRouterMode) {
    if (session && session.fm === 'router_by_topics') {
      if (isReturnTermExpired(session)) {
        return { action: 'close_attempt', session: session, reason: 'term-expired' };
      }
      return { action: 'restore_router', session: session, reason: 'router' };
    }
    return { action: 'start_fresh', reason: 'router' };
  }

  // Non-router adaptive — same conservative «show last attempt» as before.
  if (TEST_DATA.mode === 'adaptive') {
    if (last) {
      return { action: 'show_last_attempt', attempt: last, reason: 'adaptive' };
    }
    return { action: 'start_fresh', reason: 'adaptive' };
  }

  // No session or empty delivery (linear modes only — router handled above)
  if (!session || !session.dl) {
    if (isAttemptWithoutProgress(s)) {
      return { action: 'start_fresh', reason: 'no-progress', noProgress: true };
    }
    return { action: 'start_fresh', reason: 'no-session' };
  }

  // PRD-74: the return term is the test's own setting; without one the age of the session
  // is never judged.
  if (isReturnTermExpired(session)) {
    return { action: 'close_attempt', session: session, reason: 'term-expired' };
  }

  // PRD-20 (5.12): timed tests resume when the active-time anchor lets us
  // restore the remaining time. Otherwise the attempt is CLOSED with what it has
  // (PRD-74 FR-05) — a learner never regains the full limit, and the session is
  // never wiped silently while the attempt stays spent.
  if (TEST_DATA.timeLimitMinutes) {
    var anchor = (typeof readTimerAnchor === 'function') ? readTimerAnchor() : null;
    var totalNow = (typeof readTotalTimeSec === 'function') ? readTotalTimeSec() : null;
    // A PENDING anchor (the countdown waits for the first question) has nothing to
    // restore yet: the attempt resumes and the clock starts on its first question.
    var pendingTimer = !!(anchor && anchor.pending &&
      anchor.limitMinutes === TEST_DATA.timeLimitMinutes);
    var canRestoreTimer = pendingTimer || !!(anchor &&
      anchor.limitMinutes === TEST_DATA.timeLimitMinutes &&
      typeof anchor.baselineTotalSec === 'number' &&
      totalNow !== null);
    if (!canRestoreTimer) {
      return { action: 'close_attempt', session: session, reason: 'anchor-lost' };
    }
  }

  // Restore in-progress session (no timer, or timer restorable from anchor)
  return { action: 'restore', session: session, reason: 'restored' };
}

/**
 * PRD-74 §7.2: the one-line notice shown when an attempt is closed at launch (the SCORM host
 * joins the title and the text with a full stop). Texts are the approved ones.
 *
 * @param {{reason: string}} recovery a `close_attempt` decision
 * @returns {string}
 */
function closeAttemptNotice(recovery) {
  var tail = 'Попытка завершена. Засчитаны ответы, данные до выхода.';
  if (recovery.reason === 'term-expired') {
    return 'Срок возврата к попытке истёк. ' + tail +
      ' Срок возврата — ' + TEST_DATA.attemptReturnTermHours + ' ч.';
  }
  return 'Продолжить попытку не удалось. ' + tail;
}

/**
 * PRD-74 §6.2: close the attempt a saved session belongs to. The session is restored, the
 * learner is told why, and the attempt is handed in the way a spent time limit hands it in
 * (`submit(true)`): scored on the answers saved before the leave, reported to the LMS by the
 * ordinary attempt report.
 *
 * @param {{session: object, reason: string}} recovery a `close_attempt` decision
 */
function closeAttemptOnLoad(recovery) {
  var session = recovery.session;
  if (session.fm === 'router_by_topics') {
    // Same preparation as the router resume: snapshot, fresh variant, then the stored rows.
    restoreRouterSession(session);
    generateVariant();
    if (session.dl && TEST_DATA.mode !== 'adaptive') applySessionRows(session);
    if (typeof rebuildPageSequence === 'function') rebuildPageSequence();
  } else {
    restoreSession(session);
    if (typeof rebuildPageSequence === 'function') {
      rebuildPageSequence();
      goToPageSequenceIndex(resumePageIndex(session));
    }
  }
  showToast(closeAttemptNotice(recovery), 'info', 9000);
  submit(true);
}

/**
 * PRD-74 §6.3: an attempt that was counted but left nothing behind. The set of questions is
 * lost, so a fresh variant is drawn, every answer stays empty and the attempt is handed in:
 * the LMS gets a zero «not passed» result and the package and the LMS record agree.
 */
function closeAttemptWithoutProgress() {
  generateVariant();
  state.answers = {};
  if (typeof rebuildPageSequence === 'function') rebuildPageSequence();
  state.phase = 'question';
  showToast(
    'Прогресс начатой попытки не найден. Попытка засчитана как использованная. ' +
      'Использовано попыток: ' + getAttemptsUsed() + ' из ' + TEST_DATA.maxAttempts + '.',
    'warn',
    9000,
  );
  submit(true);
}

/**
 * PRD-36 FR-10: rebuild the runtime state from the stored ROWS. The delivered questions come
 * back from TEST_DATA BY POSITION — the checkpoint carries addresses, not content — and the
 * answers, statuses and option order come back from their own rows, keyed by the slot they
 * occupy in the delivery.
 */
function applySessionRows(session) {
  var positions = TBRunState.decodeDelivery(session.dl || '');
  state.deliveryPositions = positions;
  state.flatQuestions = [];
  var questions = [];
  for (var i = 0; i < positions.length; i++) {
    var section = TEST_DATA.sections[positions[i].s];
    var q = (section && section.questions) ? section.questions[positions[i].q] : null;
    if (!q) continue;
    questions.push(q);
    state.flatQuestions.push({ question: q, topicId: section.topicId, topicName: section.topicName });
  }
  var answers = TBRunState.decodeAnswers(session.an || '', questions);
  var statuses = TBRunState.decodeStatuses(session.st || '');
  var shuffles = TBRunState.decodeShuffle(session.sh || '');
  state.answers = {};
  state.questionStatuses = {};
  state.shuffleMappings = {};
  for (var j = 0; j < questions.length; j++) {
    if (answers[j] !== undefined) state.answers[questions[j].id] = answers[j];
    // PRD-19 (Block B): restore navigation statuses; a checkpoint без ряда restores as
    // all-'unanswered', which is what a legacy package's checkpoint means anyway.
    state.questionStatuses[questions[j].id] = statuses[j] || 'unanswered';
    // PRD-36 §8: the order the learner actually saw. Absent row = author's order, the
    // pre-PRD-36 behaviour, which is also what the budget sacrifices fall back to.
    if (shuffles[j]) state.shuffleMappings[questions[j].id] = shuffles[j];
  }
  // PRD-36 FR-19: restore the pinned variant map and make sure `state.variant` carries the
  // same formIds — that is what `deliveredFormId` (PRD-24) reads when it resolves a
  // `by_variant` topic threshold. In router mode a fresh variant has already been generated
  // by the time we get here, so its sections are FILLED IN rather than replaced: they also
  // carry the delivered questionIds, which nothing else can rebuild.
  state.deliveredForms = session.f || {};
  if (!state.variant || !state.variant.sections) state.variant = { sections: [] };
  for (var tid in state.deliveredForms) {
    if (!Object.prototype.hasOwnProperty.call(state.deliveredForms, tid)) continue;
    var known = null;
    for (var vi = 0; vi < state.variant.sections.length; vi++) {
      if (state.variant.sections[vi].topicId === tid) { known = state.variant.sections[vi]; break; }
    }
    if (known) known.formId = state.deliveredForms[tid];
    else state.variant.sections.push({ topicId: tid, formId: state.deliveredForms[tid] });
  }
  state.currentIndex = session.i || 0;
  state.sectionCommitted = session.sc || {};
}

/**
 * Checkpoint a page of a linear run (`saveSessionOnPage`): «Начать» and every page
 * change call it, so a reload on an intro page, a section intro or between sections
 * finds the run. Router mode saves on its own, a finished attempt has nothing to keep.
 */
function saveSessionOnPage() {
  if (state.submitted) return;
  if (TEST_DATA.flowPolicy && TEST_DATA.flowPolicy.mode === 'router_by_topics') return;
  if (state.phase !== 'content' && state.phase !== 'question') return;
  saveCurrentSession();
}

/**
 * Where a restored linear run resumes in the page sequence: on the content page it
 * was saved on (`cpi`), otherwise on the question it was at. Call after
 * `rebuildPageSequence()` — the sequence is rebuilt from the same delivery and pages,
 * so the stored position addresses the same item.
 * @param {object} session the stored checkpoint
 * @returns {number}
 */
function resumePageIndex(session) {
  var seq = state.pageSequence || [];
  var cpi = (session && typeof session.cpi === 'number') ? session.cpi : -1;
  var item = seq[cpi];
  if (item && item.kind === 'content' && !item.isRouter) return cpi;
  var qIndex = state.currentIndex || 0;
  var itemIndex = seq.findIndex(function (it) {
    return it && it.kind === 'question' && it.questionIndex === qIndex;
  });
  return itemIndex >= 0 ? itemIndex : 0;
}

/** Restores state from a saved session and moves to question phase. */
function restoreSession(session) {
  applySessionRows(session);
  state.phase = 'question';
  state.submitted = false;
  state.feedbackShown = false;
  state.answerConfirmed = false;
  state.timeExpired = false;
  console.log('✅ Session restored at question', state.currentIndex, 'of', state.flatQuestions.length);
}

/**
 * PRD-4 v1.1 §3.2 / Phase 4f — restore the sectional checkpoint in router
 * mode. Re-populates routerTopicStates + sectionResults from the saved
 * session, then defers to the standard router init (generateVariant +
 * rebuildPageSequence place the router page as the active item; render
 * shows the previously-completed topics as «Пройдена»). In-progress
 * section work is intentionally dropped: the learner re-enters that
 * section and re-runs it from scratch.
 */
function restoreRouterSession(session) {
  if (!session) return;
  state.routerTopicStates = JSON.parse(JSON.stringify(session.rt || {}));
  state.sectionResults = JSON.parse(JSON.stringify(session.sr || {}));
  state.sectionPassed = decodeSectionPassed(session.sp);
  state.routerFinished = session.rf === true;
  if (typeof AdaptiveSession !== 'undefined' && AdaptiveSession.restoreDone) AdaptiveSession.restoreDone(session.ad);
  // PRD-36 FR-19: the router run keeps its delivered variants too — a topic re-entered
  // after the reload must be gated by the SAME variant threshold it was gated by before.
  state.deliveredForms = session.f || {};
  // Drop in-progress topic — learner restarts that section.
  state.currentRouterTopic = null;
  // Mark any in-progress topic as notStarted so it's re-enterable — unless the learner
  // left it under «Закрывать раздел при выходе» (PRD-67): then it is done for good.
  Object.keys(state.routerTopicStates).forEach(function (tid) {
    if (state.routerTopicStates[tid] === 'inProgress') {
      var closed = typeof isSectionClosedByLeave === 'function' && isSectionClosedByLeave(tid);
      state.routerTopicStates[tid] = closed ? 'completed' : 'notStarted';
    }
  });
  console.log(
    '✅ Router session restored: ',
    Object.keys(state.routerTopicStates).filter(function (tid) {
      return state.routerTopicStates[tid] === 'completed';
    }).length,
    'completed topics',
  );
}
