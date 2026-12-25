import { useEffect, useRef, useState } from 'react';
import { parseBill } from '../core/parse-bill.ts';
import { readQr, toGray } from '../core/qr.ts';
import { getState } from '../data/store.ts';
import { BillForm, PasteSheet } from './bill-form.tsx';
import { Button, pickFile, Sheet } from './parts.tsx';
import { closeSheet, openSheet } from './shell.ts';
import { Icon } from './icons.tsx';

type Source = HTMLVideoElement | HTMLImageElement;

/** Reads a square from the middle (video) or the whole picture at a given size. */
function look(src: Source, size: number, crop: boolean): string | null {
  const w = src instanceof HTMLVideoElement ? src.videoWidth : src.naturalWidth, h = src instanceof HTMLVideoElement ? src.videoHeight : src.naturalHeight;
  if (!w || !h) return null;
  const side = Math.min(w, h), sw = crop ? side : w, sh = crop ? side : h, k = Math.min(1, size / Math.max(sw, sh));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(sw * k)); c.height = Math.max(1, Math.round(sh * k));
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(src, (w - sw) / 2, (h - sh) / 2, sw, sh, 0, 0, c.width, c.height);
  return readQr(toGray(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height));
}

/** Points the camera at the QR code that most Swedish invoices carry. */
export function ScanSheet() {
  const video = useRef<HTMLVideoElement | null>(null);
  const [state, setState] = useState<'starting' | 'on' | 'denied' | 'none'>('starting');
  const [message, setMessage] = useState('');
  const done = useRef(false);

  const found = (text: string): boolean => {
    const p = parseBill(text, getState().today);
    if (p.amount === null && !p.ocr) { setMessage('Den koden hör inte till en faktura. Leta efter en QR-kod vid betalningsuppgifterna.'); return false; }
    done.current = true;
    navigator.vibrate?.(40);
    closeSheet();
    openSheet(<BillForm draft={p} />);
    return true;
  };

  useEffect(() => {
    let stream: MediaStream | null = null, timer = 0, live = true;
    const tick = () => {
      if (!live || done.current) return;
      const v = video.current;
      const text = v && v.readyState >= 2 ? look(v, 720, true) : null;
      if (text && found(text)) return;
      timer = window.setTimeout(tick, 120);
    };
    void (async () => {
      if (!navigator.mediaDevices?.getUserMedia) { setState('none'); return; }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 1280 } } });
        if (!live) { stream.getTracks().forEach((t) => t.stop()); return; }
        const v = video.current!;
        v.srcObject = stream;
        await v.play().catch(() => undefined);
        setState('on'); tick();
      } catch (e) { if (live) setState((e as Error).name === 'NotAllowedError' ? 'denied' : 'none'); }
    })();
    return () => { live = false; clearTimeout(timer); stream?.getTracks().forEach((t) => t.stop()); };
  }, []);

  const fromPhoto = (f: File) => {
    const url = URL.createObjectURL(f), img = new Image();
    img.onload = () => {
      // A code can fill the picture or sit in a corner of it, so look at several sizes.
      const text = [1400, 900, 2200, 600].reduce<string | null>((t, s) => t ?? look(img, s, false), null);
      URL.revokeObjectURL(url);
      if (!text) setMessage('Hittade ingen QR-kod i bilden. Ta ett foto närmare koden, eller klistra in texten i stället.'); else found(text);
    };
    img.onerror = () => { URL.revokeObjectURL(url); setMessage('Bilden gick inte att läsa.'); };
    img.src = url;
  };

  return (
    <Sheet title="Skanna en faktura" footer={<><Button icon="camera" onClick={() => pickFile('image/*', fromPhoto)}>Välj bild</Button><Button icon="paste" onClick={() => { closeSheet(); openSheet(<PasteSheet />); }}>Klistra in</Button></>}>
      {(state === 'starting' || state === 'on') && <div className="scan"><video ref={video} muted playsInline autoPlay aria-label="Kamerabild" /></div>}
      {state === 'denied' && <p className="note note-bad"><Icon name="camera" size={18} />Appen får inte använda kameran. Tillåt det i telefonens inställningar, eller välj en bild i stället.</p>}
      {state === 'none' && <p className="note"><Icon name="camera" size={18} />Ingen kamera hittades. Välj en bild av fakturan i stället.</p>}
      <p className="sheet-text" role="status">{message || 'Håll kameran över QR-koden på fakturan. Den sitter ofta nära betalningsuppgifterna.'}</p>
    </Sheet>
  );
}
