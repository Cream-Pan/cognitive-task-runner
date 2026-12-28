import test from 'node:test';
import assert from 'node:assert/strict';
import type { TaskDefinition, TaskId } from '../src/types';
import { SessionEngine, TIMING_TOLERANCE_MS } from '../src/utils/session';
import { csvCell, exportEventsCsv, exportTrialsCsv } from '../src/utils/export';
import { formatRecvJST } from '../src/utils/time';

const epoch = new Date(2026, 11, 14, 18, 5, 3, 7).getTime();

function choiceTask(id: TaskId = 'landmark'): TaskDefinition {
  return {
    id,
    name: id,
    japaneseName: '検証課題',
    domain: 'spatial',
    description: '',
    instructions: [],
    notes: [],
    durationMs: 1000,
    choices: [
      { value: 'no', label: 'いいえ', key: 'KeyD', keyLabel: 'D' },
      { value: 'yes', label: 'はい', key: 'KeyF', keyLabel: 'F' },
    ],
    trials: [1, 2].map((index) => ({
      id: `${id}-${index}`,
      stimulusId: `${id}-stimulus-${index}`,
      correctAnswer: 'yes',
      position: 'center',
      stimulus: { kind: 'landmark', offsetRatio: 0, linePx: 600, verticalPx: 40, strokePx: 2 },
      phases: [
        { kind: 'fixation', durationMs: 100, showStimulus: false, acceptsResponse: false },
        {
          kind: 'stimulus',
          durationMs: 200,
          showStimulus: true,
          acceptsResponse: true,
          startsResponseClock: true,
        },
        { kind: 'blank', durationMs: 200, showStimulus: false, acceptsResponse: false },
      ],
    })),
  };
}

function engine(tasks = [choiceTask()], restMs = 0): SessionEngine {
  return new SessionEngine({
    participantId: 'P01',
    tasks,
    mode: tasks.length > 1 ? 'sequence' : 'single',
    restMs,
    sessionId: 'test-session',
    protocolVersion: 'test-v1',
  });
}

test('RecvJST uses local calendar fields with fixed-width milliseconds', () => {
  assert.equal(formatRecvJST(new Date(2026, 0, 2, 3, 4, 5, 7)), '2026/01/02 03:04:05.007');
  assert.equal(formatRecvJST(new Date(2026, 11, 31, 23, 59, 59, 987)), '2026/12/31 23:59:59.987');
  assert.throws(() => formatRecvJST(new Date('invalid')), RangeError);
});

test('sequences include a rest after each task including the last', () => {
  const session = engine([choiceTask('landmark'), choiceTask('cube-folding')], 180);
  assert.equal(session.durationMs, 2360);
  assert.equal(session.plannedTrialCount, 4);
  assert.equal(session.phases.filter((phase) => phase.phase.kind === 'rest').length, 2);
  session.start(0, epoch);
  for (const time of [100, 300, 500, 600, 800, 1000]) session.tick(time, epoch + time);
  assert.equal(session.view(1000).phase?.kind, 'rest');
  assert.equal(session.view(1000).taskIndex, 0);
  assert.equal(session.view(1000).restRemainingMs, 180);
  session.tick(1180, epoch + 1180);
  assert.equal(session.view(1180).taskIndex, 1);
  assert.equal(session.view(1180).taskElapsedMs, 0);
  for (const time of [1280, 1480, 1680, 1780, 1980, 2180]) session.tick(time, epoch + time);
  assert.equal(session.view(2180).isFinalRest, true);
  assert.equal(session.view(2180).restRemainingMs, 180);
  session.tick(2360, epoch + 2360);
  assert.equal(session.state, 'completed');
  assert.equal(session.view(4000).sessionRemainingMs, 0);
  const snapshot = session.exportSnapshot();
  assert.equal(snapshot.trials.length, 4);
  assert.equal(
    snapshot.trials.every((row) => row.Status === 'no_response'),
    true,
  );
  assert.equal(snapshot.events.filter((row) => row.Event === 'task_start').length, 2);
  assert.equal(snapshot.events.filter((row) => row.Event === 'task_end').length, 2);
  assert.equal(snapshot.events.at(-1)?.Event, 'session_end');
});

test('responses are accepted only during the displayed response window and only once', () => {
  const session = engine();
  session.start(0, epoch);
  assert.equal(session.answer('yes', 'KeyF', 50, epoch + 50), false);
  assert.equal(session.view(50).canAnswer, false);
  session.tick(100, epoch + 100);
  assert.equal(session.view(100).canAnswer, true);
  assert.equal(session.answer('yes', 'KeyF', 150, epoch + 150), true);
  assert.equal(session.answer('no', 'KeyD', 160, epoch + 160), false);
  assert.equal(session.view(160).canAnswer, false);
  assert.equal(session.view(160).phase?.kind, 'stimulus');
  assert.equal(session.answer('no', 'KeyD', 300, epoch + 300), false);
  session.tick(300, epoch + 300);
  assert.equal(session.view(300).phase?.kind, 'blank');
  const row = session.exportSnapshot().trials[0];
  assert.equal(row.Response, 'yes');
  assert.equal(row.Correct, true);
  assert.equal(row.Reaction_Time_ms, 50);
  assert.equal(row.RecvJST, '2026/12/14 18:05:03.007');
  assert.equal(row.Response_RecvJST, '2026/12/14 18:05:03.157');
  assert.equal(session.exportSnapshot().events.filter((event) => event.Event === 'response').length, 1);
});

test('a key at a trial boundary cannot become an answer to the next trial', () => {
  const task = choiceTask();
  task.trials = task.trials.map((trial) => ({
    ...trial,
    phases: [
      {
        kind: 'stimulus',
        durationMs: 500,
        showStimulus: true,
        acceptsResponse: true,
        startsResponseClock: true,
      },
    ],
  }));
  const session = engine([task]);
  session.start(0, epoch);
  assert.equal(session.answer('yes', 'KeyF', 500, epoch + 500), false);
  assert.equal(session.view(500).trialIndex, 0);
  session.tick(500, epoch + 500);
  assert.equal(session.view(500).trialIndex, 1);
  assert.equal(session.exportSnapshot().trials[1].Response, '');
  assert.equal(session.answer('yes', 'KeyF', 550, epoch + 550), true);
  assert.equal(session.exportSnapshot().trials[1].Reaction_Time_ms, 50);
});

test('a key cannot open and answer an unrendered response phase in the same callback', () => {
  const session = engine();
  session.start(0, epoch);
  assert.equal(session.answer('yes', 'KeyF', 100, epoch + 100), false);
  assert.equal(session.view(100).phase?.kind, 'fixation');
  assert.equal(
    session.exportSnapshot().events.some((event) => event.Event === 'stimulus_onset'),
    false,
  );
  session.tick(100, epoch + 100);
  assert.equal(session.view(100).phase?.kind, 'stimulus');
  assert.equal(session.exportSnapshot().trials[0].Response, '');
});

test('pause freezes the active schedule and RT, while marking the interrupted trial', () => {
  const session = engine();
  session.start(1000, epoch);
  session.tick(1100, epoch + 100);
  session.pause('visibility_hidden', 1150, epoch + 150);
  assert.equal(session.state, 'paused');
  assert.equal(session.view(5000).sessionElapsedMs, 150);
  assert.equal(session.view(5000).phaseRemainingMs, 150);
  assert.equal(session.answer('yes', 'KeyF', 2100, epoch + 1100), false);
  session.resume(2150, epoch + 1150);
  assert.equal(session.answer('yes', 'KeyF', 2200, epoch + 1200), true);
  session.tick(2300, epoch + 1300);
  session.tick(2500, epoch + 1500);
  const snapshot = session.exportSnapshot();
  const row = snapshot.trials[0];
  assert.equal(row.Reaction_Time_ms, 100);
  assert.equal(row.Response_Elapsed_ms, 1200);
  assert.equal(row.Response_ActiveElapsed_ms, 200);
  assert.equal(row.Interrupted, true);
  assert.equal(row.Status, 'interrupted');
  assert.equal(row.Interruption_Reasons, 'visibility_hidden');
  assert.equal(snapshot.events.find((event) => event.Event === 'resume')?.Pause_Duration_ms, 1000);
});

test('missed stimulus phases have skip events and no fabricated onset or reaction time', () => {
  const session = engine();
  session.start(0, epoch);
  session.tick(500, epoch + 500);
  let snapshot = session.exportSnapshot();
  assert.equal(snapshot.events.filter((event) => event.Event === 'phase_skipped').length, 2);
  assert.equal(snapshot.events.filter((event) => event.Event === 'stimulus_onset').length, 0);
  assert.equal(snapshot.trials[0].Status, 'interrupted');
  assert.equal(snapshot.trials[0].Stimulus_RecvJST, '');
  assert.equal(snapshot.trials[0].Reaction_Time_ms, null);
  session.tick(600, epoch + 600);
  assert.equal(session.answer('yes', 'KeyF', 650, epoch + 650), true);
  snapshot = session.exportSnapshot();
  assert.equal(snapshot.events.filter((event) => event.Event === 'stimulus_onset').length, 1);
  assert.equal(snapshot.trials[1].Reaction_Time_ms, 50);
});

test('entirely missed trials are distinguished from observed trials without a response', () => {
  const session = engine();
  session.start(0, epoch);
  session.tick(1000, epoch + 1000);
  const snapshot = session.exportSnapshot();
  assert.equal(snapshot.status, 'completed');
  assert.equal(snapshot.trials[1].Status, 'skipped');
  assert.equal(snapshot.trials[1].Visible_Phases, 0);
  assert.equal(snapshot.trials[1].Skipped_Phases, 3);
  assert.equal(snapshot.trials[1].Stimulus_RecvJST, '');
  assert.equal(
    snapshot.events.some((event) => event.Event === 'stimulus_onset'),
    false,
  );
});

test('a skipped response-clock onset cannot be answered in a later response-only phase', () => {
  const task = choiceTask();
  task.trials = task.trials.map((trial) => ({
    ...trial,
    phases: [
      { kind: 'fixation', durationMs: 100, showStimulus: false, acceptsResponse: false },
      {
        kind: 'stimulus',
        durationMs: 100,
        showStimulus: true,
        acceptsResponse: true,
        startsResponseClock: true,
      },
      { kind: 'response', durationMs: 300, showStimulus: false, acceptsResponse: true },
    ],
  }));
  const session = engine([task]);
  session.start(0, epoch);
  session.tick(250, epoch + 250);
  assert.equal(session.view(250).phase?.kind, 'response');
  assert.equal(session.answer('yes', 'KeyF', 300, epoch + 300), false);
  assert.equal(session.exportSnapshot().trials[0].Reaction_Time_ms, null);
});

test('a dots probe cannot be answered when that trial memory display was skipped', () => {
  const task = choiceTask('dots-in-space');
  task.durationMs = 40_000;
  task.trials = task.trials.map((trial) => ({
    ...trial,
    phases: [
      { kind: 'stimulus', durationMs: 5000, showStimulus: true, acceptsResponse: false },
      { kind: 'retention', durationMs: 10_000, showStimulus: false, acceptsResponse: false },
      {
        kind: 'probe',
        durationMs: 5000,
        showStimulus: true,
        acceptsResponse: true,
        startsResponseClock: true,
      },
    ],
  }));
  const session = engine([task]);
  session.start(0, epoch);
  session.tick(5000, epoch + 5000);
  session.tick(15_000, epoch + 15_000);
  session.tick(35_001, epoch + 35_001);
  assert.equal(session.view(35_001).phase?.kind, 'probe');
  assert.equal(session.view(35_001).trialIndex, 1);
  assert.equal(session.view(35_001).canAnswer, false);
  assert.equal(session.answer('yes', 'KeyF', 35_100, epoch + 35_100), false);
  assert.equal(session.exportSnapshot().trials[1].Response_Clock_ActiveElapsed_ms, 35_001);
  assert.equal(session.exportSnapshot().trials[1].Skipped_Phases, 2);
  assert.equal(session.exportSnapshot().trials[1].Reaction_Time_ms, null);
});

test('severely shortened stimulus phases carry timing flags and the engineering tolerance', () => {
  const task = choiceTask();
  task.durationMs = 1500;
  task.trials = [
    {
      ...task.trials[0],
      phases: [
        { kind: 'fixation', durationMs: 500, showStimulus: false, acceptsResponse: false },
        {
          kind: 'stimulus',
          durationMs: 200,
          showStimulus: true,
          acceptsResponse: true,
          startsResponseClock: true,
        },
        { kind: 'response', durationMs: 800, showStimulus: false, acceptsResponse: true },
      ],
    },
  ];
  const session = engine([task]);
  session.start(0, epoch);
  session.tick(699, epoch + 699);
  session.tick(716, epoch + 716);
  const snapshot = session.exportSnapshot();
  const row = snapshot.trials[0];
  assert.equal(row.Interrupted, true);
  assert.match(row.Interruption_Reasons, /timing_delay/);
  assert.equal(row.Timing_Tolerance_ms, 50);
  assert.equal(snapshot.config.environment.timingToleranceMs, TIMING_TOLERANCE_MS);
  const end = snapshot.events.find((event) => event.Event === 'phase_end' && event.Phase === 'stimulus');
  assert.equal(end?.Actual_Phase_Duration_ms, 17);
  assert.equal(end?.Phase_Duration_Deviation_ms, -183);
  assert.equal(session.view(716).canAnswer, true);
});

test('timing deviations exactly at the detection tolerance do not trigger the flag', () => {
  const session = engine();
  session.start(0, epoch);
  session.tick(150, epoch + 150);
  session.tick(300, epoch + 300);
  session.tick(500, epoch + 500);
  const row = session.exportSnapshot().trials[0];
  assert.equal(row.Timing_Max_Deviation_ms, 50);
  assert.equal(row.Interrupted, false);
  assert.equal(row.Status, 'no_response');
});

test('covert tasks finish without inventing correctness or a response', () => {
  const task = choiceTask('letter-fluency');
  task.choices = [];
  task.trials = task.trials.map((trial) => ({
    ...trial,
    correctAnswer: null,
    stimulus: { kind: 'letter-fluency', letter: 'し' },
    phases: [{ kind: 'stimulus', durationMs: 500, showStimulus: true, acceptsResponse: false }],
  }));
  const session = engine([task]);
  session.start(0, epoch);
  session.tick(500, epoch + 500);
  session.tick(1000, epoch + 1000);
  for (const row of session.exportSnapshot().trials) {
    assert.equal(row.Status, 'completed');
    assert.equal(row.Response, '');
    assert.equal(row.Correct, null);
    assert.equal(row.Reaction_Time_ms, null);
  }
});

test('aborting a paused trial preserves elapsed time and its raw record', () => {
  const session = engine();
  session.start(0, epoch);
  session.tick(100, epoch + 100);
  session.pause('manual', 150, epoch + 150);
  session.abort(1150, epoch + 1150);
  const snapshot = session.exportSnapshot();
  assert.equal(snapshot.status, 'aborted');
  assert.equal(snapshot.trials.length, 1);
  assert.equal(snapshot.trials[0].Status, 'aborted');
  assert.equal(snapshot.trials[0].Trial_End_ActiveElapsed_ms, 150);
  assert.equal(session.view(9999).sessionElapsedMs, 150);
  assert.equal(snapshot.events.at(-1)?.Event, 'session_abort');
});

test('pausing or aborting after a scheduled boundary does not fabricate a new onset', () => {
  const paused = engine();
  paused.start(0, epoch);
  paused.pause('window_blur', 150, epoch + 150);
  assert.equal(paused.view(150).phase?.kind, 'fixation');
  assert.equal(
    paused.exportSnapshot().events.some((event) => event.Event === 'stimulus_onset'),
    false,
  );
  paused.resume(250, epoch + 250);
  paused.tick(250, epoch + 250);
  assert.equal(paused.exportSnapshot().events.filter((event) => event.Event === 'stimulus_onset').length, 1);

  const aborted = engine();
  aborted.start(0, epoch);
  aborted.abort(150, epoch + 150);
  assert.equal(aborted.state, 'aborted');
  assert.equal(
    aborted.exportSnapshot().events.some((event) => event.Event === 'stimulus_onset'),
    false,
  );
});

test('wall-clock corrections change RecvJST but never change the active clock or RT', () => {
  const session = engine();
  session.start(0, epoch);
  session.tick(100, epoch + 100);
  assert.equal(session.answer('yes', 'KeyF', 150, epoch - 60_000), true);
  const row = session.exportSnapshot().trials[0];
  assert.equal(row.Reaction_Time_ms, 50);
  assert.equal(row.Response_RecvEpoch_ms, epoch - 60_000);
  assert.equal(session.view(150).sessionElapsedMs, 150);
});

test('snapshots contain the full immutable stimulus plan and environment', () => {
  const session = new SessionEngine({
    participantId: 'P01',
    tasks: [choiceTask()],
    mode: 'single',
    restMs: 0,
    environment: { viewportWidth: 1440, timeZone: 'Asia/Tokyo' },
  });
  session.start(0, epoch);
  const snapshot = session.exportSnapshot();
  assert.equal(snapshot.config.environment.viewportWidth, 1440);
  assert.equal(snapshot.plan.tasks[0].trials[0].stimulus.kind, 'landmark');
  snapshot.events[0].Event = 'changed';
  snapshot.plan.tasks[0].trials.length = 0;
  assert.equal(session.exportSnapshot().events[0].Event, 'session_start');
  assert.equal(session.exportSnapshot().plan.tasks[0].trials.length, 2);
});

test('CSV uses BOM and CRLF, quotes multiline values and neutralizes formula text', () => {
  assert.equal(csvCell('a,"b"\nc'), '"a,""b""\nc"');
  assert.equal(csvCell('=1+1'), "'=1+1");
  assert.equal(csvCell('  @SUM(A1)'), "'  @SUM(A1)");
  assert.equal(csvCell('-2'), "'-2");
  assert.equal(csvCell(-2), '-2');
  assert.equal(csvCell(-0.075), '-0.075');
  assert.equal(csvCell(null), '');
  const session = engine();
  session.start(0, epoch);
  const snapshot = session.exportSnapshot();
  for (const csv of [exportTrialsCsv(snapshot), exportEventsCsv(snapshot)]) {
    assert.equal(csv.charCodeAt(0), 0xfeff);
    assert.equal(csv.endsWith('\r\n'), true);
    assert.ok(csv.includes('RecvJST'));
    assert.ok(csv.includes('2026/12/14 18:05:03.007'));
  }
});

test('inconsistent task duration is rejected before a session can start', () => {
  const task = choiceTask();
  task.durationMs = 2000;
  assert.throws(() => engine([task]), /課題時間と一致しません/);
});

import {
  ORDERS,
  defaults,
  letters,
  decode,
  validateSettings,
  timing,
  schedule,
} from '../src/config/protocol';
import { phaseRows, summaryRows } from '../src/utils/export';

test('v5 counterbalance: positions, directed neighbours, pair order and domain runs', () => {
  const codes = Object.values(ORDERS);
  assert.equal(new Set(codes).size, 12);
  for (const code of codes) {
    assert.equal([...code].sort().join(''), letters);
    const domains = decode(code)
      .map((t) => t.domain[0])
      .join('');
    assert.doesNotMatch(domains, /sss|lll/);
    assert.equal([...domains].filter((x, i) => i && domains[i - 1] !== x).length, 3);
  }
  for (const a of letters) {
    for (let i = 0; i < 6; i++) assert.equal(codes.filter((c) => c[i] === a).length, 2);
    for (const b of letters)
      if (a !== b) {
        assert.equal(codes.filter((c) => c.includes(a + b)).length, 2);
        assert.equal(codes.filter((c) => c.indexOf(a) < c.indexOf(b)).length, 6);
      }
  }
});
test('v5 all schedules match recorded phases at every boundary', () => {
  for (const [order, code] of Object.entries(ORDERS)) {
    const settings = validateSettings({ ...defaults, order });
    const tasks = decode(code);
    const plan = schedule(settings, tasks);
    const session = new SessionEngine({
      participantId: 'P',
      mode: 'sequence',
      tasks,
      settings,
      orderId: order,
      ...timing(settings),
    });
    assert.equal(session.durationMs, 4500000);
    session.start(0, epoch);
    for (const segment of session.phases) session.tick(segment.endMs, epoch + segment.endMs);
    const data = session.exportSnapshot();
    assert.equal(data.status, 'completed');
    const phases = phaseRows(data);
    assert.equal(phases.length, 14);
    assert.equal(phases.at(-1)?.Phase_Type, 'Final_Rest');
    assert.deepEqual(
      phases.map((p) => [p.Start_Epoch_ms, p.End_Epoch_ms]),
      plan.map((p) => [epoch + p.start, epoch + p.end]),
    );
    assert.deepEqual(
      phases.filter((p) => p.Phase_Type === 'Task').map((p) => p.Task_ID),
      tasks.map((t) => t.id),
    );
    assert.equal(data.events.filter((e) => e.Event === 'final_rest_end').length, 1);
    assert.equal(data.events.filter((e) => e.Event === 'task_start').length, 6);
    assert.equal(
      data.events.some((e) => e.Event === 'stimulus_onset' && e.ActiveElapsed_ms < 900000),
      false,
    );
    const summary = summaryRows(data);
    assert.equal(summary.length, 18);
    assert.equal(summary.find((r) => r.Task_ID === 'cube-folding')?.Timeouts, 1);
    assert.equal(summary.find((r) => r.Task_ID === 'letter-fluency')?.Responses, null);
  }
});
test('linked or independent rest, instructions and paused abort', () => {
  const settings = {
    ...defaults,
    order: 'S01',
    rest: 23,
    final: 71,
    linked: false,
    useAdaptation: false,
    useInstruction: true,
  };
  const tasks = decode('CB');
  const session = new SessionEngine({
    participantId: 'P',
    mode: 'sequence',
    tasks,
    settings,
    ...timing(settings),
  });
  assert.equal(session.durationMs, 1304000);
  assert.equal(timing({ ...settings, linked: true }).finalRestMs, 23000);
  assert.ok(Object.values(timing(settings, true)).every((n) => n === 0));
  session.start(0, epoch);
  session.tick(600000, epoch + 600000);
  session.pause('manual', 601000, epoch + 601000);
  session.abort(603000, epoch + 603000);
  const rows = phaseRows(session.exportSnapshot());
  assert.equal(rows[1].Phase_Type, 'Instruction');
  assert.equal(rows[1].Active_Duration_s, 1);
  assert.equal(rows[1].Pause_Duration_s, 2);
  assert.equal(rows[1].Status, 'aborted');
});
test('invalid settings cannot be replayed', () => {
  for (const patch of [
    { order: '' },
    { order: 'S13' },
    { custom: 'ABCDA' },
    { version: 'v3' },
    { sessionNumber: 1.5 },
    { rest: -1 },
    { baseline: null },
    { mode: 'custom', custom: '' },
  ])
    assert.throws(() => validateSettings({ ...defaults, order: 'S02', ...patch }));
});

import { taskCode, createPracticeTask } from '../src/config/protocol';
import { exportPhasesCsv, exportSummaryCsv } from '../src/utils/export';

test('v5 codes identify the same six tasks regardless of presentation position', () => {
  const ids = [
    'landmark',
    'cube-folding',
    'dots-in-space',
    'letter-fluency',
    'verb-generation',
    'semantic-decision',
  ];
  assert.deepEqual(
    decode('ABCDEF').map((t) => t.id),
    ids,
  );
  assert.equal(ids.map(taskCode).join(''), 'ABCDEF');
  assert.deepEqual(
    decode('ABCDEF').map((t) => t.domain),
    ['spatial', 'spatial', 'spatial', 'language', 'language', 'language'],
  );
  const prior = [
    'CBDAEF',
    'ABDECF',
    'BFACDE',
    'FEADBC',
    'ADFCEB',
    'EAFBCD',
    'CABEFD',
    'BECFDA',
    'DCBFAE',
    'FCEDBA',
    'EDCAFB',
    'DFEBAC',
  ];
  const oldIds = [ids[0], ids[3], ids[1], ids[4], ids[2], ids[5]];
  prior.forEach((code, i) => {
    const key = 'S' + String(i + 1).padStart(2, '0');
    assert.deepEqual(
      decode(ORDERS[key]).map((t) => t.id),
      [...code].map((c) => oldIds['ABCDEF'.indexOf(c)]),
    );
  });
  assert.throws(() => validateSettings({ ...defaults, mode: 'custom', version: '2026-12-28.v4' }));
});

test('v5 records and all four CSVs use stable codes including rest and pre-task phases', () => {
  const settings = { ...defaults, order: 'S01', useInstruction: true };
  const session = new SessionEngine({
    participantId: 'P01',
    tasks: decode(ORDERS.S01),
    mode: 'sequence',
    settings,
    ...timing(settings),
  });
  session.start(0, epoch);
  for (const segment of session.phases) session.tick(segment.endMs, epoch + segment.endMs);
  const s = session.exportSnapshot();
  const phases = phaseRows(s);
  assert.deepEqual(
    phases.slice(0, 2).map((r) => r.Task_Code),
    ['', ''],
  );
  assert.equal(
    phases
      .slice(2)
      .map((r) => r.Task_Code)
      .join(''),
    'BBBDDDEEEAAACCCFFF',
  );
  assert.equal(
    summaryRows(s)
      .filter((r) => r.Period === 'All')
      .map((r) => r.Task_Code)
      .join(''),
    'BDEACF',
  );
  for (const row of [...s.trials, ...s.events]) assert.equal(row.Task_Code, taskCode(row.Task_ID));
  for (const csv of [exportTrialsCsv, exportEventsCsv, exportPhasesCsv, exportSummaryCsv]) {
    const header = csv(s).split('\r\n')[0].split(',');
    assert.equal(header.filter((k) => k === 'Task_Code').length, 1);
  }
});
test('v4 practice history is recoded by stable ID without altering saved rows', () => {
  const task = createPracticeTask(decode('D')[0]);
  const session = new SessionEngine({
    participantId: 'OLD',
    tasks: [task],
    mode: 'practice',
    protocolVersion: '2026-12-28.v4',
    restMs: 0,
  });
  session.start(0, epoch);
  session.tick(task.durationMs, epoch + task.durationMs);
  const s = session.exportSnapshot();
  for (const row of [...s.trials, ...s.events]) delete row.Task_Code;
  const before = JSON.stringify(s);
  for (const csv of [exportTrialsCsv, exportEventsCsv, exportPhasesCsv, exportSummaryCsv]) {
    assert.match(csv(s), /,letter-fluency,D,/);
  }
  assert.equal(JSON.stringify(s), before);
});
