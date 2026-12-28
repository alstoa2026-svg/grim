// 기기 안에서만 도는 인식 담당. 앱에 들어 있는 파일 말고는 아무것도 불러오지 않는다.
import * as ort from './vendor/ort.js';
import { makeStrokes } from './engine.js';

let ready;
function load() {
  ready ??= (async () => {
    const get = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error(u); return r.arrayBuffer(); };
    const [wasm, subject, face] = await Promise.all(['./vendor/ort.wasm', './models/subject.onnx', './models/face.onnx'].map(get));
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.wasmBinary = wasm;
    const opt = { executionProviders: ['wasm'] };
    const a = await ort.InferenceSession.create(new Uint8Array(subject), opt);
    const b = await ort.InferenceSession.create(new Uint8Array(face), opt);
    return { subject: a, face: b };
  })().catch((e) => { ready = null; throw e; });
  return ready;
}

const S = 320;
// 이중선형 크기 조절 (RGBA → S×S 평면 3장)
function planes(src, W, H, w, h) {
  const out = [0, 1, 2].map(() => new Float32Array(S * S));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const fx = Math.max(0, Math.min(W - 1, ((x + 0.5) * W) / w - 0.5)), fy = Math.max(0, Math.min(H - 1, ((y + 0.5) * H) / h - 0.5));
    const x0 = fx | 0, y0 = fy | 0, x1 = Math.min(W - 1, x0 + 1), y1 = Math.min(H - 1, y0 + 1), a = fx - x0, b = fy - y0;
    for (let c = 0; c < 3; c++) {
      const g = (xx, yy) => src[(yy * W + xx) * 4 + c];
      out[c][y * S + x] = (g(x0, y0) * (1 - a) + g(x1, y0) * a) * (1 - b) + (g(x0, y1) * (1 - a) + g(x1, y1) * a) * b;
    }
  }
  return out;
}

async function findSubject(net, rgba, W, H) {
  const p = planes(rgba, W, H, S, S), x = new Float32Array(3 * S * S);
  let max = 1; for (const c of p) for (const v of c) if (v > max) max = v;
  const mean = [0.485, 0.456, 0.406], std = [0.229, 0.224, 0.225];
  for (let c = 0; c < 3; c++) for (let i = 0; i < S * S; i++) x[c * S * S + i] = (p[c][i] / max - mean[c]) / std[c];
  const out = await net.run({ [net.inputNames[0]]: new ort.Tensor('float32', x, [1, 3, S, S]) });
  const m = out[net.outputNames[0]].data;
  let hi = 0; for (const v of m) if (v > hi) hi = v;
  const mask = new Float32Array(W * H); let area = 0;
  for (let y = 0; y < H; y++) for (let xx = 0; xx < W; xx++) {
    const fx = Math.max(0, Math.min(S - 1.001, ((xx + 0.5) * S) / W - 0.5)), fy = Math.max(0, Math.min(S - 1.001, ((y + 0.5) * S) / H - 0.5));
    const x0 = fx | 0, y0 = fy | 0, a = fx - x0, b = fy - y0, i = y0 * S + x0;
    const v = (m[i] * (1 - a) + m[i + 1] * a) * (1 - b) + (m[i + S] * (1 - a) + m[i + S + 1] * a) * b;
    mask[y * W + xx] = v / Math.max(hi, 0.3); if (mask[y * W + xx] > 0.5) area++;
  }
  area /= W * H;
  // 뚜렷한 주인공이 없으면 풍경으로 보고 장면 전체를 그린다.
  const scene = hi < 0.5 || area < 0.015;
  if (scene) mask.fill(1);
  return { mask, scene };
}

async function findFaces(net, rgba, W, H) {
  const k = S / Math.max(W, H), p = planes(rgba, W, H, Math.round(W * k), Math.round(H * k)), x = new Float32Array(3 * S * S);
  for (let c = 0; c < 3; c++) x.set(p[2 - c], c * S * S);
  const o = await net.run({ [net.inputNames[0]]: new ort.Tensor('float32', x, [1, 3, S, S]) });
  const found = [];
  for (const st of [8, 16, 32]) {
    const n = S / st, cls = o['cls_' + st].data, obj = o['obj_' + st].data, bb = o['bbox_' + st].data, kp = o['kps_' + st].data;
    for (let i = 0; i < n * n; i++) {
      const score = Math.sqrt(Math.max(0, cls[i] * obj[i])); if (score < 0.7) continue;
      const c = i % n, r = (i / n) | 0, w = Math.exp(bb[i * 4 + 2]) * st, h = Math.exp(bb[i * 4 + 3]) * st;
      const kps = []; for (let q = 0; q < 5; q++) kps.push([((kp[i * 10 + q * 2] + c) * st) / k, ((kp[i * 10 + q * 2 + 1] + r) * st) / k]);
      found.push({ score, x: ((c + bb[i * 4]) * st - w / 2) / k, y: ((r + bb[i * 4 + 1]) * st - h / 2) / k, w: w / k, h: h / k, kps });
    }
  }
  found.sort((a, b) => b.score - a.score);
  const keep = [];
  for (const f of found) if (!keep.some((g) => {
    const ix = Math.min(f.x + f.w, g.x + g.w) - Math.max(f.x, g.x), iy = Math.min(f.y + f.h, g.y + g.h) - Math.max(f.y, g.y);
    return ix > 0 && iy > 0 && (ix * iy) / (f.w * f.h + g.w * g.h - ix * iy) > 0.3;
  })) keep.push(f);
  return keep;
}

self.onmessage = async ({ data }) => {
  const { job, rgba, W, H, background, seed } = data;
  try {
    let { mask, faces } = data, scene = false;
    if (!mask) {
      const nets = await load();
      ({ mask, scene } = await findSubject(nets.subject, rgba, W, H));
      faces = await findFaces(nets.face, rgba, W, H);
    }
    // 배경에 묻힌 얼굴에는 이목구비를 그리지 않는다.
    const seen = faces.filter((f) => mask[Math.min(H - 1, Math.max(0, Math.round(f.y + f.h / 2))) * W + Math.min(W - 1, Math.max(0, Math.round(f.x + f.w / 2)))] > 0.5);
    const strokes = makeStrokes({ rgba, W, H, mask, faces: seen, background, seed });
    self.postMessage({ job, mask, faces, scene, strokes });
  } catch (e) {
    self.postMessage({ job, error: String(e && e.message || e) });
  }
};
