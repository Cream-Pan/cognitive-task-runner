import assert from 'node:assert/strict';
import test from 'node:test';
import {
  languageTasks,
  letterFluencyTask,
  semanticDecisionTask,
  verbGenerationTask,
} from '../src/stimuli/language';

test('言語3課題の実提示時間は，それぞれ固定の300 sになる', () => {
  const expectedCounts = {
    'letter-fluency': 20,
    'verb-generation': 50,
    'semantic-decision': 60,
  };
  for (const task of languageTasks) {
    assert.equal(task.trials.length, expectedCounts[task.id as keyof typeof expectedCounts]);
    const total = task.trials.reduce((sum, trial) => (
      sum + trial.phases.reduce((phaseSum, phase) => phaseSum + phase.durationMs, 0)
    ), 0);
    assert.equal(total, 300_000, task.id);
    assert.equal(total, task.durationMs, task.id);
  }
});

test('無発声の想起課題には回答受付や正誤判定を割り当てない', () => {
  for (const [task, duration] of [
    [letterFluencyTask, 15_000],
    [verbGenerationTask, 6_000],
  ] as const) {
    assert.deepEqual(task.choices, []);
    for (const trial of task.trials) {
      assert.equal(trial.correctAnswer, null);
      assert.equal(trial.phases.length, 1);
      assert.equal(trial.phases[0].durationMs, duration);
      assert.equal(trial.phases[0].showStimulus, true);
      assert.equal(trial.phases[0].acceptsResponse, false);
      assert.equal(trial.metadata?.responseMode, 'covert');
    }
  }
});

test('意味判断は各問4.8 sだけ回答を受け付け，続く0.2 sを空白とする', () => {
  assert.deepEqual(semanticDecisionTask.choices.map(({ value, key }) => ({ value, key })), [
    { value: 'left', key: 'KeyD' },
    { value: 'right', key: 'KeyF' },
  ]);
  for (const trial of semanticDecisionTask.trials) {
    assert.equal(trial.phases.length, 2);
    assert.deepEqual(trial.phases[0], {
      kind: 'stimulus', durationMs: 4_800, showStimulus: true, acceptsResponse: true, startsResponseClock: true,
    });
    assert.deepEqual(trial.phases[1], {
      kind: 'blank', durationMs: 200, showStimulus: false, acceptsResponse: false,
    });
  }
});

test('意味判断の正答は左30問・右30問で，両選択肢と基準語が異なる', () => {
  const counts = { left: 0, right: 0 };
  const cues = new Set<string>();
  for (const trial of semanticDecisionTask.trials) {
    assert.ok(trial.correctAnswer === 'left' || trial.correctAnswer === 'right');
    counts[trial.correctAnswer] += 1;
    assert.equal(trial.stimulus.kind, 'semantic-decision');
    if (trial.stimulus.kind !== 'semantic-decision') continue;
    const { cue, left, right, reason } = trial.stimulus;
    assert.equal(new Set([cue, left, right]).size, 3);
    assert.ok(cue.length > 0 && left.length > 0 && right.length > 0);
    assert.ok(reason.includes(cue), `${trial.id}：根拠に基準語がない`);
    assert.ok(reason.includes(trial.correctAnswer === 'left' ? left : right), `${trial.id}：根拠に正答語がない`);
    assert.equal(trial.metadata?.reason, reason);
    cues.add(cue);
  }
  assert.deepEqual(counts, { left: 30, right: 30 });
  assert.equal(cues.size, 60);
});

test('各試行と刺激のIDは言語3課題を通して一意で，固定順序を保持する', () => {
  const trials = languageTasks.flatMap((task) => task.trials);
  assert.equal(new Set(trials.map((trial) => trial.id)).size, trials.length);
  assert.equal(new Set(trials.map((trial) => trial.stimulusId)).size, trials.length);
  for (const task of languageTasks) {
    task.trials.forEach((trial, index) => assert.equal(trial.metadata?.sequenceNumber, index + 1));
  }
  assert.deepEqual(letterFluencyTask.trials.map((trial) => (
    trial.stimulus.kind === 'letter-fluency' ? trial.stimulus.letter : null
  )), ['し', 'か', 'こ', 'さ', 'あ', 'た', 'き', 'せ', 'は', 'す', 'く', 'い', 'け', 'て', 'お', 'ま', 'ひ', 'そ', 'な', 'と']);
});
