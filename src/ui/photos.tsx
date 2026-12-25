import { useEffect, useState } from 'react';
import { getOne, type StoredFile } from '../data/db.ts';
import { Button, Sheet } from './parts.tsx';
import { closeSheet, openSheet } from './shell.ts';
import { Icon } from './icons.tsx';

interface Shown { id: string; url: string; type: string }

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
        return { id: f.id, url, type: f.type };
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
          <button type="button" aria-label={`Visa bild ${i + 1}`} onClick={() => (f.type === 'application/pdf' ? window.open(f.url) : openSheet(<PhotoSheet id={f.id} title={title} onRemove={onRemove} />))}>
            {f.type === 'application/pdf' ? <span className="pdf"><Icon name="slip" />PDF</span> : <img src={f.url} alt="" />}
          </button>
        </li>
      ))}
    </ul>
  );
}

function PhotoSheet({ id, title, onRemove }: { id: string; title: string; onRemove: (id: string) => void }) {
  const [file] = useFiles([id]);
  return <Sheet title={title} footer={<Button kind="bad" icon="trash" onClick={() => { closeSheet(); onRemove(id); }}>Ta bort bilden</Button>}>{file && <img className="photo-full" src={file.url} alt={`Bild till ${title}`} />}</Sheet>;
}
