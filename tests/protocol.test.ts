import test from 'node:test';
import assert from 'node:assert/strict';
import { TASKS, TASK_MAP, PROTOCOL_VERSION, REST_MS, createPracticeTask } from '../src/config/protocol';
import { SessionEngine } from '../src/utils/session';
import { exportEventsCsv, exportTrialsCsv } from '../src/utils/export';

const epoch = new Date(2026, 11, 16, 18, 5, 3, 7).getTime();
const cube = TASK_MAP['cube-folding'];
function startCube(practice = false) {
  const session = new SessionEngine({ participantId: 'P01', tasks: [practice ? createPracticeTask(cube) : cube], mode: practice ? 'practice' : 'single', restMs: 0 });
  session.start(0, epoch);
  return session;
}

test('all four keyboard legends run from left to right without changing answer meanings', () => {
  const expected = [
    ['landmark', 'no', 'yes'],
    ['cube-folding', 'no', 'yes'],
    ['dots-in-space', 'different', 'same'],
    ['semantic-decision', 'left', 'right'],
  ];
  const interactive = TASKS.filter(task => task.choices.length);
  assert.deepEqual(interactive.map(task => [task.id, ...task.choices.map(c => c.value)]), expected);
  for (const task of interactive) {
    assert.deepEqual(task.choices.map(c => [c.key, c.keyLabel]), [['KeyD', 'D'], ['KeyF', 'F']]);
  }
});

test('6 five-minute blocks and 6 rests, with response-paced Cube Folding and a final observation', () => {
  const session = new SessionEngine({ participantId: 'VERIFY-ALL', sessionId: 'verify-all', tasks: TASKS, mode: 'sequence', restMs: REST_MS, protocolVersion: PROTOCOL_VERSION });
  assert.equal(session.durationMs, 2_880_000);
  assert.equal(session.plannedTrialCount, null);
  session.start(0, epoch);
  for (const segment of session.phases) {
    const view = session.view(segment.startMs);
    if (segment.phase.kind === 'rest') {
      assert.equal(view.isFinalRest, segment.taskIndex === 5);
      assert.equal(view.restRemainingMs, 180_000);
      assert.equal(view.canAnswer, false);
    }
    if (view.canAnswer) {
      const answer = view.trial!.correctAnswer!;
      const choice = view.task!.choices.find(item => item.value === answer)!;
      if (view.task!.selfPaced) {
        const now = segment.startMs + 9_500;
        if (now < segment.endMs) {
          assert.equal(session.answer(answer, choice.key, now, epoch + now), true);
          continue;
        }
        assert.equal(session.answer(answer, choice.key, now, epoch + now), false);
      } else {
        const now = segment.startMs + Math.min(100, segment.phase.durationMs / 2);
        assert.equal(session.answer(answer, choice.key, now, epoch + now), true);
      }
    }
    session.tick(segment.endMs, epoch + segment.endMs);
  }
  const snapshot = session.exportSnapshot();
  assert.equal(snapshot.status, 'completed');
  assert.equal(snapshot.trials.length, 311 + 30);
  assert.equal(snapshot.events.filter(row => row.Event === 'rest_start').length, 6);
  assert.equal(snapshot.events.filter(row => row.Event === 'rest_end').length, 6);
  const starts = snapshot.events.filter(row => row.Event === 'task_start');
  assert.deepEqual(starts.map(row => row.Task_ID), TASKS.map(task => task.id));
  assert.deepEqual(starts.map(row => row.ActiveElapsed_ms), TASKS.map((_, i) => i * 480_000));
  assert.deepEqual(snapshot.events.filter(row => row.Event === 'task_end').map(row => row.ActiveElapsed_ms), TASKS.map((_, i) => i * 480_000 + 300_000));
  assert.equal(snapshot.trials.filter(row => row.Correct === true).length, 241 + 29);
  assert.equal(snapshot.trials.filter(row => row.Correct === null).length, 70 + 1);
  assert.equal(snapshot.trials.filter(row => row.Interrupted).length, 1);
  const cutoff = snapshot.trials.find(row => row.Status === 'task_timeout')!;
  assert.equal(cutoff.Task_ID, 'cube-folding');
  assert.equal(cutoff.Interruption_Reasons, 'task_time_limit');
  assert.equal(cutoff.Response, '');
  assert.equal(cutoff.Response_RecvJST, '');
  assert.equal(cutoff.Correct, null);
  assert.equal(cutoff.Reaction_Time_ms, null);
  assert.deepEqual(snapshot.events.slice(-2).map(row => row.Event), ['rest_end', 'session_end']);
  assert.equal(snapshot.events.at(-1)!.ActiveElapsed_ms, 2_880_000);
  assert.ok(snapshot.events.every(row => /^\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}:\d{2}\.\d{3}$/.test(row.RecvJST)));
  assert.ok(exportTrialsCsv(snapshot).startsWith('\uFEFFParticipant_ID,'));
  assert.ok(exportEventsCsv(snapshot).includes('RecvJST,RecvEpoch_ms'));
  assert.equal(JSON.parse(JSON.stringify(snapshot)).trials.length, snapshot.trials.length);
});

test('practice stays open for ten responses, even after five minutes', () => {
  const session = startCube(true);
  assert.equal(session.plannedTrialCount, 10);
  assert.equal(session.exportSnapshot().plan.phases.at(-1)?.endMs, null);
  let now = 0;
  for (let index = 0; index < 10; index++) {
    assert.equal(session.view(now).phase?.kind, 'fixation');
    assert.equal(session.answer('yes', 'KeyF', now, epoch + now), false);
    now += 500;
    session.tick(now, epoch + now);
    now += 31_000;
    session.tick(now, epoch + now);
    assert.equal(session.view(now).trialIndex, index);
    assert.equal(session.view(now).phase?.kind, 'stimulus');
    assert.equal(session.answer('no', 'KeyD', now, epoch + now), true);
    assert.equal(session.answer('yes', 'KeyF', now, epoch + now), false);
  }
  assert.equal(session.state, 'completed');
  assert.equal(session.durationMs, 315_000);
  const snapshot = session.exportSnapshot();
  assert.equal(snapshot.trials.length, 10);
  assert.ok(snapshot.trials.every(row => row.Reaction_Time_ms === 31_000 && row.Status === 'answered' && row.Planned_Trial_Duration_ms === null));
  assert.ok(snapshot.events.filter(e => e.Event === 'phase_end' && e.Phase === 'stimulus').every(e => e.Actual_Phase_Duration_ms === 31_000 && e.Phase_Duration_Deviation_ms === null && e.Planned_Phase_Duration_ms === null));
  assert.ok(snapshot.plan.phases.every(phase => Number.isFinite(phase.endMs) && phase.phase.kind !== 'rest'));
});

test('thinking time is open, pause is excluded from RT and no unseen trial is logged on abort', () => {
  const session = startCube();
  session.tick(500, epoch + 500);
  session.pause('manual', 3_000, epoch + 3_000);
  assert.equal(session.answer('yes', 'KeyF', 10_000, epoch + 10_000), false);
  session.resume(13_000, epoch + 13_000);
  session.tick(65_000, epoch + 65_000);
  assert.equal(session.view(65_000).trialIndex, 0);
  assert.equal(session.answer('yes', 'pointer', 65_000, epoch + 65_000), true);
  assert.equal(session.view(65_000).phase?.kind, 'fixation');
  assert.equal(session.answer('yes', 'KeyF', 65_500, epoch + 65_500), false);
  session.tick(65_500, epoch + 65_500);
  session.abort(66_000, epoch + 66_000);
  const { trials } = session.exportSnapshot();
  assert.equal(trials.length, 2);
  assert.equal(trials[0].Reaction_Time_ms, 54_500);
  assert.equal(trials[0].Response_Key, 'pointer');
  assert.equal(trials[0].Interruption_Reasons, 'manual');
  assert.equal(trials[1].Status, 'aborted');
});

test('no phantom problem during a final 500 ms or shorter fixation', () => {
  for (const now of [299_500, 299_750, 299_999.5]) {
    const session = startCube();
    session.tick(500, epoch + 500);
    assert.equal(session.answer('no', 'KeyD', now, epoch + now), true);
    assert.equal(session.view(now).trial, null);
    assert.equal(session.view(now).phase?.kind, 'fixation');
    session.tick(300_000, epoch + 300_000);
    assert.equal(session.state, 'completed');
    const snapshot = session.exportSnapshot();
    assert.equal(snapshot.trials.length, 1);
    assert.equal(snapshot.trials[0].Status, 'answered');
    assert.equal(snapshot.events.filter(e => e.Event === 'task_end').length, 1);
  }
});

test('a very fast participant can keep answering past 40 trials until the block ends', () => {
  const session = startCube();
  for (let i = 0; i < 500; i++) {
    const now = i * 600 + 500;
    session.tick(now, epoch + now);
    assert.equal(session.view(now).trialIndex, i);
    assert.equal(session.answer('yes', 'KeyF', now + 99, epoch + now + 99), true);
  }
  session.tick(300_000, epoch + 300_000);
  assert.equal(session.state, 'completed');
  assert.equal(session.exportSnapshot().trials.length, 500);
});

test('late entry to a paced task flags a missed fixation but allows a displayed problem to be answered', () => {
  const session = new SessionEngine({ participantId: 'P01', tasks: [TASKS[0], cube], mode: 'sequence', restMs: 0 });
  session.start(0, epoch);
  session.tick(301_000, epoch + 301_000);
  assert.equal(session.answer('yes', 'KeyF', 302_000, epoch + 302_000), true);
  const row = session.exportSnapshot().trials.find(row => row.Task_ID === 'cube-folding')!;
  assert.equal(row.Status, 'interrupted');
  assert.equal(row.Skipped_Phases, 1);
  assert.equal(row.Reaction_Time_ms, 1_000);
});

test('individual and guided practice have separate stimuli from the main tasks and retain their response rules', () => {
  const individual = TASKS.map(task => createPracticeTask(task));
  const guided = TASKS.map(task => createPracticeTask(task, true));
  assert.deepEqual(individual.map(task => task.trials.length), [5, 10, 3, 1, 3, 5]);
  assert.deepEqual(guided.map(task => task.trials.length), [5, 5, 3, 1, 3, 5]);
  const main = TASKS.flatMap(task => task.trials);
  const words = ({ stimulus }: (typeof main)[number]) => {
    if (stimulus.kind === 'letter-fluency') return [stimulus.letter];
    if (stimulus.kind === 'verb-generation') return [stimulus.noun];
    if (stimulus.kind === 'semantic-decision') return [stimulus.cue, stimulus.left, stimulus.right];
    return [];
  };
  const mainWords = new Set(main.flatMap(words));
  const ids = new Set(main.map(trial => trial.id));
  const stimulusIds = new Set(main.map(trial => trial.stimulusId));
  const stimuli = new Set(main.map(trial => JSON.stringify(trial.stimulus)));
  for (const set of [individual, guided]) {
    assert.deepEqual(set.map(task => task.durationMs), [9_000, 0, 60_000, 15_000, 18_000, 25_000]);
    for (const task of set) {
      const original = TASK_MAP[task.id];
      assert.equal(original.durationMs, 300_000);
      assert.equal(task.endPaddingMs ?? 0, 0);
      assert.deepEqual(task.choices, original.choices);
      assert.deepEqual(new Set(task.trials.map(trial => trial.correctAnswer)),
        new Set(task.choices.length ? task.choices.map(choice => choice.value) : [null]));
      for (const trial of task.trials) {
        assert.equal(ids.has(trial.id), false, trial.id);
        assert.equal(stimulusIds.has(trial.stimulusId), false, trial.stimulusId);
        assert.equal(stimuli.has(JSON.stringify(trial.stimulus)), false, trial.stimulusId);
        for (const word of words(trial)) assert.equal(mainWords.has(word), false, word);
        assert.equal(trial.stimulus.kind, task.id);
        assert.deepEqual(trial.phases, original.trials[0].phases);
        if (trial.stimulus.kind === 'landmark') {
          assert.equal(trial.correctAnswer, trial.stimulus.offsetRatio === 0 ? 'yes' : 'no');
          assert.equal(trial.metadata?.offsetPixels, trial.stimulus.offsetRatio * trial.stimulus.linePx);
        } else if (trial.stimulus.kind === 'dots-in-space') {
          const { memoryRedIndices, probeRedIndices } = trial.stimulus;
          assert.equal(new Set(memoryRedIndices).size, 9);
          assert.equal(new Set(probeRedIndices).size, 9);
          const moved = memoryRedIndices.filter(i => !probeRedIndices.includes(i));
          assert.equal(moved.length, trial.correctAnswer === 'same' ? 0 : 1);
        }
      }
    }
  }
});

test('each guided practice ends independently without rest or automatic main trials and logs only accepted answers', () => {
  for (const original of TASKS) {
    const task = createPracticeTask(original, true);
    const session = new SessionEngine({ participantId: 'VERIFY-GUIDED', tasks: [task], mode: 'practice', restMs: 0 });
    session.start(0, epoch);
    for (const segment of session.phases) {
      const view = session.view(segment.startMs);
      assert.equal(view.canAnswer, segment.phase.acceptsResponse);
      if (view.canAnswer) {
        const choice = task.choices.find(item => item.value === view.trial!.correctAnswer)!;
        const now = segment.startMs + 100;
        assert.equal(session.answer(choice.value, choice.key, now, epoch + now), true);
        if (task.selfPaced) continue;
      } else {
        assert.equal(session.answer('no', 'KeyD', segment.startMs, epoch + segment.startMs), false);
      }
      session.tick(segment.endMs, epoch + segment.endMs);
    }
    const snapshot = session.exportSnapshot();
    assert.equal(snapshot.status, 'completed');
    assert.equal(snapshot.mode, 'practice');
    assert.deepEqual(snapshot.config.taskIds, [task.id]);
    assert.equal(snapshot.events.at(-1)?.ActiveElapsed_ms, task.selfPaced ? 5 * (500 + 100) : task.durationMs);
    assert.ok(snapshot.plan.phases.every(p => p.phase.kind !== 'rest' && p.phase.kind !== 'padding'));
    assert.deepEqual(snapshot.trials.map(row => row.Trial_ID), task.trials.map(trial => trial.id));
    assert.ok(snapshot.events.every(row => row.Mode === 'practice'));
    for (const [index, row] of snapshot.trials.entries()) {
      const trial = task.trials[index];
      const choice = task.choices.find(item => item.value === trial.correctAnswer);
      assert.equal(row.Mode, 'practice');
      assert.equal(row.Status, choice ? 'answered' : 'completed');
      assert.equal(row.Response, choice?.value ?? '');
      assert.equal(row.Response_Key, choice?.key ?? '');
      assert.equal(row.Correct, choice ? true : null);
      assert.equal(row.Reaction_Time_ms, choice ? 100 : null);
    }
  }
});
