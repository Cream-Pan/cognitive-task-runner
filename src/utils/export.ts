import { taskCode } from '../config/protocol';
import type { CsvValue, LogRow, SessionSnapshot } from './session';

const BASE_COLUMNS = [
  'Participant_ID',
  'Session_ID',
  'Protocol_Version',
  'Mode',
  'Task_Name',
  'Task_ID',
  'Task_Code',
  'Task_Category',
  'Event',
  'RecvJST',
  'RecvEpoch_ms',
  'Elapsed_ms',
  'ActiveElapsed_ms',
  'PlannedElapsed_ms',
  'TimingDelay_ms',
  'Trial_ID',
  'Stimulus_ID',
  'Stimulus',
  'Stimulus_Position',
  'Response',
  'Response_Key',
  'Correct_Answer',
  'Correct',
  'Reaction_Time_ms',
  'Status',
  'Interrupted',
  'Interruption_Reasons',
];

/** Formula-looking text is escaped; numeric values, including negative values, stay numeric. */
export function csvCell(value: CsvValue | undefined): string {
  if (value === null || value === undefined) return '';
  let text = String(value);
  if (typeof value === 'string' && /^[\s]*[=+\-@\t\r\n]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function rowsToCsv(rows: Record<string, CsvValue>[], base = BASE_COLUMNS): string {
  const columns = [...base];
  const present = new Set(columns);
  for (const row of rows)
    for (const key of Object.keys(row)) {
      if (!present.has(key)) {
        present.add(key);
        columns.push(key);
      }
    }
  return (
    '\uFEFF' +
    [
      columns.map(csvCell).join(','),
      ...rows.map((row) => columns.map((key) => csvCell(row[key])).join(',')),
    ].join('\r\n') +
    '\r\n'
  );
}

// Older records have stable task IDs but no code. Never infer codes from task positions.
function codedRows(s: SessionSnapshot, rows: LogRow[]) {
  const domains = new Map<string, string>(s.plan.tasks.map((t) => [t.id, t.domain]));
  return rows.map((row) => ({
    ...row,
    Task_Code: taskCode(row.Task_ID),
    Task_Category: domains.get(row.Task_ID) ?? '',
  }));
}
export function exportEventsCsv(snapshot: SessionSnapshot): string {
  return rowsToCsv(codedRows(snapshot, snapshot.events));
}
export function exportTrialsCsv(snapshot: SessionSnapshot): string {
  return rowsToCsv(codedRows(snapshot, snapshot.trials));
}

export function downloadText(text: string, filename: string, mime = 'text/plain;charset=utf-8'): void {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename.replace(/[\\/:*?"<>|]/g, '_');
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

function identity(s: SessionSnapshot) {
  return {
    Participant_ID: s.participantId,
    Session_ID: s.sessionId,
    Session_Number: s.config.settings?.sessionNumber ?? null,
    Protocol_Version: s.protocolVersion,
    Order_ID: s.config.orderId ?? '',
    Mode: s.mode,
    Response_Hand: s.config.settings?.hand ?? '',
  };
}

export function phaseRows(s: SessionSnapshot) {
  const rows: Record<string, CsvValue>[] = [];
  let start: LogRow | undefined;
  let interrupted = false;
  const last = s.plan.tasks.length;
  function finish(end: LogRow, status: string) {
    if (!start) return;
    const i = Number(start.Task_Index);
    const task = s.plan.tasks[i - 1];
    const kind = start.Event.split('_')[0];
    const rest = kind === 'rest';
    const type = rest && i === last ? 'Final_Rest' : kind[0].toUpperCase() + kind.slice(1);
    const wall = end.Elapsed_ms - start.Elapsed_ms;
    const active = end.ActiveElapsed_ms - start.ActiveElapsed_ms;
    const planned =
      kind === 'task'
        ? task.durationMs
        : rest
          ? i === last
            ? (s.config.finalRestMs ?? s.config.restMs)
            : s.config.restMs
          : s.config[(kind + 'Ms') as 'adaptationMs' | 'baselineMs' | 'instructionMs'];
    rows.push({
      ...identity(s),
      Phase_Index: rows.length + 1,
      Phase_Type: type,
      Task_Index: i || null,
      Task_ID: task?.id ?? '',
      Task_Code: taskCode(task?.id),
      Task_Name: task?.name ?? '',
      Task_Category: task?.domain ?? '',
      Previous_Task: s.plan.tasks[rest ? i - 1 : i - 2]?.id ?? '',
      Start_RecvJST: start.RecvJST,
      End_RecvJST: end.RecvJST,
      Start_Epoch_ms: start.RecvEpoch_ms,
      End_Epoch_ms: end.RecvEpoch_ms,
      Planned_Duration_s: planned ? planned / 1000 : null,
      Actual_Duration_s: Math.round(wall * 1000) / 1e6,
      Active_Duration_s: Math.round(active * 1000) / 1e6,
      Pause_Duration_s: Math.round((wall - active) * 1000) / 1e6,
      Interrupted: interrupted || status !== 'completed',
      Status: status,
    });
    start = undefined;
  }
  for (const e of s.events) {
    if (/^(task|rest|instruction|adaptation|baseline)_start$/.test(e.Event)) {
      start = e;
      interrupted = false;
    }
    if (!start) continue;
    if (
      e.Event === 'pause' ||
      e.Event === 'phase_skipped' ||
      (e.Interrupted && e.Status !== 'task_timeout' && e.Interruption_Reasons !== 'task_time_limit')
    )
      interrupted = true;
    if (e.Event === 'session_abort' || e.Event === start.Event.replace('_start', '_end'))
      finish(e, e.Aborted || e.Event === 'session_abort' ? 'aborted' : 'completed');
  }
  if (start) finish(s.events[s.events.length - 1], 'incomplete');
  return rows;
}

const rounded = (n: number) => Math.round(n * 1000) / 1000;
export function summaryRows(s: SessionSnapshot) {
  return s.plan.tasks.flatMap((task, i) => {
    const first = s.events.find((e) => e.Event === 'task_start' && e.Task_Index === i + 1);
    if (!first) return [];
    const all = s.trials.filter((r) => r.Task_Index === i + 1 && r.Stimulus_RecvJST);
    const mid = Number(first.PlannedElapsed_ms ?? first.ActiveElapsed_ms) + task.durationMs / 2;
    return (s.mode === 'practice' ? ['All'] : ['All', 'First', 'Second']).map((period) => {
      const trials = all.filter(
        (r) => period === 'All' || Number(r.Stimulus_ActiveElapsed_ms) < mid === (period === 'First'),
      );
      const scored = trials.filter((r) => typeof r.Correct === 'boolean');
      const correct = scored.filter((r) => r.Correct).length;
      const timeout = trials.filter((r) => r.Status === 'task_timeout').length;
      const eligible = trials.filter(
        (r) => !['task_timeout', 'aborted', 'pending'].includes(r.Status) || r.Response,
      );
      const answers = eligible.filter((r) => r.Response);
      const rt = answers.map((r) => Number(r.Reaction_Time_ms)).sort((a, b) => a - b);
      const n = rt.length,
        mean = rt.reduce((a, b) => a + b, 0) / n;
      const keys = task.choices.length > 0;
      return {
        ...identity(s),
        Task_Index: i + 1,
        Task_ID: task.id,
        Task_Code: taskCode(task.id),
        Task_Name: task.name,
        Task_Category: task.domain,
        Period: period,
        Stimuli: trials.length,
        Responses: keys ? n : null,
        Correct: keys ? correct : null,
        Incorrect: keys ? scored.length - correct : null,
        Omissions: keys ? eligible.length - n : null,
        Timeouts: keys ? timeout : null,
        Response_pct: keys && eligible.length ? rounded((100 * n) / eligible.length) : null,
        Accuracy_pct: scored.length ? rounded((100 * correct) / scored.length) : null,
        Mean_RT_ms: n ? rounded(mean) : null,
        Median_RT_ms: n ? rounded((rt[Math.floor(n / 2)] + rt[Math.floor((n - 1) / 2)]) / 2) : null,
        SD_RT_ms: n > 1 ? rounded(Math.sqrt(rt.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1))) : null,
        Interrupted: trials.filter((r) => r.Interrupted).length,
      };
    });
  });
}
export const exportPhasesCsv = (s: SessionSnapshot) =>
  rowsToCsv(phaseRows(s), [
    ...Object.keys(identity(s)),
    'Phase_Index',
    'Phase_Type',
    'Task_Index',
    'Task_ID',
    'Task_Code',
    'Task_Name',
    'Task_Category',
  ]);
export const exportSummaryCsv = (s: SessionSnapshot) =>
  rowsToCsv(summaryRows(s), [
    ...Object.keys(identity(s)),
    'Task_Index',
    'Task_ID',
    'Task_Code',
    'Task_Name',
    'Task_Category',
    'Period',
    'Stimuli',
    'Responses',
    'Correct',
    'Incorrect',
    'Omissions',
    'Timeouts',
    'Response_pct',
    'Accuracy_pct',
    'Mean_RT_ms',
    'Median_RT_ms',
    'SD_RT_ms',
    'Interrupted',
  ]);
