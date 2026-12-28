import { zipSync, strToU8 } from 'fflate';
import { exportPhasesCsv, exportSummaryCsv, exportEventsCsv, exportTrialsCsv } from './export';
import type { SessionSnapshot } from './session';

export function downloadBundle(snapshot: SessionSnapshot): void {
  const name = snapshot.sessionId.replace(/[^a-zA-Z0-9_\-]/g, '_');
  const data = zipSync({
    [name + '_phases.csv']: strToU8(exportPhasesCsv(snapshot)),
    [name + '_summary.csv']: strToU8(exportSummaryCsv(snapshot)),
    [name + '_trials.csv']: strToU8(exportTrialsCsv(snapshot)),
    [name + '_events.csv']: strToU8(exportEventsCsv(snapshot)),
    [name + '_session.json']: strToU8(JSON.stringify(snapshot, null, 2)),
  });
  const url = URL.createObjectURL(new Blob([new Uint8Array(data)], { type: 'application/zip' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name + '.zip';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
