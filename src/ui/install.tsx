import { useState } from 'react';
import { useApp } from '../data/store.ts';
import { Button } from './parts.tsx';
import { Icon } from './icons.tsx';
import { installed, promptInstall, useInstallPrompt } from './pwa.ts';
import { go } from './shell.ts';

const KEY = 'brakoll.install.later';
const isApple = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

/**
 * Safari may clear what a website has stored after a week without a visit. Home screen apps
 * are exempt, so this is about not losing data, not about promoting anything.
 */
export function InstallTip() {
  const { data, demo } = useApp();
  const prompt = useInstallPrompt();
  const [hidden, setHidden] = useState(() => { try { return Number(localStorage.getItem(KEY)) > Date.now(); } catch { return false; } });
  if (installed() || demo || hidden || (!isApple() && !prompt)) return null;
  const later = () => { try { localStorage.setItem(KEY, String(Date.now() + 5 * 864e5)); } catch { /* private mode */ } setHidden(true); };
  const has = data.bills.some((b) => !b.deletedAt);
  return (
    <section className="install" aria-label="Lägg på hemskärmen">
      <h2><Icon name="warn" />Lägg Bra koll på hemskärmen</h2>
      {isApple() ? <>
        <p>iPhone kan rensa det du har lagt in om du inte öppnar sidan på en vecka. Det händer inte när appen ligger på hemskärmen.</p>
        <p>Tryck på <b>Dela</b> <Icon name="share" size={18} /> och sedan <b>Lägg till på hemskärmen</b>.{has && ' Dina räkningar följer inte med av sig själva, så spara en backup först och läs in den i den nya appen.'}</p>
      </> : <p>Då öppnas den som en egen app och fungerar utan internet.</p>}
      <div className="row">{isApple() ? has && <Button kind="main" icon="download" onClick={() => go('mer/backup')}>Spara backup</Button> : <Button kind="main" onClick={() => void promptInstall()}>Installera</Button>}<Button onClick={later}>Senare</Button></div>
    </section>
  );
}
