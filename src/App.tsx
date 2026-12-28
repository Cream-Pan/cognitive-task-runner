import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock3,
  FileJson,
  FlaskConical,
  Focus,
  Grid2X2,
  History,
  Info,
  Maximize2,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  Square,
  X,
} from 'lucide-react';
import {
  TASKS,
  TASK_MAP,
  PROTOCOL_VERSION,
  defaults,
  type Settings,
  ORDERS,
  taskCode,
  decode,
  letters,
  schedule,
  validateSettings,
  clock,
  createPracticeTask,
} from './config/protocol';
import { TaskPreview } from './components/TaskPreview';
import { SpatialStimulus } from './tasks/SpatialStimulus';
import { LanguageStimulus } from './tasks/LanguageStimulus';
import { useRunner } from './hooks/useRunner';
import { loadSessions } from './utils/storage';
import {
  downloadText,
  exportPhasesCsv,
  exportSummaryCsv,
  summaryRows,
  exportEventsCsv,
  exportTrialsCsv,
} from './utils/export';
import { downloadBundle } from './utils/bundle';
import type { SessionSnapshot } from './utils/session';
import type { TaskDefinition, TaskId } from './types';

type Page = 'dashboard' | 'history' | 'protocol' | 'instructions' | 'practice' | 'run' | 'result';
type Mode = 'single' | 'sequence' | 'practice';

const totalTasksMs = TASKS.reduce((sum, task) => sum + task.durationMs, 0);
const totalRestMs = 6 * defaults.rest * 1000;
const sequenceMs = totalTasksMs + totalRestMs + (defaults.adaptation + defaults.baseline) * 1000;

function trialCount(task: TaskDefinition) {
  if (task.selfPaced) return '自分のペースで回答';
  const unit = task.id === 'letter-fluency' ? '文字' : task.id === 'verb-generation' ? '語' : '試行';
  return `${task.trials.length} ${unit}`;
}

function resultCount(snapshot: SessionSnapshot, task: TaskDefinition) {
  const rows = snapshot.trials.filter((row) => row.Task_ID === task.id);
  if (!task.selfPaced) return `${rows.length} / ${task.trials.length} 試行`;
  return `回答 ${rows.filter((row) => row.Response).length} 問`;
}

function practiceCount(task: TaskDefinition) {
  const unit = task.id === 'letter-fluency' ? '文字' : task.id === 'verb-generation' ? '語' : '問';
  return task.trials.length + unit;
}

function practiceTime(task: TaskDefinition) {
  return task.selfPaced ? '時間制限なし' : task.durationMs / 1000 + '秒';
}

function InstructionCard({
  task,
  index,
  practice = false,
}: {
  task: TaskDefinition;
  index: number;
  practice?: boolean;
}) {
  return (
    <section className="instruction-card">
      <div className="instruction-card-heading">
        <span className={'step-circle ' + task.domain}>{String(index + 1).padStart(2, '0')}</span>
        <div>
          <h2>
            {taskCode(task.id)} · {practice ? TASK_MAP[task.id].name : task.name}
          </h2>
          <p>
            {task.japaneseName} ·{' '}
            {practice ? practiceCount(task) + ' · ' + practiceTime(task) : trialCount(task) + ' · 5分'}
          </p>
        </div>
      </div>
      <ul>
        {task.instructions.map((text) => (
          <li key={text}>{text}</li>
        ))}
      </ul>
      {task.choices.length > 0 ? (
        <div className="instruction-keys">
          {task.choices.map((choice) => (
            <span key={choice.value}>
              <kbd>{choice.keyLabel}</kbd>
              {choice.label}
            </span>
          ))}
        </div>
      ) : (
        <div className="covert-instruction">声を出さずに想起します．ボタン操作はありません．</div>
      )}
    </section>
  );
}

function PracticeSteps({ index, tasks }: { index: number; tasks: TaskDefinition[] }) {
  return (
    <ol className="practice-steps" aria-label="練習の順番">
      {tasks.map((task, i) => (
        <li key={task.id} aria-current={i === index ? 'step' : undefined} className={i < index ? 'done' : ''}>
          <span>{i < index ? <Check size={14} /> : i + 1}</span>
          <strong>
            {taskCode(task.id)} · {task.name}
          </strong>
        </li>
      ))}
    </ol>
  );
}

function Brand() {
  return (
    <div className="brand">
      <div className="brand-mark">T</div>
      <div>
        <strong>Task Studio</strong>
        <span>Cognitive research tools</span>
      </div>
    </div>
  );
}

function DownloadButtons({ snapshot }: { snapshot: SessionSnapshot }) {
  const prefix = snapshot.sessionId.replace(/[^a-zA-Z0-9_\-]/g, '_');
  return (
    <div className="download-actions">
      <button className="button primary" onClick={() => downloadBundle(snapshot)}>
        <ArrowDownToLine size={17} />
        データ一式を保存 <span className="button-tag">ZIP</span>
      </button>
      <div className="download-individual">
        <button
          onClick={() =>
            downloadText(exportTrialsCsv(snapshot), prefix + '_trials.csv', 'text/csv;charset=utf-8')
          }
        >
          試行CSV
        </button>
        <button
          onClick={() =>
            downloadText(exportPhasesCsv(snapshot), prefix + '_phases.csv', 'text/csv;charset=utf-8')
          }
        >
          区間CSV
        </button>
        <button
          onClick={() =>
            downloadText(exportSummaryCsv(snapshot), prefix + '_summary.csv', 'text/csv;charset=utf-8')
          }
        >
          集計CSV
        </button>
        <button
          onClick={() =>
            downloadText(exportEventsCsv(snapshot), prefix + '_events.csv', 'text/csv;charset=utf-8')
          }
        >
          イベントCSV
        </button>
        <button
          onClick={() =>
            downloadText(JSON.stringify(snapshot, null, 2), prefix + '_session.json', 'application/json')
          }
        >
          全記録JSON
        </button>
      </div>
    </div>
  );
}

function phaseLabel(kind: string | undefined, task: TaskDefinition | null): string {
  if (kind === 'rest') return '休憩';
  if (kind === 'blank' || kind === 'padding') return '空白';
  if (kind === 'retention') return '保持';
  if (kind === 'fixation') return '注視';
  if (kind === 'response' || kind === 'probe') return '回答';
  if (task?.id === 'dots-in-space') return '記憶';
  if (!task?.choices.length) return '想起';
  return '刺激提示';
}

function TimeField({
  name,
  value,
  enabled,
  onChange,
  toggle,
}: {
  name: string;
  value: number;
  enabled: boolean;
  onChange: (n: number) => void;
  toggle: (b: boolean) => void;
}) {
  return (
    <div className="timefield">
      <label>
        <input type="checkbox" checked={enabled} onChange={(e) => toggle(e.target.checked)} />
        {name}
      </label>
      <input
        type="number"
        disabled={!enabled}
        aria-label={name + ' 分'}
        min={0}
        max={999}
        value={Math.floor(value / 60)}
        onChange={(e) =>
          onChange(60 * Math.min(999, Math.max(0, Math.floor(+e.target.value))) + (value % 60))
        }
      />
      分
      <input
        type="number"
        disabled={!enabled}
        aria-label={name + ' 秒'}
        min={0}
        max={59}
        value={value % 60}
        onChange={(e) =>
          onChange(value - (value % 60) + Math.min(59, Math.max(0, Math.floor(+e.target.value))))
        }
      />
      秒
    </div>
  );
}
function Timeline({ rows }: { rows: ReturnType<typeof schedule> }) {
  return (
    <section className="planner">
      <div className="plan-title">
        <strong>実施予定</strong>
        <b>{clock(rows.at(-1)?.end ?? 0)}</b>
      </div>
      <div className="timebar">
        {rows.map((r) => (
          <span
            key={r.start}
            className={'seg ' + r.kind}
            style={{ flex: r.end - r.start }}
            title={r.name + ' ' + clock(r.start) + ' – ' + clock(r.end)}
          />
        ))}
      </div>
      <details>
        <summary>区間ごとの開始・終了時刻（分・秒）</summary>
        {rows.map((r) => (
          <div className="planline" key={r.start}>
            <i className={'seg ' + r.kind} />
            <span>{r.name}</span>
            <code>
              {clock(r.start)} – {clock(r.end)}
            </code>
          </div>
        ))}
      </details>
    </section>
  );
}
function Results({ report }: { report: SessionSnapshot }) {
  const rows = summaryRows(report);
  return (
    <details className="planner" open>
      <summary>
        課題別の集計　{report.config.orderId}　
        {report.config.settings && report.config.settings.sessionNumber + ' 回目'}
      </summary>
      <p>全体と前後半の集計です．正答率は採点できた回答を基に計算します．反応時間の単位は ms です．</p>
      <div style={{ overflowX: 'auto' }}>
        <table className="protocol-table">
          <thead>
            <tr>
              {[
                '課題',
                '区間',
                '提示',
                '回答',
                '正答',
                '誤答',
                '未回答',
                '時間切れ',
                '回答率 %',
                '正答率 %',
                '平均',
                '中央値',
                '標準偏差',
                '中断',
              ].map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.Task_ID + r.Period}>
                {[
                  r.Task_Code + ' · ' + r.Task_Name,
                  r.Period === 'All' ? '全体' : r.Period === 'First' ? '前半' : '後半',
                  r.Stimuli,
                  r.Responses,
                  r.Correct,
                  r.Incorrect,
                  r.Omissions,
                  r.Timeouts,
                  r.Response_pct,
                  r.Accuracy_pct,
                  r.Mean_RT_ms,
                  r.Median_RT_ms,
                  r.SD_RT_ms,
                  r.Interrupted,
                ].map((x, i) => (
                  <td key={i}>{x ?? '—'}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

export default function App() {
  const [page, setPage] = useState<Page>('dashboard');
  const [s, setSettings] = useState(defaults);
  const update = (patch: Partial<Settings>) => setSettings((prev) => ({ ...prev, ...patch }));
  const [participant, setParticipant] = useState('');
  const { fullscreen, single: selected } = s;
  const mode = s.mode === 'single' ? 'single' : 'sequence';
  const orderId = s.mode === 'single' ? 'SINGLE' : s.mode === 'custom' ? 'CUSTOM' : s.order;
  const code =
    s.mode === 'single' ? taskCode(selected) : s.mode === 'custom' ? s.custom : ORDERS[s.order] || '';
  function valid() {
    try {
      validateSettings(s);
      return true;
    } catch (err) {
      setNotice((err as Error).message);
      window.scrollTo(0, 0);
      return false;
    }
  }
  const [records, setRecords] = useState<SessionSnapshot[]>([]);
  const [guideIndex, setGuideIndex] = useState<number | null>(null);
  const [report, setReport] = useState<SessionSnapshot | null>(null);
  const [starting, setStarting] = useState(false);
  const [notice, setNotice] = useState('');
  const [abortDialog, setAbortDialog] = useState(false);
  const [runTasks, setRunTasks] = useState<TaskDefinition[]>([]);
  const [runMode, setRunMode] = useState<Mode>('single');
  const [viewport, setViewport] = useState({ width: innerWidth, height: innerHeight });
  const selectedTask = TASK_MAP[selected];
  const chosenTasks = decode(code);
  const practiceTasks = s.matchPractice && chosenTasks.length ? chosenTasks : TASKS;
  const rows = schedule(s, chosenTasks);
  const guided = guideIndex !== null;
  const practice = createPracticeTask(guided ? practiceTasks[guideIndex] : selectedTask, guided);
  const nextPractice = guided ? practiceTasks[guideIndex + 1] : undefined;
  const screenFits = viewport.width >= 1000 && viewport.height >= 740;
  const plannedMs = rows.at(-1)?.end ?? 0;

  const refreshRecords = useCallback(() => {
    void loadSessions()
      .then((saved) =>
        setRecords((existing) => {
          const merged = new Map(saved.map((item) => [item.sessionId, item]));
          for (const item of existing) {
            const stored = merged.get(item.sessionId);
            if (!stored || item.updatedEpochMs >= stored.updatedEpochMs) merged.set(item.sessionId, item);
          }
          return [...merged.values()].sort((a, b) => b.updatedEpochMs - a.updatedEpochMs);
        }),
      )
      .catch(() =>
        setNotice('保存履歴を読み込めませんでした．新しい実施は可能です．終了時にデータを保存してください．'),
      );
  }, []);
  const onComplete = useCallback((snapshot: SessionSnapshot) => {
    setReport(snapshot);
    setRecords((existing) => [snapshot, ...existing.filter((item) => item.sessionId !== snapshot.sessionId)]);
    setAbortDialog(false);
    setPage('result');
  }, []);
  const runner = useRunner(onComplete);

  useEffect(() => {
    refreshRecords();
  }, [refreshRecords]);
  useEffect(() => {
    const resize = () => setViewport({ width: innerWidth, height: innerHeight });
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [page, guideIndex]);

  function openPractice(index: number) {
    runner.reset();
    setGuideIndex(index);
    setNotice('');
    setPage('practice');
  }

  async function begin(isPractice = false) {
    if (starting) return;
    if (!participant.trim()) {
      setNotice('参加者IDを入力してください．');
      return;
    }
    if (!screenFits) {
      setNotice('実施には幅 1,000 px・高さ 740 px 以上の画面が必要です．画面を広げてください．');
      return;
    }
    const tasks = isPractice ? [practice] : chosenTasks;
    const nextMode = isPractice ? 'practice' : mode;
    setStarting(true);
    setNotice('');
    setRunTasks(tasks);
    setRunMode(nextMode);
    setPage('run');
    try {
      await runner.start(
        participant.trim(),
        tasks,
        nextMode,
        s,
        isPractice && guided && !s.matchPractice ? 'PRACTICE-ABCDEF' : orderId,
      );
    } catch (error) {
      setPage(guided ? 'practice' : 'instructions');
      setNotice('開始できませんでした．' + (error instanceof Error ? error.message : String(error)));
    } finally {
      setStarting(false);
    }
  }

  function navigate(next: Page) {
    runner.reset();
    setGuideIndex(null);
    if (next === 'history') refreshRecords();
    setPage(next);
    setNotice('');
  }

  if (page === 'run') {
    const view = runner.view;
    const kind = view?.phase?.kind ?? '';
    const quiet = kind === 'baseline' || kind === 'adaptation';
    const instruction = kind === 'instruction';
    const isRest = kind === 'rest' || quiet;
    const minimal = s.minimal && runMode !== 'practice';
    const isPaused = view?.status === 'paused';
    const task = view?.task ?? null;
    const nextTask = view ? runTasks[view.taskIndex + 1] : null;
    const isFinalRest = isRest && view?.isFinalRest;
    const showTiming = view && (instruction || isRest || (task && !task.selfPaced));
    const remaining = isRest || instruction ? view?.phaseRemainingMs : view?.taskRemainingMs;
    return (
      <div className={'run-shell' + (minimal && !isPaused ? ' minimal28' : '') + (isRest ? ' is-rest' : '')}>
        {minimal && runner.storageError && (
          <div role="alert" className="storage28">
            {runner.storageError}
          </div>
        )}
        <header className="run-topbar">
          <Brand />
          <div className="run-session-label">
            <span className="status-dot" />
            {runMode === 'practice'
              ? guided
                ? '練習 ' + (guideIndex + 1) + ' / ' + practiceTasks.length
                : '個別練習'
              : runMode === 'sequence'
                ? '連続実施'
                : '個別実施'}
            <span className="run-participant">{participant}</span>
          </div>
          <div className="run-tools">
            <button className="icon-text" onClick={() => runner.pause('manual')} disabled={Boolean(isPaused)}>
              <Pause size={16} />
              一時停止
            </button>
            <button
              className="icon-text muted"
              onClick={() => {
                runner.pause('abort_dialog');
                setAbortDialog(true);
              }}
            >
              <Square size={14} />
              中止
            </button>
          </div>
        </header>
        <div className="run-meta">
          <div>
            <span className="eyebrow">
              {isRest
                ? 'REST'
                : runMode === 'practice'
                  ? 'PRACTICE'
                  : 'TASK ' + String((view?.taskIndex ?? 0) + 1).padStart(2, '0')}
            </span>
            <h1>
              {quiet
                ? kind === 'baseline'
                  ? 'ベースライン安静'
                  : '順応'
                : instruction
                  ? '課題案内'
                  : isFinalRest
                    ? '最後の休憩です．'
                    : isRest
                      ? '次の課題まで，ひと休み．'
                      : task
                        ? TASK_MAP[task.id].name
                        : '準備しています'}
            </h1>
            <p>{isRest ? '中央の＋を見ながら，静かにお待ちください．' : task?.japaneseName}</p>
          </div>
          {showTiming && (
            <div className="run-timing">
              <span>{isRest || instruction ? '区間の残り時間' : '課題の残り時間'}</span>
              <strong>{clock(remaining ?? 0)}</strong>
              <small>
                {quiet || instruction
                  ? ''
                  : isFinalRest
                    ? '経過観察'
                    : isRest
                      ? '次：' + nextTask?.name
                      : '試行 ' +
                        Math.min(view.trialIndex + 1, task?.trials.length ?? 0) +
                        ' / ' +
                        (task?.trials.length ?? '—')}
              </small>
            </div>
          )}
        </div>
        <main className="run-stimulus-wrap">
          <div className="phase-indicator">
            <span>{instruction ? '案内' : quiet ? '安静' : phaseLabel(view?.phase?.kind, task)}</span>
            {runMode === 'practice' && <span className="practice-pill">練習記録</span>}
          </div>
          <div
            className="stimulus-stage"
            data-testid="stimulus-stage"
            data-task={task?.id}
            data-phase={view?.phase?.kind}
          >
            {instruction && !isPaused && task && <InstructionCard task={task} index={view?.taskIndex ?? 0} />}
            {!view && <span className="preparing-text">開始しています…</span>}
            {view && !isPaused && (isRest || (!view.trial && view.phase?.kind === 'fixation')) && (
              <div className="fixation">＋</div>
            )}
            {view &&
              !isPaused &&
              !isRest &&
              view.trial &&
              view.phase &&
              (task?.domain === 'spatial' ? (
                <SpatialStimulus trial={view.trial} phase={view.phase} />
              ) : (
                <LanguageStimulus trial={view.trial} phase={view.phase} />
              ))}
            {isPaused && (
              <div className="pause-panel">
                <div className="pause-icon">
                  <Pause size={28} />
                </div>
                <h2>一時停止しています</h2>
                <p>
                  {view?.pausedReason === 'manual' || view?.pausedReason === 'abort_dialog'
                    ? '準備ができたら，再開してください．'
                    : '画面の切り替え・表示状態の変化を検出しました．'}
                </p>
                <small>中断した試行はログに記録します．</small>
                <button
                  className="button primary"
                  onClick={() => {
                    if (!abortDialog) runner.resume();
                  }}
                  disabled={abortDialog || !screenFits}
                >
                  <Play size={16} />
                  再開する
                </button>
              </div>
            )}
          </div>
          <div className="response-zone">
            {!isRest && !instruction && task?.choices.length ? (
              <>
                <div className="response-buttons">
                  {task.choices.map((choice) => (
                    <button
                      key={choice.value}
                      className="response-button"
                      disabled={!view?.canAnswer || !s.pointer}
                      data-active={view?.canAnswer}
                      onClick={() => runner.answer(choice.value, 'pointer')}
                    >
                      <kbd>{choice.keyLabel}</kbd>
                      <span>{choice.label}</span>
                    </button>
                  ))}
                </div>
                <span className="response-hint">
                  {view?.answered
                    ? '回答を記録しました'
                    : view?.canAnswer
                      ? !s.pointer
                        ? 'キーボードで回答してください'
                        : 'ボタンまたはキーボードで回答してください'
                      : '次の提示をお待ちください'}
                </span>
              </>
            ) : (
              <div className="covert-hint">
                {instruction
                  ? ''
                  : quiet
                    ? '中央の＋を見ながら安静を保ってください．'
                    : isFinalRest
                      ? 'この休憩が終わると，すべての記録が完了します．'
                      : isRest
                        ? '休憩が終わると，次の課題が自動で始まります．'
                        : '声を出さず，頭の中で回答してください．'}
              </div>
            )}
          </div>
        </main>
        <footer className="run-footer">
          {showTiming && (
            <div className="run-progress">
              <span style={{ width: view.progress * 100 + '%' }} />
            </div>
          )}
          <span>
            {runner.storageError || (runner.lastSaved ? 'このブラウザに記録中' : '記録を開始しています')}
          </span>
          {showTiming && <span>全体の残り {clock(view.sessionRemainingMs)}</span>}
        </footer>
        {abortDialog && (
          <div className="modal-backdrop">
            <section className="modal" role="dialog" aria-modal="true" aria-labelledby="abort-title">
              <h2 id="abort-title">今回の実施を終了しますか？</h2>
              <p>ここまでの試行とイベントを保存し，結果画面へ移動します．</p>
              <div className="modal-actions">
                <button
                  className="button secondary"
                  onClick={() => {
                    setAbortDialog(false);
                    runner.resume();
                  }}
                >
                  課題に戻る
                </button>
                <button className="button danger" onClick={() => runner.abort()}>
                  終了して保存へ
                </button>
              </div>
            </section>
          </div>
        )}
      </div>
    );
  }

  // Only the just-finished session can advance the current practice.
  const currentPractice = report?.mode === 'practice' && runner.view?.sessionId === report.sessionId;
  return (
    <div className="app-shell min-h-screen">
      <aside className="sidebar">
        <Brand />
        <div className="workspace-label">実験ワークスペース</div>
        <nav aria-label="メインナビゲーション">
          <button
            className={['dashboard', 'instructions', 'practice'].includes(page) ? 'active' : ''}
            onClick={() => navigate('dashboard')}
          >
            <Grid2X2 size={18} />
            課題を選ぶ
          </button>
          <button
            className={page === 'history' || page === 'result' ? 'active' : ''}
            onClick={() => navigate('history')}
          >
            <History size={18} />
            実施記録<span className="nav-count">{records.length}</span>
          </button>
          <button className={page === 'protocol' ? 'active' : ''} onClick={() => navigate('protocol')}>
            <BookOpen size={18} />
            プロトコル
          </button>
        </nav>
        <div className="sidebar-bottom">
          <div className="local-mark">
            <ShieldCheck size={18} />
            <span>ブラウザ内に記録</span>
          </div>
          <p>
            課題の順序と時間を選べる
            <br />
            研究用の課題アプリです．
          </p>
          <span className="sidebar-version">PROTOCOL {PROTOCOL_VERSION}</span>
        </div>
      </aside>
      <div className="main-shell">
        <header className="topbar">
          <div className="breadcrumbs">
            Research tools
            <ChevronRight size={13} />
            <strong>Task Studio</strong>
          </div>
          <span className="protocol-badge">
            <span />
            Protocol {PROTOCOL_VERSION}
          </span>
        </header>
        <main className="content">
          {(notice || runner.storageError) && (
            <div className="notice" role="alert">
              <Info size={18} />
              <span>{notice || runner.storageError}</span>
              <button aria-label="閉じる" onClick={() => setNotice('')}>
                <X size={15} />
              </button>
            </div>
          )}

          {page === 'dashboard' && (
            <>
              <div className="page-heading">
                <div>
                  <div className="eyebrow">COGNITIVE TASKS</div>
                  <h1>6つの課題を，ひとつの流れで．</h1>
                  <p>空間と言語の課題を選び，同じ条件で実施・記録します．</p>
                </div>
                <div className="heading-symbol">
                  <Focus size={28} />
                </div>
              </div>
              <div className="dashboard-layout">
                <div>
                  <section className="planner">
                    <div className="plan-title">
                      <h2>実施条件</h2>
                      <button className="text-action" onClick={() => update(defaults)}>
                        初期設定に戻す
                      </button>
                    </div>
                    <div className="plan-grid">
                      <div>
                        <label>
                          実施モード
                          <select
                            value={s.mode}
                            onChange={(e) => update({ mode: e.target.value as Settings['mode'] })}
                          >
                            <option value="sequence">本番 · 6課題</option>
                            <option value="single">個別 · 1課題</option>
                            <option value="custom">カスタム</option>
                          </select>
                        </label>
                        {mode === 'single' ? (
                          <label>
                            課題
                            <select
                              value={selected}
                              onChange={(e) => update({ single: e.target.value as TaskId })}
                            >
                              {TASKS.map((t) => (
                                <option value={t.id} key={t.id}>
                                  {taskCode(t.id)} · {t.name}
                                </option>
                              ))}
                            </select>
                          </label>
                        ) : s.mode === 'sequence' ? (
                          <label>
                            課題順序
                            <select value={s.order} onChange={(e) => update({ order: e.target.value })}>
                              <option value="">S01 – S12 から選択</option>
                              {Object.entries(ORDERS).map(([id, code]) => (
                                <option key={id} value={id}>
                                  {id}　{code.split('').join(' → ')}
                                </option>
                              ))}
                            </select>
                          </label>
                        ) : null}
                        {mode === 'sequence' && (
                          <div className="orderbox">
                            {[
                              ...(s.mode === 'custom'
                                ? s.custom + [...letters].filter((c) => !s.custom.includes(c)).join('')
                                : code || letters),
                            ].map((c, i) => {
                              const t = decode(c)[0];
                              function move(d: number) {
                                const a = s.custom.split('');
                                a.splice(i, 1);
                                a.splice(i + d, 0, c);
                                update({ custom: a.join('') });
                              }
                              return (
                                <div key={c}>
                                  {s.mode === 'custom' && (
                                    <input
                                      aria-label={t.name}
                                      type="checkbox"
                                      checked={s.custom.includes(c)}
                                      onChange={(e) =>
                                        update({
                                          custom: e.target.checked ? s.custom + c : s.custom.replace(c, ''),
                                        })
                                      }
                                    />
                                  )}
                                  <b className={'seg ' + t.domain}>{c}</b>
                                  <span>{t.name}</span>
                                  {s.mode === 'custom' && s.custom.includes(c) && (
                                    <>
                                      <button
                                        aria-label={t.name + ' 上へ'}
                                        disabled={!i}
                                        onClick={() => move(-1)}
                                      >
                                        ↑
                                      </button>
                                      <button
                                        aria-label={t.name + ' 下へ'}
                                        disabled={i >= s.custom.length - 1}
                                        onClick={() => move(1)}
                                      >
                                        ↓
                                      </button>
                                    </>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                        {!code && (
                          <p role="status">
                            {s.mode === 'sequence'
                              ? '上は記号と課題の対応です．本番の順序を選択してください．'
                              : '課題を1つ以上選択してください．'}
                          </p>
                        )}
                      </div>
                      <div>
                        {mode === 'sequence' && (
                          <>
                            <TimeField
                              name="順応"
                              value={s.adaptation}
                              enabled={s.useAdaptation}
                              toggle={(useAdaptation) => update({ useAdaptation })}
                              onChange={(adaptation) => update({ adaptation })}
                            />
                            <TimeField
                              name="ベースライン安静"
                              value={s.baseline}
                              enabled={s.useBaseline}
                              toggle={(useBaseline) => update({ useBaseline })}
                              onChange={(baseline) => update({ baseline })}
                            />
                            <TimeField
                              name="課題間安静"
                              value={s.rest}
                              enabled={s.useRest}
                              toggle={(useRest) => update({ useRest })}
                              onChange={(rest) => update({ rest })}
                            />
                            <TimeField
                              name="最終経過観察"
                              value={s.linked ? s.rest : s.final}
                              enabled={s.useFinal}
                              toggle={(useFinal) => update({ useFinal })}
                              onChange={(final) => update({ final, linked: false })}
                            />
                            <label>
                              <input
                                type="checkbox"
                                checked={s.linked}
                                onChange={(e) => update({ linked: e.target.checked, final: s.rest })}
                              />
                              経過観察の長さを課題間安静に合わせる
                            </label>
                          </>
                        )}
                        <TimeField
                          name="各課題の案内"
                          value={s.instruction}
                          enabled={s.useInstruction}
                          toggle={(useInstruction) => update({ useInstruction })}
                          onChange={(instruction) => update({ instruction })}
                        />
                        <p>0秒の区間は省略します．各課題は5分固定です．</p>
                        {mode === 'sequence' && (
                          <label>
                            練習順序
                            <select
                              value={Number(s.matchPractice)}
                              onChange={(e) => update({ matchPractice: e.target.value === '1' })}
                            >
                              <option value="0">基本順 · A → B → C → D → E → F（全6課題）</option>
                              <option value="1">本番と同じ順序</option>
                            </select>
                          </label>
                        )}
                      </div>
                    </div>
                  </section>
                  {code && <Timeline rows={rows} />}
                  <div className="section-title">
                    <h2>課題ライブラリ</h2>
                    <span>カードを選ぶと個別モードに切り替わります</span>
                  </div>
                  <div className="task-grid">
                    {TASKS.map((task, index) => (
                      <button
                        key={task.id}
                        className={
                          'task-card ' +
                          task.domain +
                          (mode === 'single' && selected === task.id ? ' selected' : '')
                        }
                        onClick={() => update({ single: task.id, mode: 'single' })}
                        aria-pressed={mode === 'single' && selected === task.id}
                      >
                        <div className="card-topline">
                          <span className="task-number">{letters[index]}</span>
                          <span className="domain-pill">
                            {task.domain === 'spatial' ? '空間課題' : '言語課題'}
                          </span>
                          <span className="card-select">
                            {mode === 'single' && selected === task.id && <Check size={13} />}
                          </span>
                        </div>
                        <div className="task-preview">
                          <TaskPreview id={task.id} />
                        </div>
                        <div className="task-card-copy">
                          <h3>{task.name}</h3>
                          <h4>{task.japaneseName}</h4>
                          <p>{task.description}</p>
                        </div>
                        <div className="task-card-bottom">
                          <span>
                            <Clock3 size={13} />
                            5分
                          </span>
                          <span>{trialCount(task)}</span>
                          <ArrowRight size={16} />
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
                <aside className="setup-panel">
                  <div className="panel-eyebrow">SESSION SETUP</div>
                  <h2>今回の実施</h2>
                  <label className="field-label" htmlFor="participant-id">
                    参加者ID
                  </label>
                  <input
                    id="participant-id"
                    className="text-input"
                    placeholder="例：P001"
                    value={participant}
                    maxLength={80}
                    onChange={(event) => setParticipant(event.target.value)}
                    autoComplete="off"
                  />
                  <span className="field-hint">CSV・JSONに記録する識別子です</span>
                  <div className="options28">
                    <label>
                      実施回
                      <input
                        type="number"
                        min={1}
                        value={s.sessionNumber || ''}
                        onChange={(e) => update({ sessionNumber: +e.target.value })}
                      />
                    </label>
                    <label>
                      回答手
                      <select value={s.hand} onChange={(e) => update({ hand: e.target.value })}>
                        <option value="unspecified">未指定</option>
                        <option value="left">左手</option>
                        <option value="right">右手</option>
                      </select>
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        checked={s.minimal}
                        onChange={(e) => update({ minimal: e.target.checked })}
                      />
                      本番は参加者用の簡易表示
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        checked={s.pointer}
                        onChange={(e) => update({ pointer: e.target.checked })}
                      />
                      クリック・タッチ回答も許可
                    </label>
                    <p>Space キーで一時停止し，再開または中止を選べます．</p>
                    <div className="file28">
                      <button
                        onClick={() => {
                          if (valid())
                            downloadText(
                              JSON.stringify(s, null, 2),
                              'settings-' + orderId + '.json',
                              'application/json',
                            );
                        }}
                      >
                        設定を保存
                      </button>
                      <label>
                        設定を読込
                        <input
                          type="file"
                          accept=".json"
                          hidden
                          onChange={async (e) => {
                            const file = e.target.files?.[0];
                            e.target.value = '';
                            if (!file) return;
                            try {
                              setSettings(validateSettings(JSON.parse(await file.text())));
                              setNotice('設定を読み込みました．参加者IDを確認してください．');
                            } catch {
                              setNotice('設定ファイルを確認してください．同じ版の設定JSONが必要です．');
                            }
                          }}
                        />
                      </label>
                    </div>
                  </div>
                  <div className="duration-row">
                    <span>予定時間</span>
                    <strong>{code ? clock(plannedMs) : '未選択'}</strong>
                  </div>
                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={fullscreen}
                      onChange={(event) => update({ fullscreen: event.target.checked })}
                    />
                    <Maximize2 size={15} />
                    <span>開始時に全画面表示</span>
                  </label>
                  <button
                    className="button primary start-button"
                    disabled={!code}
                    onClick={() => {
                      if (!valid()) return;
                      if (!participant.trim()) {
                        setNotice('参加者IDを入力してください．');
                        document.getElementById('participant-id')?.focus();
                      } else {
                        setNotice('');
                        setPage('instructions');
                      }
                    }}
                  >
                    手順を確認する
                    <ArrowRight size={17} />
                  </button>
                  <p className="setup-footnote">
                    {mode === 'sequence'
                      ? '次の画面で順に練習できます．'
                      : '次の画面でこの課題を練習できます．'}
                  </p>
                  {!screenFits && (
                    <div className="screen-note">実施時は画面を 1,000 × 740 px 以上に広げてください．</div>
                  )}
                  <div className="setup-divider" />
                  <div className="export-preview">
                    <FileJson size={20} />
                    <div>
                      <strong>CSV + JSON</strong>
                      <span>試行・イベント・全記録を保存</span>
                    </div>
                  </div>
                </aside>
              </div>
            </>
          )}

          {page === 'instructions' && (
            <>
              <button className="back-link" onClick={() => navigate('dashboard')}>
                <ArrowLeft size={16} />
                課題の選択に戻る
              </button>
              <div className="page-heading">
                <div>
                  <div className="eyebrow">BEFORE YOU START</div>
                  <h1>実施の手順を確認します．</h1>
                  <p>
                    {mode === 'sequence'
                      ? orderId + ' · ' + chosenTasks.length + '課題を表示順に実施します．'
                      : selectedTask.name + ' の操作を確認してから開始してください．'}
                  </p>
                </div>
              </div>
              <Timeline rows={rows} />
              <div className="instructions-layout">
                <div className="instruction-list">
                  {chosenTasks.map((task, index) => (
                    <InstructionCard task={task} index={index} key={task.id} />
                  ))}
                </div>
                <aside className="preflight-panel">
                  <section className="practice-entry">
                    <h2>
                      <FlaskConical size={18} />
                      練習
                    </h2>
                    <p>
                      {mode === 'sequence'
                        ? '課題ごとに操作を確認します．練習中の休憩はなく，本番は自動で始まりません．'
                        : practiceCount(practice) +
                          ' · ' +
                          practiceTime(practice) +
                          '．本番とは別の問題を使います．'}
                    </p>
                    <button
                      className="button secondary practice-button"
                      disabled={!screenFits || starting}
                      onClick={() => (mode === 'sequence' ? openPractice(0) : void begin(true))}
                    >
                      {mode === 'sequence'
                        ? practiceTasks.length + '課題を順に練習する'
                        : '先に練習する（' + practiceCount(practice) + '）'}
                      <ArrowRight size={15} />
                    </button>
                  </section>
                  <h2>本番の準備</h2>
                  <p>
                    Space キーで一時停止できます．回答方法は
                    {s.pointer ? 'キーまたは画面操作' : 'キーボードのみ'}です．
                  </p>
                  <dl>
                    <dt>参加者ID</dt>
                    <dd>{participant}</dd>
                    <dt>予定時間</dt>
                    <dd>{clock(plannedMs)}</dd>
                    <dt>表示</dt>
                    <dd>{fullscreen ? '全画面' : 'ウィンドウ'}</dd>
                  </dl>
                  <p className="preflight-hint">
                    タブの切り替えや画面サイズの変更を検出すると，一時停止します．
                  </p>
                  <button
                    className="button primary"
                    disabled={!screenFits || starting}
                    onClick={() => void begin()}
                  >
                    <Play size={17} />
                    {starting ? '準備中…' : '課題を開始する'}
                  </button>
                  {!screenFits && (
                    <div className="screen-note">画面を 1,000 × 740 px 以上に広げてください．</div>
                  )}
                </aside>
              </div>
            </>
          )}

          {page === 'practice' && guided && (
            <>
              <button className="back-link" onClick={() => navigate('instructions')}>
                <ArrowLeft size={16} />
                練習を終了して本番の手順に戻る
              </button>
              <div className="page-heading">
                <div>
                  <div className="eyebrow">
                    PRACTICE · {guideIndex + 1} / {practiceTasks.length}
                  </div>
                  <h1>{practiceTasks[guideIndex].japaneseName}の練習</h1>
                  <p>操作を確認してから始めてください．練習後は，この課題を繰り返すこともできます．</p>
                </div>
              </div>
              <PracticeSteps tasks={practiceTasks} index={guideIndex} />
              <div className="instructions-layout guided-layout">
                <InstructionCard task={practice} index={guideIndex} practice />
                <aside className="preflight-panel">
                  <h2>練習の準備</h2>
                  <dl>
                    <dt>参加者ID</dt>
                    <dd>{participant}</dd>
                    <dt>練習量</dt>
                    <dd>{practiceCount(practice)}</dd>
                    <dt>練習時間</dt>
                    <dd>{practiceTime(practice)}</dd>
                  </dl>
                  <p className="preflight-hint">練習の記録は本番と分けて保存します．</p>
                  <button
                    className="button primary practice-start"
                    disabled={!screenFits || starting}
                    onClick={() => void begin(true)}
                  >
                    <Play size={17} />
                    {starting ? '準備中…' : '練習を開始する'}
                  </button>
                  {!screenFits && (
                    <div className="screen-note">画面を 1,000 × 740 px 以上に広げてください．</div>
                  )}
                </aside>
              </div>
            </>
          )}

          {page === 'history' && (
            <>
              <div className="page-heading">
                <div>
                  <div className="eyebrow">SESSION HISTORY</div>
                  <h1>実施記録</h1>
                  <p>このブラウザに保存した記録を確認し，CSV・JSONで取り出せます．</p>
                </div>
                <button className="button secondary" onClick={refreshRecords}>
                  <RotateCcw size={16} />
                  更新
                </button>
              </div>
              {records.length ? (
                <div className="record-list">
                  {records.map((item) => (
                    <section className="record-card" key={item.sessionId}>
                      <div className="record-icon">
                        <History size={22} />
                      </div>
                      <div className="record-description">
                        <span>{item.startRecvJST || '開始時刻なし'}</span>
                        <h2>
                          {item.participantId}
                          <small>
                            {item.mode === 'practice'
                              ? '練習 · ' + item.plan.tasks[0]?.japaneseName
                              : item.mode === 'sequence'
                                ? '連続実施'
                                : item.plan.tasks[0]?.name}
                          </small>
                        </h2>
                        <p>
                          {item.config.orderId}{' '}
                          {item.config.settings && item.config.settings.sessionNumber + ' 回目 · '}
                          {item.trials.length} 試行を記録 ·{' '}
                          {item.status === 'completed'
                            ? '完了'
                            : item.status === 'aborted'
                              ? '途中終了'
                              : '未完了'}
                        </p>
                      </div>
                      <button
                        className="button secondary"
                        onClick={() => {
                          setReport(item);
                          setPage('result');
                        }}
                      >
                        記録を開く
                        <ChevronRight size={16} />
                      </button>
                    </section>
                  ))}
                </div>
              ) : (
                <div className="empty-state">
                  <History size={38} />
                  <h2>まだ実施記録がありません</h2>
                  <p>課題を実施すると，ここに記録が表示されます．</p>
                  <button className="button primary" onClick={() => setPage('dashboard')}>
                    課題を選ぶ
                    <ArrowRight size={16} />
                  </button>
                </div>
              )}
              <p className="history-note">
                保存先は，このブラウザです．別のPC・ブラウザで使う場合やブラウザのデータを削除する前に，記録をダウンロードしてください．
              </p>
            </>
          )}

          {page === 'result' && report && (
            <>
              <div className="result-heading">
                <div className="result-check">
                  {report.status === 'completed' ? <CheckCircle2 size={32} /> : <Activity size={32} />}
                </div>
                <div className="eyebrow">SESSION RECORD</div>
                <h1>
                  {report.status === 'completed'
                    ? '記録が完了しました．'
                    : 'ここまでの記録を保持しています．'}
                </h1>
                <p>
                  {report.participantId} ·{' '}
                  {report.mode === 'practice'
                    ? '練習 · ' + report.plan.tasks[0]?.japaneseName
                    : report.mode === 'sequence'
                      ? '連続実施'
                      : report.plan.tasks[0]?.name}
                </p>
              </div>
              {currentPractice && (
                <section className="practice-actions">
                  <div>
                    <h2>
                      {report.status !== 'completed'
                        ? '練習を中止しました．'
                        : guided && !nextPractice
                          ? '一連の練習が終わりました．'
                          : TASK_MAP[practice.id].name + ' の練習が終わりました．'}
                    </h2>
                    <p>
                      {report.status !== 'completed'
                        ? '中止した練習は，途中終了として記録します．'
                        : nextPractice
                          ? '次は ' + nextPractice.name + ' です．説明を確認してから始めます．'
                          : '本番は自動で始まりません．手順に戻って本番を開始してください．'}
                    </p>
                  </div>
                  <div className="practice-links">
                    <button
                      className="button secondary practice-retry"
                      disabled={starting || !screenFits}
                      onClick={() => (guided ? openPractice(guideIndex) : void begin(true))}
                    >
                      <RotateCcw size={15} />
                      もう一度練習する
                    </button>
                    {guided && nextPractice && report.status === 'completed' ? (
                      <button
                        className="button primary practice-next"
                        onClick={() => openPractice(guideIndex + 1)}
                      >
                        次の練習へ
                        <ArrowRight size={15} />
                      </button>
                    ) : (
                      <button
                        className="button primary practice-return"
                        onClick={() => navigate('instructions')}
                      >
                        本番の手順に戻る
                        <ArrowRight size={15} />
                      </button>
                    )}
                  </div>
                </section>
              )}
              <div className="result-stats">
                <div>
                  <span>記録した試行</span>
                  <strong>
                    {report.trials.length}
                    <small>件</small>
                  </strong>
                </div>
                <div>
                  <span>記録したイベント</span>
                  <strong>
                    {report.events.length}
                    <small>件</small>
                  </strong>
                </div>
                <div>
                  <span>中断のある試行</span>
                  <strong>
                    {report.trials.filter((row) => row.Interrupted === true).length}
                    <small>件</small>
                  </strong>
                </div>
              </div>
              <div className="result-layout">
                <section className="result-detail">
                  <h2>セッションの情報</h2>
                  <dl>
                    <dt>開始時刻</dt>
                    <dd>{report.startRecvJST || '—'}</dd>
                    <dt>終了時刻</dt>
                    <dd>{report.endRecvJST || '未完了'}</dd>
                    <dt>プロトコル</dt>
                    <dd>{report.protocolVersion}</dd>
                    <dt>記録状態</dt>
                    <dd>
                      {report.status === 'completed'
                        ? '完了'
                        : report.status === 'aborted'
                          ? '途中終了'
                          : '未完了の保存記録'}
                    </dd>
                  </dl>
                  <h3>実施した課題</h3>
                  {report.protocolVersion !== PROTOCOL_VERSION && (
                    <p>
                      旧版の記録です．画面とCSVの記号は課題IDから現行版に換算します．元の記録と全記録JSONは変更しません．
                    </p>
                  )}
                  <div className="result-task-list">
                    {report.plan.tasks.map((task) => (
                      <div key={task.id}>
                        <span className={'tiny-domain ' + task.domain}>
                          {task.domain === 'spatial' ? '空間' : '言語'}
                        </span>
                        <strong>
                          {taskCode(task.id)} · {task.name}
                        </strong>
                        <span>{resultCount(report, task)}</span>
                      </div>
                    ))}
                  </div>
                  {report.trials.some((row) => row.Status === 'task_timeout') && (
                    <p className="result-cutoff">
                      Cube
                      Foldingの最後の1問は，課題終了時に回答途中だったため，中断として記録し，採点から除外しました．
                    </p>
                  )}
                </section>
                <section className="result-download">
                  <div className="download-icon">
                    <ArrowDownToLine size={27} />
                  </div>
                  <h2>データを保存する</h2>
                  <p>試行・イベント・区間・集計CSVと全記録JSONをひとつのZIPにまとめます．</p>
                  <DownloadButtons snapshot={report} />
                  <div className="result-format">
                    <code>RecvJST</code>
                    <span>
                      YYYY/MM/DD HH:mm:ss.SSS
                      <br />
                      ブラウザのローカル時刻
                    </span>
                  </div>
                </section>
              </div>
              <Results report={report} />
              <div className="result-navigation">
                {report.mode !== 'practice' &&
                  report.config.settings &&
                  report.protocolVersion === PROTOCOL_VERSION && (
                    <button
                      className="button secondary"
                      onClick={() => {
                        try {
                          setSettings(
                            validateSettings({
                              ...report.config.settings,
                              sessionNumber: report.config.settings!.sessionNumber + 1,
                            }),
                          );
                          setParticipant(report.participantId);
                          navigate('dashboard');
                        } catch {
                          setNotice('設定を再利用できません．');
                        }
                      }}
                    >
                      同じ設定で次の回を準備
                    </button>
                  )}
                <button className="button secondary" onClick={() => navigate('dashboard')}>
                  <ArrowLeft size={16} />
                  課題の選択へ
                </button>
                <button className="text-action" onClick={() => navigate('history')}>
                  実施記録をすべて見る
                  <ArrowRight size={15} />
                </button>
              </div>
            </>
          )}

          {page === 'protocol' && (
            <>
              <div className="page-heading">
                <div>
                  <div className="eyebrow">SESSION PROTOCOL</div>
                  <h1>プロトコル</h1>
                  <p>Cube Foldingは自分のペースで回答します．他の課題は決められた時間で進みます．</p>
                </div>
                <button
                  className="button secondary"
                  onClick={() =>
                    downloadText(
                      JSON.stringify(
                        {
                          protocolVersion: PROTOCOL_VERSION,
                          defaults,
                          orders: ORDERS,
                          restMs: defaults.rest * 1000,
                          restAfterFinalTask: true,
                          sequenceDurationMs: sequenceMs,
                          tasks: TASKS.map((t) => ({ ...t, Task_Code: taskCode(t.id) })),
                        },
                        null,
                        2,
                      ),
                      'task-app_protocol_' + PROTOCOL_VERSION + '.json',
                      'application/json',
                    )
                  }
                >
                  <FileJson size={17} />
                  刺激一覧を保存
                </button>
              </div>
              <div className="protocol-summary">
                <div>
                  <strong>{totalTasksMs / 60000}分</strong>
                  <span>6課題の実施</span>
                </div>
                <span>＋</span>
                <div>
                  <strong>{totalRestMs / 60000 + 15}分</strong>
                  <span>安静6回と順応・ベースライン</span>
                </div>
                <span>＝</span>
                <div>
                  <strong>{sequenceMs / 60000}分</strong>
                  <span>順応・ベースラインを含む標準時間</span>
                </div>
              </div>
              <div className="protocol-table-wrap">
                <table className="protocol-table">
                  <thead>
                    <tr>
                      <th>記号</th>
                      <th>課題</th>
                      <th>試行数</th>
                      <th>時間構成</th>
                      <th>回答</th>
                    </tr>
                  </thead>
                  <tbody>
                    {TASKS.map((task, index) => (
                      <tr key={task.id}>
                        <td>{letters[index]}</td>
                        <td>
                          <strong>{task.name}</strong>
                          <span>{task.japaneseName}</span>
                        </td>
                        <td>{task.selfPaced ? '回答ペースによる' : task.trials.length}</td>
                        <td>
                          {task.selfPaced
                            ? '注視 0.5 s ＋ 回答まで中央提示'
                            : task.trials[0]?.phases
                                .map((phase) => phase.durationMs / 1000 + ' s')
                                .join(' + ')}
                          {task.endPaddingMs ? ' ／ 最後に ' + task.endPaddingMs / 1000 + ' s' : ''}
                        </td>
                        <td>
                          {task.choices.length
                            ? task.choices.map((choice) => choice.keyLabel + ' ' + choice.label).join(' ／ ')
                            : '無発声の想起'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="protocol-notes">
                <section>
                  <h2>
                    <Clock3 size={19} />
                    時刻の記録
                  </h2>
                  <p>
                    <code>RecvJST</code> はイベント発生時のブラウザローカル時刻です．日時を{' '}
                    <code>YYYY/MM/DD HH:mm:ss.SSS</code>{' '}
                    の形式で記録します．試行の開始時刻と回答時刻は別々の列に保存します．
                  </p>
                </section>
                <section>
                  <h2>
                    <Focus size={19} />
                    表示条件
                  </h2>
                  <p>
                    刺激領域は 900 × 480 CSS
                    pxです．同じPC・画面サイズ・表示倍率で実施してください．画面の切り替えやサイズ変更が入った試行には，中断フラグを付けます．
                  </p>
                </section>
              </div>
              <div className="protocol-task-notes">
                {TASKS.map((task) => (
                  <details key={task.id}>
                    <summary>
                      {taskCode(task.id)} · {task.name} の補足
                    </summary>
                    <ul>
                      {task.notes.map((note) => (
                        <li key={note}>{note}</li>
                      ))}
                    </ul>
                  </details>
                ))}
              </div>
            </>
          )}
        </main>
        <footer className="app-footer">
          <span>Task Studio</span>
          <span>Protocol {PROTOCOL_VERSION}</span>
        </footer>
      </div>
    </div>
  );
}
