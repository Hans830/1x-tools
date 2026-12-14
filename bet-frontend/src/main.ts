import './style.css';
import { el } from './ui';
import { mountProfit } from './views/profit';
import { mountSlips } from './views/slips';
import { mountStake } from './views/stake';

interface Tab {
  readonly id: string;
  readonly title: string;
  readonly mount: (root: HTMLElement) => void;
}

const tabs: readonly Tab[] = [
  { id: 'stake', title: 'Stake', mount: mountStake },
  { id: 'profit', title: 'Profit', mount: mountProfit },
  { id: 'slips', title: 'Slips', mount: mountSlips },
];

const app = document.getElementById('app');
if (app === null) throw new Error('Missing #app element');

const nav = el('nav', { className: 'tabs' });
const panels = el('main');
const buttons = new Map<string, HTMLButtonElement>();
const sections = new Map<string, HTMLElement>();

function select(id: string): void {
  buttons.forEach((b, key) => b.classList.toggle('active', key === id));
  sections.forEach((s, key) => { s.hidden = key !== id; });
  history.replaceState(null, '', `#${id}`);
}

for (const tab of tabs) {
  const section = el('section', { hidden: true });
  tab.mount(section);
  const button = el('button', { textContent: tab.title, onclick: () => select(tab.id) });
  buttons.set(tab.id, button);
  sections.set(tab.id, section);
  nav.append(button);
  panels.append(section);
}

app.append(el('h1', { textContent: 'Bet tools' }), nav, panels);
select(tabs.find((t) => `#${t.id}` === location.hash)?.id ?? 'stake');
