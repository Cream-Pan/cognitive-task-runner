export type TaskId =
  'landmark' | 'letter-fluency' | 'cube-folding' | 'verb-generation' | 'dots-in-space' | 'semantic-decision';
export type ResponseValue = 'yes' | 'no' | 'left' | 'right' | 'same' | 'different';
export type PhaseKind =
  | 'fixation'
  | 'stimulus'
  | 'blank'
  | 'retention'
  | 'probe'
  | 'response'
  | 'rest'
  | 'padding'
  | 'adaptation'
  | 'baseline'
  | 'instruction';

export interface Choice {
  value: ResponseValue;
  label: string;
  key: string;
  keyLabel: string;
}

export interface CubeCell {
  x: number;
  y: number;
}
export interface CubeArrow {
  cell: number;
  edge: 'top' | 'right' | 'bottom' | 'left';
}
export interface DotPoint {
  x: number;
  y: number;
}

export type Stimulus =
  | { kind: 'landmark'; offsetRatio: number; linePx: number; verticalPx: number; strokePx: number }
  | { kind: 'letter-fluency'; letter: string }
  | { kind: 'verb-generation'; noun: string }
  | { kind: 'semantic-decision'; cue: string; left: string; right: string; reason: string }
  | { kind: 'cube-folding'; cells: CubeCell[]; arrows: CubeArrow[]; visualField: 'center'; netId: string }
  | { kind: 'dots-in-space'; points: DotPoint[]; memoryRedIndices: number[]; probeRedIndices: number[] };

export interface PhaseDefinition {
  kind: PhaseKind;
  durationMs: number;
  showStimulus: boolean;
  acceptsResponse: boolean;
  startsResponseClock?: boolean;
}

export interface TrialDefinition {
  id: string;
  stimulusId: string;
  stimulus: Stimulus;
  correctAnswer: ResponseValue | null;
  phases: PhaseDefinition[];
  position: string;
  metadata?: Record<string, string | number | boolean | number[]>;
}

export interface TaskDefinition {
  id: TaskId;
  name: string;
  japaneseName: string;
  domain: 'spatial' | 'language';
  description: string;
  instructions: string[];
  choices: Choice[];
  trials: TrialDefinition[];
  durationMs: number;
  /** With self-paced trials, a zero-length stimulus ends on response or at the task deadline. */
  selfPaced?: boolean;
  endPaddingMs?: number;
  practiceTrials?: TrialDefinition[];
  notes: string[];
}

export interface StimulusProps {
  trial: TrialDefinition;
  phase: PhaseDefinition;
}
