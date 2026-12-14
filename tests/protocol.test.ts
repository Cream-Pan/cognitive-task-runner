import test from 'node:test';
import assert from 'node:assert/strict';
import { TASKS, PROTOCOL_VERSION, REST_MS, createPracticeTask } from '../src/config/protocol';
import { SessionEngine } from '../src/utils/session';
import { exportEventsCsv, exportTrialsCsv } from '../src/utils/export';

test('the complete fixed protocol produces 351 trials over 45 minutes, with five rests', () => {
  const epoch = new Date(2026, 11, 14, 18, 5, 3, 7).getTime();
  const session = new SessionEngine({ participantId: 'VERIFY-ALL', sessionId: 'verify-all', tasks: TASKS, mode: 'sequence', restMs: REST_MS, protocolVersion: PROTOCOL_VERSION });
  assert.equal(session.durationMs, 2_700_000);
  assert.equal(session.plannedTrialCount, 351);
  session.start(0, epoch);
  for (const segment of session.phases) {
    const view = session.view(segment.startMs);
    if (segment.phase.acceptsResponse && view.canAnswer) {
      const answer = view.trial!.correctAnswer!;
      const choice = view.task!.choices.find(item => item.value === answer)!;
      const now = segment.startMs + Math.min(100, segment.phase.durationMs / 2);
      assert.equal(session.answer(answer, choice.key, now, epoch + now), true);
    }
    session.tick(segment.endMs, epoch + segment.endMs);
  }
  const snapshot = session.exportSnapshot();
  assert.equal(snapshot.status, 'completed');
  assert.equal(snapshot.trials.length, 351);
  assert.equal(snapshot.events.filter(row => row.Event === 'rest_start').length, 5);
  assert.equal(snapshot.events.filter(row => row.Event === 'rest_end').length, 5);
  assert.deepEqual(snapshot.events.filter(row => row.Event === 'task_start').map(row => row.Task_ID), TASKS.map(task => task.id));
  assert.equal(snapshot.trials.filter(row => row.Correct === true).length, 281);
  assert.equal(snapshot.trials.filter(row => row.Correct === null).length, 70);
  assert.equal(snapshot.trials.some(row => row.Interrupted), false);
  assert.equal(snapshot.events.at(-1)!.ActiveElapsed_ms, 2_700_000);
  assert.ok(snapshot.events.every(row => /^\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}:\d{2}\.\d{3}$/.test(row.RecvJST)));
  assert.ok(exportTrialsCsv(snapshot).startsWith('\uFEFFParticipant_ID,'));
  assert.ok(exportEventsCsv(snapshot).includes('RecvJST,RecvEpoch_ms'));
  assert.equal(JSON.parse(JSON.stringify(snapshot)).trials.length, 351);
});

test('optional cube practice is a separate 75-second plan with ten trials and no rest', () => {
  const practice = createPracticeTask(TASKS.find(task => task.id === 'cube-folding')!);
  const session = new SessionEngine({ participantId: 'VERIFY-PRACTICE', tasks: [practice], mode: 'practice', restMs: 0 });
  assert.equal(session.durationMs, 75_000);
  assert.equal(session.plannedTrialCount, 10);
  assert.equal(session.phases.some(segment => segment.phase.kind === 'rest'), false);
  assert.equal(session.exportSnapshot().mode, 'practice');
});
