import { landmarkTask, cubeFoldingTask, dotsInSpaceTask } from '../stimuli/spatial';
import { letterFluencyTask, verbGenerationTask, semanticDecisionTask } from '../stimuli/language';
import type { TaskDefinition, TaskId } from '../types';

export const PROTOCOL_VERSION = '2026-12-16.v3';
export const REST_MS = 180_000;
export const TASKS: TaskDefinition[] = [landmarkTask, letterFluencyTask, cubeFoldingTask, verbGenerationTask, dotsInSpaceTask, semanticDecisionTask];
export const TASK_MAP = Object.fromEntries(TASKS.map(task => [task.id, task])) as Record<TaskId, TaskDefinition>;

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
  const durationMs = task.selfPaced ? 0 : trials.reduce((total, trial) =>
    total + trial.phases.reduce((sum, phase) => sum + phase.durationMs, 0), 0);
  return {
    ...task, name: `${task.name} (Practice)`, trials, durationMs, endPaddingMs: 0,
    practiceTrials: undefined, instructions: practiceInstructions[task.id],
    notes: [guided ? '6課題を順に練習' : '個別練習'],
  };
}

export function clock(ms: number): string {
  const totalSeconds = Math.ceil(Math.max(0, ms) / 1000);
  return `${String(Math.floor(totalSeconds / 60)).padStart(2, '0')}:${String(totalSeconds % 60).padStart(2, '0')}`;
}
