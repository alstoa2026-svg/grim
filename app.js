import { Paper } from './engine.js';
import * as store from './store.js';

const $ = (id) => document.getElementById(id);
const WORK = 420, OUT = 1300, PHOTO = 1024, COLS = 12;
const WEATHER = { sun: '맑음', cloud: '흐림', rain: '비', snow: '눈' };
const today = () => { const d = new Date(); return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-'); };
const parts = (s) => s.split('-').map(Number);
const longDate = (s) => { const [y, m, d] = parts(s); return `${y}년 ${m}월 ${d}일 ${'일월화수목금토'[new Date(y, m - 1, d).getDay()]}요일`; };
const icon = (w) => `<svg aria-hidden="true"><use href="#w-${w}"/></svg>`;
const toBlob = (c, q = 0.88) => new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('blob'))), 'image/jpeg', q));
const canvasOf = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

let toastT;
function toast(s) {
  const t = $('toast'); t.textContent = s;
  if (t.showPopover) { if (t.matches(':popover-open')) t.hidePopover(); t.showPopover(); } // 대화창보다 위에 보이게
  $('toast').classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => $('toast').classList.remove('on'), 3200); }
function ask(text, yes) {
  $('ask-text').textContent = text; $('ask-yes').textContent = yes; $('ask').returnValue = ''; $('ask').showModal();
  return new Promise((ok) => {
    $('ask-yes').onclick = () => $('ask').close('y'); $('ask-no').onclick = () => $('ask').close('');
    $('ask').onclose = () => ok($('ask').returnValue === 'y');
  });
}
async function loadImage(blob) {
  const url = URL.createObjectURL(blob), im = new Image();
  try { im.src = url; await im.decode(); return im; } finally { setTimeout(() => URL.revokeObjectURL(url), 5000); }
}

// ── 화면 이동 (휴대폰의 뒤로 가기 버튼도 동작하도록 주소의 # 뒤를 쓴다) ──
let urls = [];
const urlFor = (b) => { const u = URL.createObjectURL(b); urls.push(u); return u; };
const go = (h) => { if (location.hash === h) route(); else location.hash = h; };
let screen = '', routing = 0;
async function route() {
  const turn = ++routing;
  if (screen === 'write') await leaveWrite();
  if (turn !== routing) return;
  const [, page = '', id] = location.hash.split('/');
  urls.forEach((u) => URL.revokeObjectURL(u)); urls = [];
  const next = page === 'write' ? 'write' : page === 'view' ? 'view' : 'home';
  if (next === 'write') { if (!cur) { location.replace('#/'); return; } }
  else if (next === 'view') { if (!(await showView(id))) { location.replace('#/'); return; } }
  else await showHome();
  if (turn !== routing) return;
  for (const m of ['home', 'write', 'view']) $(m).hidden = m !== next;
  screen = next; scrollTo(0, 0);
  if (next === 'write') grow();
}
addEventListener('hashchange', route);
document.querySelectorAll('[data-back]').forEach((b) => (b.onclick = () => go('#/')));

// ── 목록 ──
async function showHome() {
  const list = (await store.all()).sort((a, b) => b.date.localeCompare(a.date) || b.created - a.created);
  $('empty').hidden = list.length > 0;
  $('resume').hidden = !(await store.draft.get());
  const box = $('list'); box.textContent = '';
  let key = '', grid;
  for (const e of list) {
    const [y, m, d] = parts(e.date);
    if (key !== `${y}-${m}`) {
      key = `${y}-${m}`;
      const h = document.createElement('h2'); h.className = 'month'; h.textContent = `${y}년 ${m}월`;
      grid = document.createElement('div'); grid.className = 'grid'; box.append(h, grid);
    }
    const b = document.createElement('button'); b.className = 'card';
    const im = new Image(); im.src = urlFor(e.thumb); im.alt = ''; im.loading = 'lazy';
    const t = document.createElement('b'); t.textContent = e.title || e.text.split('\n')[0] || '제목 없음';
    const s = document.createElement('small'); s.textContent = `${d}일 ${'일월화수목금토'[new Date(y, m - 1, d).getDay()]}요일`;
    b.append(im, t, s); b.onclick = () => go('#/view/' + e.id); grid.append(b);
  }
}
$('new').onclick = () => openWrite(null);
$('resume').onclick = async () => { const d = await store.draft.get(); if (d) startWrite(d, true); };

// ── 읽기 ──
let shown;
const split = (s) => (Intl.Segmenter ? [...new Intl.Segmenter('ko').segment(s)].map((x) => x.segment) : [...s]);
// 원고지처럼 한 칸에 한 글자
function cells(text) {
  const out = [];
  for (const l of text.split('\n')) { for (const ch of split(l)) if (ch !== ' ' || out.length % COLS) out.push(ch); while (out.length % COLS) out.push(''); if (!l.length) out.push(...Array(COLS).fill('')); }
  while (out.length < COLS * 4) out.push('');
  return out;
}
async function showView(id) {
  const e = await store.get(id); if (!e) return false;
  shown = e;
  $('v-date').textContent = longDate(e.date);
  $('v-weather').innerHTML = WEATHER[e.weather] ? icon(e.weather) : ''; $('v-weather').title = WEATHER[e.weather] || '';
  $('v-img').src = urlFor(e.drawing); $('v-img').alt = '크레파스 그림: ' + (e.title || '제목 없음');
  $('v-title').textContent = e.title;
  $('v-text').setAttribute('aria-label', e.text || '내용 없음');
  $('v-text').replaceChildren(...cells(e.text).map((c) => { const i = document.createElement('i'); i.textContent = c; return i; }));
  return true;
}
$('edit').onclick = () => openWrite(shown);
$('delete').onclick = async () => { if (await ask('이 일기를 지울까요? 되돌릴 수 없어요.', '지우기')) { await store.del(shown.id); toast('일기를 지웠어요'); go('#/'); } };

async function deliver(blob, name) {
  const file = new File([blob], name, { type: blob.type });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return true; } catch (e) { if (e.name === 'AbortError') return false; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  return true;
}
$('share').onclick = async () => {
  try {
    const e = shown, W = 1200, M = 40, w = W - 2 * M, im = await loadImage(e.drawing), ph = Math.round((w * im.height) / im.width);
    const cell = w / COLS, C = cells(e.text), rows = C.length / COLS, rh = cell + 14, H = M * 2 + 100 + ph + 100 + rows * rh + 14;
    const c = canvasOf(W, Math.ceil(H)), x = c.getContext('2d');
    await Promise.all(['400 40px Gaegu', '700 40px Gaegu'].map((f) => document.fonts.load(f, '가')));
    x.fillStyle = '#fdfefb'; x.fillRect(0, 0, W, H); x.textBaseline = 'middle'; x.fillStyle = '#26302b';
    x.font = '400 48px Gaegu, sans-serif'; x.fillText(longDate(e.date), M + 26, M + 52);
    if (WEATHER[e.weather]) { x.textAlign = 'right'; x.fillText('날씨: ' + WEATHER[e.weather], W - M - 26, M + 52); x.textAlign = 'left'; }
    x.drawImage(im, M, M + 100, w, ph);
    const ty = M + 100 + ph; x.font = '700 48px Gaegu, sans-serif'; x.fillStyle = '#14513a'; x.fillText('제목', M + 26, ty + 52);
    x.fillStyle = '#26302b'; x.fillText(e.title, M + 140, ty + 52, w - 160);
    x.textAlign = 'center'; x.font = '400 66px Gaegu, sans-serif'; x.strokeStyle = '#8fc3a5'; x.lineWidth = 2;
    C.forEach((ch, i) => { const cx = M + (i % COLS) * cell, cy = ty + 114 + Math.floor(i / COLS) * rh; x.strokeRect(cx, cy, cell, cell); if (ch) x.fillText(ch, cx + cell / 2, cy + cell / 2 + 3); });
    x.strokeStyle = '#1f7a50'; x.lineWidth = 5; x.strokeRect(M, M, w, H - 2 * M);
    x.lineWidth = 3; for (const y of [M + 100, ty, ty + 100]) { x.beginPath(); x.moveTo(M, y); x.lineTo(W - M, y); x.stroke(); }
    await deliver(await toBlob(c, 0.92), `그림일기-${e.date}.jpg`);
  } catch { toast('이미지를 만들지 못했어요. 다시 눌러 주세요.'); }
};

// ── 쓰기 ──
let cur = null, dirty = false, draftT, seedN = 0;
const blank = () => ({ id: crypto.randomUUID?.() ?? Date.now().toString(36) + Math.random().toString(36).slice(2), date: today(), weather: '', title: '', text: '', style: 'chunky', background: 'none', seed: 1, created: Date.now() });

for (const [k, v] of Object.entries(WEATHER)) $('weather').insertAdjacentHTML('beforeend', `<label title="${v}"><input type="radio" name="weather" value="${k}" aria-label="${v}">${icon(k)}</label>`);

async function openWrite(e) {
  const d = await store.draft.get();
  if (d) {
    if (e ? d.id === e.id : true) { if (await ask('쓰다 만 일기가 있어요. 이어서 쓸까요?', '이어 쓰기')) return startWrite(d, true); }
    if (!(await ask('쓰다 만 내용을 버리고 새로 열까요?', '버리고 열기'))) return;
    await store.draft.clear();
  }
  startWrite(e ? { ...e } : blank(), false);
}
async function startWrite(e, isDraft) {
  stopPainting(); cur = e; dirty = isDraft; job++;
  setDate(e.date); $('title').value = e.title; $('text').value = e.text;
  document.querySelectorAll('[name=weather]').forEach((r) => (r.checked = r.value === e.weather));
  document.querySelectorAll('[name=bg]').forEach((r) => (r.checked = r.value === e.background));
  // 그림체가 하나뿐이던 때의 일기는 '선 살려서'로 본다
  document.querySelectorAll('[name=style]').forEach((r) => (r.checked = r.value === (e.style || 'line')));
  $('status').textContent = ''; photo = null;
  const has = !!e.photo; $('pick').hidden = has; $('tools').hidden = !has; $('canvas').hidden = !e.drawing;
  go('#/write');
  if (e.drawing) { const im = await loadImage(e.drawing); if (cur !== e) return; $('canvas').width = im.width; $('canvas').height = im.height; $('canvas').getContext('2d').drawImage(im, 0, 0); }
  if (e.photo) { const p = await readPhoto(e.photo); if (cur !== e) return; photo = p; if (!e.drawing) draw(); }
}
const setDate = (d) => { cur.date = d; $('date').value = d; $('date-text').textContent = longDate(d); };
function grow() { const t = $('text'); t.style.height = 'auto'; t.style.height = Math.ceil(Math.max(220, t.scrollHeight) / 44) * 44 + 'px'; }

function changed() { dirty = true; clearTimeout(draftT); draftT = setTimeout(saveDraft, 500); }
async function saveDraft() {
  clearTimeout(draftT); if (!cur || !dirty) return;
  try { await store.draft.put(cur); } catch { toast('저장 공간이 부족해요. 임시 저장을 못 했어요.'); }
}
addEventListener('visibilitychange', () => { if (document.hidden) saveDraft(); });
async function leaveWrite() { finishPainting(); await saveDraft(); stopPainting(); job++; cur = null; }

$('form').onsubmit = (e) => e.preventDefault();
$('date').onchange = () => { setDate($('date').value || today()); changed(); };
$('date').onclick = () => { try { $('date').showPicker?.(); } catch { /* 기본 동작에 맡김 */ } };
$('weather').onchange = (e) => { cur.weather = e.target.value; changed(); };
$('title').oninput = () => { cur.title = $('title').value.trim(); changed(); };
$('text').oninput = () => { cur.text = $('text').value.trimEnd(); grow(); changed(); };

$('save').onclick = async () => {
  if (!cur) return;
  if (!cur.photo) return toast('먼저 사진을 골라 주세요');
  finishPainting(); await painted;
  if (!cur.drawing) return toast('그림이 다 그려지면 저장할 수 있어요');
  $('save').disabled = true;
  try {
    clearTimeout(draftT);
    await store.put({ ...cur, updated: Date.now() });
    await store.draft.clear(); dirty = false;
    navigator.storage?.persist?.();
    const id = cur.id; toast('일기를 저장했어요'); location.replace('#/view/' + id);
  } catch { toast('저장하지 못했어요. 기기의 저장 공간을 확인해 주세요.'); } finally { $('save').disabled = false; }
};

// ── 사진 → 그림 ──
let photo = null, job = 0, worker, painting = null, painted = Promise.resolve();
async function readPhoto(blob) {
  const im = await loadImage(blob), k = WORK / Math.max(im.width, im.height), W = Math.max(8, Math.round(im.width * k)), H = Math.max(8, Math.round(im.height * k));
  const c = canvasOf(W, H), x = c.getContext('2d', { willReadFrequently: true });
  x.imageSmoothingQuality = 'high'; x.drawImage(im, 0, 0, W, H);
  return { W, H, canvas: c, rgba: x.getImageData(0, 0, W, H).data };
}
async function choose(file) {
  if (!file) return;
  const owner = cur;
  try {
    const im = await loadImage(file), k = Math.min(1, PHOTO / Math.max(im.width, im.height));
    const c = canvasOf(Math.max(1, Math.round(im.width * k)), Math.max(1, Math.round(im.height * k))), x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.imageSmoothingQuality = 'high'; x.drawImage(im, 0, 0, c.width, c.height);
    const blob = await toBlob(c, 0.9), p = await readPhoto(blob);
    if (cur !== owner) return;
    photo = p; Object.assign(cur, { photo: blob, mask: null, faces: null, drawing: null, thumb: null });
    $('pick').hidden = true; $('tools').hidden = false; draw(); saveDraft();
  } catch { toast('이 사진은 열 수 없어요. 다른 사진을 골라 주세요.'); }
}
$('file').onchange = () => { const f = $('file').files[0]; $('file').value = ''; choose(f); };
$('swap').onclick = () => $('file').click();
$('again').onclick = () => { cur.seed = (Date.now() + ++seedN) % 1e9; draw(); };
$('style').onchange = (e) => { cur.style = e.target.value; draw(); };
$('bg').onchange = (e) => { cur.background = e.target.value; draw(); };

function draw() {
  if (!photo) return;
  stopPainting(); const mine = ++job, { W, H } = photo;
  cur.drawing = null; changed();
  const cv = $('canvas'), s = OUT / Math.max(W, H); cv.hidden = false; cv.width = Math.round(W * s); cv.height = Math.round(H * s);
  const x = cv.getContext('2d'); x.fillStyle = '#fbfaf5'; x.fillRect(0, 0, cv.width, cv.height);
  x.globalAlpha = 0.25; x.drawImage(photo.canvas, 0, 0, cv.width, cv.height); x.globalAlpha = 1;
  $('status').textContent = '사진을 살펴보고 있어요…';
  if (!worker) {
    worker = new Worker('./worker.js', { type: 'module' });
    worker.onerror = () => { worker = null; failed(); };
    worker.onmessage = ({ data }) => {
      if (data.job !== job || !cur) return;
      if (data.error) return failed();
      cur.mask = Uint8Array.from(data.mask, (v) => Math.max(0, Math.min(255, Math.round(v * 255)))); cur.faces = data.faces;
      paint(data.strokes);
    };
  }
  worker.postMessage({ job: mine, rgba: photo.rgba, W, H, background: cur.background, style: cur.style || 'line', seed: cur.seed, mask: cur.mask ? Float32Array.from(cur.mask, (v) => v / 255) : null, faces: cur.faces || [] });
}
function failed() { $('status').textContent = '그리지 못했어요. 다시 그리기를 눌러 주세요.'; }

function paint(strokes) {
  const cv = $('canvas'), x = cv.getContext('2d'), scale = cv.width / photo.W, paper = new Paper(cv.width, cv.height, cur.seed), img = new ImageData(paper.rgba, cv.width, cv.height);
  const owner = cur, still = matchMedia('(prefers-reduced-motion: reduce)').matches, t0 = performance.now(), LEN = 6000;
  let i = 0, done; painted = new Promise((r) => (done = r));
  $('status').textContent = '';
  const upto = (n) => { while (i < n) paper.stroke(strokes[i++], scale); x.putImageData(img, 0, 0); };
  const self = painting = {
    raf: 0, done,
    async finish() {
      cancelAnimationFrame(self.raf); if (painting !== self) return; painting = null; upto(strokes.length);
      try {
        const t = canvasOf(400, 400), m = Math.min(cv.width, cv.height);
        t.getContext('2d').drawImage(cv, (cv.width - m) / 2, (cv.height - m) / 2, m, m, 0, 0, 400, 400);
        const mine = job, [drawing, thumb] = await Promise.all([toBlob(cv), toBlob(t, 0.85)]);
        if (mine === job) { owner.drawing = drawing; owner.thumb = thumb; if (cur === owner) changed(); }
      } catch { failed(); } finally { done(); }
    },
  };
  const tick = () => {
    const t = Math.min(1, (performance.now() - t0) / LEN), b = performance.now();
    const n = Math.ceil(strokes.length * t);
    while (i < n && performance.now() - b < 24) paper.stroke(strokes[i++], scale);
    x.putImageData(img, 0, 0);
    if (i >= strokes.length) self.finish(); else self.raf = requestAnimationFrame(tick);
  };
  if (still) self.finish(); else tick();
}
function finishPainting() { painting?.finish(); }
function stopPainting() { if (painting) { cancelAnimationFrame(painting.raf); painting.done(); painting = null; } }
$('canvas').onclick = finishPainting; // 톡 누르면 바로 완성

// ── 그릴 곳 고치기 ──
let edit = null;
$('fix').onclick = () => {
  if (!cur.mask) return toast('사진을 다 살펴본 다음에 고칠 수 있어요');
  const { W, H } = photo, c = $('mask-canvas'); c.width = W; c.height = H;
  // 화면이 넓으면 크게, 세로 사진이면 높이에 맞춘다
  c.style.width = `min(100%, ${Math.round((56 * W) / H)}dvh)`; c.style.height = 'auto';
  edit = { m: Float32Array.from(cur.mask, (v) => v / 255), touched: false }; showMask(); $('masker').showModal();
};
function showMask() {
  const { W, H, rgba } = photo, im = new ImageData(W, H);
  for (let i = 0; i < W * H; i++) { const a = edit.m[i] > 0.5 ? 1 : 0.22; for (let k = 0; k < 3; k++) im.data[i * 4 + k] = rgba[i * 4 + k] * a + [220, 235, 225][k] * (1 - a); im.data[i * 4 + 3] = 255; }
  $('mask-canvas').getContext('2d').putImageData(im, 0, 0);
}
let last = null;
function rub(ev) {
  const { W, H } = photo, b = $('mask-canvas').getBoundingClientRect(), x = ((ev.clientX - b.left) / b.width) * W, y = ((ev.clientY - b.top) / b.height) * H;
  const v = +document.querySelector('[name=brush]:checked').value, r = Math.max(W, H) * 0.035, [ax, ay] = last ?? [x, y], n = Math.ceil(Math.hypot(x - ax, y - ay) / (r / 2)) || 1;
  for (let q = 0; q <= n; q++) {
    const cx = ax + ((x - ax) * q) / n, cy = ay + ((y - ay) * q) / n;
    for (let yy = Math.max(0, Math.ceil(cy - r)); yy <= Math.min(H - 1, cy + r); yy++) for (let xx = Math.max(0, Math.ceil(cx - r)); xx <= Math.min(W - 1, cx + r); xx++) if ((xx - cx) ** 2 + (yy - cy) ** 2 < r * r) edit.m[yy * W + xx] = v;
  }
  last = [x, y]; showMask();
}
$('mask-canvas').onpointerdown = (e) => { e.target.setPointerCapture(e.pointerId); last = null; rub(e); };
$('mask-canvas').onpointermove = (e) => { if (last) rub(e); };
$('mask-canvas').onpointerup = $('mask-canvas').onpointercancel = () => (last = null);
$('mask-all').onclick = () => { edit.m.fill(1); showMask(); };
$('mask-cancel').onclick = () => $('masker').close();
$('mask-ok').onclick = () => { cur.mask = Uint8Array.from(edit.m, (v) => Math.round(Math.min(1, Math.max(0, v)) * 255)); $('masker').close(); draw(); };

// ── 보관 ──
$('open-settings').onclick = () => $('settings').showModal();
$('set-close').onclick = () => $('settings').close();
$('backup').onclick = async () => {
  try {
    if (!(await store.ids()).length) return toast('아직 백업할 일기가 없어요');
    if (await deliver(await store.exportAll(), `그림일기-백업-${today()}.grim`)) toast('백업 파일을 만들었어요');
  } catch { toast('백업 파일을 만들지 못했어요'); }
};
$('restore').onchange = async () => {
  const f = $('restore').files[0]; $('restore').value = ''; if (!f) return;
  try { const n = await store.importAll(f); $('settings').close(); toast(n ? `일기 ${n}개를 불러왔어요` : '이미 모두 들어 있어요'); } catch { toast('그림일기 백업 파일이 아니거나 파일이 손상됐어요'); }
  route();
};
let installer;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installer = e; $('install').hidden = false; });
$('install').onclick = async () => { installer?.prompt(); $('install').hidden = true; };

$('offline-state').textContent = '인터넷 없이 쓸 준비를 하고 있어요. 잠시 연결을 유지해 주세요.';
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => ($('offline-state').textContent = '오프라인 준비를 못 했어요. 인터넷에 연결하고 앱을 다시 열어 주세요.'));
  navigator.serviceWorker.ready.then(() => ($('offline-state').textContent = '이제 인터넷 없이도 쓸 수 있어요.'));
} else $('offline-state').textContent = '이 브라우저에서는 오프라인으로 쓸 수 없어요.';

route().catch(() => toast('일기장을 열지 못했어요. 비공개 창이라면 일반 창에서 열어 주세요.'));
