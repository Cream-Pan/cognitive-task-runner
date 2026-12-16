import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { SessionEngine } from '../utils/session';
import type { SessionSnapshot } from '../utils/session';
import { saveSession } from '../utils/storage';
import { PROTOCOL_VERSION, REST_MS } from '../config/protocol';
import type { ResponseValue, TaskDefinition } from '../types';

type View = ReturnType<SessionEngine['view']>;
type Mode = 'single' | 'sequence' | 'practice';

export function useRunner(onComplete: (snapshot: SessionSnapshot) => void) {
  const engine = useRef<SessionEngine | null>(null);
  const raf = useRef(0);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestComplete = useRef(onComplete);
  latestComplete.current = onComplete;
  const [view, setView] = useState<View | null>(null);
  const [storageError, setStorageError] = useState('');
  const [lastSaved, setLastSaved] = useState('');

  const persist = useCallback((immediate = false) => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    const save = () => {
      saveTimer.current = null;
      const current = engine.current;
      if (!current) return;
      const snapshot = current.exportSnapshot();
      void saveSession(snapshot).then(() => {
        setStorageError('');
        setLastSaved(new Date().toLocaleTimeString('ja-JP', { hour12: false }));
      }).catch(() => setStorageError('このブラウザでの自動保存に失敗しました．終了画面からデータをダウンロードしてください．'));
    };
    if (immediate) save(); else saveTimer.current = setTimeout(save, 400);
  }, []);

  const publish = useCallback(() => {
    const current = engine.current;
    if (current) setView(current.view(performance.now()));
  }, []);

  const pause = useCallback((reason = 'manual') => {
    const current = engine.current;
    if (!current || current.state !== 'running') return;
    current.pause(reason, performance.now(), Date.now());
    publish();
    persist(true);
  }, [persist, publish]);

  const resume = useCallback(() => {
    const current = engine.current;
    if (!current || document.hidden) return;
    if (window.innerWidth < 1000 || window.innerHeight < 740) {
      setStorageError('画面を幅 1,000 px・高さ 740 px 以上に広げてから再開してください．');
      return;
    }
    current.resume(performance.now(), Date.now());
    publish();
    persist(true);
  }, [persist, publish]);

  const abort = useCallback(() => {
    const current = engine.current;
    if (!current) return;
    current.abort(performance.now(), Date.now());
    publish();
    persist(true);
  }, [persist, publish]);

  const answer = useCallback((value: ResponseValue, key: string) => {
    const current = engine.current;
    if (current?.answer(value, key, performance.now(), Date.now())) {
      flushSync(publish);
      persist();
    }
  }, [persist, publish]);

  const start = useCallback(async (participantId: string, tasks: TaskDefinition[], mode: Mode, fullscreen: boolean) => {
    cancelAnimationFrame(raf.current);
    if (saveTimer.current) { clearTimeout(saveTimer.current); saveTimer.current = null; }
    if (fullscreen && !document.fullscreenElement && document.documentElement.requestFullscreen) {
      try { await document.documentElement.requestFullscreen(); } catch { /* Normal display remains available. */ }
    }
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const current = new SessionEngine({
      participantId,
      tasks,
      mode,
      restMs: mode === 'sequence' ? REST_MS : 0,
      protocolVersion: PROTOCOL_VERSION,
      environment: {
        viewportWidth: innerWidth,
        viewportHeight: innerHeight,
        devicePixelRatio,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        timezoneOffsetMinutes: new Date().getTimezoneOffset(),
        userAgent: navigator.userAgent,
        fullscreen: Boolean(document.fullscreenElement),
        stimulusWidthCssPx: 900,
        stimulusHeightCssPx: 480,
      },
    });
    engine.current = current;
    setStorageError('');
    setLastSaved('');
    current.start(performance.now(), Date.now());
    flushSync(() => setView(current.view(performance.now())));
    persist(true);
    let lastDraw = -Infinity;
    let lastRevision = current.revision;
    const frame = (now: number) => {
      current.tick(now, Date.now());
      const changed = current.revision !== lastRevision;
      if (changed || now - lastDraw >= 100) {
        flushSync(() => setView(current.view(now)));
        lastDraw = now;
      }
      if (changed) { lastRevision = current.revision; persist(); }
      if (current.state === 'completed' || current.state === 'aborted') {
        persist(true);
        latestComplete.current(current.exportSnapshot());
        if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
        return;
      }
      raf.current = requestAnimationFrame(frame);
    };
    raf.current = requestAnimationFrame(frame);
  }, [persist]);

  useEffect(() => {
    const held = new Set<string>();
    const onKey = (event: KeyboardEvent) => {
      const current = engine.current;
      if (!current || !['running', 'paused'].includes(current.state)) return;
      if (event.repeat || held.has(event.code)) return;
      held.add(event.code);
      if (event.code === 'Space') {
        event.preventDefault();
        if (current.state === 'running') pause('manual');
        return;
      }
      const task = current.view(performance.now()).task;
      const choice = task?.choices.find(item => item.key === event.code);
      if (choice) { event.preventDefault(); answer(choice.value, event.code); }
    };
    const onUp = (event: KeyboardEvent) => { held.delete(event.code); };
    const onBlur = () => { held.clear(); pause('window_blur'); };
    const onVisibility = () => { if (document.hidden) { held.clear(); pause('document_hidden'); } };
    const onResize = () => pause('viewport_resize');
    const onFullscreen = () => { if (!document.fullscreenElement) pause('fullscreen_exit'); };
    const onUnload = (event: BeforeUnloadEvent) => {
      if (engine.current && ['running', 'paused'].includes(engine.current.state)) { event.preventDefault(); event.returnValue = ''; }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', onBlur);
    window.addEventListener('resize', onResize);
    window.addEventListener('beforeunload', onUnload);
    document.addEventListener('visibilitychange', onVisibility);
    document.addEventListener('fullscreenchange', onFullscreen);
    return () => {
      cancelAnimationFrame(raf.current);
      if (saveTimer.current) clearTimeout(saveTimer.current);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('beforeunload', onUnload);
      document.removeEventListener('visibilitychange', onVisibility);
      document.removeEventListener('fullscreenchange', onFullscreen);
    };
  }, [answer, pause]);

  const reset = useCallback(() => { cancelAnimationFrame(raf.current); engine.current = null; setView(null); }, []);
  return { view, start, pause, resume, abort, answer, reset, storageError, lastSaved };
}
