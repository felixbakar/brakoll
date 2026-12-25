import { many } from '../core/money.ts';
import { useEffect, useState } from 'react';
import { BackupError, fromBase64, makeBackup, openBackup, toBase64, type BackupFile } from '../core/backup.ts';
import { formatDate, localToday } from '../core/dates.ts';
import { mergeData } from '../core/validate.ts';
import type { Data } from '../core/types.ts';
import { getAll, type Snapshot, type StoredFile } from '../data/db.ts';
import { getState, leaveDemo, replaceData, takeSnapshot, toast, updateSettings, useApp } from '../data/store.ts';
import { Button, Confirm, giveFile, LinkRow, Page, pickFile, Section, Segments, Sheet, TextField } from './parts.tsx';
import { closeAllSheets, closeSheet, openSheet } from './shell.ts';
import { Icon } from './icons.tsx';

/** Days since the last backup, or since the first record when there is none. */
export function backupAge(last: number | null): number | null {
  const { data } = getState();
  const from = last ?? Math.min(...data.bills.map((b) => b.createdAt), Infinity);
  return Number.isFinite(from) ? Math.floor((Date.now() - from) / 864e5) : null;
}

export function BackupPage() {
  const { data, today, demo } = useApp();
  const [snaps, setSnaps] = useState<Snapshot[]>([]);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  useEffect(() => {
    if (!demo) void getAll<Snapshot>('snapshots').then((l) => setSnaps(l.sort((a, b) => b.at - a.at)));
    void navigator.storage?.persisted?.().then(setPersisted);
  }, [data, demo]);
  const last = data.settings.lastBackup;
  return (
    <Page title="Backup" backTo="mer">
      <p className="lead">{last ? <>Senaste backup: <b>{formatDate(localToday(new Date(last)), today)}</b>.</> : 'Du har inte sparat någon backup än.'} Allt finns bara i den här telefonen, så spara en fil då och då i iCloud Drive eller Filer.</p>
      <div className="stack">
        <Button kind="main" full icon="download" onClick={() => openSheet(<SaveBackupSheet />)}>Spara backup</Button>
        <Button full icon="upload" onClick={() => openSheet(<RestoreSheet />)}>Läs in backup</Button>
      </div>
      {persisted === false && !demo && <LinkRow icon="lock" title="Skydda från att rensas" text="Be telefonen att aldrig rensa appens data för att få plats." onClick={() => void navigator.storage.persist().then((ok) => { setPersisted(ok); toast(ok ? 'Datan är skyddad' : 'Telefonen sa nej. Lägg appen på hemskärmen och prova igen.'); })} />}
      {snaps.length > 0 && <Section title="Tidigare dagar"><p className="sheet-text">Appen sparar en kopia varje dag du öppnar den. Bilder ingår inte.</p>
        <ul className="occs">{snaps.map((s) => <li key={s.id}><button type="button" className="txn" onClick={() => openSheet(<Confirm title={`Gå tillbaka till ${formatDate(localToday(new Date(s.at)), today)}?`} text="Allt blir som det var då. En kopia av hur det är nu sparas först, så du kan ångra dig." yes="Gå tillbaka" onYes={() => void (async () => {
          const b = await openBackup(s.json);
          await takeSnapshot('Före återställning');
          await replaceData({ ...b.data, settings: { ...b.data.settings, lock: getState().data.settings.lock } }, null);
          toast('Återställt');
        })()} />)}><Icon name="calendar" /><span className="occ-text"><b>{formatDate(localToday(new Date(s.at)), today)}</b><small>{s.reason}, kl. {new Date(s.at).toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' })}</small></span><Icon name="right" size={18} /></button></li>)}</ul></Section>}
    </Page>
  );
}

function SaveBackupSheet() {
  const [mode, setMode] = useState<'open' | 'locked'>('open');
  const [pw, setPw] = useState('');
  const [ready, setReady] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const name = `brakoll-backup-${localToday()}.json`;
  const build = async () => {
    setBusy(true);
    try {
      const files: BackupFile[] = (await getAll<StoredFile>('files')).map((f) => ({ id: f.id, name: f.name, type: f.type, base64: toBase64(new Uint8Array(f.bytes)) }));
      setReady(await makeBackup(getState().data, files, mode === 'locked' ? pw : '', new Date()));
    } catch (e) { console.error('backup failed', e); toast('Backupen kunde inte skapas.', { tone: 'bad' }); }
    setBusy(false);
  };
  // iOS only opens the share sheet directly from a tap, so building and saving are two steps.
  const give = async () => { if (await giveFile(name, 'application/json', ready!)) { closeSheet(); if (!getState().demo) await updateSettings({ lastBackup: Date.now() }); toast('Backupen är klar'); } };
  return (
    <Sheet title="Spara backup" footer={ready ? <Button kind="main" full icon="share" onClick={() => void give()}>Spara filen</Button> : <Button kind="main" full disabled={busy || (mode === 'locked' && pw.length < 4)} onClick={() => void build()}>{busy ? 'Skapar …' : 'Skapa backup'}</Button>}>
      {ready ? <p className="sheet-text">Filen är klar ({Math.max(1, Math.round(ready.length / 1024))} kB). Välj <b>Spara i Filer</b> så hamnar den i iCloud Drive eller i telefonen.</p> : <>
        <Segments label="Skydd" value={mode} onChange={setMode} options={[['open', 'Utan lösenord'], ['locked', 'Med lösenord']]} />
        {mode === 'locked' ? <TextField label="Välj ett lösenord för filen" value={pw} onChange={setPw} type="password" autoComplete="new-password" hint="Minst 4 tecken. Glömmer du det går filen inte att öppna, inte ens av mig som gjort appen." /> : <p className="sheet-text">Den som får tag på filen kan läsa den.</p>}</>}
    </Sheet>
  );
}

export function RestoreSheet() {
  const [text, setText] = useState('');
  const [pw, setPw] = useState('');
  const [error, setError] = useState('');
  const [found, setFound] = useState<{ data: Data; files: BackupFile[]; exportedAt: string; dropped: number } | null>(null);
  const [asks, setAsks] = useState(false);
  const [busy, setBusy] = useState(false);
  const { data, today } = useApp();
  const messages: Record<BackupError['code'], string> = {
    'not-json': 'Filen är inte en backup. Välj filen som heter brakoll-backup och slutar på .json.', 'not-ours': 'Filen kommer från en annan app.',
    'too-new': 'Backupen är gjord med en nyare version. Uppdatera appen och prova igen.', 'needs-password': '', 'wrong-password': 'Fel lösenord, eller så är filen skadad.',
  };
  const tryOpen = async (t: string, password: string) => {
    setBusy(true); setError('');
    try { setFound(await openBackup(t, password)); setAsks(false); }
    catch (e) { const code = e instanceof BackupError ? e.code : 'not-json'; if (code === 'needs-password') setAsks(true); else setError(messages[code]); }
    setBusy(false);
  };
  const apply = async (merge: boolean) => {
    if (!found) return;
    setBusy(true);
    try {
      if (getState().demo) await leaveDemo();
      const now = getState().data;
      await takeSnapshot('Före inläsning');
      const files: StoredFile[] = found.files.map((f) => ({ id: f.id, name: f.name, type: f.type, bytes: fromBase64(f.base64).buffer, createdAt: Date.now() }));
      const next = merge ? mergeData(now, found.data) : null;
      await replaceData(next?.data ?? { ...found.data, settings: { ...found.data.settings, lock: now.settings.lock } }, files);
      closeAllSheets();
      toast(next ? `${next.added} nya och ${next.updated} uppdaterade` : 'Backupen är inläst');
    } catch (e) { console.error('restore failed', e); setError('Backupen kunde inte läsas in. Inget har ändrats.'); setBusy(false); }
  };
  const mine = data.bills.filter((b) => !b.deletedAt).length;
  return (
    <Sheet title="Läs in backup" footer={found ? (mine ? <><Button disabled={busy} onClick={() => void apply(true)}>Slå ihop</Button><Button kind="main" disabled={busy} onClick={() => openSheet(<Confirm title="Ersätta allt?" text="Det som finns i appen nu byts ut mot backupen. En kopia sparas först under Tidigare dagar." yes="Ersätt" bad onYes={() => void apply(false)} />)}>Ersätt allt</Button></> : <Button kind="main" full disabled={busy} onClick={() => void apply(false)}>Läs in</Button>)
      : asks ? <Button kind="main" full disabled={!pw || busy} onClick={() => void tryOpen(text, pw)}>{busy ? 'Öppnar …' : 'Öppna'}</Button>
        : <Button kind="main" full icon="upload" onClick={() => pickFile('.json,application/json', (f) => void f.text().then((t) => { setText(t); return tryOpen(t, ''); }))}>Välj fil</Button>}>
      {found ? <>
        <p className="sheet-text">Backup från <b>{found.exportedAt ? formatDate(found.exportedAt.slice(0, 10), today) : 'okänt datum'}</b> med {many(found.data.bills.filter((b) => !b.deletedAt).length, 'räkning', 'räkningar')}, {many(found.data.txns.filter((t) => !t.deletedAt).length, 'utgift', 'utgifter')} och {many(found.files.length, 'bild', 'bilder')}.</p>
        {mine > 0 && <p className="sheet-text"><b>Slå ihop</b> behåller det du har och lägger till det som är nytt, till exempel från en annan telefon. <b>Ersätt allt</b> gör appen likadan som backupen.</p>}
        {found.dropped > 0 && <p className="note note-bad"><Icon name="warn" size={18} />{found.dropped === 1 ? 'En post i filen var skadad' : `${found.dropped} poster i filen var skadade`} och tas inte med.</p>}
      </> : asks ? <TextField label="Filens lösenord" value={pw} onChange={setPw} type="password" autoComplete="current-password" error={error || null} />
        : <p className="sheet-text">Välj en fil som du har sparat från appen. Du får se vad den innehåller innan något ändras.</p>}
      {error && !asks && <p className="note note-bad" role="alert"><Icon name="warn" size={18} />{error}</p>}
    </Sheet>
  );
}
