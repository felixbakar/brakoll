import { useEffect, useState } from 'react';
import { currentTerm, yearlyCost } from '../core/bills.ts';
import { categoryColor, categoryOf, colorIn, PALETTES } from '../core/categories.ts';
import { periodRange, periodOf } from '../core/period.ts';
import { formatDate, nthDay } from '../core/dates.ts';
import { formatKrRounded } from '../core/money.ts';
import { demoData } from '../data/demo.ts';
import { dropDatabase, REAL_DB } from '../data/db.ts';
import { enterDemo, leaveDemo, newId, toast, updateSettings, useApp } from '../data/store.ts';
import type { CustomCategory } from '../core/types.ts';
import { Button, Confirm, cx, LinkRow, Page, Section, Segments, SelectField, Sheet, TextField, Toggle } from './parts.tsx';
import { closeSheet, go, openSheet } from './shell.ts';
import { formatSwish } from '../core/swish.ts';
import { NumberSheet } from './swish.tsx';
import { CATEGORY_ICONS, Icon } from './icons.tsx';
import { addFace, hasFace } from './face.ts';
import { SetPinSheet } from './lock.tsx';
import { activate, checkForUpdate, useUpdate } from './pwa.ts';

/** Only shown on phones that can do it. The code always works too. */
function FaceToggle() {
  const lock = useApp().data.settings.lock!, [can, setCan] = useState(false);
  useEffect(() => { void hasFace().then(setCan); }, []);
  if (!can && !lock.face) return null;
  const turn = async (on: boolean) => {
    if (!on) { void updateSettings({ lock: { ...lock, face: null } }, 'Nu gäller bara koden'); return; }
    const face = await addFace();
    if (face) void updateSettings({ lock: { ...lock, face } }, 'Klart! Koden fungerar också');
    else toast('Det gick inte. Koden gäller som förut.', { tone: 'bad' });
  };
  return <Toggle label="Lås upp med ansikte eller finger" hint={lock.face ? 'Koden fungerar också.' : 'Telefonen sparar en nyckel som heter Bra koll bland dina lösenord.'} value={!!lock.face} onChange={(on) => void turn(on)} />;
}

export function SettingsPage() {
  const { data, today, demo } = useApp();
  const s = data.settings;
  const update = useUpdate();
  const [checking, setChecking] = useState(false);
  const range = periodRange(periodOf(today, s.periodDay), s.periodDay);
  const salary = data.bills.find((b) => b.category === 'lon' && !b.deletedAt);
  const suggested = salary ? Math.min(28, Number(currentTerm(salary).start.slice(8))) : 25;
  return (
    <Page title="Inställningar" backTo="mer">
      <Section title="Utseende"><Segments label="Tema" value={s.theme} onChange={(theme) => void updateSettings({ theme, themeChosen: true })} options={[['dark', 'Mörkt'], ['light', 'Ljust'], ['auto', 'Auto']]} />
        <div className="palettes" role="group" aria-label="Färger på räkningarna">{PALETTES.map(([id, name]) => <button key={id} type="button" aria-pressed={s.palette === id} onClick={() => void updateSettings({ palette: id })}><span aria-hidden="true">{['boende', 'el', 'streaming', 'internet', 'forsakring'].map((c) => <i key={c} style={{ '--c': colorIn(c, id) }} />)}</span>{name}</button>)}</div>
      </Section>
      <Section title="Månaden">
        <SelectField label="Månaden börjar" value={String(s.periodDay)} onChange={(v) => void updateSettings({ periodDay: Number(v) })} options={Array.from({ length: 28 }, (_, i) => [String(i + 1), i === 0 ? 'Den 1:a, som vanligt' : i + 1 === suggested ? `Den ${nthDay(i + 1)}, på lönedagen` : `Den ${nthDay(i + 1)}`])} hint={s.periodDay === 1 ? 'Välj lönedagen om du hellre vill se vad varje lön ska räcka till.' : `Nu: ${formatDate(range.from, today)} till ${formatDate(range.to, today)}`} />
        <SelectField label="Visa under Betala nu" value={String(s.soonDays)} onChange={(v) => void updateSettings({ soonDays: Number(v) })} options={[['1', '1 dag före'], ['3', '3 dagar före'], ['5', '5 dagar före'], ['7', 'En vecka före'], ['10', '10 dagar före'], ['14', 'Två veckor före']]} />
      </Section>
      <Section title="Delat med andra"><PartnerField value={s.partner} /><div className="links"><LinkRow icon="wallet" color="#5fd48f" title="Ditt Swish-nummer" value={s.swish ? formatSwish(s.swish) : 'Lägg till'} onClick={() => openSheet(<NumberSheet who="" />)} />{Object.entries(s.phones).map(([n, p]) => <LinkRow key={n} icon="people" color="#b49bff" title={n.replace(/^./, (c) => c.toUpperCase())} value={formatSwish(p)} onClick={() => openSheet(<NumberSheet who={n.replace(/^./, (c) => c.toUpperCase())} />)} />)}</div></Section>
      <Section title="Kodlås">
        {demo ? <p className="lead">Går inte att slå på i exemplet.</p> : <>
          <Toggle label="Fråga efter kod" hint="Hindrar den som lånar telefonen från att öppna appen. Datan krypteras inte av koden." value={!!s.lock} onChange={(on) => (on ? openSheet(<SetPinSheet />) : openSheet(<Confirm title="Stänga av kodlåset?" text="Vem som helst som har telefonen upplåst kan då öppna appen." yes="Stäng av" onYes={() => void updateSettings({ lock: null }, 'Kodlåset är av')} />))} />
          {s.lock && <FaceToggle />}
          {s.lock && <SelectField label="Lås efter" value={String(s.lockAfterMin)} onChange={(v) => void updateSettings({ lockAfterMin: Number(v) })} options={[['0', 'Direkt'], ['2', '2 minuter'], ['10', '10 minuter'], ['60', 'En timme']]} />}</>}
      </Section>
      <Section title="Egna kategorier">
        <div className="links">{s.categories.map((c) => <LinkRow key={c.id} icon={c.icon} color={categoryColor(c.id)} title={c.name} value={formatKrRounded(data.bills.filter((b) => b.category === c.id && !b.deletedAt).reduce((t, b) => t + yearlyCost(b, today), 0) / 12) + ' per mån'} onClick={() => openSheet(<CategoryForm cat={c} />)} />)}</div>
        <Button icon="plus" onClick={() => openSheet(<CategoryForm />)}>Ny kategori</Button>
        {s.rules.length > 0 && <div className="links links-gap"><LinkRow icon="book" color="#b49bff" title="Det appen har lärt sig" text="Vilken kategori en butik hör till" value={s.rules.length} onClick={() => openSheet(<RulesSheet />)} /></div>}
      </Section>
      <Section title="Om appen">
        <p className="lead">Bra koll {__VERSION__}. Allt sparas i den här telefonen. Inget lämnar den om du inte själv delar något eller öppnar Swish.</p>
        <div className="links">
          {update ? <LinkRow icon="download" title="Uppdatera nu" text="En ny version är hämtad. Dina räkningar ligger kvar." onClick={() => activate()} /> : <LinkRow icon="repeat" title={checking ? 'Letar …' : 'Leta efter ny version'} onClick={() => { setChecking(true); void checkForUpdate().then((r) => { setChecking(false); if (r === 'none') toast('Du har den senaste versionen'); if (r === 'offline') toast('Kunde inte leta. Är du uppkopplad?'); }); }} />}
          {demo ? <LinkRow icon="eye" color="#6ea8ff" title="Avsluta exemplet" onClick={() => void leaveDemo().then(() => go('hem'))} /> : <LinkRow icon="eye" color="#6ea8ff" title="Titta på exemplet" text="Dina egna räkningar ligger kvar orörda" onClick={() => void enterDemo(demoData(today)).then(() => go('hem'))} />}
          {!demo && <LinkRow icon="trash" tone="bad" title="Radera allt" onClick={() => openSheet(<EraseSheet />)} />}
        </div>
      </Section>
    </Page>
  );
}

function PartnerField({ value }: { value: string }) {
  const [v, setV] = useState(value);
  return <div onBlur={() => { if (v.trim() !== value) void updateSettings({ partner: v.trim() }, 'Namnet är sparat'); }}><TextField label="Vem delar du oftast med?" value={v} onChange={setV} placeholder="Namn" hint="Fylls i åt dig när du delar en räkning." /></div>;
}

function CategoryForm({ cat }: { cat?: CustomCategory }) {
  const { data } = useApp();
  const [name, setName] = useState(cat?.name ?? '');
  const [icon, setIcon] = useState(cat?.icon ?? 'gift');
  const list = data.settings.categories;
  return (
    <Sheet title={cat ? 'Ändra kategori' : 'Ny kategori'} footer={<>{cat && <Button kind="bad" onClick={() => { closeSheet(); void updateSettings({ categories: list.filter((c) => c.id !== cat.id) }, `${cat.name} borttagen`); }}>Ta bort</Button>}<Button kind="main" full={!cat} disabled={!name.trim()} onClick={() => { closeSheet(); const v = { id: cat?.id ?? 'egen-' + newId(), name: name.trim(), icon }; void updateSettings({ categories: cat ? list.map((c) => (c.id === cat.id ? v : c)) : [...list, v] }, 'Kategorin är sparad'); }}>Spara</Button></>}>
      <TextField label="Namn" value={name} onChange={setName} maxLength={30} />
      <div className="iconpick" role="group" aria-label="Ikon">{CATEGORY_ICONS.map((i) => <button key={i} type="button" aria-label={i} aria-pressed={i === icon} className={cx(i === icon && 'on')} onClick={() => setIcon(i)}><Icon name={i} /></button>)}</div>
      {cat && <p className="sheet-text">Tar du bort kategorin visas dess räkningar under Övrigt.</p>}
    </Sheet>
  );
}

function RulesSheet() {
  const { data } = useApp();
  const { rules, categories } = data.settings;
  return (
    <Sheet title="Det appen har lärt sig">
      <p className="sheet-text">När du ändrar kategori på ett köp från banken minns appen det till nästa gång. Tryck för att glömma.</p>
      <ul className="occs">{rules.map((r) => <li key={r.match}><button type="button" className="txn" onClick={() => void updateSettings({ rules: rules.filter((x) => x !== r) }, `${r.match} är glömd`)}><Icon name="close" /><span className="occ-text"><b>{r.match}</b><small>{categoryOf(r.category, categories).name}</small></span></button></li>)}</ul>
      {!rules.length && <p className="lead">Inget än.</p>}
    </Sheet>
  );
}

function EraseSheet() {
  const [word, setWord] = useState('');
  return (
    <Sheet title="Radera allt?" footer={<Button kind="bad" full disabled={word.trim().toLowerCase() !== 'radera'} onClick={() => void dropDatabase(REAL_DB).then(() => { try { localStorage.clear(); } catch { /* private mode */ } location.hash = ''; location.reload(); })}>Radera allt för alltid</Button>}>
      <p className="sheet-text">Alla räkningar, bilder och kopior från tidigare dagar försvinner från telefonen. Det går inte att ångra. Bara en backup-fil som du själv har sparat finns kvar.</p>
      <TextField label="Skriv radera för att fortsätta" value={word} onChange={setWord} />
    </Sheet>
  );
}
