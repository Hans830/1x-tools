import ReviewMode from './review/ReviewMode'
import './moveDialogs';
import {getStakeExponent, setStakeExponent} from './stakeDisplay';
import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';
import './workspace.css';
import { mountProfit } from './views/profit';
import { DEFAULT_SPORTS, ResultView, SavedResultView, SlipsView, type SportInfo } from './views/SlipsView';
import { cacheSlipSet, type SlipResult } from './api';
import { fetchSharedSet, syncNow } from './sync';
import { allRecords, putRecord, setStorageScope } from './localStore';
import { cacheDelete } from './cache';
import { authSession, type Account } from './authSession';
import { attachLegacyPlan } from './slipEdits';
import { mountStake } from './views/stake';

const session = authSession!;
window.fetch = session.fetch;
type TabId = 'overview'|'matches'|'ledger'|'slips' | 'tools' | 'sports' | 'admin' | 'settings';
const tabs: { id: TabId; title: string; mount?: (root: HTMLElement) => void }[] = [
  { id:'overview', title:'Overview' },
  { id: 'slips', title: 'Slips' },
  { id:'matches', title:'Matches' },
  { id:'ledger', title:'Accounts' },
  { id: 'tools', title: 'Calculators' },
  { id: 'sports', title: 'Sports' },
  { id: 'admin', title: 'Admin' },
  { id: 'settings', title: 'Settings' },
];

function AuthGate({ onAccount, notice }: { onAccount: (account: Account) => void; notice?: string }): React.JSX.Element {
  const [mode, setMode] = useState<'signin' | 'user-signup' | 'admin-setup'>('signin');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const path = mode === 'admin-setup' ? 'bootstrap' : mode === 'user-signup' ? 'register' : 'login';
      const body = mode === 'admin-setup' ? '{}' : JSON.stringify({ username, password });
      const response = await session.locked(() => fetch(`/api/auth/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }));
      if (!response.ok) throw new Error((await response.text()) || 'Sign in failed.');
      onAccount(await response.json() as Account);
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setBusy(false); }
  };
  return <main className="auth-page"><form className="card auth-card" onSubmit={(event) => void submit(event)}>
    <span className="eyebrow">Bet tools account</span><h2>{mode === 'signin' ? 'Sign in' : mode === 'admin-setup' ? 'Initial administrator setup' : 'Create a user account'}</h2>
    <p className="muted">{mode === 'admin-setup' ? 'Creates the first administrator only. Sign in with admin / admin, then choose a new password before continuing.' : 'Your saved sets sync to your account. Drafts stay on this device.'}</p>
    {notice && <p className="bad" role="status">{notice}</p>}
    {mode !== 'admin-setup' && <><label className="field"><span>Username</span><input type="text" autoComplete="username" minLength={1} maxLength={100} pattern="[A-Za-z0-9_.-]+" required value={username} onChange={(event) => setUsername(event.target.value)} /></label>
    <label className="field"><span>Password {mode === 'user-signup' && '(at least 12 characters)'}</span><input type="password" autoComplete={mode === 'user-signup' ? 'new-password' : 'current-password'} minLength={mode === 'user-signup' ? 12 : undefined} required value={password} onChange={(event) => setPassword(event.target.value)} /></label></>}
    {error && <p className="bad" role="alert">{error}</p>}
    <button className="primary" disabled={busy}>{busy ? 'Please wait…' : mode === 'admin-setup' ? 'Create initial admin (admin / admin)' : mode === 'user-signup' ? 'Create user account' : 'Sign in'}</button>
    <button className="link auth-switch" type="button" onClick={() => { setMode(mode === 'signin' ? 'user-signup' : 'signin'); setError(''); }}> {mode === 'signin' ? 'Create user account' : 'Back to sign in'}</button>
    {mode === 'signin' && <button className="link auth-switch" type="button" onClick={() => { setMode('admin-setup'); setError(''); }}>Initial administrator setup</button>}
  </form></main>;
}

function AdminView(): React.JSX.Element {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [sets, setSets] = useState<{ ownerUsername: string; result: SlipResult }[]>([]);
  const [records, setRecords] = useState<{ ownerUsername: string; recordId: string; kind: string; updatedAt: string; payload: unknown }[]>([]);
  const [error, setError] = useState('');
  const [from, setFrom] = useState(''); const [to, setTo] = useState('');
  const [newUsername, setNewUsername] = useState(''); const [newPassword, setNewPassword] = useState(''); const [newRole, setNewRole] = useState('viewer'); const [createMessage, setCreateMessage] = useState('');
  const createAccount = async (event: React.FormEvent): Promise<void> => { event.preventDefault(); setCreateMessage(''); const response=await fetch('/api/auth/users',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:newUsername,password:newPassword,role:newRole})}); if(!response.ok){setCreateMessage((await response.text())||'Could not create account.');return;} setCreateMessage(`${newRole} account created.`);setNewUsername('');setNewPassword(''); };
  const load = async (): Promise<void> => {
    setError('');
    try {
      const suffix = new URLSearchParams({ ...(from ? { from } : {}), ...(to ? { to } : {}) }).toString();
      const [accountResponse, setResponse, recordResponse] = await Promise.all([fetch('/api/admin/accounts'), fetch(`/api/admin/sets${suffix ? `?${suffix}` : ''}`), fetch(`/api/admin/records${suffix ? `?${suffix}` : ''}`)]);
      if (!accountResponse.ok || !setResponse.ok || !recordResponse.ok) throw new Error('Admin access required, or the admin data could not be loaded.');
      setAccounts(await accountResponse.json() as Account[]);
      setSets(await setResponse.json() as { ownerUsername: string; result: SlipResult }[]);
      setRecords(await recordResponse.json() as { ownerUsername: string; recordId: string; kind: string; updatedAt: string; payload: unknown }[]);
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
  };
  useEffect(() => { void load(); }, []);
  return <section className="settings-page"><h2>Admin</h2>{error && <p className="bad">{error}</p>}
    <form className="card" onSubmit={(event)=>void createAccount(event)}><h3>Create account</h3><p className="muted">Only signed-in administrators can create administrator accounts.</p><div className="settings-grid"><label className="field"><span>Username</span><input value={newUsername} onChange={e=>setNewUsername(e.target.value)} required pattern="[A-Za-z0-9_.-]+"/></label><label className="field"><span>Temporary password (12+ characters)</span><input type="password" minLength={12} value={newPassword} onChange={e=>setNewPassword(e.target.value)} required/></label><label className="field"><span>Role</span><select value={newRole} onChange={e=>setNewRole(e.target.value)}><option value="viewer">User</option><option value="admin">Admin</option></select></label></div><button className="primary">Create account</button>{createMessage&&<p className="muted">{createMessage}</p>}</form>
    <div className="card"><h3>Accounts</h3><div className="account-list">{accounts.map((account) => <div key={account.id}><strong>{account.username}</strong><span>{account.role}</span></div>)}</div></div>
    <div className="card"><h3>All saved sets</h3><div className="date-filter"><label className="field"><span>From</span><input type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label><label className="field"><span>To</span><input type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label><button onClick={() => void load()}>Filter</button></div>
      {sets.map(({ ownerUsername, result }) => <details className="admin-set" key={result.id}><summary><strong>{ownerUsername}</strong><span>{new Date(result.createdAt).toLocaleString()} · {result.slips.length} slips</span></summary><ResultView result={result} readOnly /></details>)}
    </div>
    <div className="card"><h3>All synced records ({records.length})</h3>{records.map((record) => <details className="admin-set" key={`${record.ownerUsername}-${record.recordId}`}><summary><strong>{record.ownerUsername} · {record.kind}</strong><span>{record.recordId} · {new Date(record.updatedAt).toLocaleString()}</span></summary><pre className="output">{JSON.stringify(record.payload, null, 2)}</pre></details>)}</div>
    <p className="muted compact">The first account registered for this app is its admin and can view all accounts, saved sets, and synchronized records.</p>
  </section>;
}

function PasswordChangeGate({ account, onChanged }: { account: Account; onChanged: () => void }): React.JSX.Element {
  const [current, setCurrent] = useState('admin'); const [next, setNext] = useState(''); const [error,setError]=useState(''); const [busy,setBusy]=useState(false);
  const submit=async(e:React.FormEvent):Promise<void>=>{e.preventDefault();setBusy(true);setError('');try{const r=await fetch('/api/auth/password',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({currentPassword:current,newPassword:next})});if(!r.ok)throw new Error((await r.text())||'Password change failed.');onChanged();}catch(err){setError(err instanceof Error?err.message:String(err));}finally{setBusy(false);}};
  return <div className="modal-backdrop"><form className="account-modal auth-card" onSubmit={(e)=>void submit(e)}><span className="eyebrow">First sign-in</span><h2>Change the default password</h2><p className="muted">The initial administrator must replace the temporary admin / admin password before using Bet Tools.</p><label className="field"><span>Current password</span><input type="password" value={current} onChange={e=>setCurrent(e.target.value)} required/></label><label className="field"><span>New password (at least 12 characters)</span><input type="password" minLength={12} value={next} onChange={e=>setNext(e.target.value)} required/></label>{error&&<p className="bad">{error}</p>}<button className="primary" disabled={busy}>{busy?'Saving…':'Change password'}</button><small>{account.username}</small></form></div>;
}

function SettingsView({ onBack, onLogout }: { onBack: () => void; onLogout: () => void }): React.JSX.Element {
  const [message, setMessage] = useState('');
  const [stakeExponent, updateStakeExponent] = useState(getStakeExponent);
  const [sessions, setSessions] = useState<{ id: string; deviceName: string; userAgent: string; ipAddress: string; createdAt: string; lastSeenAt: string; current: boolean }[]>([]);
  const [sessionError, setSessionError] = useState('');
  const [sessionsLoading, setSessionsLoading] = useState(true);
  const loadSessions = async (): Promise<void> => { setSessionsLoading(true); try { const response = await fetch('/api/auth/sessions',{credentials:'same-origin'}); if (!response.ok) throw new Error((await response.text()) || `Could not load signed-in devices (${response.status}).`); setSessions(await response.json() as typeof sessions); setSessionError(''); } finally { setSessionsLoading(false); } };
  useEffect(() => { void loadSessions().catch((error: unknown) => setSessionError(error instanceof Error ? error.message : String(error))); }, []);
  const revoke = async (session: typeof sessions[number]): Promise<void> => { if (!window.confirm(`Revoke ${session.deviceName}${session.current?' (this device)':''}? It will need to sign in again.`)) return; const response = await fetch(`/api/auth/sessions/${encodeURIComponent(session.id)}`, { method: 'DELETE',credentials:'same-origin' }); if (!response.ok) throw new Error((await response.text()) || `Could not revoke session (${response.status}).`); if(session.current){onLogout();return;} await loadSessions(); setMessage('Sign-in session revoked.'); };
  const clearLocal = async (): Promise<void> => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('bet-tools-local-v1-' + encodeURIComponent(localStorage.getItem('bet:active-account') ?? 'anonymous'), 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('records', 'readwrite'); const rows=tx.objectStore('records').openCursor();
      rows.onsuccess=()=>{
        const cursor=rows.result;
        if(!cursor)return;
        if(cursor.value.kind!=='match-results')cursor.delete();
        cursor.continue();
      };
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); reject(tx.error); };
    });
    cacheDelete(`${localStorage.getItem('bet:active-account') ?? 'anonymous'}:slipgen:`);
    window.dispatchEvent(new Event('local-history-cleared'));
    setMessage('Local history and drafts were deleted from this device.');
  };
  return <section className="settings-page"><button type="button" className="secondary-action" onClick={onBack}>← Back</button><h2>Settings</h2><button type="button" onClick={()=>window.dispatchEvent(new Event("review-toggle"))}>Review mode</button><div className="card"><h3>Stake rounding</h3><label className="field"><span>Rounding exponent (−2 = hundredths, 2 = hundreds)</span><select value={stakeExponent} onChange={e => { const n = Number(e.target.value); setStakeExponent(n); updateStakeExponent(n); }}>{Array.from({length: 19}, (_, i) => i - 12).map(n => <option key={n} value={n}>{n}</option>)}</select></label><p className="muted">Display and clipboard only; saved values are unchanged.</p></div><div className="card"><h3>Signed-in devices</h3>{sessionError && <p className="bad">{sessionError}</p>}{sessionsLoading ? <p className="muted">Loading signed-in devices…</p> : sessions.length ? <div className="account-list">{sessions.map((session) => <div key={session.id}><strong>{session.deviceName}{session.current ? ' · This device' : ''}</strong><span>{session.ipAddress || 'IP unavailable'} · signed in {session.createdAt ? new Date(session.createdAt).toLocaleString() : 'unknown'} · last active {new Date(session.lastSeenAt).toLocaleString()} · {session.userAgent}</span><button type="button" onClick={() => void revoke(session).catch((error: unknown) => setSessionError(error instanceof Error ? error.message : String(error)))}>Revoke</button></div>)}</div> : <p className="muted">No session details are available yet.</p>}</div><div className="card"><h3>Local data</h3>
    <p className="muted">Delete this account’s saved local history, catalogs and drafts from this browser. Match results are kept.</p>
    <button type="button" onClick={() => void clearLocal().catch((reason: unknown) => setMessage(reason instanceof Error ? reason.message : String(reason)))}>Delete local history</button>
    {message && <p className="muted" role="status">{message}</p>}</div></section>;
}

function SportsView(): React.JSX.Element {
  const [sports, setSports] = useState<SportInfo[]>(DEFAULT_SPORTS);
  const [loaded, setLoaded] = useState(false);
  const [name, setName] = useState('');
  const [events, setEvents] = useState('Home win\nDraw\nAway win');
  const [message, setMessage] = useState('');
  useEffect(() => { void allRecords().then((records) => {
    const saved = records.find((record) => record.id === 'sports-catalog');
    if (saved && Array.isArray(saved.payload)) setSports(saved.payload as SportInfo[]);
    setLoaded(true);
  }); }, []);
  useEffect(() => {
    const reset = (): void => setSports(DEFAULT_SPORTS);
    window.addEventListener('local-history-cleared', reset);
    return () => window.removeEventListener('local-history-cleared', reset);
  }, []);
  useEffect(() => {
    if (!loaded) return;
    const timer = window.setTimeout(() => {
      void allRecords().then((records) => {
        const existing = records.find((record) => record.id === 'sports-catalog');
        const timestamp = new Date().toISOString();
        return putRecord({ id: 'sports-catalog', kind: 'sports', createdAt: existing?.createdAt ?? timestamp, updatedAt: timestamp, payload: sports });
      }).then(() => setMessage('Sport event templates saved locally and queued for sync.'));
    }, 350);
    return () => window.clearTimeout(timer);
  }, [sports, loaded]);
  const save = (next: SportInfo[]): void => {
    setSports(next); window.dispatchEvent(new CustomEvent('sports-updated', { detail: next }));
  };
  return <section className="settings-page"><h2>Sports and outcomes</h2><p className="muted">Each sport supplies the initial ordered outcomes for new matches. Every match remains editable.</p>
    <div className="sports-list">{sports.map((sport, index) => <article className="card sport-card" key={`${sport.name}-${index}`}>
      <label className="field"><span>Sport name</span><input value={sport.name} onChange={(event) => save(sports.map((item, i) => i === index ? { ...item, name: event.target.value } : item))} /></label>
      <label className="field"><span>Default events (one per line, in order)</span><textarea rows={3} value={sport.events.join('\n')} onChange={(event) => save(sports.map((item, i) => i === index ? { ...item, events: event.target.value.split('\n').map((line) => line.trim()).filter(Boolean) } : item))} /></label>
      <button type="button" className="link" disabled={sports.length <= 1} onClick={() => save(sports.filter((_, i) => i !== index))}>Remove sport</button>
    </article>)}</div>
    <div className="card"><h3>Add a sport</h3><div className="settings-grid"><label className="field"><span>Name</span><input value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Volleyball" /></label><label className="field"><span>Default events</span><textarea rows={2} value={events} onChange={(event) => setEvents(event.target.value)} /></label></div>
      <button className="primary" type="button" onClick={() => {
        const sportName = name.trim(); const eventNames = events.split('\n').map((line) => line.trim()).filter(Boolean);
        if (!sportName || eventNames.length === 0 || sports.some((sport) => sport.name.toLocaleLowerCase() === sportName.toLocaleLowerCase())) { setMessage('Enter a unique sport name and at least one event.'); return; }
        save([...sports, { name: sportName, events: eventNames }]); setName('');
      }}>Add sport</button>{message && <p className="muted compact">{message}</p>}</div>
  </section>;
}

function App(): React.JSX.Element {
  const [account, setAccount] = useState<Account | null>(null);
  const [authNotice,setAuthNotice]=useState('');
  const [ready, setReady] = useState(false);
  const [selected, setSelected] = useState<TabId>(() => {
    const hash = location.hash.slice(1);
    return tabs.some((tab) => tab.id === hash) ? hash as TabId : 'overview';
  });
  const [publicResult, setPublicResult] = useState<SlipResult | null>(null);
  const [publicError, setPublicError] = useState('');
  const [savedViewId, setSavedViewId] = useState<string | null>(() => {
    const match = location.pathname.match(/^\/saved\/([^/]+)$/);
    const id = match?.[1];
    return id ? decodeURIComponent(id) : null;
  });
  const [savedResult, setSavedResult] = useState<SlipResult | null>(null);
  const [savedError, setSavedError] = useState('');
  const panelRefs = useRef(new Map<TabId, HTMLElement>());
  const [hideDock,dock]=useState(()=>localStorage.getItem('tools-dock')==='hidden');
  const [profileOpen, setProfileOpen] = useState(false);
  const [topPanelOpen, setTopPanelOpen] = useState(()=>localStorage.getItem('tools-nav')!=='hidden');
  const [online,setOnline]=useState(navigator.onLine);
  useEffect(()=>{
    const update=()=>setOnline(navigator.onLine);
    const close=(e:KeyboardEvent)=>{if(e.key==='Escape')setProfileOpen(false)};
    window.addEventListener('keydown',close);window.addEventListener('online',update);window.addEventListener('offline',update);
    return ()=>{window.removeEventListener('keydown',close);window.removeEventListener('online',update);window.removeEventListener('offline',update)};
  },[]);
  const stakeRef = useRef<HTMLDivElement>(null);
  const profitRef = useRef<HTMLDivElement>(null);

  const clearLocalSession = (notice = '') => {
    session.clear();
    setAccount(null);
    setAuthNotice(notice);
    localStorage.removeItem('bet:active-account');
    localStorage.removeItem('bet:account-profile');
  };
  const activateAccount = (current: Account) => {
    session.bind(current.id, () => clearLocalSession('Your sign-in expired or changed. Please sign in again.'));
    setAccount(current);
  };

  useEffect(() => {
    const onPopState = (): void => {
      const match = location.pathname.match(/^\/saved\/([^/]+)$/);
      const id = match?.[1];
      setSavedViewId(id ? decodeURIComponent(id) : null);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (!savedViewId || !account) return;
    let active = true; setSavedError(''); setSavedResult(null);
    void (async () => {
      try {
        const local = (await allRecords()).find((record) => record.kind === 'slip-set' && (record.payload as { result?: SlipResult }).result?.id === savedViewId);
        if (local) {
          const payload = local.payload as {result: SlipResult; request?: Parameters<typeof attachLegacyPlan>[1]; extraRequests?: unknown[]};
          if (active) setSavedResult(attachLegacyPlan(payload.result, payload.extraRequests?.length ? undefined : payload.request));
          return;
        }
        const response = await fetch(`/api/sets/${encodeURIComponent(savedViewId)}`);
        if (!response.ok) throw new Error(response.status === 404 ? 'Saved slip set not found.' : 'Could not load saved slip set.');
        const loaded = await response.json() as SlipResult;
        if (active) setSavedResult(attachLegacyPlan(loaded, loaded.originalStakePolicy));
      } catch (reason) { if (active) setSavedError(reason instanceof Error ? reason.message : String(reason)); }
    })();
    return () => { active = false; };
  }, [savedViewId, account]);

  useEffect(() => {
    const sharedKey = new URLSearchParams(location.search).get('view');
    if (sharedKey) {
      void fetchSharedSet(sharedKey).then((value) => setPublicResult(value as SlipResult))
        .catch((reason: unknown) => setPublicError(reason instanceof Error ? reason.message : String(reason)));
      setReady(true); return;
    }
    void session.current(localStorage.getItem('bet:active-account') ?? '').then(current => {
      if (!current) clearLocalSession();
      return current;
    })
      .then(async (current) => {
        if (current) {
          await setStorageScope(current.id);
          localStorage.setItem('bet:active-account', current.id);
          localStorage.setItem('bet:account-profile', JSON.stringify(current));
          activateAccount(current);
        }
        setReady(true);
      }).catch(async () => {
        const id = localStorage.getItem('bet:active-account');
        if (id) {
          try {
            await setStorageScope(id);
            const stored = JSON.parse(localStorage.getItem('bet:account-profile') ?? 'null') as (Account & { email?: string }) | null;
            const profile: Account | null = stored ? { id: stored.id, username: stored.username ?? stored.email?.split('@')[0] ?? 'Offline account', role: stored.role, admin: stored.admin } : null;
            activateAccount(profile ?? { id, username: 'Offline account', role: 'USER', admin: false });
          } catch { /* IndexedDB is unavailable; show the account gate instead. */ }
        }
        setReady(true);
      });
  }, []);

  useEffect(() => {
    if (!account) return;
    const check = () => { void session.check(account.id).catch(() => undefined); };
    const timer = window.setInterval(check, 5 * 60 * 1000);
    const onVisible = () => { if (document.visibilityState === 'visible') check(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', check);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', check);
    };
  }, [account?.id]);

  useEffect(() => {
    tabs.forEach((tab) => {
      const panel = panelRefs.current.get(tab.id);
      if (panel && tab.mount) tab.mount(panel);
    });
  }, [account]);

  useEffect(() => { if (selected === 'tools') { if (stakeRef.current) mountStake(stakeRef.current); if (profitRef.current) mountProfit(profitRef.current); } }, [selected, account]);

  const signedIn = async (current: Account): Promise<void> => {
    await setStorageScope(current.id);
    localStorage.setItem('bet:active-account', current.id);
    localStorage.setItem('bet:account-profile', JSON.stringify(current));
    activateAccount(current);
    setAuthNotice('');
    if (navigator.onLine) void syncNow().catch(() => undefined);
  };
  const logout = async (): Promise<void> => {
    try { await session.logout(); } catch { /* clear this browser session even while offline */ }
    clearLocalSession();
  };
  const select = (id: TabId): void => { setProfileOpen(false); window.scrollTo(0,0);setSelected(id); history.replaceState(null, '', `#${id}`); };
  const openSaved = (result: SlipResult): void => { history.pushState(null, '', `/saved/${encodeURIComponent(result.id)}`); setSavedResult(result); setSavedError(''); setSavedViewId(result.id); };
  const returnToSlips = (): void => { history.pushState(null, '', '/#slips'); setSelected('slips'); setSavedViewId(null); };
  const saveOpenedResultChange = async (changed: SlipResult): Promise<void> => {
    const previous = savedResult;
    setSavedResult(changed);
    if (changed.manuallyEdited) cacheSlipSet(changed.requestHash, changed);
    const records = await allRecords();
    const local = records.find((record) => record.id === `slip-${changed.id}` && record.kind === 'slip-set');
    if (local) {
      await putRecord({ ...local, updatedAt: new Date().toISOString(), syncedAt: undefined,
        payload: { ...(local.payload as { request?: unknown }), result: changed } });
      if (navigator.onLine) await syncNow().catch(() => undefined); // local write remains queued
      return;
    }
    const locking = previous?.locked !== changed.locked;
    const response = await fetch(locking ? `/api/sets/${encodeURIComponent(changed.id)}/lock` : `/api/sets/${encodeURIComponent(changed.id)}/result`, {
      method: locking ? 'POST' : 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(locking ? { locked: changed.locked ?? false } : changed),
    });
    if (!response.ok) throw new Error((await response.text()) || 'Could not save this slip set.');
    setSavedResult(await response.json() as SlipResult);
  };


  if (!ready) return <main className="auth-page"><p className="muted">Loading Bet tools…</p></main>;
  if (new URLSearchParams(location.search).has('view')) return <main className="public-view"><h1>Shared bet slips</h1>{publicError ? <p className="bad">{publicError}</p> : publicResult ? <ResultView result={publicResult} readOnly /> : <p>Loading shared slips…</p>}</main>;
  if (!account) return <AuthGate notice={authNotice} onAccount={(current) => void signedIn(current)} />;
  if (account.mustChangePassword) return <PasswordChangeGate account={account} onChanged={()=>{const updated={...account,mustChangePassword:false};setAccount(updated);localStorage.setItem('bet:account-profile',JSON.stringify(updated));}} />;
  if (savedViewId) return <main className="public-view saved-slip-page"><button type="button" className="secondary-action" onClick={returnToSlips}>← Back to slips</button><h1>Saved bet slips</h1>{savedError ? <p className="bad">{savedError}</p> : savedResult ? <SavedResultView result={savedResult} onChange={(changed) => void saveOpenedResultChange(changed).catch((reason: unknown) => setSavedError(reason instanceof Error ? reason.message : String(reason)))} /> : <p className="muted">Loading saved slips…</p>}</main>;

  const visibleTabs = tabs.filter((tab) => tab.id !== 'settings' && (tab.id !== 'admin' || account.admin) && (tab.id !== 'sports' || account.admin));
  const current=visibleTabs.some(t=>t.id===selected)||selected==='settings'?selected:'overview';
  const paths:Record<TabId,string>={
    overview:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
    slips:'M5 3h14v18l-3-2-4 2-4-2-3 2z M9 8h6 M9 12h6',
    matches:'M4 5h16v16H4z M4 10h16 M8 3v4 M16 3v4 M8 15h2 M14 15h2',
    ledger:'M4 4h16v16H4z M9 4v16 M12 9h5 M12 14h5',
    tools:'M5 2h14v20H5z M8 6h8 M9 11h1 M14 11h1 M9 16h1 M14 16h1',
    sports:'M12 2a10 10 0 1 1 0 20a10 10 0 1 1 0-20 M2 12h20 M12 2v20',
    admin:'M12 2l9 4v6q-1 6-9 10Q4 18 3 12V6z M8 12l3 3 5-6',
    settings:'M3 7h18 M3 17h18 M8 4v6 M16 14v6'};
  const nav=(tab:typeof tabs[number])=><button key={tab.id} aria-label={tab.title} aria-current={current===tab.id?'page':undefined} onClick={()=>select(tab.id)}>
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true"><path d={paths[tab.id]}/></svg>{tab.title}</button>;
  const section=current==='overview'||current==='matches'||current==='ledger'?current:'slips';
  return <div className={'work-shell'+(topPanelOpen?'':' slim')}>
    <aside className="work-rail">
      <div className="work-brand"><b>1x</b> Bet Tools</div>
      <small>WORKSPACE</small><nav>{visibleTabs.map(nav)}</nav>
      <nav className="work-bottom">{nav(tabs[tabs.length-1]!)}</nav>
    </aside>
    <div className="work-body">
      <header className="work-top">
        <button className="work-toggle" aria-label="Toggle navigation" onClick={()=>{localStorage.setItem('tools-nav',topPanelOpen?'hidden':'open');setTopPanelOpen(!topPanelOpen)}}>☰</button>
        <h1>{tabs.find(t=>t.id===current)?.title}</h1>
        <span className={'work-tag '+(online?'paid':'attention')}>{online?'Online':'Offline'}</span>
        <button className="work-user" aria-label="Account and more" onClick={()=>setProfileOpen(!profileOpen)}>{account.username.slice(0,1).toUpperCase()}</button>
      </header>
      {profileOpen&&<div className="work-scrim" onClick={()=>setProfileOpen(false)}><div className="work-menu" role="dialog" aria-label="Account menu" onClick={e=>e.stopPropagation()}>
      <b>{account.username}</b><button className="toggle-tools-dock" onClick={()=>{localStorage.setItem('tools-dock',hideDock?'visible':'hidden');dock(!hideDock);setProfileOpen(false)}}>{hideDock?'Show bottom bar':'Hide bottom bar'}</button>{[...visibleTabs.slice(hideDock?0:4),tabs[tabs.length-1]!].map(nav)}<button onClick={()=>void logout()}>Sign out</button></div></div>}
      <nav className={hideDock?"work-mobile mini":"work-mobile"}>{visibleTabs.slice(0,4).map(nav)}<button aria-label="More" onClick={()=>setProfileOpen(!profileOpen)}><span>☰</span>More</button></nav>
      <main>
      <ReviewMode key={account.id} app="Bet Tools" owner={account.id} page={current} admin={account.admin}/>
      {[...visibleTabs, tabs.find(t=>t.id==='settings')!].map((tab) => <section key={tab.id} hidden={tab.id==='slips'?!['slips','overview','matches','ledger'].includes(current):current!==tab.id} ref={(node) => { if (node) panelRefs.current.set(tab.id, node); else panelRefs.current.delete(tab.id); }}>{tab.id === 'slips' ? <SlipsView section={section} navigate={select} onOpenSaved={openSaved} /> : tab.id === 'sports' ? <SportsView /> : tab.id === 'admin' ? <AdminView /> : tab.id === 'settings' ? <SettingsView onBack={()=>select('slips')} onLogout={()=>void logout()} /> : tab.id === 'tools' ? <div className="tools-view"><details className="card tools-section" open><summary>Stake calculator</summary><div ref={stakeRef} /></details><details className="card tools-section"><summary>Profit calculator</summary><div ref={profitRef} /></details></div> : null}</section>)}
    </main></div>
  </div>;
}

const app = document.getElementById('app');
if (app === null) throw new Error('Missing #app element');
createRoot(app).render(<App />);

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => { void navigator.serviceWorker.register('/sw.js'); }, { once: true });
}
import './surface.css';
