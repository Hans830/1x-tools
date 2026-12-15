import { allRecords, markSynced, type LocalRecord } from './localStore';

const API = '/api';
const CLIENT_KEY = 'bet:client-id';
const now = (): string => new Date().toISOString();
const uuid = (): string => crypto.randomUUID();

function clientId(): string {
  let value = localStorage.getItem(CLIENT_KEY);
  if (!value) { value = uuid(); localStorage.setItem(CLIENT_KEY, value); }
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
  report(records.filter((record) => !record.syncedAt).length);
}

export async function syncNow(): Promise<number> {
  if (running) return 0;
  running = true;
  try {
    const records = await allRecords();
    const pending = records.filter((record) => !record.syncedAt);
    report(pending.length);
    if (pending.length === 0) return 0;
    const batchId = uuid();
    const payload = JSON.stringify({
      clientId: clientId(), batchId, createdAt: now(),
      records: pending.map((record: LocalRecord) => ({
        id: record.id, kind: record.kind, createdAt: record.createdAt,
        updatedAt: record.updatedAt, payload: record.payload,
      })),
    });
    const body = await gzip(payload);
    const response = await fetch(`${API}/sync/batches`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip' }, body,
    });
    if (!response.ok) throw new Error((await response.text()) || `Sync failed (${response.status})`);
    const ack = await response.json() as { acceptedIds?: string[] };
    await markSynced(ack.acceptedIds ?? pending.map((record) => record.id), now());
    lastSyncAt = now();
    return pending.length;
  } finally {
    running = false;
    await updateStatus();
  }
}

export function startPeriodicSync(): () => void {
  const run = (): void => { void syncNow().catch(() => undefined); };
  run();
  const timer = window.setInterval(run, 60_000);
  window.addEventListener('online', run);
  return () => { window.clearInterval(timer); window.removeEventListener('online', run); };
}

export async function fetchSharedSet(viewKey: string): Promise<unknown> {
  const response = await fetch(`${API}/view/${encodeURIComponent(viewKey)}`);
  if (!response.ok) throw new Error((await response.text()) || `Could not load shared slips (${response.status})`);
  return response.json();
}
