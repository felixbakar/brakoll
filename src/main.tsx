import { createRoot } from 'react-dom/client';
import { App, Guard } from './ui/app.tsx';
import { watchKeyboard } from './ui/keyboard.ts';
import { startPwa } from './ui/pwa.ts';
import { boot } from './data/store.ts';
import './styles.css';

createRoot(document.getElementById('app')!).render(<Guard><App /></Guard>);
void boot();
void startPwa();
watchKeyboard();
