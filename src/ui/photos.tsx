import { useEffect, useState } from 'react';
import { getOne, type StoredFile } from '../data/db.ts';
import { readPdf, toLines } from '../core/pdf.ts';
import { Button, Sheet } from './parts.tsx';
import { closeSheet, openSheet } from './shell.ts';
import { Icon } from './icons.tsx';

interface Shown { id: string; url: string; type: string; name: string; bytes: ArrayBuffer }

/** Loads files as object URLs and frees them again. */
function useFiles(ids: string[]): Shown[] {
  const [files, setFiles] = useState<Shown[]>([]);
  const key = ids.join();
  useEffect(() => {
    let live = true;
    const urls: string[] = [];
    void Promise.all(ids.map((id) => getOne<StoredFile>('files', id))).then((list) => {
      if (!live) return;
      setFiles(list.filter((f): f is StoredFile => !!f).map((f) => {
        const url = URL.createObjectURL(new Blob([f.bytes], { type: f.type }));
        urls.push(url);
        return { id: f.id, url, type: f.type, name: f.name, bytes: f.bytes };
      }));
    });
    return () => { live = false; urls.forEach((u) => URL.revokeObjectURL(u)); };
  }, [key]);
  return files;
}

export function Photos({ ids, title, onRemove }: { ids: string[]; title: string; onRemove: (id: string) => void }) {
  const files = useFiles(ids);
  if (!files.length) return null;
  return (
    <ul className="photos">
      {files.map((f, i) => (
        <li key={f.id}>
          <button type="button" aria-label={f.type === 'application/pdf' ? 'Visa PDF' : `Visa bild ${i + 1}`} onClick={() => openSheet(<PhotoSheet id={f.id} title={title} onRemove={onRemove} />)}>
            {f.type === 'application/pdf' ? <span className="pdf"><Icon name="slip" />PDF</span> : <img src={f.url} alt="" />}
          </button>
        </li>
      ))}
    </ul>
  );
}

function PhotoSheet({ id, title, onRemove }: { id: string; title: string; onRemove: (id: string) => void }) {
  const [file] = useFiles([id]);
  const pdf = file?.type === 'application/pdf';
  const share = file ? new File([file.bytes], file.name || 'faktura.pdf', { type: file.type }) : null;
  const canShare = !!share && typeof navigator.share === 'function' && !!navigator.canShare?.({ files: [share] });
  // A web app on the home screen cannot show a PDF in a new window, but the share menu can always open and save one.
  const open = () => { if (canShare) void navigator.share({ files: [share!] }).catch(() => undefined); else window.open(file!.url); };
  return (
    <Sheet title={title} footer={<>
      <Button kind="bad" icon="trash" onClick={() => { closeSheet(); onRemove(id); }}>Ta bort</Button>
      {file && <Button kind={pdf ? 'main' : 'plain'} icon="upload" onClick={open}>{canShare ? 'Öppna eller dela' : 'Öppna'}</Button>}
    </>}>
      {file && !pdf && <img className="photo-full" src={file.url} alt={`Bild till ${title}`} />}
      {file && pdf && <PdfPreview bytes={file.bytes} />}
    </Sheet>
  );
}

/** What the invoice says, as text that can be read and copied without leaving the app. */
function PdfPreview({ bytes }: { bytes: ArrayBuffer }) {
  const [lines, setLines] = useState<string[][] | null>(null);
  useEffect(() => {
    let live = true;
    readPdf(new Uint8Array(bytes)).then((p) => p.pages.flatMap(toLines).map((l) => l.map((c) => c.text)), () => []).then((l) => { if (live) setLines(l); });
    return () => { live = false; };
  }, [bytes]);
  if (!lines) return <p className="sheet-text">Läser …</p>;
  if (!lines.length) return <p className="sheet-text">Texten i filen går inte att visa här. Öppna den i stället.</p>;
  return <div className="paper">{lines.map((l, i) => <p key={i}>{l.map((c, k) => <span key={k}>{c}</span>)}</p>)}</div>;
}
