import type { SessionSnapshot } from './session';

const DATABASE = 'xlab-task-studio';
const STORE = 'sessions';
let databasePromise: Promise<IDBDatabase> | null = null;
let writeQueue: Promise<void> = Promise.resolve();

function database(): Promise<IDBDatabase> {
  if (databasePromise) return databasePromise;
  databasePromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('このブラウザでは端末内保存を利用できません．CSV／JSONをダウンロードしてください．'));
      return;
    }
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: 'sessionId' });
        store.createIndex('updatedEpochMs', 'updatedEpochMs');
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => { db.close(); databasePromise = null; };
      resolve(db);
    };
    request.onerror = () => reject(request.error ?? new Error('端末内保存を開けませんでした．'));
    request.onblocked = () => reject(new Error('別のタブが端末内保存の更新を保留しています．'));
  });
  databasePromise.catch(() => { databasePromise = null; });
  return databasePromise;
}

/** Serialize writes so an older in-flight snapshot cannot replace a newer one. */
export function saveSession(snapshot: SessionSnapshot): Promise<void> {
  const copy = structuredClone(snapshot);
  const job = writeQueue.catch(() => undefined).then(async () => {
    const db = await database();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(copy);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('端末内保存に失敗しました．CSV／JSONをダウンロードしてください．'));
      tx.onabort = () => reject(tx.error ?? new Error('端末内保存を完了できませんでした．'));
    });
  });
  writeQueue = job;
  return job;
}

export async function loadSessions(): Promise<SessionSnapshot[]> {
  await writeQueue.catch(() => undefined);
  const db = await database();
  return new Promise<SessionSnapshot[]>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const request = tx.objectStore(STORE).getAll();
    let result: SessionSnapshot[] = [];
    request.onsuccess = () => { result = request.result as SessionSnapshot[]; };
    tx.oncomplete = () => resolve(result.sort((a, b) => b.updatedEpochMs - a.updatedEpochMs));
    tx.onerror = () => reject(tx.error ?? request.error ?? new Error('保存済み記録を読み込めませんでした．'));
    tx.onabort = () => reject(tx.error ?? new Error('保存済み記録の読み込みを完了できませんでした．'));
  });
}

export function clearSession(sessionId: string): Promise<void> {
  const job = writeQueue.catch(() => undefined).then(async () => {
    const db = await database();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(sessionId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('保存済み記録を削除できませんでした．'));
      tx.onabort = () => reject(tx.error ?? new Error('保存済み記録の削除を完了できませんでした．'));
    });
  });
  writeQueue = job;
  return job;
}
