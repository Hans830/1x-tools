import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';
import { mountProfit } from './views/profit';
import { mountSlips } from './views/slips';
import { mountStake } from './views/stake';

type TabId = 'stake' | 'profit' | 'slips';
const tabs: { id: TabId; title: string; mount: (root: HTMLElement) => void }[] = [
  { id: 'stake', title: 'Stake', mount: mountStake },
  { id: 'profit', title: 'Profit', mount: mountProfit },
  { id: 'slips', title: 'Slips', mount: mountSlips },
];

function App(): React.JSX.Element {
  const [selected, setSelected] = useState<TabId>(() => {
    const hash = location.hash.slice(1);
    return tabs.some((tab) => tab.id === hash) ? hash as TabId : 'stake';
  });
  const panelRefs = useRef(new Map<TabId, HTMLElement>());

  useEffect(() => {
    tabs.forEach((tab) => {
      const panel = panelRefs.current.get(tab.id);
      if (panel) tab.mount(panel);
    });
  }, []);

  const select = (id: TabId): void => {
    setSelected(id);
    history.replaceState(null, '', `#${id}`);
  };

  return <>
    <h1>Bet tools</h1>
    <nav className="tabs" aria-label="Bet tools">
      {tabs.map((tab) => <button key={tab.id} className={selected === tab.id ? 'active' : ''}
        aria-current={selected === tab.id ? 'page' : undefined} onClick={() => select(tab.id)}>{tab.title}</button>)}
    </nav>
    <main>
      {tabs.map((tab) => <section key={tab.id} hidden={selected !== tab.id}
        ref={(node) => { if (node) panelRefs.current.set(tab.id, node); else panelRefs.current.delete(tab.id); }} />)}
    </main>
  </>;
}

const app = document.getElementById('app');
if (app === null) throw new Error('Missing #app element');
createRoot(app).render(<App />);
