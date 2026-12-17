// Tokens remain in HttpOnly cookies. Only a refresh timestamp is shared with tabs.
const lockName = '1x-tools:auth-refresh';
const stampKey = '1x-tools:last-auth-refresh';
let inFlight: Promise<boolean> | undefined;

function lastRefresh(): number {
  try { return Number(localStorage.getItem(stampKey)) || 0; }
  catch { return 0; }
}

function markRefresh(): void {
  try { localStorage.setItem(stampKey, String(Date.now())); } catch { /* storage unavailable */ }
}

async function withAuthLock<T>(work: () => Promise<T>): Promise<T> {
  if (navigator.locks) return navigator.locks.request(lockName, work);
  // Without Web Locks, coordination is limited to this tab.
  return work();
}

/** Return false only for an explicitly rejected refresh session. Network errors propagate. */
export function refreshSession(since = Date.now()): Promise<boolean> {
  if (inFlight) return inFlight;
  const task = withAuthLock(async () => {
    if (lastRefresh() > since) return true;
    const response = await fetch('/api/auth/refresh', {
      method: 'POST', credentials: 'same-origin', cache: 'no-store'
    });
    if (response.status === 401) return false;
    if (!response.ok) throw new Error(`Session refresh unavailable (${response.status}).`);
    markRefresh();
    return true;
  });
  inFlight = task;
  void task.finally(() => { if (inFlight === task) inFlight = undefined; }).catch(() => undefined);
  return task;
}

export async function endSession(): Promise<void> {
  await withAuthLock(async () => {
    try { await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }); }
    finally { try { localStorage.removeItem(stampKey); } catch { /* storage unavailable */ } }
  });
}
