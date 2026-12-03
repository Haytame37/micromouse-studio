// Accès IndexedDB minimal (aucune dépendance). Les blobs ne passent jamais par localStorage.

const DB_NAME = 'micromouseSlides';
const DB_VERSION = 1;
export const STORE_ASSETS = 'assets';
export const STORE_BLOBS = 'blobs';
export const STORE_THUMBS = 'thumbs';
export const STORE_PROJECT = 'project';

export class StorageError extends Error {
  readonly quota: boolean;
  constructor(message: string, quota = false) {
    super(message);
    this.name = 'StorageError';
    this.quota = quota;
  }
}

let dbPromise: Promise<IDBDatabase> | null = null;

function wrapError(e: unknown): StorageError {
  const name = (e as { name?: string } | null)?.name ?? '';
  if (name === 'QuotaExceededError' || /quota/i.test(String((e as Error)?.message ?? ''))) {
    return new StorageError('Espace de stockage du navigateur plein (quota IndexedDB atteint). Supprime des slides de la bibliothèque ou libère de l\'espace disque.', true);
  }
  return new StorageError(`Erreur de stockage local : ${(e as Error)?.message ?? String(e)}`);
}

export function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new StorageError('IndexedDB n\'est pas disponible dans ce navigateur (navigation privée ?). Les slides ne pourront pas être conservées.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const name of [STORE_ASSETS, STORE_BLOBS, STORE_THUMBS, STORE_PROJECT]) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    req.onerror = () => reject(wrapError(req.error));
    req.onblocked = () => reject(new StorageError('Base locale bloquée par un autre onglet : ferme les autres onglets Micromouse Studio.'));
  });
  dbPromise.catch(() => {
    dbPromise = null;
  });
  return dbPromise;
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(wrapError(tx.error));
    tx.onabort = () => reject(wrapError(tx.error ?? new Error('transaction annulée')));
  });
}

function reqP<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(wrapError(r.error));
  });
}

export async function put(store: string, value: unknown): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(store, 'readwrite');
  tx.objectStore(store).put(value);
  await done(tx);
}

/** Écrit plusieurs enregistrements (éventuellement dans plusieurs stores) dans une seule transaction. */
export async function putMany(entries: Array<{ store: string; value: unknown }>): Promise<void> {
  if (entries.length === 0) return;
  const db = await openDb();
  const stores = [...new Set(entries.map((e) => e.store))];
  const tx = db.transaction(stores, 'readwrite');
  for (const e of entries) tx.objectStore(e.store).put(e.value);
  await done(tx);
}

export async function get<T>(store: string, id: string): Promise<T | undefined> {
  const db = await openDb();
  const tx = db.transaction(store, 'readonly');
  return reqP(tx.objectStore(store).get(id) as IDBRequest<T | undefined>);
}

export async function getAll<T>(store: string): Promise<T[]> {
  const db = await openDb();
  const tx = db.transaction(store, 'readonly');
  return reqP(tx.objectStore(store).getAll() as IDBRequest<T[]>);
}

export async function removeMany(stores: string[], ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const db = await openDb();
  const tx = db.transaction(stores, 'readwrite');
  for (const s of stores) for (const id of ids) tx.objectStore(s).delete(id);
  await done(tx);
}

/** Estimation de l'espace utilisé / disponible (si le navigateur le permet). */
export async function estimate(): Promise<{ usage: number; quota: number } | null> {
  try {
    const e = await navigator.storage?.estimate?.();
    if (!e) return null;
    return { usage: e.usage ?? 0, quota: e.quota ?? 0 };
  } catch {
    return null;
  }
}
