/**
 * Minimal reader for .xlsx, the only format some banks export. Reads the first sheet
 * as text cells. No writing, no formulas, no styles beyond detecting dates.
 */
async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function unzip(bytes: Uint8Array, want: (name: string) => boolean): Promise<Map<string, string>> {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 70_000); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('not a zip file');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out = new Map<string, string>();
  const dec = new TextDecoder();
  for (let i = 0; i < count; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true), size = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true), extra = dv.getUint16(p + 30, true), comment = dv.getUint16(p + 32, true);
    const at = dv.getUint32(p + 42, true);
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    if (want(name)) {
      const start = at + 30 + dv.getUint16(at + 26, true) + dv.getUint16(at + 28, true);
      const raw = bytes.slice(start, start + size);
      out.set(name, dec.decode(method === 0 ? raw : await inflate(raw)));
    }
    p += 46 + nameLen + extra + comment;
  }
  return out;
}

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescapeXml = (s: string) => s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (all, e: string) =>
  e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENT[e] ?? all);
const textOf = (xml: string) => [...xml.matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)].map((m) => unescapeXml(m[1])).join('');

function column(ref: string): number {
  let n = 0;
  for (const c of ref.replace(/\d/g, '')) n = n * 26 + c.charCodeAt(0) - 64;
  return n - 1;
}

export async function readXlsx(bytes: Uint8Array): Promise<string[][]> {
  const files = await unzip(bytes, (n) => /^xl\/(sharedStrings|styles)\.xml$|^xl\/worksheets\/[^/]+\.xml$/.test(n));
  const sheets = [...files.keys()].filter((n) => n.includes('worksheets/')).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  const sheet = files.get(sheets[0] ?? '');
  if (!sheet) throw new Error('no worksheet');
  const shared = [...(files.get('xl/sharedStrings.xml') ?? '').matchAll(/<(?:\w+:)?si>([\s\S]*?)<\/(?:\w+:)?si>/g)].map((m) => textOf(m[1]));
  const styles = files.get('xl/styles.xml') ?? '';
  const custom = new Map([...styles.matchAll(/<(?:\w+:)?numFmt\s[^>]*?numFmtId="(\d+)"[^>]*?formatCode="([^"]*)"/g)].map((m) => [Number(m[1]), m[2]]));
  const xfs = /<(?:\w+:)?cellXfs[\s\S]*?<\/(?:\w+:)?cellXfs>/.exec(styles)?.[0] ?? '';
  const isDate = [...xfs.matchAll(/<(?:\w+:)?xf\s([^>]*)/g)].map((m) => {
    const id = Number(/numFmtId="(\d+)"/.exec(m[1])?.[1] ?? 0);
    return (id >= 14 && id <= 22) || /[yd]/i.test((custom.get(id) ?? '').replace(/\[[^\]]*\]|"[^"]*"/g, ''));
  });
  const rows: string[][] = [];
  for (const r of sheet.matchAll(/<(?:\w+:)?row[^>]*>([\s\S]*?)<\/(?:\w+:)?row>/g)) {
    const row: string[] = [];
    for (const c of r[1].matchAll(/<(?:\w+:)?c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
      const ref = /r="([A-Z]+\d+)"/.exec(c[1])?.[1];
      const type = /t="(\w+)"/.exec(c[1])?.[1];
      const v = /<(?:\w+:)?v[^>]*>([\s\S]*?)<\/(?:\w+:)?v>/.exec(c[2] ?? '')?.[1] ?? '';
      let value = '';
      if (type === 's') value = shared[Number(v)] ?? '';
      else if (type === 'inlineStr') value = textOf(c[2] ?? '');
      else if (type === 'str' || type === 'd') value = unescapeXml(v).slice(0, type === 'd' ? 10 : undefined);
      else if (v !== '') {
        const n = Number(v);
        value = isDate[Number(/s="(\d+)"/.exec(c[1])?.[1] ?? 0)] && n > 20000
          ? new Date(Math.round((Math.floor(n) - 25569) * 86_400_000)).toISOString().slice(0, 10)
          : String(Math.round(n * 100) / 100).replace('.', ',');
      }
      row[ref ? column(ref) : row.length] = value;
    }
    if (row.length) rows.push(Array.from(row, (x) => (x ?? '').trim()));
  }
  return rows;
}
