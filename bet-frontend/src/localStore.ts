export interface LocalRecord<T = unknown> {
  id: string;
  kind: 'matches' | 'slip-set' | 'slip-draft' | 'match-template' | 'match-results' | 'calculator' | 'teams' | 'sports';
  createdAt: string;
  updatedAt: string;
  payload: T;
  syncedAt?: string;
  localOnly?: boolean;
}

const LEGACY_DB_NAME = 'bet-tools-local-v1';
let DB_NAME = `${LEGACY_DB_NAME}-anonymous`;
const STORE = 'records';
const MAX_RECORDS = Number(import.meta.env.VITE_LOCAL_RECORD_LIMIT ?? 5000);

function db(name = DB_NAME): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(name, 1);
    open.onupgradeneeded = () => {
      const database = open.result;
      const store = database.createObjectStore(STORE, { keyPath: 'id' });
      store.createIndex('updatedAt', 'updatedAt');
      store.createIndex('syncedAt', 'syncedAt');
    };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error ?? new Error('Could not open local data store'));
  });
}

export async function setStorageScope(accountId: string): Promise<void> {
  const encoded = encodeURIComponent(accountId);
  const nextName = `${LEGACY_DB_NAME}-${encoded}`;
  if (DB_NAME === nextName) return;
  DB_NAME = nextName;
  const scopedDatabase = await db();
  scopedDatabase.close();
  const migrationKey = 'bet-tools-local-migration-owner';
  if (localStorage.getItem(migrationKey)) return;
  const legacy = await db(LEGACY_DB_NAME);
  const rows = await new Promise<LocalRecord[]>((resolve, reject) => {
    const request = legacy.transaction(STORE, 'readonly').objectStore(STORE).getAll();
    request.onsuccess = () => resolve(request.result as LocalRecord[]);
    request.onerror = () => reject(request.error ?? new Error('Could not read previous local data'));
  });
  legacy.close();
  if (rows.length) {
    const destination = await db();
    await new Promise<void>((resolve, reject) => {
      const tx = destination.transaction(STORE, 'readwrite');
      rows.forEach((row) => tx.objectStore(STORE).put(row));
      tx.oncomplete = () => { destination.close(); resolve(); };
      tx.onerror = () => { destination.close(); reject(tx.error ?? new Error('Could not migrate local data')); };
    });
  }
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(LEGACY_DB_NAME);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error ?? new Error('Could not finish local data migration'));
    request.onblocked = () => reject(new Error('Close other Bet Tools tabs to finish moving this device’s existing local data.'));
  });
  localStorage.setItem(migrationKey, accountId);
}

async function transaction<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const database = await db();
  return new Promise((resolve, reject) => {
    const tx = database.transaction(STORE, mode);
    const request = action(tx.objectStore(STORE));
    request.onerror = () => reject(request.error ?? new Error('Local data operation failed'));
    tx.oncomplete = () => {database.close();resolve(request.result);};
    tx.onabort = () => {database.close();reject(tx.error ?? new Error("Local write aborted"));};
    tx.onerror = () => reject(tx.error ?? new Error('Local data transaction failed'));
  });
}

export const allRecords = async (): Promise<LocalRecord[]> =>
  (await transaction('readonly', (store) => store.getAll())) as LocalRecord[];

export async function putRecord<T>(record: LocalRecord<T>): Promise<void> {
  await transaction('readwrite', (store) => store.put(record));
  await pruneRecords();
}

export async function deleteRecord(id: string): Promise<void> {
  await transaction('readwrite', (store) => store.delete(id));
}

export async function markSynced(
    ids: string[],
    syncedAt: string,
    sent: readonly LocalRecord[]
): Promise<void> {
    const versions = new Map(sent.map(r => [r.id, r]));
    const database = await db();

    await new Promise<void>((resolve, reject) => {
        const tx = database.transaction(STORE, 'readwrite');
        const store = tx.objectStore(STORE);

        for (const id of ids) {
            const previous = versions.get(id);
            if (!previous) continue;

            const request = store.get(id);

            request.onsuccess = () => {
                const current = request.result as LocalRecord | undefined;

                if (
                    current &&
                    current.updatedAt === previous.updatedAt &&
                    JSON.stringify(current.payload) ===
                    JSON.stringify(previous.payload)
                ) {
                    store.put({ ...current, syncedAt });
                }
            };
        }

        tx.oncomplete = () => {
            database.close();
            resolve();
        };

        tx.onerror = () => {
            database.close();
            reject(tx.error ?? new Error('Could not mark sync complete'));
        };

        tx.onabort = () => {
            database.close();
            reject(tx.error ?? new Error('Sync transaction aborted'));
        };
    });
}

// Count and delete in the same transaction so a newly edited record cannot
// be removed using an old snapshot. Avoid reading payloads below the limit.
function removeSynced(limit: number): Promise<number> {
  return db().then(database => new Promise<number>((resolve, reject) => {
    const tx = database.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    // Result history has its own lifetime and must not evict ordinary records.
    const changes = store.count(IDBKeyRange.bound('outcome:', 'outcome:\uffff'));
    const legacy = store.count('global-match-results');
    const archive = store.count('outcome-history-cache');
    const count = store.count();
    let removed = 0;
    count.onsuccess = () => {
      const excess = count.result - changes.result - legacy.result - archive.result - limit;
      if (excess <= 0) return;
      const request = store.index('updatedAt').openCursor();
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return;
        const row=cursor.value as LocalRecord;
        if (row.syncedAt && row.kind!=='match-results') {
          cursor.delete();
          removed++;
        }
        if (removed < excess) cursor.continue();
      };
    };
    tx.oncomplete = () => { database.close(); resolve(removed); };
    tx.onabort = () => { database.close(); reject(tx.error ?? new Error('Local cleanup aborted')); };
  }));
}

export const pruneRecords = (): Promise<number> => removeSynced(MAX_RECORDS);
export const clearSynced = (): Promise<number> => removeSynced(0);
