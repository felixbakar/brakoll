import { Component, Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { occurrences, overdue } from '../core/bills.ts';
import { addDays } from '../core/dates.ts';
import { autoSettle } from '../data/actions.ts';
import { boot, clearOldToasts, dismiss, leaveDemo, refreshToday, useApp, useToasts } from '../data/store.ts';
import { AnalysisPage } from './analysis.tsx';
import { BackupPage } from './backup.tsx';
import { BillForm, PasteSheet } from './bill-form.tsx';
import { BillPage, BillsPage } from './bills.tsx';
import { HomePage } from './home.tsx';
import { Icon } from './icons.tsx';
import { ImportSheet } from './import.tsx';
import { LockGate } from './lock.tsx';
import { BillAccountPage, BudgetPage, GoalsPage, LoansPage, MorePage, RemindersPage, SharedPage, SubsPage, TrashPage } from './more.tsx';
import { Button, Empty, Page, Sheet, Tile } from './parts.tsx';
import { activate, useUpdate } from './pwa.ts';
import { ScanSheet } from './scan.tsx';
import { ReceivePage } from './share.tsx';
import { YearPage } from './year.tsx';
import { PlanPage } from './plan.tsx';
import { QuickSheet } from './quick.tsx';
import { ReportPage } from './report.tsx';
import { SettingsPage } from './settings.tsx';
import { closeSheet, go, openSheet, useRoute, useSheets } from './shell.ts';
import { StartPage } from './start.tsx';
import { ReceiptsPage, TxnForm, TxnsPage } from './txn.tsx';

const MORE: Record<string, () => ReactNode> = {
  utgifter: () => <TxnsPage />, kvitton: () => <ReceiptsPage />, abonnemang: () => <SubsPage />, budget: () => <BudgetPage />, sparmal: () => <GoalsPage />, lan: () => <LoansPage />, delat: () => <SharedPage />,
  rakningskonto: () => <BillAccountPage />, paminnelser: () => <RemindersPage />, backup: () => <BackupPage />, installningar: () => <SettingsPage />, papperskorg: () => <TrashPage />, arskoll: () => <YearPage />, manadsrapport: () => <ReportPage />, lonedag: () => <PlanPage />,
};

function Route({ route }: { route: string }) {
  const [a, b] = route.split('/');
  if (a === 'hem') return <HomePage />;
  if (a === 'rakningar') return <BillsPage />;
  if (a === 'rakning' && b) return <BillPage key={b} id={b} />;
  if (a === 'ta-emot' && b) return <ReceivePage key={b} code={b} />;
  if (a === 'kom-igang') return <StartPage />;
  if (a === 'analys') return <AnalysisPage />;
  if (a === 'mer') return b && MORE[b] ? <Fragment key={b}>{MORE[b]()}</Fragment> : <MorePage />;
  return <Page title="Sidan finns inte"><Empty icon="info" title="Hit leder ingen väg" text="Länken är gammal eller felskriven."><Button kind="main" onClick={() => go('hem')}>Till startsidan</Button></Empty></Page>;
}

function Add({ icon, color, title, text, wide, onClick }: { icon: string; color: string; title: string; text: string; wide?: boolean; onClick: () => void }) {
  return <button type="button" className={wide ? 'wide' : undefined} onClick={onClick}><Tile icon={icon} color={color} /><span><b>{title}</b><small>{text}</small></span></button>;
}

function AddSheet() {
  const pick = (node: ReactNode) => () => { closeSheet(); openSheet(node); };
  return (
    <Sheet title="Lägg till" className="sheet-small">
      <div className="addgrid">
        <Add icon="slip" color="#3ddc97" title="Räkning" text="Hyra, el, abonnemang" onClick={pick(<BillForm />)} />
        <Add icon="wallet" color="#ffbe3d" title="Utgift" text="Något du har köpt" onClick={pick(<TxnForm />)} />
        <Add icon="qr" color="#6ea8ff" title="Skanna en faktura" text="QR-kod, bild eller PDF" onClick={pick(<ScanSheet />)} />
        <Add icon="paste" color="#4fd1e8" title="Klistra in en faktura" text="Eller skriv den kort" onClick={pick(<PasteSheet />)} />
        <Add icon="list" color="#ff7eb6" title="Flera räkningar" text="Välj i en lista" onClick={() => { closeSheet(); go('kom-igang'); }} />
        <Add icon="edit" color="#ffa552" title="Flera köp" text="Skriv eller prata in" onClick={pick(<QuickSheet />)} />
        <Add icon="coins" color="#5fd48f" title="Lön" text="Eller annat som kommer varje månad" onClick={pick(<BillForm kind="income" />)} />
        <Add icon="gift" color="#ff8a7a" title="Engångsinkomst" text="Sålt något, fått tillbaka pengar" onClick={pick(<TxnForm kind="income" />)} />
        <Add wide icon="upload" color="#b49bff" title="Läs in från banken" text="CSV, Excel eller PDF" onClick={pick(<ImportSheet />)} />
      </div>
    </Sheet>
  );
}

function Tabs({ route }: { route: string }) {
  const { data, recs, today } = useApp();
  const due = useMemo(() => overdue(data.bills, recs, today).length, [data.bills, recs, today]);
  const top = route.split('/')[0];
  const tab = (id: string, icon: string, label: string, badge = 0) => (
    <button type="button" className="tab" aria-current={top === id || (id === 'rakningar' && top === 'rakning') ? 'page' : undefined} onClick={() => go(id)}>
      <Icon name={icon} /><span>{label}</span>{badge > 0 && <em aria-label={`${badge} försenade`}>{badge}</em>}
    </button>);
  return (
    <nav className="tabs" aria-label="Huvudmeny">
      {tab('hem', 'home', 'Hem')}{tab('rakningar', 'slip', 'Räkningar', due)}
      <button type="button" className="tab-add" aria-label="Lägg till" onClick={() => openSheet(<AddSheet />)}><Icon name="plus" size={28} /></button>
      {tab('analys', 'chart', 'Analys')}{tab('mer', 'list', 'Mer')}
    </nav>
  );
}

/** Everything outside an open dialog is inert, so messages move into the topmost one. */
function Toasts() {
  const list = useToasts(), sheets = useSheets();
  const [host, setHost] = useState<Element>(document.body);
  useLayoutEffect(() => { setHost([...document.querySelectorAll('dialog[open]')].at(-1) ?? document.body); }, [sheets]);
  const open = useRef(0);
  useLayoutEffect(() => { if (sheets.length > open.current) clearOldToasts(); open.current = sheets.length; }, [sheets]);
  return createPortal(<div className="toasts" role="status" aria-live="polite">{list.map((t) => <div key={t.id} className={t.tone ? 'toast toast-bad' : 'toast'}><span>{t.text}</span>{t.undo && <button type="button" onClick={() => { t.undo!(); dismiss(t.id); }}>Ångra</button>}</div>)}</div>, host);
}

function Overlays() {
  const sheets = useSheets();
  return <>{sheets.map((s) => <Fragment key={s.id}>{s.node}</Fragment>)}</>;
}

function Shell() {
  const s = useApp();
  const route = useRoute(), update = useUpdate();
  useEffect(() => { autoSettle(); }, [s.today, s.demo, s.data.bills]);
  useEffect(() => {
    const wake = () => { if (document.visibilityState === 'visible') refreshToday(); };
    const t = setInterval(wake, 60_000);
    document.addEventListener('visibilitychange', wake);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', wake); };
  }, []);
  const theme = s.data.settings.theme;
  useEffect(() => {
    const dark = matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const on = theme === 'dark' || (theme === 'auto' && dark.matches);
      document.documentElement.dataset.theme = on ? 'dark' : 'light';
      const color = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
      document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', color));
      try { localStorage.setItem('brakoll.theme', theme); } catch { /* private mode */ }
    };
    apply();
    dark.addEventListener('change', apply);
    return () => dark.removeEventListener('change', apply);
  }, [theme]);
  const badge = s.data.settings.badge && !s.demo;
  useEffect(() => {
    if (!('setAppBadge' in navigator)) return;
    const n = badge ? overdue(s.data.bills, s.recs, s.today).length + occurrences(s.data.bills, s.recs, s.today, addDays(s.today, 30), s.today, s.data.settings.soonDays).filter((o) => o.status === 'soon' && o.bill.kind === 'bill' && !o.bill.autoMark).length : 0;
    void (n ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => undefined);
  }, [badge, s.data, s.recs, s.today]);
  return (
    <LockGate>
      {s.demo && <div className="banner"><span>Du tittar på ett exempel</span><button type="button" onClick={() => void leaveDemo().then(() => go('hem'))}>Avsluta</button></div>}
      {update && <div className="banner banner-update"><span>En ny version finns</span><button type="button" onClick={() => activate()}>Uppdatera</button></div>}
      <Route route={route} />
      <Tabs route={route} />
      <Overlays />
      <Toasts />
    </LockGate>
  );
}

export function App() {
  const s = useApp();
  if (s.phase === 'loading') return null;
  if (s.phase === 'failed') return (
    <main className="page"><Empty icon="warn" title="Appen kom inte åt din data" text={s.error === 'blocked' ? 'Appen är öppen i en annan flik med en äldre version. Stäng den och prova igen.' : 'Dina räkningar ligger kvar i telefonen. Stäng appen helt och öppna den igen. Använder du privat surfning, öppna sidan i ett vanligt fönster.'}><Button kind="main" onClick={() => void boot()}>Prova igen</Button></Empty></main>
  );
  return <Shell />;
}

/** A bug in one screen must never look like lost data. */
export class Guard extends Component<{ children?: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  render() {
    if (!this.state.error) return this.props.children;
    return <main className="page"><Empty icon="warn" title="Något gick fel på den här sidan" text="Dina räkningar är sparade. Gå till startsidan och prova igen."><Button kind="main" onClick={() => { location.hash = '/hem'; location.reload(); }}>Till startsidan</Button></Empty><details className="lead"><summary>Teknisk information</summary><pre>{String(this.state.error.stack ?? this.state.error)}</pre></details></main>;
  }
}
