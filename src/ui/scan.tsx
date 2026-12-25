import { useEffect, useRef, useState } from 'react';
import { parseBill } from '../core/parse-bill.ts';
import { invoiceText, PdfError, readPdf } from '../core/pdf.ts';
import { readStatement } from '../core/pdf-statement.ts';
import { readQr, toGray } from '../core/qr.ts';
import { getState } from '../data/store.ts';
import { PasteSheet } from './bill-form.tsx';
import { ImportSheet } from './import.tsx';
import { openInvoice } from './invoice.tsx';
import { Button, pickFile, Sheet } from './parts.tsx';
import { closeSheet, go, openSheet } from './shell.ts';
import { findCode } from '../core/share.ts';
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

/** The QR code in a picture. It can fill the picture or sit in a corner of it, so several sizes are tried. */
function codeIn(f: Blob): Promise<string | null> {
  const url = URL.createObjectURL(f), img = new Image();
  return new Promise<string | null>((done, fail) => {
    img.onload = () => done([1400, 900, 2200, 600].reduce<string | null>((t, s) => t ?? look(img, s, false), null));
    img.onerror = () => fail(new Error('unreadable picture'));
    img.src = url;
  }).finally(() => URL.revokeObjectURL(url));
}

/** Points the camera at the QR code that most Swedish invoices carry. */
export function ScanSheet() {
  const video = useRef<HTMLVideoElement | null>(null);
  const [state, setState] = useState<'starting' | 'on' | 'denied' | 'none'>('starting');
  const [message, setMessage] = useState('');
  const done = useRef(false);

  const found = (text: string): boolean => {
    const bills = findCode(text);
    if (bills) { done.current = true; navigator.vibrate?.(40); closeSheet(); go('ta-emot/' + bills); return true; }
    const p = parseBill(text, getState().today);
    if (p.amount === null && !p.ocr) { setMessage('Den koden hör inte till en faktura. Leta efter en QR-kod vid betalningsuppgifterna.'); return false; }
    done.current = true;
    navigator.vibrate?.(40);
    closeSheet();
    openInvoice(p);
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

  const fromPhoto = async (f: Blob) => {
    try {
      const text = await codeIn(f);
      if (!text) setMessage('Hittade ingen QR-kod i bilden. Ta ett foto närmare koden, eller klistra in texten i stället.'); else found(text);
    } catch { setMessage('Bilden gick inte att läsa.'); }
  };

  const fromPdf = async (f: File) => {
    setMessage('Läser fakturan …');
    try {
      const pdf = await readPdf(new Uint8Array(await f.arrayBuffer())), p = parseBill(invoiceText(pdf), getState().today);
      if (!p.ocr && !p.giro && readStatement(pdf).rows.length > 4) { done.current = true; closeSheet(); openSheet(<ImportSheet file={f} />); return; }
      if (p.amount === null && !p.ocr && !p.giro) { setMessage('Hittade inget att betala i filen. Är det rätt PDF?'); return; }
      done.current = true;
      closeSheet();
      openInvoice(p, f);
    } catch (e) {
      const code = e instanceof PdfError ? e.code : '';
      if (e instanceof PdfError) for (const x of e.images) { const text = await codeIn(new Blob([x as BlobPart], { type: 'image/jpeg' })).catch(() => null); if (text && found(text)) return; }
      setMessage(code === 'locked' ? 'Filen är låst med lösenord. Öppna den, ta en skärmdump av QR-koden och välj bilden här.'
        : code === 'no-text' ? 'Fakturan är en inskannad bild utan text. Kopiera texten från den och välj Klistra in.' : 'Filen gick inte att läsa. Prova att ladda ner den igen.');
    }
  };

  return (
    <Sheet title="Skanna en faktura" footer={<><Button icon="camera" onClick={() => pickFile('image/*,application/pdf,.pdf', (f) => void (f.type === 'application/pdf' || /\.pdf$/i.test(f.name) ? fromPdf(f) : fromPhoto(f)))}>Bild eller PDF</Button><Button icon="paste" onClick={() => { closeSheet(); openSheet(<PasteSheet />); }}>Klistra in</Button></>}>
      {(state === 'starting' || state === 'on') && <div className="scan"><video ref={video} muted playsInline autoPlay aria-label="Kamerabild" /></div>}
      {state === 'denied' && <p className="note note-bad"><Icon name="camera" size={18} />Appen får inte använda kameran. Tillåt det i telefonens inställningar, eller välj en bild i stället.</p>}
      {state === 'none' && <p className="note"><Icon name="camera" size={18} />Ingen kamera hittades. Välj en bild av fakturan i stället.</p>}
      <p className="sheet-text" role="status">{message || 'Håll kameran över QR-koden på fakturan. Fick du den i mejlen? Spara PDF:en i Filer och välj den här.'}</p>
    </Sheet>
  );
}
