// Groove library storage. IndexedDB in the app; an in-memory store with the
// same async interface for tests and as a fallback when IndexedDB is
// unavailable (then nothing survives a reload, and the app says so).
//
// Store interface: list() → records, get(id), put(record), delete(id).

const DB_NAME = 'groove-studio';
const DB_VERSION = 1;
const GROOVES = 'grooves';

function promisify(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** Open (creating/upgrading if needed) the IndexedDB groove store. */
async function openIdbStore(idb = globalThis.indexedDB) {
  if (!idb) throw new Error('IndexedDB is not available');
  const open = idb.open(DB_NAME, DB_VERSION);
  open.onupgradeneeded = () => {
    const db = open.result;
    if (!db.objectStoreNames.contains(GROOVES)) {
      db.createObjectStore(GROOVES, { keyPath: 'id' }).createIndex('updatedAt', 'updatedAt');
    }
  };
  const db = await promisify(open);

  const run = (mode, fn) =>
    new Promise((resolve, reject) => {
      const tx = db.transaction(GROOVES, mode);
      const result = fn(tx.objectStore(GROOVES));
      tx.oncomplete = () => resolve(result.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });

  return {
    persistent: true,
    list: () => run('readonly', (s) => s.getAll()),
    get: (id) => run('readonly', (s) => s.get(id)),
    put: (record) => run('readwrite', (s) => s.put(record)).then(() => record),
    delete: (id) => run('readwrite', (s) => s.delete(id)),
  };
}

export function createMemoryStore(initial = []) {
  const records = new Map(initial.map((r) => [r.id, structuredClone(r)]));
  return {
    persistent: false,
    list: async () => [...records.values()].map((r) => structuredClone(r)),
    get: async (id) => (records.has(id) ? structuredClone(records.get(id)) : undefined),
    put: async (record) => {
      records.set(record.id, structuredClone(record));
      return record;
    },
    delete: async (id) => {
      records.delete(id);
    },
  };
}

/** The best available store: IndexedDB, else in-memory. */
export async function openStore() {
  try {
    return await openIdbStore();
  } catch (error) {
    console.warn('Groove library: IndexedDB unavailable, using memory only.', error);
    return createMemoryStore();
  }
}
