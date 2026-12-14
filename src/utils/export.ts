import type { CsvValue, LogRow, SessionSnapshot } from './session';

const BASE_COLUMNS = [
  'Participant_ID', 'Session_ID', 'Protocol_Version', 'Mode', 'Task_Name', 'Task_ID', 'Event',
  'RecvJST', 'RecvEpoch_ms', 'Elapsed_ms', 'ActiveElapsed_ms', 'PlannedElapsed_ms', 'TimingDelay_ms',
  'Trial_ID', 'Stimulus_ID', 'Stimulus', 'Stimulus_Position', 'Response', 'Response_Key',
  'Correct_Answer', 'Correct', 'Reaction_Time_ms', 'Status', 'Interrupted', 'Interruption_Reasons',
];

/** Formula-looking text is escaped; numeric values, including negative values, stay numeric. */
export function csvCell(value: CsvValue | undefined): string {
  if (value === null || value === undefined) return '';
  let text = String(value);
  if (typeof value === 'string' && /^[\s]*[=+\-@\t\r\n]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function rowsToCsv(rows: LogRow[]): string {
  const columns = [...BASE_COLUMNS];
  const present = new Set(columns);
  for (const row of rows) for (const key of Object.keys(row)) {
    if (!present.has(key)) { present.add(key); columns.push(key); }
  }
  return '\uFEFF' + [columns.map(csvCell).join(','), ...rows.map(row => columns.map(key => csvCell(row[key])).join(','))].join('\r\n') + '\r\n';
}

export function exportEventsCsv(snapshot: SessionSnapshot): string { return rowsToCsv(snapshot.events); }
export function exportTrialsCsv(snapshot: SessionSnapshot): string { return rowsToCsv(snapshot.trials); }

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
