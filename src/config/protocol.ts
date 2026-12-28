import { landmarkTask, cubeFoldingTask, dotsInSpaceTask } from '../stimuli/spatial';
import { letterFluencyTask, verbGenerationTask, semanticDecisionTask } from '../stimuli/language';
import type { TaskDefinition, TaskId } from '../types';

export const PROTOCOL_VERSION = '2026-12-28.v5';
// Legacy v3 schedule for backwards compatibility only.
export const REST_MS = 180_000;
// Stable identifiers are independent of the position within a session.
const byCode = {
  A: landmarkTask,
  B: cubeFoldingTask,
  C: dotsInSpaceTask,
  D: letterFluencyTask,
  E: verbGenerationTask,
  F: semanticDecisionTask,
} as const;
export const letters = Object.keys(byCode).join('');
export const TASKS: TaskDefinition[] = Object.values(byCode);
const codes = new Map<string, string>(Object.entries(byCode).map(([code, t]) => [t.id, code]));
export const taskCode = (id?: string) => codes.get(id ?? '') ?? '';
export const decode = (code: string): TaskDefinition[] =>
  Array.from(code, (c) => {
    if (!Object.hasOwn(byCode, c)) throw Error('課題記号が不正です．');
    return byCode[c as keyof typeof byCode];
  });
export const TASK_MAP = Object.fromEntries(TASKS.map((task) => [task.id, task])) as Record<
  TaskId,
  TaskDefinition
>;

const practiceInstructions: Record<TaskId, string[]> = {
  landmark: [
    '水平線の中央に縦線があるか，1.6 sの表示中に判断してください．',
    '中央ではなければ D，中央なら F を押してください．',
    '回答後も表示を続け，0.2 sの空白を挟んで次の問題に進みます．',
  ],
  'letter-fluency': [
    '中央にひらがなを1文字，15 s間表示します．',
    'その文字から始まる単語を，頭の中でできるだけ多く思い浮かべてください．',
  ],
  'cube-folding': [
    '中央の＋を0.5 s間表示した後，展開図を表示します．',
    '立方体に折りたたんだとき，矢印が示す2辺が接触するかを考えてください．',
    '接触しなければ D，接触すれば F を押してください．',
    '練習は時間制限がありません．全問に回答すると終了します．',
  ],
  'verb-generation': [
    '中央に名詞を1語ずつ表示します．その名詞に関連する動詞を頭の中で複数思い浮かべてください．',
    '6 sごとに名詞が切り替わります．新しい名詞に合わせて動詞を考えてください．',
  ],
  'dots-in-space': dotsInSpaceTask.instructions,
  'semantic-decision': [
    '上の単語と意味のつながりが強い単語を，下の2つから選んでください．',
    '左の単語なら D，右の単語なら F を押してください．',
    '単語を4.8 s間表示し，0.2 sの空白を挟んで次の問題に進みます．',
  ],
};

export function createPracticeTask(task: TaskDefinition, guided = false): TaskDefinition {
  const pool = task.practiceTrials ?? [];
  const trials = guided && task.id === 'cube-folding' ? pool.slice(0, 5) : pool;
  if (!trials.length) throw new Error('この課題には練習セットがありません．');
  const durationMs = task.selfPaced
    ? 0
    : trials.reduce(
        (total, trial) => total + trial.phases.reduce((sum, phase) => sum + phase.durationMs, 0),
        0,
      );
  return {
    ...task,
    name: `${task.name} (Practice)`,
    trials,
    durationMs,
    endPaddingMs: 0,
    practiceTrials: undefined,
    instructions: practiceInstructions[task.id],
    notes: [guided ? '連続練習' : '個別練習'],
  };
}

export function clock(ms: number): string {
  const totalSeconds = Math.ceil(Math.max(0, ms) / 1000);
  return `${String(Math.floor(totalSeconds / 60)).padStart(2, '0')}:${String(totalSeconds % 60).padStart(2, '0')}`;
}

export const ORDERS: Record<string, string> = {
  S01: 'BDEACF',
  S02: 'ADECBF',
  S03: 'DFABEC',
  S04: 'FCAEDB',
  S05: 'AEFBCD',
  S06: 'CAFDBE',
  S07: 'BADCFE',
  S08: 'DCBFEA',
  S09: 'EBDFAC',
  S10: 'FBCEDA',
  S11: 'CEBAFD',
  S12: 'EFCDAB',
};
export const defaults = {
  version: PROTOCOL_VERSION,
  sessionNumber: 1,
  order: '',
  custom: letters,
  mode: 'sequence' as 'single' | 'sequence' | 'custom',
  single: TASKS[0].id,
  fullscreen: true,
  minimal: true,
  pointer: false,
  hand: 'unspecified',
  matchPractice: false,
  adaptation: 300,
  baseline: 600,
  rest: 300,
  final: 300,
  linked: true,
  instruction: 5,
  useAdaptation: true,
  useBaseline: true,
  useRest: true,
  useFinal: true,
  useInstruction: false,
};
export type Settings = typeof defaults;
export function validateSettings(input: unknown): Settings {
  const s = input as Settings;
  if (
    !s ||
    Object.keys(defaults).some(
      (k) => typeof s[k as keyof Settings] !== typeof defaults[k as keyof Settings],
    ) ||
    Object.keys(s).length !== Object.keys(defaults).length ||
    s.version !== PROTOCOL_VERSION ||
    !['single', 'sequence', 'custom'].includes(s.mode) ||
    !Object.hasOwn(TASK_MAP, s.single) ||
    !['unspecified', 'left', 'right'].includes(s.hand) ||
    (s.order !== '' && !Object.hasOwn(ORDERS, s.order)) ||
    (s.mode === 'sequence' && !s.order) ||
    !/^[A-F]*$/.test(s.custom) ||
    new Set(s.custom).size !== s.custom.length ||
    (s.mode === 'custom' && !s.custom) ||
    !Number.isSafeInteger(s.sessionNumber) ||
    s.sessionNumber < 1 ||
    [s.adaptation, s.baseline, s.rest, s.final, s.instruction].some(
      (v) => !Number.isInteger(v) || v < 0 || v > 59999,
    )
  )
    throw Error('順序，実施回，時間または設定ファイルの版を確認してください．');
  return s;
}
export function timing(s: Settings, practice = false) {
  const sequence = !practice && s.mode !== 'single';
  return {
    adaptationMs: sequence && s.useAdaptation ? s.adaptation * 1000 : 0,
    baselineMs: sequence && s.useBaseline ? s.baseline * 1000 : 0,
    restMs: sequence && s.useRest ? s.rest * 1000 : 0,
    finalRestMs: sequence && s.useFinal ? (s.linked ? s.rest : s.final) * 1000 : 0,
    instructionMs: !practice && s.useInstruction ? s.instruction * 1000 : 0,
  };
}
export function schedule(s: Settings, tasks: TaskDefinition[]) {
  const t = timing(s);
  const rows: { name: string; start: number; end: number; kind: string }[] = [];
  let end = 0;
  function add(name: string, kind: string, ms: number) {
    const start = end;
    end += ms;
    if (ms) rows.push({ name, kind, start, end });
  }
  add('順応', 'adaptation', t.adaptationMs);
  add('ベースライン安静', 'baseline', t.baselineMs);
  tasks.forEach((task, i) => {
    add('課題案内', 'instruction', t.instructionMs);
    add(taskCode(task.id) + ' · ' + task.name, task.domain, task.durationMs);
    if (i === tasks.length - 1) add('経過観察', 'final', t.finalRestMs);
    else add('課題間安静', 'rest', t.restMs);
  });
  return rows;
}
