import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';
import { mountProfit } from './views/profit';
import { DEFAULT_SPORTS, ResultView, SlipsView, type SportInfo } from './views/SlipsView';
import type { SlipResult } from './api';
import { fetchSharedSet } from './sync';
import { allRecords, putRecord, setStorageScope } from './localStore';
import { cacheDelete } from './cache';
import { mountStake } from './views/stake';

type Account = { id: string; email: string; role: string; admin: boolean };
type TabId = 'stake' | 'profit' | 'slips' | 'sports' | 'settings' | 'admin';
const tabs: { id: TabId; title: string; mount?: (root: HTMLElement) => void }[] = [
  { id: 'stake', title: 'Stake', mount: mountStake },
  { id: 'profit', title: 'Profit', mount: mountProfit },
  { id: 'slips', title: 'Slips' },
  { id: 'sports', title: 'Sports' },
  { id: 'settings', title: 'Settings' },
  { id: 'admin', title: 'Admin' },
];

function AuthGate({ onAccount }: { onAccount: (account: Account) => void }): React.JSX.Element {
  const [register, setRegister] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const response = await fetch(`/api/auth/${register ? 'register' : 'login'}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
      if (!response.ok) throw new Error((await response.text()) || 'Sign in failed.');
      onAccount(await response.json() as Account);
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setBusy(false); }
  };
  return <main className="auth-page"><form className="card auth-card" onSubmit={(event) => void submit(event)}>
    <span className="eyebrow">Bet tools account</span><h2>{register ? 'Create your account' : 'Sign in'}</h2>
    <p className="muted">Your saved sets sync to your account. Match drafts stay on this device.</p>
    <label className="field"><span>Email</span><input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} /></label>
    <label className="field"><span>Password {register && '(at least 12 characters)'}</span><input type="password" autoComplete={register ? 'new-password' : 'current-password'} minLength={register ? 12 : undefined} required value={password} onChange={(event) => setPassword(event.target.value)} /></label>
    {error && <p className="bad" role="alert">{error}</p>}
    <button className="primary" disabled={busy}>{busy ? 'Please wait…' : register ? 'Create account' : 'Sign in'}</button>
    <button className="link auth-switch" type="button" onClick={() => { setRegister((value) => !value); setError(''); }}>{register ? 'Already have an account? Sign in' : 'Create an account'}</button>
  </form></main>;
}

function AdminView(): React.JSX.Element {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [sets, setSets] = useState<{ ownerEmail: string; result: SlipResult }[]>([]);
  const [records, setRecords] = useState<{ ownerEmail: string; recordId: string; kind: string; updatedAt: string; payload: unknown }[]>([]);
  const [error, setError] = useState('');
  const [from, setFrom] = useState(''); const [to, setTo] = useState('');
  const load = async (): Promise<void> => {
    setError('');
    try {
      const suffix = new URLSearchParams({ ...(from ? { from } : {}), ...(to ? { to } : {}) }).toString();
      const [accountResponse, setResponse, recordResponse] = await Promise.all([fetch('/api/admin/accounts'), fetch(`/api/admin/sets${suffix ? `?${suffix}` : ''}`), fetch(`/api/admin/records${suffix ? `?${suffix}` : ''}`)]);
      if (!accountResponse.ok || !setResponse.ok || !recordResponse.ok) throw new Error('Admin access required, or the admin data could not be loaded.');
      setAccounts(await accountResponse.json() as Account[]);
      setSets(await setResponse.json() as { ownerEmail: string; result: SlipResult }[]);
      setRecords(await recordResponse.json() as { ownerEmail: string; recordId: string; kind: string; updatedAt: string; payload: unknown }[]);
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
  };
  useEffect(() => { void load(); }, []);
  return <section className="settings-page"><h2>Admin</h2>{error && <p className="bad">{error}</p>}
    <div className="card"><h3>Accounts</h3><div className="account-list">{accounts.map((account) => <div key={account.id}><strong>{account.email}</strong><span>{account.role}</span></div>)}</div></div>
    <div className="card"><h3>All saved sets</h3><div className="date-filter"><label className="field"><span>From</span><input type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label><label className="field"><span>To</span><input type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label><button onClick={() => void load()}>Filter</button></div>
      {sets.map(({ ownerEmail, result }) => <details className="admin-set" key={result.id}><summary><strong>{ownerEmail}</strong><span>{new Date(result.createdAt).toLocaleString()} · {result.slips.length} slips</span></summary><ResultView result={result} readOnly /></details>)}
    </div>
    <div className="card"><h3>All synced records ({records.length})</h3>{records.map((record) => <details className="admin-set" key={`${record.ownerEmail}-${record.recordId}`}><summary><strong>{record.ownerEmail} · {record.kind}</strong><span>{record.recordId} · {new Date(record.updatedAt).toLocaleString()}</span></summary><pre className="output">{JSON.stringify(record.payload, null, 2)}</pre></details>)}</div>
    <p className="muted compact">Only the configured admin account can view all accounts, saved sets, and synchronized records.</p>
  </section>;
}

function SettingsView(): React.JSX.Element {
  const [message, setMessage] = useState('');
  const clearLocal = async (): Promise<void> => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('bet-tools-local-v1-' + encodeURIComponent(localStorage.getItem('bet:active-account') ?? 'anonymous'), 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('records', 'readwrite'); tx.objectStore('records').clear();
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); reject(tx.error); };
    });
    cacheDelete(`${localStorage.getItem('bet:active-account') ?? 'anonymous'}:slipgen:`);
    window.dispatchEvent(new Event('local-history-cleared'));
    setMessage('Local history and drafts were deleted from this device.');
  };
  return <section className="settings-page"><h2>Settings</h2><div className="card"><h3>Local data</h3>
    <p className="muted">Delete this account’s saved local history, catalogs and drafts from this browser.</p>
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
  const [ready, setReady] = useState(false);
  const [selected, setSelected] = useState<TabId>(() => {
    const hash = location.hash.slice(1);
    return tabs.some((tab) => tab.id === hash) ? hash as TabId : 'stake';
  });
  const [publicResult, setPublicResult] = useState<SlipResult | null>(null);
  const [publicError, setPublicError] = useState('');
  const panelRefs = useRef(new Map<TabId, HTMLElement>());

  useEffect(() => {
    const sharedKey = new URLSearchParams(location.search).get('view');
    if (sharedKey) {
      void fetchSharedSet(sharedKey).then((value) => setPublicResult(value as SlipResult))
        .catch((reason: unknown) => setPublicError(reason instanceof Error ? reason.message : String(reason)));
      setReady(true); return;
    }
    void fetch('/api/auth/me').then(async (response) => {
      if (response.status === 401) { localStorage.removeItem('bet:active-account'); localStorage.removeItem('bet:account-profile'); return null; }
      if (!response.ok) throw new Error('Account service unavailable');
      return await response.json() as Account;
    })
      .then(async (current) => {
        if (current) {
          await setStorageScope(current.id);
          localStorage.setItem('bet:active-account', current.id);
          localStorage.setItem('bet:account-profile', JSON.stringify(current));
          setAccount(current);
        }
        setReady(true);
      }).catch(async () => {
        const id = localStorage.getItem('bet:active-account');
        if (id) {
          try {
            await setStorageScope(id);
            const profile = JSON.parse(localStorage.getItem('bet:account-profile') ?? 'null') as Account | null;
            setAccount(profile ?? { id, email: 'Offline account', role: 'USER', admin: false });
          } catch { /* IndexedDB is unavailable; show the account gate instead. */ }
        }
        setReady(true);
      });
  }, []);

  useEffect(() => {
    tabs.forEach((tab) => {
      const panel = panelRefs.current.get(tab.id);
      if (panel && tab.mount) tab.mount(panel);
    });
  }, [account]);

  const signedIn = async (current: Account): Promise<void> => {
    await setStorageScope(current.id);
    localStorage.setItem('bet:active-account', current.id);
    localStorage.setItem('bet:account-profile', JSON.stringify(current));
    setAccount(current);
  };
  const logout = async (): Promise<void> => {
    try { await fetch('/api/auth/logout', { method: 'POST' }); } catch { /* clear this browser session even while offline */ }
    setAccount(null); localStorage.removeItem('bet:active-account'); localStorage.removeItem('bet:account-profile');
  };
  const select = (id: TabId): void => { setSelected(id); history.replaceState(null, '', `#${id}`); };

  if (!ready) return <main className="auth-page"><p className="muted">Loading Bet tools…</p></main>;
  if (new URLSearchParams(location.search).has('view')) return <main className="public-view"><h1>Shared bet slips</h1>{publicError ? <p className="bad">{publicError}</p> : publicResult ? <ResultView result={publicResult} readOnly /> : <p>Loading shared slips…</p>}</main>;
  if (!account) return <AuthGate onAccount={(current) => void signedIn(current)} />;

  const visibleTabs = tabs.filter((tab) => tab.id !== 'admin' || account.admin);
  return <>
    <header className="app-header"><h1>Bet tools</h1><div><span className="account-label">{account.email}</span><button type="button" onClick={() => void logout()}>Sign out</button></div></header>
    <nav className="tabs" aria-label="Bet tools">
      {visibleTabs.map((tab) => <button key={tab.id} className={selected === tab.id ? 'active' : ''}
        aria-current={selected === tab.id ? 'page' : undefined} onClick={() => select(tab.id)}>{tab.title}</button>)}
    </nav>
    <main>
      {visibleTabs.map((tab) => <section key={tab.id} hidden={selected !== tab.id}
        ref={(node) => { if (node) panelRefs.current.set(tab.id, node); else panelRefs.current.delete(tab.id); }}>
        {tab.id === 'slips' ? <SlipsView /> : tab.id === 'sports' ? <SportsView /> : tab.id === 'settings' ? <SettingsView /> : tab.id === 'admin' ? <AdminView /> : null}
      </section>)}
    </main>
  </>;
}

const app = document.getElementById('app');
if (app === null) throw new Error('Missing #app element');
createRoot(app).render(<App />);

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => { void navigator.serviceWorker.register('/sw.js'); }, { once: true });
}
