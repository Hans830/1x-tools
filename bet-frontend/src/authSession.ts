/** Shared Hans Auth rotates refresh cookies. Verify/recover only through /auth/me,
 * serialized across requests and tabs; never replay an uncertain write.
 */
export interface Account {
  id: string; username: string; role: string; admin: boolean; mustChangePassword?: boolean;
}
type Fetch = typeof fetch;
type Lock = <T>(work: () => Promise<T>) => Promise<T>;

export function createAuthSession(nativeFetch: Fetch, origin: string, crossTabLock: Lock) {
  let tail: Promise<unknown> = Promise.resolve();
  let active: { id: string; expire: () => void } | undefined;
  let generation = 0;
  let inFlight: { expected: string; task: Promise<Account | null> } | undefined;

  const locked: Lock = work => {
    const task = tail.then(() => crossTabLock(work), () => crossTabLock(work));
    tail = task.catch(() => undefined);
    return task;
  };

  function bind(id: string, expire: () => void) {
    generation++;
    active = {id, expire};
  }
  function clear() { generation++; active = undefined; }
  function expire(expected: string, revision: number) {
    if (active?.id !== expected || generation !== revision) return;
    const callback = active.expire;
    clear();
    callback();
  }

  function current(expected = ''): Promise<Account | null> {
    if (inFlight?.expected === expected) return inFlight.task;
    const task = locked(async () => {
      const response = await nativeFetch(new URL('/api/auth/me', origin), {
        credentials: 'same-origin', cache: 'no-store',
        headers: expected ? {'X-Bet-Account': expected} : {},
        signal: AbortSignal.timeout(30000)
      });
      if (response.status === 401) return null;
      if (!response.ok) throw new Error(`Session service unavailable (${response.status}).`);
      const identity = await response.json() as Account;
      if (!identity.id) throw new Error('Invalid account response.');
      return expected && identity.id !== expected ? null : identity;
    });
    const check = {expected, task};
    inFlight = check;
    void task.finally(() => { if (inFlight === check) inFlight = undefined; }).catch(() => undefined);
    return task;
  }

  const fetchWithSession: Fetch = async (input, init) => {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(raw, origin);
    const exempt = /^\/api\/auth\/(?:login|register|bootstrap|me|refresh|logout)$/.test(url.pathname)
      || url.pathname.startsWith('/api/view/');
    if (url.origin !== origin || !url.pathname.startsWith('/api/') || exempt) return nativeFetch(input, init);
    if (!active) return new Response('No local account is active.', {status:401});
    const {id} = active;
    const revision = generation;
    const request = new Request(input instanceof Request ? input : url, init);
    request.headers.set('X-Bet-Account', id);
    const retry = request.clone();
    const response = await nativeFetch(request);
    if (response.status !== 401) return response;
    const marker = response.headers.get('X-Bet-Error');
    if (marker === 'SESSION_CHANGED') { expire(id, revision); return response; }
    if (marker !== 'SESSION_RENEW_REQUIRED') return response;
    try {
      const identity = await current(id);
      if (generation !== revision || active?.id !== id) return response;
      if (!identity) { expire(id, revision); return response; }
      // The gateway marked the first request unexecuted. Retry exactly once.
      return await nativeFetch(retry);
    } catch {
      // Offline/5xx/429/timeout does not invalidate local identity or clear queued data.
      return response;
    }
  };

  async function check(expected: string): Promise<void> {
    const revision = generation;
    const account = await current(expected);
    if (!account) expire(expected, revision);
  }

  function logout(): Promise<void> {
    clear();
    return locked(async () => {
      const response = await nativeFetch(new URL('/api/auth/logout', origin), {method:'POST', credentials:'same-origin'});
      if (!response.ok) throw new Error('Could not revoke session on the server.');
    });
  }

  return {fetch: fetchWithSession, current, bind, clear, check, locked, logout};
}

// The factory is independently testable without a browser. Install before React
// mounts so child effects never make early, unprotected API calls.
export const authSession = typeof window === 'undefined' ? undefined : createAuthSession(
  window.fetch.bind(window), window.location.origin,
  work => navigator.locks ? navigator.locks.request('1x-tools:auth-refresh', work) : work()
);
