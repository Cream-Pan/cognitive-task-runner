import { useCallback, useEffect, useState } from 'react';
import { Activity, ArrowDownToLine, ArrowLeft, ArrowRight, BookOpen, Check, CheckCircle2, ChevronRight, Clock3, FileJson, FlaskConical, Focus, Grid2X2, History, Info, Layers3, Maximize2, Pause, Play, RotateCcw, ShieldCheck, Square, X } from 'lucide-react';
import { TASKS, TASK_MAP, PROTOCOL_VERSION, REST_MS, clock, createPracticeTask } from './config/protocol';
import { TaskPreview } from './components/TaskPreview';
import { SpatialStimulus } from './tasks/SpatialStimulus';
import { LanguageStimulus } from './tasks/LanguageStimulus';
import { useRunner } from './hooks/useRunner';
import { loadSessions } from './utils/storage';
import { downloadText, exportEventsCsv, exportTrialsCsv } from './utils/export';
import { downloadBundle } from './utils/bundle';
import type { SessionSnapshot } from './utils/session';
import type { TaskDefinition, TaskId } from './types';

type Page = 'dashboard' | 'history' | 'protocol' | 'instructions' | 'practice' | 'run' | 'result';
type Mode = 'single' | 'sequence' | 'practice';

const totalTasksMs = TASKS.reduce((sum, task) => sum + task.durationMs, 0);
const totalRestMs = TASKS.length * REST_MS;
const sequenceMs = totalTasksMs + totalRestMs;

function trialCount(task: TaskDefinition) {
  if (task.selfPaced) return '自分のペースで回答';
  const unit = task.id === 'letter-fluency' ? '文字' : task.id === 'verb-generation' ? '語' : '試行';
  return `${task.trials.length} ${unit}`;
}

function resultCount(snapshot: SessionSnapshot, task: TaskDefinition) {
  const rows = snapshot.trials.filter(row => row.Task_ID === task.id);
  if (!task.selfPaced) return `${rows.length} / ${task.trials.length} 試行`;
  return `回答 ${rows.filter(row => row.Response).length} 問`;
}

function practiceCount(task: TaskDefinition) {
  const unit = task.id === 'letter-fluency' ? '文字' : task.id === 'verb-generation' ? '語' : '問';
  return task.trials.length + unit;
}

function practiceTime(task: TaskDefinition) {
  return task.selfPaced ? '時間制限なし' : task.durationMs / 1000 + '秒';
}

function InstructionCard({ task, index, practice = false }: { task: TaskDefinition; index: number; practice?: boolean }) {
  return <section className="instruction-card">
    <div className="instruction-card-heading">
      <span className={'step-circle ' + task.domain}>{String(index + 1).padStart(2, '0')}</span>
      <div><h2>{practice ? TASK_MAP[task.id].name : task.name}</h2>
        <p>{task.japaneseName} · {practice ? practiceCount(task) + ' · ' + practiceTime(task) : trialCount(task) + ' · 5分'}</p>
      </div>
    </div>
    <ul>{task.instructions.map(text => <li key={text}>{text}</li>)}</ul>
    {task.choices.length > 0
      ? <div className="instruction-keys">{task.choices.map(choice =>
          <span key={choice.value}><kbd>{choice.keyLabel}</kbd>{choice.label}</span>)}</div>
      : <div className="covert-instruction">声を出さずに想起します．ボタン操作はありません．</div>}
  </section>;
}

function PracticeSteps({ index }: { index: number }) {
  return <ol className="practice-steps" aria-label="練習の順番">{TASKS.map((task, i) =>
    <li key={task.id} aria-current={i === index ? 'step' : undefined} className={i < index ? 'done' : ''}>
      <span>{i < index ? <Check size={14} /> : i + 1}</span>
      <strong>{task.name}</strong>
    </li>)}</ol>;
}

function Brand() {
  return <div className="brand"><div className="brand-mark">T</div><div><strong>Task Studio</strong><span>Cognitive research tools</span></div></div>;
}

function DownloadButtons({ snapshot }: { snapshot: SessionSnapshot }) {
  const prefix = snapshot.sessionId.replace(/[^a-zA-Z0-9_\-]/g, '_');
  return <div className="download-actions">
    <button className="button primary" onClick={() => downloadBundle(snapshot)}><ArrowDownToLine size={17} />データ一式を保存 <span className="button-tag">ZIP</span></button>
    <div className="download-individual">
      <button onClick={() => downloadText(exportTrialsCsv(snapshot), prefix + '_trials.csv', 'text/csv;charset=utf-8')}>試行CSV</button>
      <button onClick={() => downloadText(exportEventsCsv(snapshot), prefix + '_events.csv', 'text/csv;charset=utf-8')}>イベントCSV</button>
      <button onClick={() => downloadText(JSON.stringify(snapshot, null, 2), prefix + '_session.json', 'application/json')}>全記録JSON</button>
    </div>
  </div>;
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

export default function App() {
  const [page, setPage] = useState<Page>('dashboard');
  const [selected, setSelected] = useState<TaskId>('landmark');
  const [mode, setMode] = useState<'single' | 'sequence'>('single');
  const [participant, setParticipant] = useState('');
  const [fullscreen, setFullscreen] = useState(true);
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
  const chosenTasks = mode === 'sequence' ? TASKS : [selectedTask];
  const guided = guideIndex !== null;
  const practice = createPracticeTask(guided ? TASKS[guideIndex] : selectedTask, guided);
  const nextPractice = guided ? TASKS[guideIndex + 1] : undefined;
  const screenFits = viewport.width >= 1000 && viewport.height >= 740;
  const plannedMs = mode === 'sequence' ? sequenceMs : selectedTask.durationMs;

  const refreshRecords = useCallback(() => {
    void loadSessions().then(saved => setRecords(existing => {
      const merged = new Map(saved.map(item => [item.sessionId, item]));
      for (const item of existing) {
        const stored = merged.get(item.sessionId);
        if (!stored || item.updatedEpochMs >= stored.updatedEpochMs) merged.set(item.sessionId, item);
      }
      return [...merged.values()].sort((a, b) => b.updatedEpochMs - a.updatedEpochMs);
    })).catch(() => setNotice('保存履歴を読み込めませんでした．新しい実施は可能です．終了時にデータを保存してください．'));
  }, []);
  const onComplete = useCallback((snapshot: SessionSnapshot) => {
    setReport(snapshot);
    setRecords(existing => [snapshot, ...existing.filter(item => item.sessionId !== snapshot.sessionId)]);
    setAbortDialog(false);
    setPage('result');
  }, []);
  const runner = useRunner(onComplete);

  useEffect(() => { refreshRecords(); }, [refreshRecords]);
  useEffect(() => {
    const resize = () => setViewport({ width: innerWidth, height: innerHeight });
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);

  useEffect(() => { window.scrollTo(0, 0); }, [page, guideIndex]);

  function openPractice(index: number) {
    runner.reset();
    setGuideIndex(index);
    setNotice('');
    setPage('practice');
  }

  async function begin(isPractice = false) {
    if (starting) return;
    if (!participant.trim()) { setNotice('参加者IDを入力してください．'); return; }
    if (!screenFits) { setNotice('実施には幅 1,000 px・高さ 740 px 以上の画面が必要です．画面を広げてください．'); return; }
    const tasks = isPractice ? [practice] : chosenTasks;
    const nextMode = isPractice ? 'practice' : mode;
    setStarting(true);
    setNotice('');
    setRunTasks(tasks);
    setRunMode(nextMode);
    setPage('run');
    try { await runner.start(participant.trim(), tasks, nextMode, fullscreen); }
    catch (error) { setPage(guided ? 'practice' : 'instructions'); setNotice('開始できませんでした．' + (error instanceof Error ? error.message : String(error))); }
    finally { setStarting(false); }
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
    const isRest = view?.phase?.kind === 'rest';
    const isPaused = view?.status === 'paused';
    const task = view?.task ?? null;
    const nextTask = view ? runTasks[view.taskIndex + 1] : null;
    const isFinalRest = isRest && view?.isFinalRest;
    const showTiming = view && (isRest || (task && !task.selfPaced));
    const remaining = isRest ? view?.restRemainingMs : view?.taskRemainingMs;
    return <div className={'run-shell' + (isRest ? ' is-rest' : '')}>
      <header className="run-topbar"><Brand /><div className="run-session-label"><span className="status-dot" />{runMode === 'practice' ? (guided ? '練習 ' + (guideIndex + 1) + ' / 6' : '個別練習') : runMode === 'sequence' ? '連続実施' : '個別実施'}<span className="run-participant">{participant}</span></div><div className="run-tools"><button className="icon-text" onClick={() => runner.pause('manual')} disabled={Boolean(isPaused)}><Pause size={16} />一時停止</button><button className="icon-text muted" onClick={() => { runner.pause('abort_dialog'); setAbortDialog(true); }}><Square size={14} />中止</button></div></header>
      <div className="run-meta">
        <div>
          <span className="eyebrow">{isRest ? 'REST' : runMode === 'practice' ? 'PRACTICE' : 'TASK ' + String((view?.taskIndex ?? 0) + 1).padStart(2, '0')}</span>
          <h1>{isFinalRest ? '最後の休憩です．' : isRest ? '次の課題まで，ひと休み．' : task ? TASK_MAP[task.id].name : '準備しています'}</h1>
          <p>{isRest ? '中央の＋を見ながら，静かにお待ちください．' : task?.japaneseName}</p>
        </div>
        {showTiming && <div className="run-timing">
          <span>{isRest ? '休憩の残り時間' : '課題の残り時間'}</span>
          <strong>{clock(remaining ?? 0)}</strong>
          <small>{isFinalRest ? '経過観察' : isRest ? '次：' + nextTask?.name : '試行 ' + Math.min(view.trialIndex + 1, task?.trials.length ?? 0) + ' / ' + (task?.trials.length ?? '—')}</small>
        </div>}
      </div>
      <main className="run-stimulus-wrap">
        <div className="phase-indicator"><span>{phaseLabel(view?.phase?.kind, task)}</span>{runMode === 'practice' && <span className="practice-pill">練習記録</span>}</div>
        <div className="stimulus-stage" data-testid="stimulus-stage" data-task={task?.id} data-phase={view?.phase?.kind}>
          {!view && <span className="preparing-text">開始しています…</span>}
          {view && !isPaused && (isRest || (!view.trial && view.phase?.kind === 'fixation')) && <div className="fixation">＋</div>}
          {view && !isPaused && !isRest && view.trial && view.phase && (task?.domain === 'spatial' ? <SpatialStimulus trial={view.trial} phase={view.phase} /> : <LanguageStimulus trial={view.trial} phase={view.phase} />)}
          {isPaused && <div className="pause-panel"><div className="pause-icon"><Pause size={28} /></div><h2>一時停止しています</h2><p>{view?.pausedReason === 'manual' || view?.pausedReason === 'abort_dialog' ? '準備ができたら，再開してください．' : '画面の切り替え・表示状態の変化を検出しました．'}</p><small>中断した試行はログに記録します．</small><button className="button primary" onClick={() => { if (!abortDialog) runner.resume(); }} disabled={abortDialog || !screenFits}><Play size={16} />再開する</button></div>}
        </div>
        <div className="response-zone">
          {!isRest && task?.choices.length ? <><div className="response-buttons">{task.choices.map(choice => <button key={choice.value} className="response-button" disabled={!view?.canAnswer} onClick={() => runner.answer(choice.value, 'pointer')}><kbd>{choice.keyLabel}</kbd><span>{choice.label}</span></button>)}</div><span className="response-hint">{view?.answered ? '回答を記録しました' : view?.canAnswer ? 'ボタンまたはキーボードで回答してください' : '次の提示をお待ちください'}</span></> : <div className="covert-hint">{isFinalRest ? 'この休憩が終わると，すべての記録が完了します．' : isRest ? '休憩が終わると，次の課題が自動で始まります．' : '声を出さず，頭の中で回答してください．'}</div>}
        </div>
      </main>
      <footer className="run-footer">
        {showTiming && <div className="run-progress"><span style={{ width: view.progress * 100 + '%' }} /></div>}
        <span>{runner.storageError || (runner.lastSaved ? 'このブラウザに記録中' : '記録を開始しています')}</span>
        {showTiming && <span>全体の残り {clock(view.sessionRemainingMs)}</span>}
      </footer>
      {abortDialog && <div className="modal-backdrop"><section className="modal" role="dialog" aria-modal="true" aria-labelledby="abort-title"><h2 id="abort-title">今回の実施を終了しますか？</h2><p>ここまでの試行とイベントを保存し，結果画面へ移動します．</p><div className="modal-actions"><button className="button secondary" onClick={() => { setAbortDialog(false); runner.resume(); }}>課題に戻る</button><button className="button danger" onClick={() => runner.abort()}>終了して保存へ</button></div></section></div>}
    </div>;
  }

  // Only the just-finished session can advance the current practice.
  const currentPractice = report?.mode === 'practice' && runner.view?.sessionId === report.sessionId;
  return <div className="app-shell min-h-screen">
    <aside className="sidebar"><Brand /><div className="workspace-label">実験ワークスペース</div><nav aria-label="メインナビゲーション"><button className={['dashboard', 'instructions', 'practice'].includes(page) ? 'active' : ''} onClick={() => navigate('dashboard')}><Grid2X2 size={18} />課題を選ぶ</button><button className={page === 'history' || page === 'result' ? 'active' : ''} onClick={() => navigate('history')}><History size={18} />実施記録<span className="nav-count">{records.length}</span></button><button className={page === 'protocol' ? 'active' : ''} onClick={() => navigate('protocol')}><BookOpen size={18} />プロトコル</button></nav><div className="sidebar-bottom"><div className="local-mark"><ShieldCheck size={18} /><span>ブラウザ内に記録</span></div><p>刺激と実施順序を固定した<br />研究用の課題アプリです．</p><span className="sidebar-version">PROTOCOL {PROTOCOL_VERSION}</span></div></aside>
    <div className="main-shell"><header className="topbar"><div className="breadcrumbs">Research tools<ChevronRight size={13} /><strong>Task Studio</strong></div><span className="protocol-badge"><span />固定プロトコル</span></header><main className="content">
      {(notice || runner.storageError) && <div className="notice" role="alert"><Info size={18} /><span>{notice || runner.storageError}</span><button aria-label="閉じる" onClick={() => setNotice('')}><X size={15} /></button></div>}

      {page === 'dashboard' && <><div className="page-heading"><div><div className="eyebrow">COGNITIVE TASKS</div><h1>6つの課題を，ひとつの流れで．</h1><p>空間と言語の課題を選び，同じ条件で実施・記録します．</p></div><div className="heading-symbol"><Focus size={28} /></div></div><div className="dashboard-layout"><div><div className="stat-strip"><div><Layers3 size={19} /><strong>6<span>課題</span></strong><small>空間 3 ／ 言語 3</small></div><div><Clock3 size={19} /><strong>5<span>分 / 課題</span></strong><small>各課題 300 秒</small></div><div><Pause size={19} /><strong>3<span>分 / 休憩</span></strong><small>連続実施の各課題後</small></div></div><div className="section-title"><h2>課題ライブラリ</h2><span>選択した課題の手順を確認できます</span></div><div className="task-grid">{TASKS.map((task, index) => <button key={task.id} className={'task-card ' + task.domain + (selected === task.id ? ' selected' : '')} onClick={() => setSelected(task.id)} aria-pressed={selected === task.id}><div className="card-topline"><span className="task-number">{String(index + 1).padStart(2, '0')}</span><span className="domain-pill">{task.domain === 'spatial' ? '空間課題' : '言語課題'}</span><span className="card-select">{selected === task.id && <Check size={13} />}</span></div><div className="task-preview"><TaskPreview id={task.id} /></div><div className="task-card-copy"><h3>{task.name}</h3><h4>{task.japaneseName}</h4><p>{task.description}</p></div><div className="task-card-bottom"><span><Clock3 size={13} />5分</span><span>{trialCount(task)}</span><ArrowRight size={16} /></div></button>)}</div><div className="adaptation-note"><Info size={17} /><p><strong>順応は実施前に10分間，アプリの計時外で行います．</strong><span>連続実施は最終課題後の3分間の休憩を含めて{sequenceMs / 60000}分，順応を合わせて{sequenceMs / 60000 + 10}分です．</span></p></div></div>
      <aside className="setup-panel"><div className="panel-eyebrow">SESSION SETUP</div><h2>今回の実施</h2><label className="field-label" htmlFor="participant-id">参加者ID</label><input id="participant-id" className="text-input" placeholder="例：P001" value={participant} maxLength={80} onChange={event => setParticipant(event.target.value)} autoComplete="off" /><span className="field-hint">CSV・JSONに記録する識別子です</span><div className="field-label mode-label">実施モード</div><div className="segmented"><button className={mode === 'single' ? 'active' : ''} onClick={() => setMode('single')}>個別</button><button className={mode === 'sequence' ? 'active' : ''} onClick={() => setMode('sequence')}>6課題を連続</button></div><div className="selected-summary">{mode === 'single' ? <><span className={'tiny-domain ' + selectedTask.domain}>{selectedTask.domain === 'spatial' ? '空間課題' : '言語課題'}</span><h3>{selectedTask.name}</h3><p>{selectedTask.japaneseName}</p></> : <><span className="tiny-domain spatial">固定の実施順序</span><ol className="sequence-list">{TASKS.map(task => <li key={task.id}>{task.name}</li>)}</ol></>}</div><div className="duration-row"><span>予定時間</span><strong>{clock(plannedMs)}</strong></div><label className="checkbox-row"><input type="checkbox" checked={fullscreen} onChange={event => setFullscreen(event.target.checked)} /><Maximize2 size={15} /><span>開始時に全画面表示</span></label><button className="button primary start-button" onClick={() => { if (!participant.trim()) { setNotice('参加者IDを入力してください．'); document.getElementById('participant-id')?.focus(); } else { setNotice(''); setPage('instructions'); } }}>手順を確認する<ArrowRight size={17} /></button><p className="setup-footnote">{mode === 'sequence' ? '次の画面で6課題を順に練習できます．' : '次の画面でこの課題を練習できます．'}</p>{!screenFits && <div className="screen-note">実施時は画面を 1,000 × 740 px 以上に広げてください．</div>}<div className="setup-divider" /><div className="export-preview"><FileJson size={20} /><div><strong>CSV + JSON</strong><span>試行・イベント・全記録を保存</span></div></div></aside></div></>}

      {page === 'instructions' && <>
        <button className="back-link" onClick={() => navigate('dashboard')}><ArrowLeft size={16} />課題の選択に戻る</button>
        <div className="page-heading"><div>
          <div className="eyebrow">BEFORE YOU START</div>
          <h1>実施の手順を確認します．</h1>
          <p>{mode === 'sequence' ? '本番は6課題を表示順に実施します．最後の課題を含め，各課題の後に3分間の休憩があります．' : selectedTask.name + ' の操作を確認してから開始してください．'}</p>
        </div></div>
        <div className="instructions-layout">
          <div className="instruction-list">{chosenTasks.map((task, index) =>
            <InstructionCard task={task} index={index} key={task.id} />)}</div>
          <aside className="preflight-panel">
            <section className="practice-entry">
              <h2><FlaskConical size={18} />練習</h2>
              <p>{mode === 'sequence'
                ? '課題ごとに操作を確認します．練習中の休憩はなく，本番は自動で始まりません．'
                : practiceCount(practice) + ' · ' + practiceTime(practice) + '．本番とは別の問題を使います．'}</p>
              <button className="button secondary practice-button" disabled={!screenFits || starting}
                onClick={() => mode === 'sequence' ? openPractice(0) : void begin(true)}>
                {mode === 'sequence' ? '6課題を順に練習する' : '先に練習する（' + practiceCount(practice) + '）'}<ArrowRight size={15} />
              </button>
            </section>
            <h2>本番の準備</h2>
            <p>本番の前に，10分間の順応を済ませてください．</p>
            <dl><dt>参加者ID</dt><dd>{participant}</dd><dt>予定時間</dt><dd>{plannedMs / 60000}分</dd><dt>表示</dt><dd>{fullscreen ? '全画面' : 'ウィンドウ'}</dd></dl>
            <p className="preflight-hint">タブの切り替えや画面サイズの変更を検出すると，一時停止します．</p>
            <button className="button primary" disabled={!screenFits || starting} onClick={() => void begin()}>
              <Play size={17} />{starting ? '準備中…' : '課題を開始する'}</button>
            {!screenFits && <div className="screen-note">画面を 1,000 × 740 px 以上に広げてください．</div>}
          </aside>
        </div>
      </>}

      {page === 'practice' && guided && <>
        <button className="back-link" onClick={() => navigate('instructions')}><ArrowLeft size={16} />練習を終了して本番の手順に戻る</button>
        <div className="page-heading"><div>
          <div className="eyebrow">PRACTICE · {guideIndex + 1} / {TASKS.length}</div>
          <h1>{TASKS[guideIndex].japaneseName}の練習</h1>
          <p>操作を確認してから始めてください．練習後は，この課題を繰り返すこともできます．</p>
        </div></div>
        <PracticeSteps index={guideIndex} />
        <div className="instructions-layout guided-layout">
          <InstructionCard task={practice} index={guideIndex} practice />
          <aside className="preflight-panel">
            <h2>練習の準備</h2>
            <dl><dt>参加者ID</dt><dd>{participant}</dd><dt>練習量</dt><dd>{practiceCount(practice)}</dd><dt>練習時間</dt><dd>{practiceTime(practice)}</dd></dl>
            <p className="preflight-hint">練習の記録は本番と分けて保存します．</p>
            <button className="button primary practice-start" disabled={!screenFits || starting} onClick={() => void begin(true)}>
              <Play size={17} />{starting ? '準備中…' : '練習を開始する'}</button>
            {!screenFits && <div className="screen-note">画面を 1,000 × 740 px 以上に広げてください．</div>}
          </aside>
        </div>
      </>}

      {page === 'history' && <><div className="page-heading"><div><div className="eyebrow">SESSION HISTORY</div><h1>実施記録</h1><p>このブラウザに保存した記録を確認し，CSV・JSONで取り出せます．</p></div><button className="button secondary" onClick={refreshRecords}><RotateCcw size={16} />更新</button></div>{records.length ? <div className="record-list">{records.map(item => <section className="record-card" key={item.sessionId}><div className="record-icon"><History size={22} /></div><div className="record-description"><span>{item.startRecvJST || '開始時刻なし'}</span><h2>{item.participantId}<small>{item.mode === 'practice' ? '練習 · ' + item.plan.tasks[0]?.japaneseName : item.mode === 'sequence' ? '連続実施' : item.plan.tasks[0]?.name}</small></h2><p>{item.trials.length} 試行を記録 · {item.status === 'completed' ? '完了' : item.status === 'aborted' ? '途中終了' : '未完了'}</p></div><button className="button secondary" onClick={() => { setReport(item); setPage('result'); }}>記録を開く<ChevronRight size={16} /></button></section>)}</div> : <div className="empty-state"><History size={38} /><h2>まだ実施記録がありません</h2><p>課題を実施すると，ここに記録が表示されます．</p><button className="button primary" onClick={() => setPage('dashboard')}>課題を選ぶ<ArrowRight size={16} /></button></div>}<p className="history-note">保存先は，このブラウザです．別のPC・ブラウザで使う場合やブラウザのデータを削除する前に，記録をダウンロードしてください．</p></>}

      {page === 'result' && report && <><div className="result-heading"><div className="result-check">{report.status === 'completed' ? <CheckCircle2 size={32} /> : <Activity size={32} />}</div><div className="eyebrow">SESSION RECORD</div><h1>{report.status === 'completed' ? '記録が完了しました．' : 'ここまでの記録を保持しています．'}</h1><p>{report.participantId} · {report.mode === 'practice' ? '練習 · ' + report.plan.tasks[0]?.japaneseName : report.mode === 'sequence' ? '6課題の連続実施' : report.plan.tasks[0]?.name}</p></div>
        {currentPractice && <section className="practice-actions">
          <div>
            <h2>{report.status !== 'completed' ? '練習を中止しました．'
              : guided && !nextPractice ? '6課題の練習が終わりました．' : TASK_MAP[practice.id].name + ' の練習が終わりました．'}</h2>
            <p>{report.status !== 'completed' ? '中止した練習は，途中終了として記録します．'
              : nextPractice ? '次は ' + nextPractice.name + ' です．説明を確認してから始めます．'
              : '本番は自動で始まりません．順応を済ませてから本番を開始してください．'}</p>
          </div>
          <div className="practice-links">
            <button className="button secondary practice-retry" disabled={starting || !screenFits} onClick={() => guided ? openPractice(guideIndex) : void begin(true)}>
              <RotateCcw size={15} />もう一度練習する</button>
            {guided && nextPractice && report.status === 'completed'
              ? <button className="button primary practice-next" onClick={() => openPractice(guideIndex + 1)}>次の練習へ<ArrowRight size={15} /></button>
              : <button className="button primary practice-return" onClick={() => navigate('instructions')}>本番の手順に戻る<ArrowRight size={15} /></button>}
          </div>
        </section>}
        <div className="result-stats"><div><span>記録した試行</span><strong>{report.trials.length}<small>件</small></strong></div><div><span>記録したイベント</span><strong>{report.events.length}<small>件</small></strong></div><div><span>中断のある試行</span><strong>{report.trials.filter(row => row.Interrupted === true).length}<small>件</small></strong></div></div><div className="result-layout"><section className="result-detail"><h2>セッションの情報</h2><dl><dt>開始時刻</dt><dd>{report.startRecvJST || '—'}</dd><dt>終了時刻</dt><dd>{report.endRecvJST || '未完了'}</dd><dt>プロトコル</dt><dd>{report.protocolVersion}</dd><dt>記録状態</dt><dd>{report.status === 'completed' ? '完了' : report.status === 'aborted' ? '途中終了' : '未完了の保存記録'}</dd></dl><h3>実施した課題</h3><div className="result-task-list">{report.plan.tasks.map(task => <div key={task.id}><span className={'tiny-domain ' + task.domain}>{task.domain === 'spatial' ? '空間' : '言語'}</span><strong>{task.name}</strong><span>{resultCount(report, task)}</span></div>)}</div>
        {report.trials.some(row => row.Status === 'task_timeout') && <p className="result-cutoff">Cube Foldingの最後の1問は，課題終了時に回答途中だったため，中断として記録し，採点から除外しました．</p>}
      </section><section className="result-download"><div className="download-icon"><ArrowDownToLine size={27} /></div><h2>データを保存する</h2><p>試行CSV・イベントCSV・全記録JSONをひとつのZIPにまとめます．</p><DownloadButtons snapshot={report} /><div className="result-format"><code>RecvJST</code><span>YYYY/MM/DD HH:mm:ss.SSS<br />ブラウザのローカル時刻</span></div></section></div><div className="result-navigation"><button className="button secondary" onClick={() => navigate('dashboard')}><ArrowLeft size={16} />課題の選択へ</button><button className="text-action" onClick={() => navigate('history')}>実施記録をすべて見る<ArrowRight size={15} /></button></div></>}

      {page === 'protocol' && <><div className="page-heading"><div><div className="eyebrow">SESSION PROTOCOL</div><h1>プロトコル</h1><p>Cube Foldingは自分のペースで回答します．他の課題は決められた時間で進みます．</p></div><button className="button secondary" onClick={() => downloadText(JSON.stringify({ protocolVersion: PROTOCOL_VERSION, restMs: REST_MS, restAfterFinalTask: true, sequenceDurationMs: sequenceMs, tasks: TASKS }, null, 2), 'task-app_protocol_' + PROTOCOL_VERSION + '.json', 'application/json')}><FileJson size={17} />刺激一覧を保存</button></div><div className="protocol-summary"><div><strong>{totalTasksMs / 60000}分</strong><span>6課題の実施</span></div><span>＋</span><div><strong>{totalRestMs / 60000}分</strong><span>最終課題後を含む6回の休憩</span></div><span>＝</span><div><strong>{sequenceMs / 60000}分</strong><span>順応を含めて{sequenceMs / 60000 + 10}分</span></div></div><div className="protocol-table-wrap"><table className="protocol-table"><thead><tr><th>順序</th><th>課題</th><th>試行数</th><th>時間構成</th><th>回答</th></tr></thead><tbody>{TASKS.map((task, index) => <tr key={task.id}><td>{String(index + 1).padStart(2, '0')}</td><td><strong>{task.name}</strong><span>{task.japaneseName}</span></td><td>{task.selfPaced ? '回答ペースによる' : task.trials.length}</td><td>{task.selfPaced ? '注視 0.5 s ＋ 回答まで中央提示' : task.trials[0]?.phases.map(phase => phase.durationMs / 1000 + ' s').join(' + ')}{task.endPaddingMs ? ' ／ 最後に ' + task.endPaddingMs / 1000 + ' s' : ''}</td><td>{task.choices.length ? task.choices.map(choice => choice.keyLabel + ' ' + choice.label).join(' ／ ') : '無発声の想起'}</td></tr>)}</tbody></table></div><div className="protocol-notes"><section><h2><Clock3 size={19} />時刻の記録</h2><p><code>RecvJST</code> はイベント発生時のブラウザローカル時刻です．日時を <code>YYYY/MM/DD HH:mm:ss.SSS</code> の形式で記録します．試行の開始時刻と回答時刻は別々の列に保存します．</p></section><section><h2><Focus size={19} />表示条件</h2><p>刺激領域は 900 × 480 CSS pxです．同じPC・画面サイズ・表示倍率で実施してください．画面の切り替えやサイズ変更が入った試行には，中断フラグを付けます．</p></section></div><div className="protocol-task-notes">{TASKS.map(task => <details key={task.id}><summary>{task.name} の補足</summary><ul>{task.notes.map(note => <li key={note}>{note}</li>)}</ul></details>)}</div></>}
    </main><footer className="app-footer"><span>Task Studio</span><span>Protocol {PROTOCOL_VERSION}</span></footer></div>
  </div>;
}
