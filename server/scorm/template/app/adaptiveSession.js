/**
 * @module adaptiveSession
 * @description PRD-4 v1.1 §4.6 / §4.7: single-topic adaptive session runtime.
 *
 * Existing `adaptive/adaptive.js` runs adaptive across ALL topics in fixed
 * order (legacy `(adaptive, linear_flat)` flow). For sectional modes
 * (linear_by_topics / router_by_topics) we need adaptive scoped to ONE
 * topic at a time: router-click → topic adaptive → return; linear-flow →
 * before_topic content → topic adaptive → after_topic content → next topic.
 *
 * This module is a thin wrapper around the existing engine — it filters
 * TEST_DATA.adaptiveTopics to one entry, calls the same init/submit logic,
 * and intercepts the «all topics completed» branch (which in single-topic
 * scope means «THIS topic is done») to invoke an onComplete callback.
 *
 * Side-effect contract: while a single-topic session runs,
 * `state.adaptiveState` holds the single-topic engine state (so render
 * dispatch in mainRender.js continues to route to renderAdaptive). The
 * `_scope` and `_onComplete` fields tag the state as router/linear-scoped
 * so the adaptive engine's "all topics completed" branch can fire the
 * callback instead of finishing the whole test.
 *
 * What a closed session leaves behind: the engine state of ONE topic goes into
 * `state.adaptiveDone` — the ladder it walked, not just its verdict, because the LMS
 * report, the breakdowns and the results screen are all built from the ladder. When the
 * test ends ({@link finishRun}, called by `submit()`), the ladders are put back together
 * into one finished `state.adaptiveState`, the very shape the multi-topic engine leaves,
 * so everything after the last question works the same in every flow.
 */
(function (root) {
  "use strict";

  /**
   * Starts an adaptive session for ONE topic. Reuses the existing
   * initAdaptiveTest scaffolding by temporarily swapping
   * TEST_DATA.adaptiveTopics to just the requested topic, calling
   * initAdaptiveTest, then restoring the original array.
   *
   * @param {string} topicId
   * @param {Function} onComplete  Called with the single-topic result
   *   when the engine signals isFinished. Shape mirrors topicResults
   *   entries from buildAdaptiveResult (topicId, finalLevelIndex,
   *   finalLevelName, passed, etc).
   * @returns {boolean} true on success, false when the topic is not
   *   found in TEST_DATA.adaptiveTopics or has no levels configured
   *   (strict gating PRD-4 v1.1 §3.1.2 should have rejected this at
   *   save time, but the runtime defends in depth).
   */
  function runAdaptiveSession(topicId, onComplete) {
    if (
      typeof TEST_DATA === "undefined" ||
      TEST_DATA.mode !== "adaptive" ||
      !TEST_DATA.adaptiveTopics
    ) {
      return false;
    }
    var topic = TEST_DATA.adaptiveTopics.find(function (t) {
      return t.topicId === topicId;
    });
    if (!topic || !topic.levels || topic.levels.length === 0) return false;
    // A topic interrupted by a reload is taken from scratch: its earlier part goes away.
    forgetTopic(topic);

    var originalTopics = TEST_DATA.adaptiveTopics;
    TEST_DATA.adaptiveTopics = [topic];
    try {
      if (typeof initAdaptiveTest !== "function") return false;
      var ok = initAdaptiveTest();
      if (!ok || !state.adaptiveState) return false;
      state.adaptiveState._scope = "single-topic";
      state.adaptiveState._onComplete = onComplete || null;
    } finally {
      // Restore the global list so other readers (e.g. recovery, results
      // page) see the full set of topics.
      TEST_DATA.adaptiveTopics = originalTopics;
    }
    if (typeof render === "function") render();
    return true;
  }

  /**
   * Normalises an adaptive topicResults entry into the shape templates
   * expect via `section.current.result.*` (mirroring computeSectionResult
   * for standard mode). Adaptive-specific fields (achievedLevelName,
   * levelsAttempted) are preserved alongside the generic ones; the
   * `isAdaptive: true` discriminator lets templates branch when needed.
   */
  function normalizeAdaptiveTopicResult(topicResult) {
    if (!topicResult) return null;
    return {
      // Generic shape (matches computeSectionResult output).
      topicId: topicResult.topicId,
      topicName: topicResult.topicName,
      correct: topicResult.totalCorrect || 0,
      total: topicResult.totalQuestionsAnswered || 0,
      percent: topicResult.levelPercent || 0,
      // PRD-4 v1.1 §4.6: «passed» in adaptive = minimum level confirmed
      // (i.e. achievedLevelIndex is not null). The strict-pass variant
      // (top level reached) is exposed separately via `achievedLevelIndex`.
      passed: topicResult.achievedLevelIndex !== null && topicResult.achievedLevelIndex !== undefined,
      // Adaptive-specific fields preserved for templates that branch on them.
      isAdaptive: true,
      achievedLevelIndex: topicResult.achievedLevelIndex,
      achievedLevelName: topicResult.achievedLevelName,
      levelsAttempted: topicResult.levelsAttempted || [],
      feedback: topicResult.feedback,
      recommendedLinks: topicResult.recommendedLinks || [],
    };
  }

  /** Whether a single-topic session is running. */
  function isRunning() {
    return !!(state.adaptiveState && state.adaptiveState._scope === "single-topic");
  }

  /** Puts the ladder of the running topic into `state.adaptiveDone` and closes the session. */
  function archiveRunning() {
    var run = state.adaptiveState;
    if (!state.adaptiveDone) state.adaptiveDone = [];
    state.adaptiveDone.push({
      topic: run.topics[0],
      stepLog: run.stepLog || [],
      questionsAnswered: run.questionsAnswered || 0,
    });
    state.adaptiveState = null;
  }

  /** Drops what an earlier session of this topic left: its ladder and its answers. */
  function forgetTopic(topicData) {
    state.adaptiveDone = (state.adaptiveDone || []).filter(function (entry) {
      return entry.topic.topicId !== topicData.topicId;
    });
    (topicData.questions || []).forEach(function (q) {
      if (state.answers) delete state.answers[q.id];
    });
  }

  /**
   * A topic with nothing answered: what a topic never entered looks like in the results, and
   * the blank a stored ladder is laid over.
   */
  function blankTopic(topicData) {
    return {
      topicId: topicData.topicId,
      topicName: topicData.topicName,
      failureFeedback: topicData.failureFeedback,
      currentLevelIndex: Math.floor((topicData.levels || []).length / 2),
      levelsState: (topicData.levels || []).map(function (level) {
        return {
          levelIndex: level.levelIndex,
          levelName: level.levelName,
          minDifficulty: level.minDifficulty,
          maxDifficulty: level.maxDifficulty,
          questionsCount: level.questionsCount,
          passThreshold: level.passThreshold,
          passThresholdType: level.passThresholdType,
          feedback: level.feedback,
          links: level.links || [],
          questionIds: [],
          answeredQuestionIds: [],
          correctCount: 0,
          status: "pending",
        };
      }),
      finalLevelIndex: null,
      status: "completed",
    };
  }

  /**
   * Closes the running topic before its ladder is finished — the section time ran out. The
   * levels confirmed so far stand, exactly as on the web host. The caller navigates on; the
   * session's own `onComplete` is not called. No-op when nothing is running.
   */
  function interrupt() {
    if (!isRunning()) return;
    var topic = state.adaptiveState.topics[0];
    topic.status = "completed";
    var result = buildAdaptiveResult();
    if (!state.sectionResults) state.sectionResults = {};
    state.sectionResults[topic.topicId] = normalizeAdaptiveTopicResult(result.topicResults[0]);
    archiveRunning();
    // The question screen may have been showing the feedback or a level change.
    state.pendingTransition = null;
    state.feedbackShown = false;
    state.lastAdaptiveResult = null;
  }

  /**
   * The test is over: put the ladders of all its topics into one finished adaptive state.
   * A topic still running (the test time ran out) keeps what it confirmed; a topic never
   * entered has no level. Called by `submit()`; does nothing in the standard mode.
   */
  function finishRun() {
    if (
      typeof TEST_DATA === "undefined" ||
      TEST_DATA.mode !== "adaptive" ||
      !TEST_DATA.adaptiveTopics
    ) {
      return;
    }
    state.pendingTransition = null;
    state.feedbackShown = false;
    if (!state.adaptiveState || isRunning()) {
      if (isRunning()) archiveRunning();
      var done = {};
      (state.adaptiveDone || []).forEach(function (entry) {
        done[entry.topic.topicId] = entry;
      });
      var stepLog = [];
      var answered = 0;
      (state.adaptiveDone || []).forEach(function (entry) {
        stepLog = stepLog.concat(entry.stepLog);
        answered += entry.questionsAnswered;
      });
      state.adaptiveState = {
        topics: TEST_DATA.adaptiveTopics.map(function (topicData) {
          var entry = done[topicData.topicId];
          return entry ? entry.topic : blankTopic(topicData);
        }),
        currentTopicIndex: Math.max(0, TEST_DATA.adaptiveTopics.length - 1),
        questionsAnswered: answered,
        stepLog: stepLog,
      };
      state.adaptiveDone = [];
    }
    state.adaptiveState.currentQuestionId = null;
    state.adaptiveState.isFinished = true;
    state.adaptiveState.result = buildAdaptiveResult();
    // The standard draw is made for every test but never shown in an adaptive one: left here
    // it would be stored and reported as questions the learner skipped.
    state.flatQuestions = [];
    state.deliveryPositions = [];
  }

  var LEVEL_STATUS_CODES = { passed: "p", failed: "f", in_progress: "i", pending: "n" };

  /**
   * The ladders as compact rows for `suspend_data`: positions in TEST_DATA instead of ids, the
   * answers in the codec of the ordinary checkpoint. The running topic travels too — a section
   * closed by leaving the SCO is graded by what was answered in it.
   *
   * @returns {Array|undefined} rows, or undefined when no topic was started (nothing is stored)
   */
  function encodeDone() {
    if (!TEST_DATA.adaptiveTopics) return undefined;
    var entries = (state.adaptiveDone || []).map(function (entry) { return entry.topic; });
    if (isRunning()) entries = entries.concat(state.adaptiveState.topics);
    var rows = [];
    entries.forEach(function (topic) {
      var index = -1;
      TEST_DATA.adaptiveTopics.forEach(function (t, i) { if (t.topicId === topic.topicId) index = i; });
      if (index < 0) return;
      var pool = TEST_DATA.adaptiveTopics[index].questions;
      var questions = [];
      var levels = [];
      topic.levelsState.forEach(function (level, li) {
        if (!level.answeredQuestionIds.length) return;
        var positions = [];
        level.answeredQuestionIds.forEach(function (qId) {
          pool.forEach(function (q, qi) {
            if (q.id === qId) { positions.push(qi); questions.push(q); }
          });
        });
        levels.push([li, LEVEL_STATUS_CODES[level.status] || "n", level.correctCount, positions.join(".")]);
      });
      rows.push({
        t: index,
        f: topic.finalLevelIndex,
        l: levels,
        a: TBRunState.encodeAnswers(questions.map(function (q) { return state.answers[q.id]; }), questions),
      });
    });
    return rows.length ? rows : undefined;
  }

  /** The reverse of {@link encodeDone}: ladders into `state.adaptiveDone`, answers into `state.answers`. */
  function restoreDone(rows) {
    state.adaptiveDone = [];
    (rows || []).forEach(function (row) {
      var topicData = (TEST_DATA.adaptiveTopics || [])[row.t];
      if (!topicData) return;
      var topic = blankTopic(topicData);
      topic.finalLevelIndex = typeof row.f === "number" ? row.f : null;
      var questions = [];
      (row.l || []).forEach(function (cell) {
        var level = topic.levelsState[cell[0]];
        if (!level) return;
        Object.keys(LEVEL_STATUS_CODES).forEach(function (status) {
          if (LEVEL_STATUS_CODES[status] === cell[1]) level.status = status;
        });
        level.correctCount = cell[2];
        String(cell[3]).split(".").forEach(function (position) {
          var q = topicData.questions[Number(position)];
          if (!q) return;
          questions.push(q);
          level.questionIds.push(q.id);
          level.answeredQuestionIds.push(q.id);
        });
      });
      TBRunState.decodeAnswers(row.a, questions).forEach(function (value, i) {
        if (value !== undefined) state.answers[questions[i].id] = value;
      });
      state.adaptiveDone.push({ topic: topic, stepLog: [], questionsAnswered: questions.length });
    });
  }

  /**
   * Called by the adaptive engine when its multi-topic loop hits «all
   * topics completed». In single-topic scope this means OUR topic is
   * done — extract its result, archive its ladder, and invoke the
   * caller's onComplete with the topicResults[0] entry normalised to
   * the standard section-result shape (Phase 4d-iii / Phase 4b parity).
   *
   * Returns true when the engine should NOT continue to its default
   * end-of-test behavior (renderAdaptiveResults). When this returns
   * false, the engine falls through to the legacy multi-topic path.
   */
  function maybeFinishSingleTopic() {
    if (!isRunning()) return false;
    var onComplete = state.adaptiveState._onComplete;
    var fullResult = state.adaptiveState.result;
    var rawTopicResult =
      fullResult && fullResult.topicResults && fullResult.topicResults[0];
    var normalized = normalizeAdaptiveTopicResult(rawTopicResult);
    archiveRunning();
    if (typeof onComplete === "function") onComplete(normalized);
    return true;
  }

  root.AdaptiveSession = {
    runAdaptiveSession: runAdaptiveSession,
    maybeFinishSingleTopic: maybeFinishSingleTopic,
    interrupt: interrupt,
    finishRun: finishRun,
    encodeDone: encodeDone,
    restoreDone: restoreDone,
  };
  root.runAdaptiveSession = runAdaptiveSession;
})(typeof window !== "undefined" ? window : global);
