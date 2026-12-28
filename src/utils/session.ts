import { taskCode, type Settings } from '../config/protocol';
import type { PhaseDefinition, ResponseValue, TaskDefinition, TrialDefinition } from '../types';
import { formatRecvJST } from './time';

export type SessionStatus = 'ready' | 'running' | 'paused' | 'completed' | 'aborted';
export type SessionMode = 'single' | 'sequence' | 'practice';
export type CsvValue = string | number | boolean | null;
/** Engineering flag for timing deviations, not a scientific exclusion criterion. */
export const TIMING_TOLERANCE_MS = 50;

export interface SessionConfig {
  participantId: string;
  tasks: TaskDefinition[];
  mode: SessionMode;
  restMs: number;
  adaptationMs?: number;
  baselineMs?: number;
  finalRestMs?: number;
  instructionMs?: number;
  settings?: Settings;
  orderId?: string;
  protocolVersion?: string;
  sessionId?: string;
  environment?: Record<string, string | number | boolean>;
}

export interface LogRow {
  [key: string]: CsvValue;
  Participant_ID: string;
  Session_ID: string;
  Protocol_Version: string;
  Task_Name: string;
  Task_ID: string;
  Event: string;
  RecvJST: string;
  RecvEpoch_ms: number;
  Elapsed_ms: number;
  ActiveElapsed_ms: number;
  PlannedElapsed_ms: number | null;
  TimingDelay_ms: number | null;
  Trial_ID: string;
  Stimulus_ID: string;
  Stimulus: string;
  Stimulus_Position: string;
  Response: string;
  Response_Key: string;
  Correct_Answer: string;
  Correct: boolean | null;
  Reaction_Time_ms: number | null;
  Status: string;
  Interrupted: boolean;
  Interruption_Reasons: string;
}

export interface PlannedPhase {
  taskIndex: number;
  trialIndex: number;
  phaseIndex: number;
  startMs: number;
  endMs: number;
  phase: PhaseDefinition;
  taskLast: boolean;
  trialLast: boolean;
}

export interface SessionSnapshot {
  schemaVersion: 1;
  sessionId: string;
  participantId: string;
  mode: SessionMode;
  protocolVersion: string;
  status: SessionStatus;
  startRecvJST: string;
  endRecvJST: string;
  createdEpochMs: number;
  updatedEpochMs: number;
  config: {
    participantId: string;
    taskIds: string[];
    mode: SessionMode;
    restMs: number;
    adaptationMs?: number;
    baselineMs?: number;
    finalRestMs?: number;
    instructionMs?: number;
    settings?: Settings;
    orderId?: string;
    protocolVersion: string;
    sessionId: string;
    environment: Record<string, string | number | boolean>;
  };
  plan: {
    durationMs: number;
    tasks: TaskDefinition[];
    phases: (Omit<PlannedPhase, 'endMs'> & { endMs: number | null })[];
  };
  events: LogRow[];
  trials: LogRow[];
}

export interface SessionView {
  status: SessionStatus;
  sessionId: string;
  mode: SessionMode;
  task: TaskDefinition | null;
  trial: TrialDefinition | null;
  phase: PhaseDefinition | null;
  taskIndex: number;
  trialIndex: number;
  phaseIndex: number;
  taskElapsedMs: number;
  taskRemainingMs: number;
  sessionElapsedMs: number;
  sessionRemainingMs: number;
  phaseRemainingMs: number;
  restRemainingMs: number;
  isFinalRest: boolean;
  answered: boolean;
  canAnswer: boolean;
  response: ResponseValue | null;
  completedTrials: number;
  plannedTrialCount: number | null;
  pausedReason: string;
  progress: number;
}

interface TaskBounds {
  startMs: number;
  endMs: number;
}
interface TrialRuntime {
  row: LogRow;
  responseOriginActiveMs: number | null;
  observedStartActiveMs: number | null;
  visiblePhases: number;
  skippedPhases: number;
  reasons: Set<string>;
  finalized: boolean;
}

const round = (n: number) => Math.round(n * 1000) / 1000;
const duration = (value: number) => Number.isFinite(value) && value > 0;
let fallbackSequence = 0;

function makeSessionId(): string {
  if (globalThis.crypto?.randomUUID) return `task-${globalThis.crypto.randomUUID()}`;
  return `task-${Date.now().toString(36)}-${++fallbackSequence}`;
}

/** An active-time schedule with fixed blocks and optional response-paced trials. Wall time is used only for recorded timestamps. */
export class SessionEngine {
  state: SessionStatus = 'ready';
  revision = 0;
  readonly sessionId: string;
  readonly protocolVersion: string;
  readonly config: SessionConfig;
  readonly phases: PlannedPhase[] = [];
  private duration = 0;
  get durationMs(): number {
    return this.duration;
  }
  readonly plannedTrialCount: number | null;

  private readonly taskBounds: TaskBounds[] = [];
  private readonly trialStarts = new Map<string, number>();
  private readonly trialEnds = new Map<string, number>();
  private readonly runtimes = new Map<string, TrialRuntime>();
  private readonly events: LogRow[] = [];
  private readonly rows: LogRow[] = [];
  private readonly startedTasks = new Set<number>();
  private readonly endedTasks = new Set<number>();
  private phaseCursor = -1;
  private phaseEnteredActiveMs: number | null = null;
  private startPerf: number | null = null;
  private stopPerf: number | null = null;
  private pausePerf: number | null = null;
  private pausedTotalMs = 0;
  private lastPerf = 0;
  private completedTrials = 0;
  private pauseReason = '';
  private startRecvJST = '';
  private endRecvJST = '';
  private createdEpochMs = Date.now();
  private updatedEpochMs = this.createdEpochMs;

  constructor(config: SessionConfig) {
    if (!config.tasks.length) throw new Error('課題を1つ以上指定してください．');
    if (!Number.isFinite(config.restMs) || config.restMs < 0) throw new Error('休憩時間が不正です．');
    this.config = structuredClone(config);
    this.config.environment = { ...this.config.environment, timingToleranceMs: TIMING_TOLERANCE_MS };
    this.sessionId = config.sessionId ?? makeSessionId();
    this.protocolVersion = config.protocolVersion ?? '1.0.0';
    let elapsed = 0;
    const interval = (
      kind: 'adaptation' | 'baseline' | 'rest' | 'instruction',
      taskIndex: number,
      ms = 0,
    ) => {
      if (config.mode === 'practice' || ms === 0) return;
      if (!duration(ms)) throw Error('区間時間が不正です．');
      this.phases.push({
        taskIndex,
        trialIndex: -1,
        phaseIndex: -1,
        startMs: elapsed,
        endMs: elapsed + ms,
        phase: { kind, durationMs: ms, showStimulus: false, acceptsResponse: false },
        taskLast: false,
        trialLast: false,
      });
      elapsed += ms;
    };
    interval('adaptation', 0, config.adaptationMs);
    interval('baseline', 0, config.baselineMs);
    let count = 0;
    for (const [taskIndex, task] of this.config.tasks.entries()) {
      const untimed = task.selfPaced && config.mode === 'practice';
      if (untimed && (config.tasks.length !== 1 || task.durationMs !== 0))
        throw new Error('時間制限のない練習は単独で実施してください．');
      if ((!untimed && !duration(task.durationMs)) || !task.trials.length)
        throw new Error(`${task.name} の時間または試行数が不正です．`);
      interval('instruction', taskIndex, config.instructionMs);
      const taskStart = elapsed;
      const trialIds = new Set<string>();
      for (const [trialIndex, trial] of task.trials.entries()) {
        if (!trial.phases.length || trialIds.has(trial.id))
          throw new Error(`${task.name} の試行IDまたはフェーズが不正です．`);
        trialIds.add(trial.id);
        if (trial.phases.some((p) => p.acceptsResponse) && !trial.phases.some((p) => p.startsResponseClock)) {
          throw new Error(`${trial.id} に回答時間の起点がありません．`);
        }
        if (trial.correctAnswer !== null && !task.choices.some((c) => c.value === trial.correctAnswer)) {
          throw new Error(`${trial.id} の正解に対応する選択肢がありません．`);
        }
        if (task.selfPaced) {
          const [fixation, stimulus] = trial.phases;
          if (
            trial.phases.length !== 2 ||
            fixation.kind !== 'fixation' ||
            !duration(fixation.durationMs) ||
            fixation.acceptsResponse ||
            fixation.showStimulus ||
            fixation.startsResponseClock ||
            stimulus.kind !== 'stimulus' ||
            stimulus.durationMs !== 0 ||
            !stimulus.showStimulus ||
            !stimulus.acceptsResponse ||
            !stimulus.startsResponseClock ||
            !trial.correctAnswer
          ) {
            throw new Error(`${trial.id} の自己ペース試行の定義が不正です．`);
          }
          if (untimed) count++;
          continue;
        }
        this.trialStarts.set(this.trialKey(taskIndex, trialIndex), elapsed);
        for (const [phaseIndex, phase] of trial.phases.entries()) {
          if (!duration(phase.durationMs)) throw new Error(`${trial.id} のフェーズ時間が不正です．`);
          this.phases.push({
            taskIndex,
            trialIndex,
            phaseIndex,
            startMs: elapsed,
            endMs: elapsed + phase.durationMs,
            phase,
            taskLast: false,
            trialLast: phaseIndex === trial.phases.length - 1,
          });
          elapsed += phase.durationMs;
        }
        this.trialEnds.set(this.trialKey(taskIndex, trialIndex), elapsed);
        count++;
      }
      if (task.selfPaced) {
        // Only schedule the current problem. Later blocks keep their absolute boundaries.
        elapsed += task.durationMs;
        this.scheduleProblem(taskIndex, 0, taskStart, untimed ? Infinity : elapsed, this.phases.length);
      }
      const padding = task.endPaddingMs ?? 0;
      if (!Number.isFinite(padding) || padding < 0) throw new Error(`${task.name} の調整時間が不正です．`);
      if (padding > 0) {
        this.phases.push({
          taskIndex,
          trialIndex: -1,
          phaseIndex: -1,
          startMs: elapsed,
          endMs: elapsed + padding,
          phase: { kind: 'padding', durationMs: padding, showStimulus: false, acceptsResponse: false },
          taskLast: false,
          trialLast: false,
        });
        elapsed += padding;
      }
      if (Math.abs(elapsed - taskStart - task.durationMs) > 0.0001) {
        throw new Error(`${task.name} の試行時間の合計が課題時間と一致しません．`);
      }
      this.phases[this.phases.length - 1].taskLast = true;
      this.taskBounds.push({ startMs: taskStart, endMs: untimed ? Infinity : elapsed });
      if (config.mode === 'sequence')
        interval(
          'rest',
          taskIndex,
          taskIndex === config.tasks.length - 1 ? (config.finalRestMs ?? config.restMs) : config.restMs,
        );
    }
    this.duration = elapsed;
    this.plannedTrialCount =
      config.mode !== 'practice' && config.tasks.some((task) => task.selfPaced) ? null : count;
  }

  private scheduleProblem(
    taskIndex: number,
    trialIndex: number,
    startMs: number,
    deadline: number,
    insertAt: number,
  ): void {
    const trial = this.config.tasks[taskIndex].trials[trialIndex];
    // A trailing fixation is not a new trial if no time remains to display a problem.
    if (!trial || startMs + trial.phases[0].durationMs >= deadline) {
      this.phases.splice(insertAt, 0, {
        taskIndex,
        trialIndex: -1,
        phaseIndex: -1,
        startMs,
        endMs: deadline,
        taskLast: true,
        trialLast: false,
        phase: {
          kind: 'fixation',
          durationMs: deadline - startMs,
          showStimulus: false,
          acceptsResponse: false,
        },
      });
      return;
    }
    const [fixation, stimulus] = trial.phases;
    const onset = startMs + fixation.durationMs;
    const key = this.trialKey(taskIndex, trialIndex);
    this.trialStarts.set(key, startMs);
    this.trialEnds.set(key, deadline);
    this.phases.splice(
      insertAt,
      0,
      {
        taskIndex,
        trialIndex,
        phaseIndex: 0,
        phase: fixation,
        startMs,
        endMs: onset,
        trialLast: false,
        taskLast: false,
      },
      {
        taskIndex,
        trialIndex,
        phaseIndex: 1,
        phase: stimulus,
        startMs: onset,
        endMs: deadline,
        trialLast: true,
        taskLast: true,
      },
    );
  }

  private finishProblem(segment: PlannedPhase, now: number, epoch: number): void {
    const { taskIndex, trialIndex } = segment;
    const active = this.active(now);
    const bounds = this.taskBounds[taskIndex];
    segment.endMs = active;
    this.trialEnds.set(this.trialKey(taskIndex, trialIndex), active);
    const lastPractice =
      this.config.mode === 'practice' && trialIndex + 1 === this.config.tasks[taskIndex].trials.length;
    segment.taskLast = lastPractice;
    if (lastPractice) {
      this.duration = bounds.endMs = active;
    } else {
      this.scheduleProblem(taskIndex, trialIndex + 1, active, bounds.endMs, this.phaseCursor + 1);
    }
    // The next phase here can only be a non-interactive fixation or the end of practice.
    this.tick(now, epoch);
  }

  private trialKey(taskIndex: number, trialIndex: number): string {
    return `${taskIndex}:${trialIndex}`;
  }
  private current(): PlannedPhase | null {
    return this.phases[this.phaseCursor] ?? null;
  }
  private currentRuntime(segment = this.current()): TrialRuntime | undefined {
    return segment && segment.trialIndex >= 0
      ? this.runtimes.get(this.trialKey(segment.taskIndex, segment.trialIndex))
      : undefined;
  }
  private normalize(now: number, epoch: number): number {
    if (!Number.isFinite(now) || !Number.isFinite(epoch)) throw new RangeError('時刻が不正です．');
    this.lastPerf = Math.max(this.lastPerf, now);
    return this.lastPerf;
  }
  private active(now: number): number {
    if (this.startPerf === null) return 0;
    const end = this.pausePerf ?? this.stopPerf ?? Math.max(this.lastPerf, now);
    return Math.max(0, end - this.startPerf - this.pausedTotalMs);
  }
  private wallElapsed(now: number): number {
    return this.startPerf === null ? 0 : Math.max(0, now - this.startPerf);
  }

  private baseRow(
    type: string,
    now: number,
    epoch: number,
    segment: PlannedPhase | null,
    planned: number | null,
  ): LogRow {
    const setup = segment && ['adaptation', 'baseline'].includes(segment.phase.kind);
    const task = segment && !setup ? this.config.tasks[segment.taskIndex] : null;
    const trial = segment && segment.trialIndex >= 0 ? task!.trials[segment.trialIndex] : null;
    const active = this.active(now);
    return {
      Participant_ID: this.config.participantId,
      Session_ID: this.sessionId,
      Protocol_Version: this.protocolVersion,
      Task_Name: task?.name ?? '',
      Task_ID: task?.id ?? '',
      Task_Code: taskCode(task?.id),
      Task_Category: task?.domain ?? '',
      Event: type,
      RecvJST: formatRecvJST(new Date(epoch)),
      RecvEpoch_ms: epoch,
      Elapsed_ms: round(this.wallElapsed(now)),
      ActiveElapsed_ms: round(active),
      PlannedElapsed_ms: planned === null ? null : round(planned),
      TimingDelay_ms: planned === null ? null : round(active - planned),
      Trial_ID: trial?.id ?? '',
      Stimulus_ID: trial?.stimulusId ?? '',
      Stimulus: trial ? JSON.stringify(trial.stimulus) : '',
      Stimulus_Position: trial?.position ?? '',
      Response: '',
      Response_Key: '',
      Correct_Answer: trial?.correctAnswer ?? '',
      Correct: null,
      Reaction_Time_ms: null,
      Status: this.state,
      Interrupted: false,
      Interruption_Reasons: '',
      Mode: this.config.mode,
      Order_ID: this.config.orderId ?? '',
      Session_Number: this.config.settings?.sessionNumber ?? null,
      Response_Hand: this.config.settings?.hand ?? '',
      Input_Mode: this.config.settings
        ? this.config.settings.pointer
          ? 'keyboard_pointer'
          : 'keyboard'
        : '',
      Phase: segment?.phase.kind ?? '',
      Task_Index: segment && !setup ? segment.taskIndex + 1 : null,
      Trial_Index: segment && segment.trialIndex >= 0 ? segment.trialIndex + 1 : null,
    };
  }

  private event(
    type: string,
    now: number,
    epoch: number,
    segment: PlannedPhase | null = this.current(),
    planned: number | null = null,
    extra: Record<string, CsvValue> = {},
  ): void {
    const row = this.baseRow(type, now, epoch, segment, planned);
    const runtime = this.currentRuntime(segment);
    if (runtime) {
      row.Interrupted = runtime.row.Interrupted;
      row.Interruption_Reasons = runtime.row.Interruption_Reasons;
    }
    this.events.push({ ...row, ...extra });
    this.updatedEpochMs = epoch;
    this.revision++;
  }

  private ensureTask(segment: PlannedPhase, now: number, epoch: number): void {
    if (
      ['adaptation', 'baseline', 'rest', 'instruction'].includes(segment.phase.kind) ||
      this.startedTasks.has(segment.taskIndex)
    )
      return;
    this.startedTasks.add(segment.taskIndex);
    this.event('task_start', now, epoch, segment, this.taskBounds[segment.taskIndex].startMs);
  }

  private ensureTrial(segment: PlannedPhase, now: number, epoch: number): TrialRuntime | undefined {
    if (segment.trialIndex < 0) return undefined;
    const key = this.trialKey(segment.taskIndex, segment.trialIndex);
    let runtime = this.runtimes.get(key);
    if (runtime) return runtime;
    const trial = this.config.tasks[segment.taskIndex].trials[segment.trialIndex];
    const row = this.baseRow('trial_record', now, epoch, segment, this.trialStarts.get(key)!);
    Object.assign(row, {
      Status: 'pending',
      Response_RecvJST: '',
      Response_RecvEpoch_ms: null,
      Response_Elapsed_ms: null,
      Response_ActiveElapsed_ms: null,
      Stimulus_RecvJST: '',
      Stimulus_RecvEpoch_ms: null,
      Stimulus_ActiveElapsed_ms: null,
      Response_Clock_RecvJST: '',
      Response_Clock_ActiveElapsed_ms: null,
      Trial_End_RecvJST: '',
      Trial_End_ActiveElapsed_ms: null,
      Actual_Trial_Duration_ms: null,
      Planned_Trial_Duration_ms: this.config.tasks[segment.taskIndex].selfPaced
        ? null
        : this.trialEnds.get(key)! - this.trialStarts.get(key)!,
      Visible_Phases: 0,
      Skipped_Phases: 0,
      Timing_Tolerance_ms: TIMING_TOLERANCE_MS,
      Timing_Max_Deviation_ms: 0,
      Stimulus_Metadata: JSON.stringify(trial.metadata ?? {}),
    });
    runtime = {
      row,
      responseOriginActiveMs: null,
      observedStartActiveMs: null,
      visiblePhases: 0,
      skippedPhases: 0,
      reasons: new Set(),
      finalized: false,
    };
    this.runtimes.set(key, runtime);
    this.rows.push(row);
    return runtime;
  }

  private interrupt(runtime: TrialRuntime, reason: string): void {
    runtime.reasons.add(reason);
    runtime.row.Interrupted = true;
    runtime.row.Interruption_Reasons = [...runtime.reasons].join(';');
  }

  private inspectTiming(runtime: TrialRuntime | undefined, deviation: number): void {
    if (!runtime) return;
    const absoluteDeviation = Math.abs(deviation);
    runtime.row.Timing_Max_Deviation_ms = round(
      Math.max(Number(runtime.row.Timing_Max_Deviation_ms ?? 0), absoluteDeviation),
    );
    if (absoluteDeviation > TIMING_TOLERANCE_MS) this.interrupt(runtime, 'timing_delay');
  }

  private canRespond(now: number, segment = this.current(), runtime = this.currentRuntime(segment)): boolean {
    return (
      this.state === 'running' &&
      segment?.phase.acceptsResponse === true &&
      this.active(now) < segment.endMs &&
      Boolean(
        runtime &&
        !runtime.finalized &&
        !runtime.row.Response &&
        runtime.responseOriginActiveMs !== null &&
        (runtime.skippedPhases === 0 || this.config.tasks[segment.taskIndex].selfPaced),
      )
    );
  }

  private intervalEvent(
    segment: PlannedPhase,
    edge: 'start' | 'end',
    now: number,
    epoch: number,
    aborted = false,
  ) {
    const { kind } = segment.phase;
    if (!['adaptation', 'baseline', 'instruction', 'rest'].includes(kind)) return;
    const emit = (key: string) =>
      this.event(
        key + '_' + edge,
        now,
        epoch,
        segment,
        aborted ? null : edge === 'start' ? segment.startMs : segment.endMs,
        { Aborted: aborted },
      );
    const final = kind === 'rest' && segment.taskIndex === this.config.tasks.length - 1;
    if (final && edge === 'end') emit('final_rest');
    emit(kind);
    if (final && edge === 'start') emit('final_rest');
  }

  private enter(segment: PlannedPhase, now: number, epoch: number): void {
    this.ensureTask(segment, now, epoch);
    const active = this.active(now);
    const runtime = this.ensureTrial(segment, now, epoch);
    this.inspectTiming(runtime, active - segment.startMs);
    this.phaseEnteredActiveMs = active;
    if (runtime) {
      if (runtime.observedStartActiveMs === null) {
        runtime.observedStartActiveMs = active;
        this.event(
          'trial_start',
          now,
          epoch,
          segment,
          this.trialStarts.get(this.trialKey(segment.taskIndex, segment.trialIndex))!,
        );
      }
      runtime.visiblePhases++;
      runtime.row.Visible_Phases = runtime.visiblePhases;
    }
    this.intervalEvent(segment, 'start', now, epoch);
    this.event('phase_start', now, epoch, segment, segment.startMs, {
      Planned_Phase_Duration_ms: segment.phase.durationMs || null,
    });
    if (segment.phase.showStimulus) {
      if (runtime && runtime.row.Stimulus_RecvJST === '') {
        runtime.row.Stimulus_RecvJST = formatRecvJST(new Date(epoch));
        runtime.row.Stimulus_RecvEpoch_ms = epoch;
        runtime.row.Stimulus_ActiveElapsed_ms = round(active);
      }
      this.event('stimulus_onset', now, epoch, segment, segment.startMs);
    }
    if (runtime && segment.phase.startsResponseClock) {
      runtime.responseOriginActiveMs = active;
      runtime.row.Response_Clock_RecvJST = formatRecvJST(new Date(epoch));
      runtime.row.Response_Clock_ActiveElapsed_ms = round(active);
      this.event('response_window_start', now, epoch, segment, segment.startMs);
    }
  }

  private finalizeTrial(segment: PlannedPhase, now: number, epoch: number, aborted = false): void {
    const runtime = this.currentRuntime(segment);
    if (!runtime || runtime.finalized) return;
    const row = runtime.row;
    runtime.finalized = true;
    if (aborted) this.interrupt(runtime, 'aborted');
    const timeout =
      !aborted && this.config.tasks[segment.taskIndex].selfPaced && !row.Response && row.Stimulus_RecvJST;
    if (timeout) this.interrupt(runtime, 'task_time_limit');
    row.Status = timeout
      ? 'task_timeout'
      : aborted
        ? 'aborted'
        : runtime.visiblePhases === 0
          ? 'skipped'
          : row.Interrupted
            ? 'interrupted'
            : row.Response
              ? 'answered'
              : row.Correct_Answer
                ? 'no_response'
                : 'completed';
    row.Trial_End_RecvJST = formatRecvJST(new Date(epoch));
    row.Trial_End_ActiveElapsed_ms = round(this.active(now));
    row.Actual_Trial_Duration_ms =
      runtime.observedStartActiveMs === null ? null : round(this.active(now) - runtime.observedStartActiveMs);
    this.completedTrials++;
    this.event(
      aborted ? 'trial_abort' : runtime.visiblePhases === 0 ? 'trial_skipped' : 'trial_end',
      now,
      epoch,
      segment,
      this.config.tasks[segment.taskIndex].selfPaced && (aborted || row.Response)
        ? null
        : this.trialEnds.get(this.trialKey(segment.taskIndex, segment.trialIndex))!,
      {
        Status: row.Status,
        Response: row.Response,
        Response_Key: row.Response_Key,
        Correct: row.Correct,
        Reaction_Time_ms: row.Reaction_Time_ms,
        Interrupted: row.Interrupted,
        Interruption_Reasons: row.Interruption_Reasons,
      },
    );
  }

  private endTask(segment: PlannedPhase, now: number, epoch: number): void {
    if (this.endedTasks.has(segment.taskIndex)) return;
    this.endedTasks.add(segment.taskIndex);
    this.event(
      'task_end',
      now,
      epoch,
      segment,
      this.config.tasks[segment.taskIndex].durationMs ? this.taskBounds[segment.taskIndex].endMs : null,
    );
  }

  private close(segment: PlannedPhase, now: number, epoch: number, aborted = false): void {
    const actualDuration =
      this.phaseEnteredActiveMs === null ? null : round(this.active(now) - this.phaseEnteredActiveMs);
    const durationDeviation =
      actualDuration === null || !segment.phase.durationMs
        ? null
        : round(actualDuration - segment.phase.durationMs);
    const plannedEnd =
      aborted || (!segment.phase.durationMs && this.currentRuntime(segment)?.row.Response)
        ? null
        : segment.endMs;
    if (!aborted) {
      const runtime = this.currentRuntime(segment);
      this.inspectTiming(runtime, this.active(now) - segment.endMs);
      if (durationDeviation !== null) this.inspectTiming(runtime, durationDeviation);
    }
    if (segment.phase.showStimulus)
      this.event('stimulus_offset', now, epoch, segment, plannedEnd, {
        Actual_Phase_Duration_ms: actualDuration,
        Aborted: aborted,
      });
    this.event('phase_end', now, epoch, segment, plannedEnd, {
      Actual_Phase_Duration_ms: actualDuration,
      Planned_Phase_Duration_ms: segment.phase.durationMs || null,
      Phase_Duration_Deviation_ms: aborted ? null : durationDeviation,
      Aborted: aborted,
    });
    this.intervalEvent(segment, 'end', now, epoch, aborted);
    if (segment.trialLast || aborted) this.finalizeTrial(segment, now, epoch, aborted);
    if (segment.taskLast && !aborted) this.endTask(segment, now, epoch);
    this.phaseEnteredActiveMs = null;
  }

  private skip(segment: PlannedPhase, now: number, epoch: number): void {
    this.ensureTask(segment, now, epoch);
    const runtime = this.ensureTrial(segment, now, epoch);
    if (runtime) {
      runtime.skippedPhases++;
      runtime.row.Skipped_Phases = runtime.skippedPhases;
      this.interrupt(runtime, 'phase_skipped');
    }
    this.event('phase_skipped', now, epoch, segment, segment.startMs, {
      Planned_Phase_Duration_ms: segment.phase.durationMs || null,
      Planned_Phase_End_ms: segment.endMs,
      Detail: 'The callback arrived after this phase ended; no display onset was observed.',
    });
    if (segment.trialLast) this.finalizeTrial(segment, now, epoch);
    if (segment.taskLast) this.endTask(segment, now, epoch);
  }

  start(now: number, epoch: number): void {
    if (this.state !== 'ready') return;
    now = this.normalize(now, epoch);
    this.startPerf = now;
    this.createdEpochMs = epoch;
    this.startRecvJST = formatRecvJST(new Date(epoch));
    this.state = 'running';
    this.event('session_start', now, epoch, null, 0);
    this.phaseCursor = 0;
    this.enter(this.phases[0], now, epoch);
  }

  tick(now: number, epoch: number): void {
    if (this.state !== 'running') return;
    now = this.normalize(now, epoch);
    const segment = this.current();
    if (!segment || this.active(now) < segment.endMs) return;
    this.close(segment, now, epoch);
    this.phaseCursor++;
    while (this.phaseCursor < this.phases.length && this.phases[this.phaseCursor].endMs <= this.active(now)) {
      this.skip(this.phases[this.phaseCursor], now, epoch);
      this.phaseCursor++;
    }
    if (this.phaseCursor >= this.phases.length) {
      this.state = 'completed';
      this.stopPerf = now;
      this.endRecvJST = formatRecvJST(new Date(epoch));
      this.event('session_end', now, epoch, null, this.durationMs);
      return;
    }
    this.enter(this.phases[this.phaseCursor], now, epoch);
  }

  answer(value: ResponseValue, key: string, now: number, epoch: number): boolean {
    if (this.state !== 'running') return false;
    now = this.normalize(now, epoch);
    const segment = this.current();
    const runtime = this.currentRuntime();
    // Never advance to an unrendered response window to accept a key.
    if (
      !this.canRespond(now, segment, runtime) ||
      !segment ||
      !runtime ||
      runtime.responseOriginActiveMs === null
    )
      return false;
    if (!this.config.tasks[segment.taskIndex].choices.some((choice) => choice.value === value)) return false;
    const row = runtime.row;
    row.Response = value;
    row.Response_Key = key;
    row.Correct = row.Correct_Answer === '' ? null : value === row.Correct_Answer;
    row.Reaction_Time_ms = round(this.active(now) - runtime.responseOriginActiveMs);
    row.Response_RecvJST = formatRecvJST(new Date(epoch));
    row.Response_RecvEpoch_ms = epoch;
    row.Response_Elapsed_ms = round(this.wallElapsed(now));
    row.Response_ActiveElapsed_ms = round(this.active(now));
    this.event('response', now, epoch, segment, null, {
      Response: value,
      Response_Key: key,
      Correct: row.Correct,
      Reaction_Time_ms: row.Reaction_Time_ms,
    });
    if (this.config.tasks[segment.taskIndex].selfPaced) this.finishProblem(segment, now, epoch);
    return true;
  }

  checkpoint(now: number, epoch: number) {
    if (this.state === 'running') this.event('checkpoint', now, epoch);
  }

  pause(reason: string, now: number, epoch: number): void {
    if (this.state !== 'running') return;
    now = this.normalize(now, epoch);
    // Freeze the phase that was actually displayed, even if a scheduled
    // boundary has just passed. The next frame after resuming catches up.
    const runtime = this.currentRuntime();
    if (runtime && !runtime.finalized) this.interrupt(runtime, reason);
    this.pausePerf = now;
    this.pauseReason = reason;
    this.state = 'paused';
    this.event('pause', now, epoch, this.current(), null, { Detail: reason });
  }

  resume(now: number, epoch: number): void {
    if (this.state !== 'paused' || this.pausePerf === null) return;
    now = this.normalize(now, epoch);
    const pausedMs = now - this.pausePerf;
    this.pausedTotalMs += pausedMs;
    this.pausePerf = null;
    this.state = 'running';
    this.event('resume', now, epoch, this.current(), null, {
      Pause_Duration_ms: round(pausedMs),
      Detail: this.pauseReason,
    });
    this.pauseReason = '';
  }

  abort(now: number, epoch: number): void {
    if (this.state !== 'running' && this.state !== 'paused') return;
    now = this.normalize(now, epoch);
    if (this.pausePerf !== null) {
      this.pausedTotalMs += now - this.pausePerf;
      this.pausePerf = null;
    }
    const segment = this.current();
    if (segment) this.close(segment, now, epoch, true);
    this.state = 'aborted';
    this.stopPerf = now;
    this.endRecvJST = formatRecvJST(new Date(epoch));
    this.event('session_abort', now, epoch, segment, null, { Detail: 'user' });
    this.phaseCursor = this.phases.length;
  }

  view(now: number): SessionView {
    const segment = this.current();
    const active = this.active(now);
    const elapsed = this.durationMs ? Math.min(this.durationMs, active) : active;
    const taskIndex = segment?.taskIndex ?? Math.max(0, this.config.tasks.length - 1);
    const task = segment ? this.config.tasks[taskIndex] : null;
    const bounds = this.taskBounds[taskIndex];
    const trial = segment && segment.trialIndex >= 0 ? task!.trials[segment.trialIndex] : null;
    const runtime = this.currentRuntime();
    const remaining = segment ? Math.max(0, segment.endMs - active) : 0;
    const taskElapsed = Math.max(0, Math.min(bounds.endMs - bounds.startMs, active - bounds.startMs));
    return {
      status: this.state,
      sessionId: this.sessionId,
      mode: this.config.mode,
      task,
      trial,
      phase: segment?.phase ?? null,
      taskIndex,
      trialIndex: segment?.trialIndex ?? -1,
      phaseIndex: segment?.phaseIndex ?? -1,
      taskElapsedMs: taskElapsed,
      taskRemainingMs: Number.isFinite(bounds.endMs) ? bounds.endMs - bounds.startMs - taskElapsed : 0,
      sessionElapsedMs: elapsed,
      sessionRemainingMs: Math.max(0, this.durationMs - elapsed),
      phaseRemainingMs: Number.isFinite(remaining) ? remaining : 0,
      isFinalRest: segment?.phase.kind === 'rest' && taskIndex === this.config.tasks.length - 1,
      restRemainingMs: segment?.phase.kind === 'rest' ? remaining : 0,
      answered: Boolean(runtime?.row.Response),
      canAnswer: this.canRespond(now, segment, runtime),
      response: (runtime?.row.Response || null) as ResponseValue | null,
      completedTrials: this.completedTrials,
      plannedTrialCount: this.plannedTrialCount,
      pausedReason: this.pauseReason,
      progress: this.durationMs ? elapsed / this.durationMs : 0,
    };
  }

  exportSnapshot(): SessionSnapshot {
    return structuredClone({
      schemaVersion: 1,
      sessionId: this.sessionId,
      participantId: this.config.participantId,
      mode: this.config.mode,
      protocolVersion: this.protocolVersion,
      status: this.state,
      startRecvJST: this.startRecvJST,
      endRecvJST: this.endRecvJST,
      createdEpochMs: this.createdEpochMs,
      updatedEpochMs: this.updatedEpochMs,
      config: {
        participantId: this.config.participantId,
        taskIds: this.config.tasks.map((task) => task.id),
        mode: this.config.mode,
        restMs: this.config.restMs,
        adaptationMs: this.config.adaptationMs,
        baselineMs: this.config.baselineMs,
        finalRestMs: this.config.finalRestMs,
        instructionMs: this.config.instructionMs,
        settings: this.config.settings,
        orderId: this.config.orderId,
        protocolVersion: this.protocolVersion,
        sessionId: this.sessionId,
        environment: this.config.environment ?? {},
      },
      plan: {
        durationMs: this.durationMs,
        tasks: this.config.tasks,
        phases: this.phases.map((phase) =>
          Number.isFinite(phase.endMs) ? phase : { ...phase, endMs: null },
        ),
      },
      events: this.events,
      trials: this.rows,
    });
  }
}
