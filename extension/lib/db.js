// Verlauf der Aufnahmen in IndexedDB (gemeinsam für Service Worker und Erweiterungsseiten).

const DB_NAME = 'webshot';
const STORE = 'captures';
const VERSION = 1;
export const MAX_ENTRIES = 30;

let dbPromise = null;

function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: 'id' });
        store.createIndex('createdAt', 'createdAt');
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error);
    };
  });
  return dbPromise;
}

function tx(mode, fn) {
  return open().then(
    (db) =>
      new Promise((resolve, reject) => {
        const t = db.transaction(STORE, mode);
        const store = t.objectStore(STORE);
        let result;
        Promise.resolve(fn(store)).then((r) => (result = r), reject);
        t.oncomplete = () => resolve(result);
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error);
      }),
  );
}

const req = (r) =>
  new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });

/**
 * @param {{raw: Blob, meta: object, settings: object, url: string, title: string, tag: string}} record
 * @returns {Promise<string>} id
 */
export async function addCapture(record) {
  const id = crypto.randomUUID();
  await tx('readwrite', (s) => req(s.put({ ...record, id, createdAt: Date.now() })));
  await prune();
  return id;
}

export function getCapture(id) {
  return tx('readonly', (s) => req(s.get(id)));
}

/** Neueste zuerst. */
export async function listCaptures() {
  const all = await tx('readonly', (s) => req(s.getAll()));
  return all.sort((a, b) => b.createdAt - a.createdAt);
}

export function deleteCapture(id) {
  return tx('readwrite', (s) => req(s.delete(id)));
}

export function updateCapture(id, patch) {
  return tx('readwrite', async (s) => {
    const cur = await req(s.get(id));
    if (cur) await req(s.put({ ...cur, ...patch, id }));
  });
}

async function prune() {
  const all = await listCaptures();
  const old = all.slice(MAX_ENTRIES);
  if (old.length) await tx('readwrite', (s) => Promise.all(old.map((r) => req(s.delete(r.id)))));
}
