// 사진 한 장을 "크레파스 획 목록"으로 바꾸는 계산부. (화면이나 네트워크를 전혀 쓰지 않는다)

// 실제 크레파스 상자처럼 정해진 색만 쓴다.
export const CRAYONS = [
  '#1f1d24', '#4a4a52', '#85868c', '#cdd0d2', '#f4f1e8',
  '#5a3322', '#8a5230', '#b97a45', '#d9ab72', '#f3c9a0', '#fbdcc0', '#e6a37c',
  '#a8391f', '#c3202f', '#e8413a', '#f2787a', '#f7b1bd', '#e0508f', '#a52a5e',
  '#ef6c1f', '#f79a2b', '#fbc02d', '#fde25a', '#fbf0a8',
  '#2e6b34', '#4c9a3f', '#86bf4a', '#bcd96b', '#6d7a35', '#1f5a55', '#3aa389', '#a5dcc4',
  '#1d3470', '#2a5fc0', '#4b94de', '#8cc4ee', '#c6e3f5',
  '#54358c', '#8a62bd', '#c3a5dd',
  '#f0ab7e', '#c98757', '#5f7183', '#23305c', '#ece3cf',
].map((h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)));

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const LIN = Float32Array.from({ length: 256 }, (_, i) => {
  const c = i / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});
const fl = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
function lab(r, g, b) {
  r = LIN[r]; g = LIN[g]; b = LIN[b];
  const x = fl((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505);
  const y = fl(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const z = fl((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
const CRAYON_LAB = CRAYONS.map((c) => lab(...c));

// 사진 색 → 가장 비슷한 크레파스. 색감을 살짝 끌어올려 칙칙해지지 않게 한다.
function crayonFor(L, a, b, pale = 0) {
  L += (100 - L) * pale;
  const chroma = Math.hypot(a, b);
  const boost = chroma < 5 ? 1 : 1.3 + 4 / chroma;
  // 흰 털이나 흰 옷은 그늘져도 희게 보이도록 무채색은 더 밝힌다.
  const l = Math.min(98, 100 * Math.pow(Math.max(0, L) / 100, chroma < 9 && L > 45 ? 0.5 : 0.8) + 3), A = a * boost, B = b * boost;
  let best = 0, bd = 1e9;
  for (let i = 0; i < CRAYON_LAB.length; i++) {
    const c = CRAYON_LAB[i];
    const d = 0.8 * (c[0] - l) ** 2 + (c[1] - A) ** 2 + (c[2] - B) ** 2;
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}
const DARKER = CRAYONS.map((_, i) => {
  const [L, a, b] = CRAYON_LAB[i];
  let best = 0, bd = 1e9;
  CRAYON_LAB.forEach((c, j) => {
    const d = (c[0] - (L - 24)) ** 2 + 0.8 * ((c[1] - a) ** 2 + (c[2] - b) ** 2);
    if (c[0] < L - 8 && d < bd) { bd = d; best = j; }
  });
  return best;
});

function blur(src, W, H, r) {
  const tmp = new Float32Array(W * H), out = new Float32Array(W * H), n = 2 * r + 1;
  for (let y = 0; y < H; y++) {
    let s = 0;
    for (let k = -r; k <= r; k++) s += src[y * W + Math.min(W - 1, Math.max(0, k))];
    for (let x = 0; x < W; x++) {
      tmp[y * W + x] = s / n;
      s += src[y * W + Math.min(W - 1, x + r + 1)] - src[y * W + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < W; x++) {
    let s = 0;
    for (let k = -r; k <= r; k++) s += tmp[Math.min(H - 1, Math.max(0, k)) * W + x];
    for (let y = 0; y < H; y++) {
      out[y * W + x] = s / n;
      s += tmp[Math.min(H - 1, y + r + 1) * W + x] - tmp[Math.max(0, y - r) * W + x];
    }
  }
  return out;
}

// 윤곽은 지키면서 잔무늬(털, 천 주름 등)를 뭉갠다.
function bilateral(ch, W, H, r, sigma) {
  const out = ch.map(() => new Float32Array(W * H)), k = -1 / (2 * sigma * sigma);
  const [L, A, B] = ch;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    let sw = 0, sl = 0, sa = 0, sb = 0;
    for (let dy = -r; dy <= r; dy++) {
      const yy = y + dy;
      if (yy < 0 || yy >= H) continue;
      for (let dx = -r; dx <= r; dx++) {
        const xx = x + dx;
        if (xx < 0 || xx >= W || dx * dx + dy * dy > r * r + 1) continue;
        const j = yy * W + xx;
        const w = Math.exp(k * ((L[j] - L[i]) ** 2 + (A[j] - A[i]) ** 2 + (B[j] - B[i]) ** 2));
        sw += w; sl += w * L[j]; sa += w * A[j]; sb += w * B[j];
      }
    }
    out[0][i] = sl / sw; out[1][i] = sa / sw; out[2][i] = sb / sw;
  }
  return out;
}

function kmeans(ch, idx, k, rand, wl = 0.7) {
  const [L, A, B] = ch, C = [];
  const step = Math.max(1, Math.floor(idx.length / 6000));
  const S = []; for (let i = 0; i < idx.length; i += step) S.push(idx[i]);
  const d2 = (i, c) => wl * (L[i] - c[0]) ** 2 + 1.6 * ((A[i] - c[1]) ** 2 + (B[i] - c[2]) ** 2);
  const at = (i) => [L[i], A[i], B[i]];
  C.push(at(S[Math.floor(rand() * S.length)]));
  const near = new Float32Array(S.length).fill(1e9);
  while (C.length < Math.min(k, S.length)) {
    let sum = 0;
    for (let i = 0; i < S.length; i++) { near[i] = Math.min(near[i], d2(S[i], C[C.length - 1])); sum += near[i]; }
    let t = rand() * sum, p = 0;
    while (p < S.length - 1 && (t -= near[p]) > 0) p++;
    C.push(at(S[p]));
  }
  const pick = (i) => { let b = 0, bd = 1e9; for (let c = 0; c < C.length; c++) { const d = d2(i, C[c]); if (d < bd) { bd = d; b = c; } } return b; };
  for (let it = 0; it < 10; it++) {
    const acc = C.map(() => [0, 0, 0, 0]);
    for (const i of S) { const a = acc[pick(i)]; a[0] += L[i]; a[1] += A[i]; a[2] += B[i]; a[3]++; }
    acc.forEach((a, c) => { if (a[3]) C[c] = [a[0] / a[3], a[1] / a[3], a[2] / a[3]]; });
  }
  return pick;
}

// 같은 색 덩어리를 찾고, 너무 작은 덩어리는 색이 비슷한 이웃에 합친다.
function regions(lbl, ch, inside, W, H, minIn, minOut, keep = Infinity) {
  const N = W * H, id = new Int32Array(N).fill(-1), R = [], q = new Int32Array(N);
  for (let s = 0; s < N; s++) {
    if (id[s] >= 0) continue;
    const r = R.length; let h = 0, t = 0, l = 0, a = 0, b = 0;
    q[t++] = s; id[s] = r;
    while (h < t) {
      const i = q[h++], x = i % W; l += ch[0][i]; a += ch[1][i]; b += ch[2][i];
      const go = (j) => { if (id[j] < 0 && lbl[j] === lbl[s]) { id[j] = r; q[t++] = j; } };
      if (x) go(i - 1); if (x < W - 1) go(i + 1); if (i >= W) go(i - W); if (i < N - W) go(i + W);
    }
    R.push({ n: t, c: [l / t, a / t, b / t], inside: inside[s], lbl: lbl[s] });
  }
  const parent = R.map((_, i) => i);
  const find = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  const adj = R.map(() => new Set());
  for (let i = 0; i < N; i++) {
    if (i % W < W - 1 && id[i] !== id[i + 1]) { adj[id[i]].add(id[i + 1]); adj[id[i + 1]].add(id[i]); }
    if (i < N - W && id[i] !== id[i + W]) { adj[id[i]].add(id[i + W]); adj[id[i + W]].add(id[i]); }
  }
  const order = R.map((_, i) => i).sort((p, q2) => R[p].n - R[q2].n);
  for (const o of order) {
    const r = find(o); if (R[r].n >= (R[r].inside ? minIn : minOut)) continue;
    let best = -1, bd = 1e9;
    for (const m of adj[r]) {
      const j = find(m); if (j === r || R[j].inside !== R[r].inside) continue;
      const d = (R[j].c[0] - R[r].c[0]) ** 2 + (R[j].c[1] - R[r].c[1]) ** 2 + (R[j].c[2] - R[r].c[2]) ** 2;
      if (d < bd) { bd = d; best = j; }
    }
    // 눈동자나 단추처럼 작아도 색이 확 다른 곳은 남긴다.
    if (best < 0 || (bd > keep * keep && R[r].n >= minIn / 7)) continue;
    const A = R[best], B = R[r], n = A.n + B.n;
    A.c = A.c.map((v, i) => (v * A.n + B.c[i] * B.n) / n); A.n = n; parent[r] = best;
    for (const m of adj[r]) adj[best].add(m);
  }
  const map = new Map(), out = [];
  for (let i = 0; i < N; i++) {
    const r = find(id[i]);
    if (!map.has(r)) { map.set(r, out.length); out.push({ ...R[r], x0: W, y0: H, x1: 0, y1: 0 }); }
    const k = map.get(r), o = out[k], x = i % W, y = (i / W) | 0; id[i] = k;
    if (x < o.x0) o.x0 = x; if (x > o.x1) o.x1 = x; if (y < o.y0) o.y0 = y; if (y > o.y1) o.y1 = y;
  }
  return { id, list: out };
}

function edges(ch, W, H) {
  const mag = new Float32Array(W * H), dir = new Uint8Array(W * H), nms = new Float32Array(W * H);
  const S = ch.map((c) => blur(blur(c, W, H, 1), W, H, 1));
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x; let m = 0, bx = 0, by = 0;
    for (const s of S) {
      const gx = (s[i + 1] - s[i - 1]) * 2 + s[i - W + 1] + s[i + W + 1] - s[i - W - 1] - s[i + W - 1];
      const gy = (s[i + W] - s[i - W]) * 2 + s[i + W - 1] + s[i + W + 1] - s[i - W - 1] - s[i - W + 1];
      const g = Math.hypot(gx, gy); if (g > m) { m = g; bx = gx; by = gy; }
    }
    mag[i] = m; dir[i] = Math.round((Math.atan2(by, bx) / Math.PI) * 4 + 4) % 4;
  }
  const off = [1, W + 1, W, W - 1];
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x, o = off[dir[i]];
    if (mag[i] >= mag[i - o] && mag[i] > mag[i + o]) nms[i] = mag[i];
  }
  return nms;
}

// 얇은 선 픽셀을 이어 하나의 손그림 선으로 만든다.
function trace(on, W, H, weight, minLen, minPeak) {
  const seen = new Uint8Array(W * H), lines = [];
  const nb = [1, W, -1, -W, W + 1, W - 1, -W + 1, -W - 1];
  const next = (i, px, py) => {
    let best = -1, bs = -9;
    for (const o of nb) {
      const j = i + o; if (j < 0 || j >= W * H || !on[j] || seen[j]) continue;
      const dx = (j % W) - (i % W), dy = ((j / W) | 0) - ((i / W) | 0);
      if (Math.abs(dx) > 1) continue;
      const s = (dx * px + dy * py) / Math.hypot(dx, dy);
      if (s > bs) { bs = s; best = j; }
    }
    return bs > -0.3 || (px === 0 && py === 0) ? best : -1;
  };
  const walk = (s) => {
    const out = []; let i = s, px = 0, py = 0;
    while ((i = next(i, px, py)) >= 0) {
      seen[i] = 1; out.push(i);
      const k = out.length > 4 ? out[out.length - 5] : s;
      px = (i % W) - (k % W); py = ((i / W) | 0) - ((k / W) | 0);
      const l = Math.hypot(px, py) || 1; px /= l; py /= l;
    }
    return out;
  };
  for (let s = 0; s < W * H; s++) {
    if (!on[s] || seen[s]) continue;
    seen[s] = 1;
    const a = walk(s), b = walk(s), c = [...b.reverse(), s, ...a];
    if (c.length < minLen) continue;
    let w = 0; for (const i of c) w += weight ? weight[i] : 1; w /= c.length;
    if (w < minPeak) continue;
    lines.push({ w, pts: c.map((i) => [i % W, (i / W) | 0]) });
  }
  return lines;
}

function smooth(pts, r) {
  const closed = Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 3 && pts.length > 12;
  const n = pts.length, out = [];
  for (let i = 0; i < n; i += 2) {
    let x = 0, y = 0, k = 0;
    const rr = closed ? r : Math.min(r, i, n - 1 - i);
    for (let j = -rr; j <= rr; j++) { const p = pts[(i + j + n) % n]; x += p[0]; y += p[1]; k++; }
    out.push([x / k, y / k]);
  }
  if (closed) out.push(out[0]); else if (n > 1) out.push(pts[n - 1]);
  return out;
}

// rgba: 작업 크기(W×H) 사진, mask: 0..1 핵심 부분, faces: [{x,y,w,h,kps:[[x,y]×5]}]
// 결과: 그리는 순서대로 정렬된 획 [{p:[[x,y]..], w:굵기, k:힘, c:크레파스 번호}]
export function makeStrokes({ rgba, W, H, mask, faces, background = 'light', style = 'line', seed = 1 }) {
  const N = W * H, rand = rng(seed), jit = (a) => (rand() - 0.5) * 2 * a;
  let ch = [new Float32Array(N), new Float32Array(N), new Float32Array(N)];
  for (let i = 0; i < N; i++) {
    const c = lab(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]);
    ch[0][i] = c[0]; ch[1][i] = c[1]; ch[2][i] = c[2];
  }
  // 어둡거나 뿌연 사진도 밝게 펴 준다.
  const sorted = Float32Array.from(ch[0]).sort(), lo = sorted[(N * 0.02) | 0], hi = sorted[(N * 0.98) | 0];
  const gain = Math.min(1.7, 88 / Math.max(20, hi - lo)), base = Math.max(4, lo * 0.5);
  for (let i = 0; i < N; i++) ch[0][i] = Math.max(0, Math.min(100, (ch[0][i] - lo) * gain + base));
  for (let i = 0; i < 3; i++) ch = bilateral(ch, W, H, 3, 9);

  if (style === 'chunky') return chunky({ ch, W, H, mask, faces, background, rand });

  const soft = blur(mask, W, H, 1), inside = new Uint8Array(N), inIdx = [], outIdx = [];
  for (let i = 0; i < N; i++) { inside[i] = soft[i] > 0.5 ? 1 : 0; (inside[i] ? inIdx : outIdx).push(i); }
  const lbl = new Int32Array(N);
  if (inIdx.length) { const f = kmeans(ch, inIdx, 12, rand); for (const i of inIdx) lbl[i] = f(i); }
  if (outIdx.length) { const f = kmeans(ch, outIdx, background === 'full' ? 9 : 6, rand); for (const i of outIdx) lbl[i] = 100 + f(i); }
  // 경계를 둥글둥글하게
  for (let pass = 0; pass < 2; pass++) {
    const src = Int32Array.from(lbl);
    for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) {
      const i = y * W + x, m = new Map(); let b = src[i], bn = 0;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const j = i + dy * W + dx; if (inside[j] !== inside[i]) continue;
        const n = (m.get(src[j]) || 0) + 1; m.set(src[j], n); if (n > bn) { bn = n; b = src[j]; }
      }
      lbl[i] = b;
    }
  }
  const { id, list } = regions(lbl, ch, inside, W, H, N * 0.0004, N * (background === 'full' ? 0.003 : 0.008));

  // 얼굴 안쪽은 사진 그대로 따라 그리지 않고, 눈·코·입을 직접 그린다.
  const big = faces.filter((f) => f.w > 20);
  const inFace = (x, y) => big.some((f) => {
    const [e1, e2, , m1, m2] = f.kps, cx = (e1[0] + e2[0] + m1[0] + m2[0]) / 4, cy = (e1[1] + e2[1] + m1[1] + m2[1]) / 4;
    return ((x - cx) / (f.w * 0.4)) ** 2 + ((y - cy) / (f.h * 0.36)) ** 2 < 1;
  });

  const bg = [], fg = [], shade = [], line = [], top = [];
  const main = -0.95 + jit(0.12);

  function hatch(r, k, into, { gap, w, p, over, maxLen, color, test, ang }) {
    const ca = Math.cos(ang), sa = Math.sin(ang), cx = (r.x0 + r.x1) / 2, cy = (r.y0 + r.y1) / 2;
    const R = Math.hypot(r.x1 - r.x0, r.y1 - r.y0) / 2 + 2;
    let flip = false;
    for (let v = -R; v <= R; v += gap * (0.85 + rand() * 0.3)) {
      flip = !flip;
      const tilt = jit(0.035), bow = jit(0.8); let run = null, limit = maxLen * (0.6 + rand() * 0.8);
      const emit = (a, b) => {
        if (b - a < 1.2 && r.n > 60) return;
        const s = a - over * rand(), e = b + over * rand(), pts = [], n = Math.max(1, Math.round((e - s) / 12));
        for (let q = 0; q <= n; q++) {
          const u = s + ((e - s) * q) / n, vv = v + (u - (s + e) / 2) * tilt + bow * Math.sin((q / n) * Math.PI) + jit(0.25);
          pts.push([cx + u * ca - vv * sa, cy + u * sa + vv * ca]);
        }
        if (flip) pts.reverse();
        const m = (a + b) / 2, mi = at(m);
        into.push({ p: pts, w: w * (0.85 + rand() * 0.3), k: p * (0.86 + rand() * 0.28), c: color(mi) });
      };
      const at = (u) => {
        const x = Math.round(cx + u * ca - v * sa), y = Math.round(cy + u * sa + v * ca);
        return x < 0 || y < 0 || x >= W || y >= H ? -1 : y * W + x;
      };
      for (let u = -R; u <= R; u++) {
        const i = at(u), ok = i >= 0 && id[i] === k && (!test || test(i));
        if (ok && run === null) run = u;
        if (run !== null && (!ok || u - run > limit)) { emit(run, u); run = ok ? u : null; limit = maxLen * (0.6 + rand() * 0.8); }
      }
      if (run !== null) emit(run, R);
    }
  }

  list.forEach((r, k) => {
    const c = crayonFor(...r.c, r.inside ? 0 : background === 'full' ? 0.15 : 0.38);
    if (!r.inside) {
      if (background === 'none') return;
      const full = background === 'full', ang = main + jit(0.35);
      hatch(r, k, bg, { gap: full ? 3.3 : 4.8, w: full ? 4.6 : 4.4, p: full ? 0.6 : 0.43, over: full ? 2 : 3, maxLen: 70, ang, color: () => c });
      if (full) hatch(r, k, bg, { gap: 6.5, w: 4, p: 0.42, over: 2, maxLen: 50, ang: ang + 0.7, color: (i) => (i < 0 ? c : crayonFor(ch[0][i], ch[1][i], ch[2][i])) });
      return;
    }
    // 길쭉한 부분(팔, 다리, 꼬리)은 길이 방향으로 칠한다.
    const wide = (r.x1 - r.x0 + 1) / (r.y1 - r.y0 + 1);
    const ang = (wide > 2.6 ? 0 : wide < 0.38 ? Math.PI / 2 : main) + jit(0.3);
    const small = r.n < N * 0.002;
    hatch(r, k, fg, { gap: small ? 1.7 : 2.3, w: small ? 2.4 : 3.5, p: 0.7, over: small ? 0.3 : 0.9, maxLen: 42, ang, color: () => c });
    if (small) return;
    const dark = DARKER[c];
    hatch(r, k, shade, { gap: 3, w: 2.6, p: 0.52, over: 0.4, maxLen: 26, ang: ang + 0.45, color: () => dark, test: (i) => ch[0][i] < r.c[0] - 6 && !inFace(i % W, (i / W) | 0) });
    hatch(r, k, shade, { gap: 3.2, w: 2.8, p: 0.55, over: 0.4, maxLen: 26, ang: ang - 0.35, color: (i) => (i < 0 ? c : crayonFor(ch[0][i] + 4, ch[1][i], ch[2][i])), test: (i) => ch[0][i] > r.c[0] + 5 });
  });

  const e = edges(ch, W, H), onIn = new Uint8Array(N), onOut = new Uint8Array(N), rim = new Uint8Array(N);
  // 핵심 부분의 무늬가 은은하면 기준을 낮춰 꽃잎 같은 결도 놓치지 않는다.
  const strong = inIdx.filter((i) => e[i] > 6 && soft[i] > 0.97).map((i) => e[i]).sort((p, q) => p - q);
  const cut = Math.max(13, Math.min(27, strong[(strong.length * 0.55) | 0] || 27));
  for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) {
    const i = y * W + x;
    const edge = inside[i] && !(inside[i - 1] && inside[i + 1] && inside[i - W] && inside[i + W]);
    if (edge) rim[i] = 1;
    if (e[i] > cut && soft[i] > 0.97 && !inFace(x, y)) onIn[i] = 1;
    if (e[i] > 42 && soft[i] < 0.03) onOut[i] = 1;
  }
  const inkAt = (pts, pale = 0) => {
    let L = 0, a = 0, b = 0, n = 0;
    for (const [x, y] of pts) { const i = Math.min(H - 1, Math.round(y)) * W + Math.min(W - 1, Math.round(x)); L += ch[0][i]; a += ch[1][i]; b += ch[2][i]; n++; }
    L /= n; a /= n; b /= n;
    return crayonFor(Math.min(L * 0.4, 22), a * 0.7, b * 0.7, pale);
  };
  const pen = (into, pts, w, k, c) => {
    // 긴 선은 손을 떼었다 다시 긋듯 나눈다.
    const max = 34 + rand() * 20;
    for (let s = 0; s < pts.length - 1; s += Math.floor(max) - 2) {
      const seg = pts.slice(s, s + Math.floor(max)); if (seg.length < 2) break;
      const ox = jit(0.5), oy = jit(0.5);
      into.push({ p: seg.map(([x, y]) => [x + ox + jit(0.22), y + oy + jit(0.22)]), w: w * (0.9 + rand() * 0.2), k: k * (0.92 + rand() * 0.16), c });
    }
  };
  if (background !== 'none') for (const l of trace(onOut, W, H, e, background === 'full' ? 22 : 34, 55)) {
    const pts = smooth(l.pts, 4); pen(bg, pts, 1.7, background === 'full' ? 0.62 : 0.42, inkAt(pts, background === 'full' ? 0 : 0.35));
  }
  for (const l of trace(onIn, W, H, e, 11, cut * 1.3)) {
    const pts = smooth(l.pts, 3); pen(line, pts, Math.min(2.3, 1.2 + l.w / 110), Math.min(0.95, 0.55 + l.w / 260), inkAt(pts));
  }
  for (const l of trace(rim, W, H, null, 14, 0)) { const pts = smooth(l.pts, 3); pen(line, pts, 2.5, 0.9, inkAt(pts)); }

  for (const f of big) face(f);
  function face(f) {
    const [e1, e2, nose, m1, m2] = f.kps, ex = Math.hypot(e2[0] - e1[0], e2[1] - e1[1]);
    if (ex < f.w * 0.22) return; // 옆모습은 원래 선에 맡긴다
    const s = Math.max(ex, f.w * 0.4), ux = (e2[0] - e1[0]) / ex, uy = (e2[1] - e1[1]) / ex;
    const P = (o, a, b) => [o[0] + a * s * ux - b * s * uy, o[1] + a * s * uy + b * s * ux];
    const put = (pts, w, k, c) => top.push({ p: pts, w: Math.max(1.2, w * s), k, c });
    for (const [o, d] of [[e1, -1], [e2, 1]]) {
      const cheek = P(o, d * 0.12, 0.47);
      for (let q = -2; q <= 2; q++) put([[cheek[0] - 0.1 * s, cheek[1] + q * 0.05 * s + 0.05 * s], [cheek[0] + 0.1 * s, cheek[1] + q * 0.05 * s - 0.05 * s]], 0.06, 0.42, 15);
      put([P(o, -0.012, -0.05), P(o, 0.012, 0.055)], 0.13, 1.1, 0);
      put([P(o, -0.02, -0.02), P(o, 0.02, 0.03)], 0.12, 1.1, 0);
      put([P(o, -0.16, 0.0), P(o, -0.09, -0.09), P(o, 0.03, -0.115), P(o, 0.15, -0.02)], 0.045, 0.95, 0);
      put([P(o, -0.17, -0.25), P(o, 0, -0.31), P(o, 0.17, -0.25)], 0.06, 0.8, 5);
    }
    put([P(nose, -0.07, 0.02), P(nose, 0, 0.07), P(nose, 0.08, 0.01)], 0.045, 0.75, 6);
    const at = (t, d) => { const x = m1[0] + (m2[0] - m1[0]) * t, y = m1[1] + (m2[1] - m1[1]) * t; return P([x, y], 0, d * Math.sin(Math.PI * t)); };
    put([0.12, 0.3, 0.5, 0.7, 0.88].map((t) => at(t, 0.05)), 0.09, 0.8, 14);
    put([0, 0.25, 0.5, 0.75, 1].map((t) => at(t, 0.1)), 0.05, 0.95, 13);
  }

  // 사람이 그리듯: 핵심 밑그림 → 색칠 → 배경 → 덧칠과 윤곽 → 얼굴
  const inFrame = (l) => l.filter((s) => s.p.length > 1);
  return inFrame([...bg, ...fg, ...shade, ...line, ...top]);
}

// 뭉툭한 그림체: 윤곽선과 음영을 버리고, 단순한 색 덩어리를 두껍게 꽉 채운다.
const [PEACH, TAN, , , CREAM] = [5, 4, 3, 2, 1].map((n) => CRAYONS.length - n), SKIN = [PEACH, TAN, 6];
function chunky({ ch, W, H, mask, faces, background, rand }) {
  const N = W * H, jit = (a) => (rand() - 0.5) * 2 * a;
  ch = bilateral(ch, W, H, 3, 13);
  const soft = blur(blur(mask, W, H, 2), W, H, 2), inside = new Uint8Array(N), lbl = new Int32Array(N).fill(-1), inn = [], out = [];
  for (let i = 0; i < N; i++) { inside[i] = soft[i] > 0.5 ? 1 : 0; if (!inside[i]) out.push(i); }

  // 얼굴은 눈코 없이 살색 한 덩어리로, 팔다리도 같은 살색으로 맞춘다.
  const F = faces.filter((f) => f.w > 9).map((f) => {
    const cx = f.x + f.w / 2, cy = f.y + f.h / 2, px = [];
    for (let y = Math.max(0, Math.ceil(cy - f.h * 0.22)); y < Math.min(H, cy + f.h * 0.25); y++) for (let x = Math.max(0, Math.ceil(cx - f.w * 0.25)); x < Math.min(W, cx + f.w * 0.25); x++) px.push(y * W + x);
    const med = (c) => px.map((i) => c[i]).sort((a, b) => a - b)[px.length >> 1];
    return px.length ? { ...f, cx, cy, tone: ch.map(med) } : null;
  }).filter(Boolean);
  for (let i = 0; i < N; i++) {
    if (!inside[i]) continue;
    const x = i % W, y = (i / W) | 0;
    F.forEach((f, k) => {
      const oval = ((x - f.cx) / (f.w * 0.46)) ** 2 + ((y - f.cy) / (f.h * 0.47)) ** 2 < 1;
      const near = Math.abs(x - f.cx) < f.w * 4 && y > f.y && y < f.y + f.h * 8;
      const [L, a, b] = f.tone, like = Math.hypot(ch[1][i] - a, ch[2][i] - b) < 14 && Math.abs(ch[0][i] - L) < 30 && Math.hypot(ch[1][i], ch[2][i]) > 9;
      if (oval || (near && like && lbl[i] < 0)) lbl[i] = 200 + k;
    });
    // 흰 털, 흰 옷은 그늘까지 한 덩어리의 크림색으로
    if (lbl[i] < 0 && ch[0][i] > 55 && Math.hypot(ch[1][i], ch[2][i]) < 12) lbl[i] = 90;
    if (lbl[i] < 0) inn.push(i);
  }
  // 밝기 차이는 덜 보고 색을 더 본다 → 그늘이 따로 떨어져 나오지 않는다.
  if (inn.length) { const f = kmeans(ch, inn, 9, rand, 0.4); for (const i of inn) lbl[i] = f(i); }
  if (out.length) { const f = kmeans(ch, out, 6, rand, 0.4); for (const i of out) lbl[i] = 100 + f(i); }
  // 가위로 오린 듯 둥글고 단순한 모양으로
  const R = 3;
  for (let pass = 0; pass < 2; pass++) {
    const src = Int32Array.from(lbl), cnt = new Uint8Array(400);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x; let b = src[i], bn = 0;
      for (let yy = Math.max(0, y - R); yy <= Math.min(H - 1, y + R); yy++) for (let xx = Math.max(0, x - R); xx <= Math.min(W - 1, x + R); xx++) {
        const j = yy * W + xx; if (inside[j] !== inside[i]) continue;
        if (++cnt[src[j]] > bn) { bn = cnt[src[j]]; b = src[j]; }
      }
      for (let yy = Math.max(0, y - R); yy <= Math.min(H - 1, y + R); yy++) for (let xx = Math.max(0, x - R); xx <= Math.min(W - 1, x + R); xx++) cnt[src[yy * W + xx]] = 0;
      lbl[i] = b;
    }
  }
  const { id, list } = regions(lbl, ch, inside, W, H, N * 0.0028, N * 0.012, 34);

  const strokes = [];
  const order = list.map((r, k) => k).sort((a, b) => list[a].inside - list[b].inside || list[b].n - list[a].n);
  for (const k of order) {
    const r = list[k]; if (!r.inside && background === 'none') continue;
    const skin = r.lbl >= 200 ? F[r.lbl - 200].tone[0] : 0;
    const c = r.lbl === 90 ? CREAM : r.lbl >= 200 ? SKIN[skin > 42 ? 0 : skin > 26 ? 1 : 2] : crayonFor(...r.c, r.inside ? 0 : background === 'full' ? 0.1 : 0.45);
    const thin = r.n < N * 0.004, light = !r.inside && background === 'light';
    const w = thin ? 3 : 5.2, inset = thin ? 0.7 : 1.5;
    const mine = (x, y) => { x = Math.round(x); y = Math.round(y); return x >= 0 && y >= 0 && x < W && y < H && id[y * W + x] === k; };
    const add = (p, ww, kk) => strokes.push({ p, w: ww * (0.85 + rand() * 0.3), k: kk * (0.93 + rand() * 0.14), c, t: jit(0.045) });
    // 가장자리를 짧게 끊어 문질러 우둘투둘한 테두리를 만든다.
    if (!light) for (let y = r.y0; y <= r.y1; y++) for (let x = r.x0; x <= r.x1; x++) {
      if (id[y * W + x] !== k || (mine(x - 1, y) && mine(x + 1, y) && mine(x, y - 1) && mine(x, y + 1)) || rand() > 0.3) continue;
      let gx = 0, gy = 0;
      for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) if (mine(x + dx, y + dy)) { gx += dx; gy += dy; }
      const g = Math.hypot(gx, gy); if (!g) continue;
      gx /= g; gy /= g;
      const l = 1.5 + rand() * 2.5, q = inset + jit(0.7), ox = x + gx * q, oy = y + gy * q;
      add([[ox - gy * l, oy + gx * l], [ox + gy * l, oy - gx * l]], w * 0.55, 0.9);
    }
    // 안쪽은 방향을 조금씩 바꿔 가며 두 번 덮는다.
    const base = -0.8 + jit(0.6), cx = (r.x0 + r.x1) / 2, cy = (r.y0 + r.y1) / 2, rad = Math.hypot(r.x1 - r.x0, r.y1 - r.y0) / 2 + 1;
    for (const [ang, gap, press] of light ? [[base, 4.4, 0.5]] : [[base, w * 0.55, 0.76], [base + 0.5 + jit(0.3), w * 0.85, 0.58]]) {
      const ca = Math.cos(ang), sa = Math.sin(ang), at = (u, v) => [cx + u * ca - v * sa, cy + u * sa + v * ca];
      for (let v = -rad; v <= rad; v += gap) {
        let run = null, limit = 0;
        for (let u = -rad; u <= rad + 1; u++) {
          const ok = u <= rad && mine(...at(u, v));
          if (ok && run === null) { run = u; limit = 14 + rand() * 26; }
          if (run === null || (ok && u - run < limit)) continue;
          const a = run + inset * 0.8, b = u - (ok ? -2 : inset * 0.8 + 0.5);
          if (b >= a) { const m = (a + b) / 2, bow = jit(0.9); add([at(a, v + jit(0.6)), at(m, v + bow), at(b, v + jit(0.6))], w, press); }
          run = ok ? u : null; limit = 14 + rand() * 26;
        }
      }
    }
  }
  // 동물의 눈처럼 작고 새까만 점은 단순화하면서 사라지므로 따로 찍어 준다.
  if (!F.length) {
    const around = blur(ch[0], W, H, 9), seen = new Uint8Array(N), dots = [];
    const dark = (i) => soft[i] > 0.9 && ch[0][i] < 45 && around[i] > 62 && around[i] - ch[0][i] > 22;
    for (let s = 0; s < N; s++) {
      if (seen[s] || !dark(s)) continue;
      const q = [s]; seen[s] = 1; let x0 = W, x1 = 0, y0 = H, y1 = 0;
      for (let h = 0; h < q.length; h++) {
        const x = q[h] % W, y = (q[h] / W) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
        for (const j of [x ? q[h] - 1 : -1, x < W - 1 ? q[h] + 1 : -1, q[h] - W, q[h] + W]) if (j >= 0 && j < N && !seen[j] && dark(j)) { seen[j] = 1; q.push(j); }
      }
      const w = x1 - x0 + 1, h = y1 - y0 + 1, n = q.length;
      if (n >= 10 && n < N * 0.002 && Math.max(w, h) / Math.min(w, h) < 2.3 && n / (w * h) > 0.5) dots.push({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, d: Math.sqrt(n), pop: around[s] - ch[0][s] });
    }
    dots.sort((a, b) => b.pop - a.pop);
    if (dots.length <= 12) for (const { x, y, d } of dots.slice(0, 4)) for (const q of [-0.15, 0.15]) strokes.push({ p: [[x - d * 0.15, y + d * q], [x + d * 0.15, y + d * q]], w: Math.max(4, d * 1.05), k: 1.1, c: 0, t: 0 });
  }
  // 얼굴이 크게 나온 사람에게만 웃는 입 하나
  for (const f of F) {
    const [e1, e2, , m1, m2] = f.kps, mw = Math.hypot(m2[0] - m1[0], m2[1] - m1[1]);
    if (f.w < 26 || Math.hypot(e2[0] - e1[0], e2[1] - e1[1]) < f.w * 0.25) continue;
    const ux = (m2[0] - m1[0]) / mw, uy = (m2[1] - m1[1]) / mw, x = (m1[0] + m2[0]) / 2, y = (m1[1] + m2[1]) / 2, s = Math.max(mw, f.w * 0.3) * 0.5;
    for (const [q, h] of [[0, 0.8], [0.22, 0.66], [0.44, 0.36]]) strokes.push({ p: [[x - ux * s * h - uy * s * q, y - uy * s * h + ux * s * q], [x + ux * s * h - uy * s * q, y + uy * s * h + ux * s * q]], w: s * 0.36, k: 1, c: 13, t: 0 });
  }
  return strokes;
}

// ── 종이와 크레파스 ─────────────────────────────────────────────
// 종이 요철의 높은 곳에만 색이 묻는 방식으로 한 획씩 칠한다.
export class Paper {
  constructor(w, h, seed = 7) {
    this.w = w; this.h = h;
    this.rgba = new Uint8ClampedArray(w * h * 4);
    this.wax = new Float32Array(w * h * 3).fill(0);
    this.tooth = new Float32Array(w * h);
    this.dist = new Float32Array(w * h).fill(9);
    this.lat = new Float32Array(w * h);
    const r = rng(seed);
    const raw = Float32Array.from({ length: w * h }, () => r());
    const a = blur(raw, w, h, 1), b = blur(blur(raw, w, h, 2), w, h, 2);
    for (let i = 0; i < w * h; i++) {
      const t = 0.42 + (a[i] - 0.5) * 1.15 + (b[i] - 0.5) * 1.5;
      this.tooth[i] = t;
      const s = 250 + (t - 0.5) * 7;
      this.wax[i * 3] = s + 1; this.wax[i * 3 + 1] = s; this.wax[i * 3 + 2] = s - 5;
      this.flush(i);
    }
    this.rand = r;
  }
  flush(i) {
    const o = i * 4, q = i * 3;
    this.rgba[o] = this.wax[q]; this.rgba[o + 1] = this.wax[q + 1]; this.rgba[o + 2] = this.wax[q + 2]; this.rgba[o + 3] = 255;
  }
  stroke(s, scale) {
    const { w, h, dist, lat, wax, tooth } = this, rad = Math.max(1.2, (s.w * scale) / 2), pad = Math.ceil(rad + 1);
    const c = CRAYONS[s.c].map((v) => Math.min(255, v * (1 + (s.t || 0)))), P = s.p.map(([x, y]) => [(x + 0.5) * scale, (y + 0.5) * scale]);
    let X0 = w, Y0 = h, X1 = 0, Y1 = 0;
    for (let q = 0; q < P.length - 1; q++) {
      const [ax, ay] = P[q], [bx, by] = P[q + 1], dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1e-6, L = Math.sqrt(L2);
      const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - pad)), x1 = Math.min(w - 1, Math.ceil(Math.max(ax, bx) + pad));
      const y0 = Math.max(0, Math.floor(Math.min(ay, by) - pad)), y1 = Math.min(h - 1, Math.ceil(Math.max(ay, by) + pad));
      if (x0 < X0) X0 = x0; if (y0 < Y0) Y0 = y0; if (x1 > X1) X1 = x1; if (y1 > Y1) Y1 = y1;
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2));
        const d = Math.hypot(x - ax - t * dx, y - ay - t * dy) / rad, i = y * w + x;
        if (d < 1 && d < dist[i]) { dist[i] = d; lat[i] = ((x - ax) * dy - (y - ay) * dx) / L; }
      }
    }
    // 획마다 다른 세로 결
    const f1 = 0.9 + this.rand() * 0.7, f2 = 2.1 + this.rand(), p1 = this.rand() * 6.3, p2 = this.rand() * 6.3;
    for (let y = Y0; y <= Y1; y++) for (let x = X0; x <= X1; x++) {
      const i = y * w + x, d = dist[i]; if (d >= 1) continue;
      dist[i] = 9;
      const press = s.k * (1 - 0.45 * d * d * d) + 0.1 * Math.sin(lat[i] * f1 + p1) + 0.06 * Math.sin(lat[i] * f2 + p2);
      let v = (press - tooth[i] + 0.16) / 0.34; if (v <= 0) continue; if (v > 1) v = 1;
      v = v * v * (3 - 2 * v) * 0.88;
      const q = i * 3;
      for (let k = 0; k < 3; k++) {
        const under = wax[q + k], mixed = c[k] * (0.8 + 0.2 * (under / 250));
        wax[q + k] = under + (mixed - under) * v;
      }
      this.flush(i);
    }
  }
}
