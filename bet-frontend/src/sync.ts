import { allRecords, markSynced, type LocalRecord } from './localStore';

const API = '/api';
const MAX_COMPRESSED_BYTES = 10 * 1024 * 1024;
const MAX_EXPANDED_BYTES = 50 * 1024 * 1024;
const MAX_RECORDS_PER_BATCH = 100;
const now = (): string => new Date().toISOString();
const uuid = (): string => crypto.randomUUID();
const syncable = (record: LocalRecord): boolean => (!record.localOnly || record.kind === 'match-template') && record.id !== 'matches-current';

function clientId(): string {
  const key = `bet:client-id:${localStorage.getItem('bet:active-account') ?? 'anonymous'}`;
  let value = localStorage.getItem(key);
  if (!value) { value = uuid(); localStorage.setItem(key, value); }
  return value;
}

async function gzip(text: string): Promise<Blob> {
  if (typeof CompressionStream === 'undefined') throw new Error('This browser does not support gzip sync.');
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Response(stream).blob();
}

export interface SyncStatus { queued: number; lastSyncAt: string | null; running: boolean; }
let lastSyncAt: string | null = null;
let running = false;
const listeners = new Set<(status: SyncStatus) => void>();
const report = (queued: number): void => listeners.forEach((listener) => listener({ queued, lastSyncAt, running }));

export function subscribeSync(listener: (status: SyncStatus) => void): () => void {
  listeners.add(listener);
  void updateStatus();
  return () => listeners.delete(listener);
}

export async function updateStatus(): Promise<void> {
  const records = await allRecords();
  report(records.filter((record) => !record.syncedAt && syncable(record)).length);
}

export async function syncNow(): Promise<number> {
  if (running) return 0;
  running = true;
  const owner = localStorage.getItem('bet:active-account');
  const scopeChanged = () => localStorage.getItem('bet:active-account') !== owner;
  try {
    if (!owner) return 0;
    const records = await allRecords();
    const pending = records.filter((record) => !record.syncedAt && syncable(record));
    report(pending.length);
    if (pending.length === 0) return 0;
    let offset = 0;
    let acceptedTotal = 0;
    while (offset < pending.length) {
      let batch = pending.slice(offset, offset + MAX_RECORDS_PER_BATCH);
      let payload = '';
      let body = new Blob();
      while (batch.length > 0) {
        payload = JSON.stringify({
          clientId: clientId(), batchId: uuid(), createdAt: now(),
          records: batch.map((record: LocalRecord) => ({
            id: record.id, kind: record.kind, createdAt: record.createdAt,
            updatedAt: record.updatedAt, payload: record.payload,
          })),
        });
        body = await gzip(payload);
        if (body.size <= MAX_COMPRESSED_BYTES && new TextEncoder().encode(payload).length <= MAX_EXPANDED_BYTES) break;
        if (batch.length === 1) throw new Error(`Local record ${batch[0]!.id} is too large to sync.`);
        batch = batch.slice(0, Math.ceil(batch.length / 2));
      }
      if (scopeChanged()) return acceptedTotal;
      const response = await fetch(`${API}/sync/batches`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip' }, body,
      });
      if (!response.ok) throw new Error((await response.text()) || `Sync failed (${response.status})`);
      const ack = await response.json() as { acceptedIds?: string[] };
      const acceptedIds = ack.acceptedIds ?? batch.map((record) => record.id);
      if (scopeChanged()) return acceptedTotal;
      await markSynced(acceptedIds, now(), batch);
      acceptedTotal += acceptedIds.length;
      offset += batch.length;
      lastSyncAt = now();
    }
    return acceptedTotal;
  } finally {
    running = false;
    await updateStatus();
  }
}

export function startPeriodicSync(): () => void {
  const run = (): void => { void syncNow().catch(() => undefined); };
  run();
  let timer = window.setInterval(run, 60_000);
  let stopped = false;
  const tune = async (): Promise<void> => {
    try {
      const response = await fetch(`${API}/auth/sessions`);
      if (!response.ok || stopped) return;
      const sessions = await response.json() as unknown[];
      window.clearInterval(timer);
      timer = window.setInterval(run, sessions.length > 1 ? 12_000 : 60_000);
    } catch { /* use the normal interval when auth is offline */ }
  };
  void tune();
  window.addEventListener('online', run);
  return () => { stopped = true; window.clearInterval(timer); window.removeEventListener('online', run); };
}

export async function fetchSharedSet(viewKey: string): Promise<unknown> {
  const response = await fetch(`${API}/view/${encodeURIComponent(viewKey)}`);
  if (!response.ok) throw new Error((await response.text()) || `Could not load shared slips (${response.status})`);
  return response.json();
}
