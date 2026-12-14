import { landmarkTask, cubeFoldingTask, dotsInSpaceTask } from '../stimuli/spatial';
import { letterFluencyTask, verbGenerationTask, semanticDecisionTask } from '../stimuli/language';
import type { TaskDefinition, TaskId } from '../types';

export const PROTOCOL_VERSION = '2026-12-14.v1';
export const REST_MS = 180_000;
export const TASKS: TaskDefinition[] = [landmarkTask, letterFluencyTask, cubeFoldingTask, verbGenerationTask, dotsInSpaceTask, semanticDecisionTask];
export const TASK_MAP = Object.fromEntries(TASKS.map(task => [task.id, task])) as Record<TaskId, TaskDefinition>;

export function createPracticeTask(task: TaskDefinition): TaskDefinition {
  const trials = task.practiceTrials ?? [];
  if (!trials.length) throw new Error('この課題には練習セットがありません．');
  return { ...task, trials, durationMs: trials.reduce((sum, trial) => sum + trial.phases.reduce((n, phase) => n + phase.durationMs, 0), 0), endPaddingMs: 0, name: `${task.name} (Practice)` };
}

export function clock(ms: number): string {
  const totalSeconds = Math.ceil(Math.max(0, ms) / 1000);
  return `${String(Math.floor(totalSeconds / 60)).padStart(2, '0')}:${String(totalSeconds % 60).padStart(2, '0')}`;
}
