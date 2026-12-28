// 일기 저장소: 이 기기의 IndexedDB. 서버는 없다.
let db;
const open = () => (db ??= new Promise((ok, no) => {
  const r = indexedDB.open('grim', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('entries', { keyPath: 'id' }); r.result.createObjectStore('draft'); };
  r.onsuccess = () => ok(r.result);
  r.onerror = () => { db = null; no(r.error); };
}));
async function run(store, mode, fn) {
  const tx = (await open()).transaction(store, mode), req = fn(tx.objectStore(store));
  return new Promise((ok, no) => { tx.oncomplete = () => ok(req.result); tx.onerror = tx.onabort = () => no(tx.error); });
}
export const all = () => run('entries', 'readonly', (s) => s.getAll());
export const ids = () => run('entries', 'readonly', (s) => s.getAllKeys());
export const get = (id) => run('entries', 'readonly', (s) => s.get(id));
export const put = (e) => run('entries', 'readwrite', (s) => s.put(e));
export const del = (id) => run('entries', 'readwrite', (s) => s.delete(id));
export const draft = {
  get: () => run('draft', 'readonly', (s) => s.get('d')),
  put: (d) => run('draft', 'readwrite', (s) => s.put(d, 'd')),
  clear: () => run('draft', 'readwrite', (s) => s.delete('d')),
};

const BLOBS = ['drawing', 'thumb', 'photo'];
const toUrl = (b) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(r.error); r.readAsDataURL(b); });
function fromUrl(u) {
  const [head, body] = u.split(','), type = head.slice(5, head.indexOf(';'));
  return new Blob([Uint8Array.from(atob(body), (c) => c.charCodeAt(0))], { type });
}
const HEAD = '{"app":"grim","version":1}';

// 한 줄에 일기 하나. 일기가 많아도 한꺼번에 메모리에 올리지 않는다.
export async function exportAll() {
  const parts = [HEAD + '\n'];
  for (const id of await ids()) {
    const e = { ...(await get(id)) };
    for (const k of BLOBS) if (e[k]) e[k] = await toUrl(e[k]);
    if (e.mask) e.mask = await toUrl(new Blob([e.mask]));
    parts.push(new Blob([JSON.stringify(e) + '\n']));
  }
  return new Blob(parts, { type: 'application/octet-stream' });
}
export async function importAll(file) {
  const reader = file.stream().getReader(), dec = new TextDecoder();
  let buf = [], first = true, n = 0;
  const line = async (s) => {
    if (!s.trim()) return;
    if (first) { let h; try { h = JSON.parse(s); } catch { /* 아래에서 처리 */ } if (h?.app !== 'grim') throw new Error('format'); first = false; return; }
    const e = JSON.parse(s);
    if (typeof e.id !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(e.date) || !e.drawing) throw new Error('format');
    for (const k of BLOBS) if (e[k]) e[k] = fromUrl(e[k]);
    if (e.mask) e.mask = new Uint8Array(await fromUrl(e.mask).arrayBuffer());
    const old = await get(e.id);
    if (!old || old.updated < e.updated) { await put(e); n++; }
  };
  for (;;) {
    const { done, value } = await reader.read();
    const bits = dec.decode(value, { stream: !done }).split('\n');
    while (bits.length > 1) { buf.push(bits.shift()); const s = buf.join(''); buf = []; await line(s); }
    buf.push(bits[0]);
    if (done) { await line(buf.join('')); break; }
  }
  if (first) throw new Error('format');
  return n;
}
