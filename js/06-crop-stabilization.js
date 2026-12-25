/* ================= 表示ウィンドウ（ズーム・パンの画角）の状態 ================= */
// ws = { baseW, baseH, cx, cy, zoom }：baseW×baseH は初期表示（zoom=1）の範囲（動画座標）、cx,cy は中心
// zoom：0＝全体表示（スタビライズ時は余白を除いた最大の範囲）、1＝初期表示、8＝最大の拡大。0〜1 の間は、全体表示と初期表示の間を連続的に変える
const ZMAX = 8;
function fullDims(){
  const mx = (S.stab && S.stab.enabled) ? S.stab.mx : 0, my = (S.stab && S.stab.enabled) ? S.stab.my : 0;
  return { w: S.vw - 2*mx, h: S.vh - 2*my, mx, my };
}
function winDims(ws){
  let w, h;
  if (ws.zoom >= 1) { w = ws.baseW / ws.zoom; h = ws.baseH / ws.zoom; }
  else { const f = fullDims(), t = Math.max(0, ws.zoom); w = f.w + (ws.baseW - f.w) * t; h = f.h + (ws.baseH - f.h) * t; }
  if (ws.zoom > 1 && ws.fill > 0 && ws.aspStage > 0) {      // 拡大時は画角の縦横比を表示領域の縦横比へ寄せ、余白の側へも広げて大きく見せる（最初の画角の中だけで拡大しない）
    const A2 = (w / h) * Math.pow(ws.aspStage / (w / h), Math.min(1, ws.fill));
    w = h * A2;
    const f = fullDims();
    if (w > f.w) { w = f.w; h = w / A2; }
    if (h > f.h) { h = f.h; w = h * A2; }
  }
  return { w, h };
}
function noteZoomStage(ws){      // ズーム操作のたびに、縦横比を寄せる度合い（fill）と、その時点の表示領域の縦横比（aspStage）を記録する。2倍で表示領域いっぱいの画角になる（割合が少ないという指摘を受けて強めた）
  if (ws.zoom > 1) { ws.fill = Math.min(1, ws.zoom - 1); ws.aspStage = stage.clientWidth / Math.max(1, stage.clientHeight); }
  else ws.fill = 0;
}
function winRect(ws){ const d = winDims(ws); return { x: ws.cx - d.w/2, y: ws.cy - d.h/2, w: d.w, h: d.h }; }
function clampWS(ws){
  ws.zoom = Math.min(ZMAX, Math.max(0, ws.zoom));
  const d = winDims(ws), f = fullDims(), w = d.w, h = d.h, mx = f.mx, my = f.my;
  ws.cx = Math.min(Math.max(ws.cx, w/2 + mx), Math.max(w/2 + mx, S.vw - w/2 - mx));
  ws.cy = Math.min(Math.max(ws.cy, h/2 + my), Math.max(h/2 + my, S.vh - h/2 - my));
}
function normalizeWS(ws){      // 旧保存データの表示位置（旧トリミング情報）を安全に読み替える。壊れた値では全体表示へ戻し、復元や書き出しを止めない
  if (!ws || typeof ws !== 'object') return null;
  const n = k => Number(ws[k]);
  const baseW = n('baseW'), baseH = n('baseH'), cx = n('cx'), cy = n('cy'), zoom = n('zoom');
  if (![baseW, baseH, cx, cy, zoom].every(Number.isFinite) || baseW <= 0 || baseH <= 0) return null;
  const out = { baseW, baseH, cx, cy, zoom:Math.min(ZMAX, Math.max(0, zoom)) };
  const fill = n('fill'), aspStage = n('aspStage');
  if (Number.isFinite(fill) && fill > 0 && Number.isFinite(aspStage) && aspStage > 0) { out.fill = Math.min(1, fill); out.aspStage = aspStage; }
  clampWS(out);
  const r = winRect(out);
  return [r.x, r.y, r.w, r.h].every(Number.isFinite) && r.w > 0 && r.h > 0 ? out : null;
}
function ensureWS(){      // 表示範囲が無い・壊れている場合は全体表示を作る（復元失敗時や旧データでも書き出し画角を決められるように）
  const ws = normalizeWS(S.winCrop);
  if (ws) { S.winCrop = ws; return ws; }
  if (!(S.vw > 0 && S.vh > 0)) return null;
  S.winCrop = { baseW:S.vw, baseH:S.vh, cx:S.vw / 2, cy:S.vh / 2, zoom:1 };
  clampWS(S.winCrop);
  return S.winCrop;
}
const activeWS = () => S.winCrop;
const curWin = () => winRect(activeWS());

/* ================= スタビライズ（背景の揺れの補正） ================= */
const SW = 360;                                   // 揺れの推定に使う縮小画像の幅
const stc = document.createElement('canvas'); let sctx = null;
function grabSmall(el){
  el = el || wv;
  const w = SW, h = Math.max(8, Math.round(S.vh * SW / S.vw));
  if (stc.width !== w || stc.height !== h) { stc.width = w; stc.height = h; sctx = stc.getContext('2d', { willReadFrequently: true }); }
  sctx.setTransform(1, 0, 0, 1, 0, 0);
  sctx.fillStyle = '#000'; sctx.fillRect(0, 0, w, h);      // 先に黒で塗る（取得失敗で何も描かれない場合に前の画が残って黒判定・ずれ推定をすり抜けないように）
  sctx.drawImage(el, 0, 0, w, h);
  const d = sctx.getImageData(0, 0, w, h).data, g = new Float32Array(w*h);
  let sum = 0;
  for (let i=0, j=0; i<d.length; i+=4, j++) { g[j] = 0.299*d[i] + 0.587*d[i+1] + 0.114*d[i+2]; sum += g[j]; }
  return { g, w, h, mean: Math.min(26, sum / Math.max(1, w * h)) };      // 平均輝度も返す（再生中の黒判定と読み戻しを1回に統合するため。判定に使うのは10未満か25超かだけなので26で頭打ち）
}
function quantile(arr, q){ const s = [...arr].sort((a,b) => a-b); return s.length ? s[Math.min(s.length-1, Math.max(0, Math.round(q*(s.length-1))))] : NaN; }
function poseSamples(t1, t2){
  const arr = [], cap = S.cap; if (!cap) return arr;
  for (const s of (cap.samples1 || []).concat(cap.samples2 || [])) if (s.lm && s.t >= t1 && s.t <= t2) arr.push(s);
  return arr;
}
const BODY_IDX = [0,2,5,7,8,11,12,13,14,15,16,23,24,25,26,27,28,29,30,31,32];
const HAND_IDX = [15,16,17,18,19,20,21,22];
function bboxOf(samples, idxs){      // 誤検出の影響を避けるため、両端1%を除いた範囲
  const xs = [], ys = [];
  for (const s of samples) for (const i of idxs) { const p = s.lm[i]; if (p[2] < 0.3) continue; xs.push(p[0]); ys.push(p[1]); }
  if (xs.length < 8) return null;
  return { x0:quantile(xs, 0.01), x1:quantile(xs, 0.99), y0:quantile(ys, 0.01), y1:quantile(ys, 0.99) };
}
const expandBox = (b, mx, my = mx) => ({ x0:b.x0 - mx, y0:b.y0 - my, x1:b.x1 + mx, y1:b.y1 + my });
const unionBox = (a, b) => !a ? b : !b ? a : { x0:Math.min(a.x0,b.x0), y0:Math.min(a.y0,b.y0), x1:Math.max(a.x1,b.x1), y1:Math.max(a.y1,b.y1) };
/* 揺れの推定：基準フレーム（t0）の画像から、人物の範囲の外にあるテクスチャの強い小ブロックを選んでおき、
   各フレームで、そのブロックがどれだけ動いたかを2段階（半分の大きさで広く→元の大きさで細かく）で探して、中央値を全体のずれとする */
function half(g, w, h){
  const w2 = w >> 1, h2 = h >> 1, o = new Float32Array(w2 * h2);
  for (let y=0; y<h2; y++) for (let x=0; x<w2; x++) { const i = (2*y)*w + 2*x; o[y*w2 + x] = (g[i] + g[i+1] + g[i+w] + g[i+w+1]) * 0.25; }
  return { g:o, w:w2, h:h2 };
}
function buildRef(g, w, h, gd, relaxed){
  const bs = 16, cand = [], texMin = relaxed ? 3 : 6, vrMin = relaxed ? 15 : 40;
  for (let y=8; y+bs<=h-8; y+=bs) for (let x=8; x+bs<=w-8; x+=bs) {
    if (gd && x + bs > gd.x0 && x < gd.x1 && y + bs > gd.y0 && y < gd.y1) continue;
    let s = 0, ss = 0, tex = 0;
    for (let j=0; j<bs; j++) for (let i=0; i<bs; i++) { const k = (y+j)*w + x + i, v = g[k]; s += v; ss += v*v; tex += Math.abs(g[k+1] - v) + Math.abs(g[k+w] - v); }
    const n = bs*bs, mean = s/n, vr = ss/n - mean*mean;
    if (tex / n >= texMin && vr >= vrMin) cand.push({ x, y, tex:tex/n, vr });
  }
  cand.sort((a, b) => b.tex - a.tex);
  const cells = new Map();      // 画面を4×6の区画に分け、各区画から順番に採る（一か所に集中すると回転・拡大縮小が測れない。2026-12-25添付版）
  for (const c of cand) { const key = Math.floor(c.x * 4 / w) + ':' + Math.floor(c.y * 6 / h); if (!cells.has(key)) cells.set(key, []); cells.get(key).push(c); }
  const blocks = [], lists = [...cells.values()];
  for (let r = 0; blocks.length < 120 && lists.some(l => r < l.length); r++) for (const l of lists) if (r < l.length && blocks.length < 120) blocks.push(l[r]);
  const blocksPlay = blocks.length <= 48 ? blocks : blocks.filter((_, i) => i % 2 === 0).slice(0, 48);      // 再生中だけ使う間引きブロック。総数が少なければ間引かず全て使う（間引くと推定がコマごとに振動する。2026-12-25「振動するように揺れが残りました」）
  const h2 = half(g, w, h);
  return { g, h2, h4:half(h2.g, h2.w, h2.h), blocks, blocksPlay, bs, w, h };
}
function matchBlocks(ref, cur, blocks){
  // 3段階探索：1/4大きさで広く（縦長動画の大きな縦ずれまで届く範囲）→1/2で絞る→元の大きさで細かく。
  // 従来は1/2大きさで横幅基準の半径しか探せず、縦長の大きな揺れ（対象動画で縦約117px）が
  // 探索範囲の端に掛かって推定が小さめに潰れ、止めきれなかった（2026-12-25「もう少しきっちり止められないか」）
  const w = ref.w, h = ref.h, bs = ref.bs, b2 = bs >> 1, b4 = bs >> 2;
  const r2 = ref.h2, c2 = half(cur, w, h), r4 = ref.h4 || half(r2.g, r2.w, r2.h), c4 = half(c2.g, c2.w, c2.h);
  const R4x = Math.max(6, Math.round(0.17 * c4.w)), R4y = Math.max(6, Math.round(0.17 * c4.h));
  const dxs = [], dys = [], pts = [], scores = [];      // scores は一致の良さ（小さいほど良い。射影変換の候補選びに使う）
  for (const b of (blocks || ref.blocks)) {
    const bx4 = b.x >> 2, by4 = b.y >> 2;
    let best = Infinity, qdx = 0, qdy = 0;
    for (let dy=-R4y; dy<=R4y; dy++) {
      const yy = by4 + dy; if (yy < 0 || yy + b4 > c4.h) continue;
      for (let dx=-R4x; dx<=R4x; dx++) {
        const xx = bx4 + dx; if (xx < 0 || xx + b4 > c4.w) continue;
        let s = 0;
        for (let j=0; j<b4 && s < best; j++) {
          const ro = (by4 + j) * r4.w + bx4, co = (yy + j) * c4.w + xx;
          for (let i=0; i<b4; i++) { const d = r4.g[ro + i] - c4.g[co + i]; s += d*d; }
        }
        if (s < best) { best = s; qdx = dx; qdy = dy; }
      }
    }
    const bx2 = b.x >> 1, by2 = b.y >> 1;
    best = Infinity; let bdx = 2 * qdx, bdy = 2 * qdy;
    for (let dy=2*qdy-3; dy<=2*qdy+3; dy++) {
      const yy = by2 + dy; if (yy < 0 || yy + b2 > c2.h) continue;
      for (let dx=2*qdx-3; dx<=2*qdx+3; dx++) {
        const xx = bx2 + dx; if (xx < 0 || xx + b2 > c2.w) continue;
        let s = 0;
        for (let j=0; j<b2 && s < best; j++) {
          const ro = (by2 + j) * r2.w + bx2, co = (yy + j) * c2.w + xx;
          for (let i=0; i<b2; i++) { const d = r2.g[ro + i] - c2.g[co + i]; s += d*d; }
        }
        if (s < best) { best = s; bdx = dx; bdy = dy; }
      }
    }
    // 元の大きさで、(2*bdx, 2*bdy) の近く ±2px を細かく探し、放物線でサブピクセルにする
    const sc = [], span = 5; let fb = Infinity, fx = 0, fy = 0;
    for (let ey=-2; ey<=2; ey++) {
      for (let ex=-2; ex<=2; ex++) {
        const dx = 2*bdx + ex, dy = 2*bdy + ey, xx = b.x + dx, yy = b.y + dy;
        let s = Infinity;
        if (xx >= 0 && yy >= 0 && xx + bs <= w && yy + bs <= h) {
          s = 0;
          for (let j=0; j<bs; j++) { const ro = (b.y + j) * w + b.x, co = (yy + j) * w + xx; for (let i=0; i<bs; i++) { const d = ref.g[ro + i] - cur[co + i]; s += d*d; } }
        }
        sc.push(s); if (s < fb) { fb = s; fx = ex; fy = ey; }
      }
    }
    if (!isFinite(fb) || fb / (bs*bs) > 0.35 * b.vr) continue;               // 合っていないブロック（隠れた・変化した）は使わない
    const at = (ex, ey) => sc[(ey + 2) * span + (ex + 2)];
    let sx = 0, sy = 0;
    if (fx > -2 && fx < 2) { const a = at(fx-1, fy), c = at(fx+1, fy), den = a - 2*fb + c; if (isFinite(a) && isFinite(c) && Math.abs(den) > 1e-9) sx = Math.max(-0.5, Math.min(0.5, 0.5*(a - c)/den)); }
    if (fy > -2 && fy < 2) { const a = at(fx, fy-1), c = at(fx, fy+1), den = a - 2*fb + c; if (isFinite(a) && isFinite(c) && Math.abs(den) > 1e-9) sy = Math.max(-0.5, Math.min(0.5, 0.5*(a - c)/den)); }
    dxs.push(2*bdx + fx + sx); dys.push(2*bdy + fy + sy); scores.push(fb / (bs*bs) / Math.max(1, b.vr));
    pts.push([b.x + (bs - 1) / 2 - (w - 1) / 2, b.y + (bs - 1) / 2 - (h - 1) / 2]);      // 画面中心から見たブロック中心
  }
  return { dxs, dys, pts, scores };
}
/* ずれを「平行移動＋回転＋拡大縮小」で表す。値は [tx, ty, a, b]（tx,ty は動画座標px、a = s·cosθ−1、b = s·sinθ、中心は画面中央）。
   基準の点 p は、現在のコマでは C + t + (I + [[a,−b],[b,a]])(p − C) に写る。外れたブロック（動く人・物）は重みを下げて除く（2026-12-25添付版） */
function fitSimilarity(dxs, dys, pts){
  const n = dxs.length;
  let tx = median(dxs), ty = median(dys), a = 0, b = 0;
  if (n < 6) return [tx, ty, 0, 0];
  for (let it = 0; it < 12; it++) {
    const res = pts.map((p, i) => Math.hypot(dxs[i] - (tx + a*p[0] - b*p[1]), dys[i] - (ty + b*p[0] + a*p[1])));
    const cut = Math.max(0.8, 2.5 * median(res));
    const wt = res.map(r => it < 4 ? Math.min(1, cut / 2 / Math.max(r, 1e-6)) : (r < cut ? (1 - (r/cut)**2)**2 : 0));
    let W = 0, mx = 0, my = 0, mu = 0, mv = 0;
    for (let i = 0; i < n; i++) { const k = wt[i]; W += k; mx += k*pts[i][0]; my += k*pts[i][1]; mu += k*dxs[i]; mv += k*dys[i]; }
    if (W < 3) break;
    mx /= W; my /= W; mu /= W; mv /= W;
    let den = 2000, na = 0, nb = 0;      // den の初期値は弱い抑え（ブロックが狭い範囲にしか無いときに回転が暴れないように）
    for (let i = 0; i < n; i++) { const k = wt[i], x = pts[i][0] - mx, y = pts[i][1] - my, u = dxs[i] - mu, v = dys[i] - mv; den += k*(x*x + y*y); na += k*(x*u + y*v); nb += k*(x*v - y*u); }
    a = Math.max(-0.1, Math.min(0.1, na / den)); b = Math.max(-0.1, Math.min(0.1, nb / den));
    tx = mu - (a*mx - b*my); ty = mv - (b*mx + a*my);
  }
  return [tx, ty, a, b];
}

/* ずれの本命は射影変換（ホモグラフィ）で表す。値は8要素
   [tx, ty, a, e, f, d, p, q]（tx,ty は動画座標px、中心は画面中央）で、
   基準の点 (x,y) は現在のコマでは
     X=(x-cx)/vw, Y=(y-cy)/vw, den=1+pX+qY
     x' = cx + (tx + (1+a)(x-cx) + e(y-cy)) / den
     y' = cy + (ty + f(x-cx) + (1+d)(y-cy)) / den
   に写る。平行移動＋回転＋拡大縮小（相似変換）だけでは、カメラが傾く・寄る
   ときの遠近のずれを表しきれず、画面の端（頭の背景の窓枠など）で補助線が
   背景に対して10px級動いて見えた（2026-12-25 12:27報告。対象動画の実測では
   相似変換の左上背景の残差が中央値約3.5px・上位10%で約13px、射影変換では
   約0.6px・約1.9px）。ブロック対応には繰り返し模様や人物・クラブによる
   大きな誤対応が混ざるため、RANSACで誤対応を除いてから推定する。
   推定できない場合は相似変換へ落とす（その場合も同じ8要素の形で返す） */
function solveLinear(A, b){      // ガウス消去（部分ピボット）。解けなければ null
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    if (Math.abs(M[piv][c]) < 1e-12) return null;
    if (piv !== c) { const t = M[c]; M[c] = M[piv]; M[piv] = t; }
    const d = M[c][c];
    for (let j = c; j <= n; j++) M[c][j] /= d;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c];
      if (f) for (let j = c; j <= n; j++) M[r][j] -= f * M[c][j];
    }
  }
  return M.map(r => r[n]);
}
function fitHomographyDLT(src, dst, weights){      // 正規化座標（中心原点・幅=1）での射影変換を最小二乗で解く
  const A = Array.from({ length:8 }, () => Array(8).fill(0)), v = Array(8).fill(0);
  for (let i = 0; i < src.length; i++) {
    const wt = weights ? weights[i] : 1;
    if (!(wt > 0)) continue;
    const x = src[i][0], y = src[i][1], u = dst[i][0], w = dst[i][1];
    const rows = [[[x, y, 1, 0, 0, 0, -u*x, -u*y], u], [[0, 0, 0, x, y, 1, -w*x, -w*y], w]];
    for (const [r, t] of rows) for (let a = 0; a < 8; a++) {
      v[a] += wt * r[a] * t;
      for (let b = a; b < 8; b++) A[a][b] += wt * r[a] * r[b];
    }
  }
  for (let a = 0; a < 8; a++) for (let b = a + 1; b < 8; b++) A[b][a] = A[a][b];
  A[6][6] += 1e-4; A[7][7] += 1e-4;      // 遠近成分への弱い抑え（対応が狭い範囲だけのときに暴れないように）
  return solveLinear(A, v);
}
function fitHomographyMinimal(src, dst){      // 4点ちょうどの射影変換（RANSACの候補用。最小二乗より軽い）
  const A = [], b = [];
  for (let i = 0; i < 4; i++) {
    const x = src[i][0], y = src[i][1], u = dst[i][0], w = dst[i][1];
    A.push([x, y, 1, 0, 0, 0, -u*x, -u*y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -w*x, -w*y]); b.push(w);
  }
  return solveLinear(A, b);
}
function applyHomography(h, p){
  const den = h[6]*p[0] + h[7]*p[1] + 1;
  return [(h[0]*p[0] + h[1]*p[1] + h[2]) / den, (h[3]*p[0] + h[4]*p[1] + h[5]) / den];
}
function homographyValid(h){
  if (!h || !h.every(Number.isFinite)) return false;
  if (h[0] < 0.72 || h[0] > 1.35 || h[4] < 0.72 || h[4] > 1.35) return false;
  if (Math.abs(h[1]) > 0.4 || Math.abs(h[3]) > 0.4 || Math.abs(h[6]) > 0.4 || Math.abs(h[7]) > 0.4) return false;
  if (Math.abs(h[2]) > 0.5 || Math.abs(h[5]) > 0.5) return false;
  for (const x of [-0.5, 0.5]) for (const y of [-1, 1]) if (h[6]*x + h[7]*y + 1 < 0.5) return false;      // 画面内で分母が潰れる変換は使わない
  return true;
}
function fitHomographyShift(dxs, dys, pts, scores, w){
  // pts は縮小画像の画面中心からの相対座標。戻り値は { h, inliers }（h は正規化座標の射影変換）か null
  const n = dxs.length;
  if (n < 14) return null;
  const src = pts.map(p => [p[0] / w, p[1] / w]);
  const dst = pts.map((p, i) => [(p[0] + dxs[i]) / w, (p[1] + dys[i]) / w]);
  const thresh = 0.0034;      // 縮小画像で約1.2px（動画座標で約3.6px）以内を一致とする
  const order = src.map((_, i) => i).sort((a, b) => (scores ? scores[a] - scores[b] : 0));
  const pool = order.slice(0, Math.max(24, Math.ceil(n * 0.72)));      // 一致の良い候補から選ぶと誤対応を引く確率が下がる
  let seed = 123456789;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x80000000; };
  let best = null, bestIn = [];
  const runRansac = iters => {
    for (let it = 0; it < iters; it++) {
      const ii = new Set();
      while (ii.size < 4) ii.add(pool[Math.floor(rnd() * pool.length)]);
      const idx = [...ii];
      // 4点が一直線・一か所に固まっている候補は条件が悪いので捨てる
      let spreadOk = true;
      for (let a = 0; a < 4 && spreadOk; a++) for (let b = a + 1; b < 4; b++)
        if (Math.hypot(src[idx[a]][0] - src[idx[b]][0], src[idx[a]][1] - src[idx[b]][1]) < 0.07) spreadOk = false;
      if (!spreadOk) continue;
      const h = fitHomographyMinimal(idx.map(i => src[i]), idx.map(i => dst[i]));
      if (!homographyValid(h)) continue;
      const inl = [], thresh2 = thresh * thresh;
      for (let i = 0; i < n; i++) {
        if (inl.length + (n - i) <= bestIn.length) break;      // これ以上良くならない候補は打ち切る
        const den = h[6]*src[i][0] + h[7]*src[i][1] + 1;
        const ex = (h[0]*src[i][0] + h[1]*src[i][1] + h[2]) / den - dst[i][0];
        const ey = (h[3]*src[i][0] + h[4]*src[i][1] + h[5]) / den - dst[i][1];
        if (ex*ex + ey*ey < thresh2) inl.push(i);
      }
      if (inl.length > bestIn.length) { best = h; bestIn = inl; if (bestIn.length >= n * 0.74) break; }
    }
  };
  runRansac(130);
  if (bestIn.length < Math.max(22, n * 0.38)) runRansac(370);      // 一致が少ないコマだけ試行を増やす（通常コマを重くしない）
  if (!best || bestIn.length < 14 || bestIn.length < n * 0.2) return null;
  let h = best, inl = bestIn;
  for (let it = 0; it < 4; it++) {
    const inSet = new Set(inl);
    const nh = fitHomographyDLT(src, dst, src.map((_, i) => inSet.has(i) ? 1 : 0));
    if (!homographyValid(nh)) break;
    h = nh;
    const ni = [];
    for (let i = 0; i < n; i++) {
      const q = applyHomography(h, src[i]);
      if (Math.hypot(q[0] - dst[i][0], q[1] - dst[i][1]) < thresh) ni.push(i);
    }
    if (ni.length < 14) break;
    const same = ni.length === inl.length && ni.every((v, j) => v === inl[j]);
    inl = ni;
    if (same) break;
  }
  return homographyValid(h) ? { h, inliers:inl.length } : null;
}
function similarityToShift(f, sx, sy){      // 相似変換 [tx,ty,a,b]（縮小画像座標）を8要素の形へ
  return [f[0] * sx, f[1] * sy, f[2], -f[3], f[3], f[2], 0, 0];
}
function homographyToShift(h){      // 正規化座標の射影変換を8要素の形へ（tx,ty は動画座標px）
  return [h[2] * S.vw, h[5] * S.vw, h[0] - 1, h[1], h[3], h[4] - 1, h[6], h[7]];
}
function shiftPoint(p, v){      // 基準コマの点を現在のコマの座標へ（射影変換）
  const cx = S.vw/2, cy = S.vh/2, dx = p[0] - cx, dy = p[1] - cy;
  const den = 1 + (v[6] || 0) * dx / S.vw + (v[7] || 0) * dy / S.vw;
  return [cx + (v[0] + (1 + (v[2] || 0)) * dx + (v[3] || 0) * dy) / den,
          cy + (v[1] + (v[4] || 0) * dx + (1 + (v[5] != null ? v[5] : (v[2] || 0))) * dy) / den];
}
function shiftHasTransform(v){ return !!(v && (v[2] || v[3] || v[4] || v[5] || v[6] || v[7])); }
function clampShift(v, mx, my){ const o = [Math.max(-mx, Math.min(mx, v[0])), Math.max(-my, Math.min(my, v[1]))]; for (let i = 2; i < v.length; i++) o.push(v[i]); return o; }
function shiftReach(v){      // 画面の端で必要になる余白（四隅と辺の中点で実際にずれる量から決める）
  let rx = Math.abs(v[0]), ry = Math.abs(v[1]);
  for (const x of [0, S.vw/2, S.vw]) for (const y of [0, S.vh/2, S.vh]) {
    const q = shiftPoint([x, y], v);
    rx = Math.max(rx, Math.abs(q[0] - x)); ry = Math.max(ry, Math.abs(q[1] - y));
  }
  return [rx, ry];
}
function unshiftPoint(p, v){      // 現在のコマの点を基準コマの座標へ（射影変換の逆変換）
  const cx = S.vw/2, cy = S.vh/2, ex = p[0] - cx, ey = p[1] - cy;
  const a = 1 + (v[2] || 0), e = v[3] || 0, f = v[4] || 0, d = 1 + (v[5] != null ? v[5] : (v[2] || 0));
  const pp = v[6] || 0, qq = v[7] || 0;
  // (a - p*ex/vw)dx + (e - q*ex/vw)dy = ex - tx
  // (f - p*ey/vw)dx + (d - q*ey/vw)dy = ey - ty
  const A = a - pp * ex / S.vw, B = e - qq * ex / S.vw, C = f - pp * ey / S.vw, D = d - qq * ey / S.vw;
  const det = A*D - B*C;
  if (Math.abs(det) < 1e-9) return [p[0] - v[0], p[1] - v[1]];
  const rx = ex - v[0], ry = ey - v[1];
  return [cx + (D*rx - B*ry) / det, cy + (A*ry - C*rx) / det];
}
function setupToRef(setup, anchor, shSetup, shStart, T){      // セットアップ姿勢を基準コマの座標へ直す（純粋な変換だけを切り出し、模擬検証できるようにする）
  // setup はセットアップ時刻の生座標、shSetup はその時刻のカメラずれ、anchor は
  // { from, to }（セットアップ姿勢の体中心と、表示開始フレームの体中心の生座標）で、
  // shStart は表示開始時刻のカメラずれ。体の移動分は基準座標系で計算する：
  // 移動分 = unshift(to, shStart) − unshift(from, shSetup)
  // 従来の正面経路は平行移動だけ（setup += anchorRaw − shStartの平行移動成分）で
  // 回転・拡大成分を無視し、anchorRaw がある場合は unshiftPoint 変換自体も行わなかった。
  // 冒頭でカメラが大きく傾く動画では頭付近で10px級の誤差になり、補助線が背景に対して
  // ズレて見える（2026-12-25 12:06報告）。移動分が小さすぎる・大きすぎる場合は
  // アンカー補正だけを行わず、カメラずれの変換（unshift）は常に行う
  const pts = setup.map(p => { const q = unshiftPoint(p, shSetup); return [q[0], q[1], p[2]]; });
  let anchorD = null;
  if (anchor && anchor.from && anchor.to && shStart) {
    const a = unshiftPoint(anchor.to, shStart), b = unshiftPoint(anchor.from, shSetup);
    const d = [a[0] - b[0], a[1] - b[1]];
    if (Math.hypot(d[0], d[1]) > 0.02 * T && Math.hypot(d[0], d[1]) < 0.6 * T) {
      for (const p of pts) { p[0] += d[0]; p[1] += d[1]; }
      anchorD = d;
    }
  }
  return { pts, anchorD };
}
function shiftImgSim(g, w, h, v){      // 現在のコマの縮小画像を基準コマの座標へ戻す（射影変換）
  const o = new Float32Array(w*h), cx = (w-1)/2, cy = (h-1)/2;
  const tx = v[0] * w / S.vw, ty = v[1] * h / S.vh;
  const a = 1 + (v[2] || 0), e = v[3] || 0, f = v[4] || 0, d = 1 + (v[5] != null ? v[5] : (v[2] || 0));
  const pp = v[6] || 0, qq = v[7] || 0;
  for (let y=0; y<h; y++) for (let x=0; x<w; x++) {
    const px = x - cx, py = y - cy;
    const den = 1 + pp * px / w + qq * py / w;      // 正規化は幅基準（縦も同じ倍率）
    const sx = Math.round(cx + (tx + a*px + e*py) / den), sy = Math.round(cy + (ty + f*px + d*py) / den);
    o[y*w + x] = g[Math.min(h-1, Math.max(0, sy))*w + Math.min(w-1, Math.max(0, sx))];
  }
  return o;
}
function blockSpread(blocks, w, h){      // 背景ブロックの画面への分散（4×6区画の占有と広がり）
  const cells = new Set(), cols = new Set(), rows = new Set(), quadrants = [0, 0, 0, 0];
  let xmin = Infinity, xmax = -Infinity, ymin = Infinity, ymax = -Infinity;
  for (const b of blocks) {
    const c = Math.min(3, Math.floor(b.x * 4 / w)), r = Math.min(5, Math.floor(b.y * 6 / h));
    cells.add(c + ':' + r); cols.add(c); rows.add(r);
    quadrants[(b.y >= h/2 ? 2 : 0) + (b.x >= w/2 ? 1 : 0)]++;
    xmin = Math.min(xmin, b.x); xmax = Math.max(xmax, b.x); ymin = Math.min(ymin, b.y); ymax = Math.max(ymax, b.y);
  }
  return { cells:cells.size, cols:cols.size, rows:rows.size, quadrants, quadrantMin:Math.min(...quadrants),
           xSpan:blocks.length ? xmax - xmin : 0, ySpan:blocks.length ? ymax - ymin : 0 };
}
function blocksDispersed(blocks, w, h){      // 回転・拡大縮小を人物・補助線の位置でも測れる分散かどうか
  // 個数だけでは足りない：対象動画（参考動画J-f-trs.mp4）では
  // 除外を最大に広げると右端の細い帯（x約296〜328/360）に58個集まり、個数の基準
  // （24個以上）を満たして採用されていた。帯だけの推定は人物のある左側へ外挿することに
  // なり、回転・拡大成分の誤差が補助線位置で拡大して「スイングが少し進むと補助線が
  // 背景に対してズレる」（2026-12-25 12:06報告）原因になる。区画の占有と縦横の
  // 広がりの両方を見て、偏った帯だけの集合は採用しない
  if (blocks.length < 24) return false;
  const s = blockSpread(blocks, w, h);
  // 射影変換は画面の四隅側にも対応が無いと外挿になる。対象動画では広げ分0.4で
  // 左上が0個のまま採用され、頭の背景（窓枠）のずれが残った。四象限すべてに
  // 十分なブロックがある集合だけを「分散した」とみなし、無ければ広げ分を縮める
  return s.cells >= 16 && s.cols >= 4 && s.rows >= 5 && s.quadrantMin >= 16 &&
         s.xSpan >= 0.75 * w && s.ySpan >= 0.75 * h;
}
function buildRefGuarded(g, w, h, body, ex, ey){
  // 人物の除外範囲を広げすぎると、縦長で人物が大きい動画では画面全体が除外されて
  // 背景ブロックが0個になり、自動ONにも手動ONにもならない（2026-12-25
  // 参考動画J-f-trs.mp4）。十分なブロックが取れる場合は
  // 従来どおり最大の除外範囲を使い、足りない場合だけ除外の広げ分を段階的に縮める。
  // body は縮小画像座標、ex/ey は従来の広げ分（縮小画像座標）。
  // 採用基準は個数だけでなく画面への分散も見る（blocksDispersed）。人物範囲そのものは
  // 除外したまま、広げ分は分散が得られるまで縮める。人物・クラブに掛かるブロックは
  // matchBlocks の一致判定と fitSimilarity の外れ値除去で捨てられる
  if (!body) return { ref:buildRef(g, w, h, null), mask:null, guardScale:0, maskScale:1 };
  let best = null, bestScore = -Infinity;
  const score = cand => {      // 分散が得られない場合の代替候補の良さ（個数の不足を最優先に避け、次に分散）
    const s = blockSpread(cand.ref.blocks, w, h);
    return Math.min(cand.ref.blocks.length, 24) * 100 + Math.min(s.quadrantMin, 24) * 8 + s.cells * 10 + (s.xSpan / w + s.ySpan / h) * 5;
  };
  const consider = cand => {
    cand.spread = blockSpread(cand.ref.blocks, w, h);
    const sc = score(cand);
    if (sc > bestScore) { best = cand; bestScore = sc; }
    return blocksDispersed(cand.ref.blocks, w, h) ? cand : null;
  };
  for (const f of [1, 0.75, 0.55, 0.4, 0.28, 0.16, 0.08, 0]) {
    const mask = { x0:Math.max(0, Math.floor(body.x0 - ex * f)), x1:Math.min(w - 1, Math.ceil(body.x1 + ex * f)),
                   y0:Math.max(0, Math.floor(body.y0 - ey * f)), y1:Math.min(h - 1, Math.ceil(body.y1 + ey * f)) };
    const hit = consider({ ref:buildRef(g, w, h, mask), mask, guardScale:f, maskScale:1 });
    if (hit) return hit;
  }
  // 人物範囲そのものを除外したままでは分散が得られなくても、個数が足りていれば
  // 最も分散した候補を使う（除外矩形を人物の中へ縮めて人物のブロックを混ぜるより、
  // 偏っていても背景だけの推定を優先する）
  if (best.ref.blocks.length >= 24) return best;
  // 姿勢範囲そのものが画面の大半を覆う場合（人物が大きく、姿勢の誤検出で範囲が
  // 広がった場合を含む）は、除外矩形自体を中心へ縮めて背景ブロックを確保する。
  // 2026-12-25 再報告：前回の「広げ分を縮める」だけでは実機で自動ONにならなかった。
  // 人物に掛かるブロックは合わないものとして matchBlocks 側で捨てられ、中央値で決める
  const cx = (body.x0 + body.x1) / 2, cy = (body.y0 + body.y1) / 2;
  for (const ms of [0.85, 0.7, 0.55, 0.4]) {
    const mask = { x0:Math.max(0, Math.floor(cx - (cx - body.x0) * ms)), x1:Math.min(w - 1, Math.ceil(cx + (body.x1 - cx) * ms)),
                   y0:Math.max(0, Math.floor(cy - (cy - body.y0) * ms)), y1:Math.min(h - 1, Math.ceil(cy + (body.y1 - cy) * ms)) };
    const hit = consider({ ref:buildRef(g, w, h, mask), mask, guardScale:0, maskScale:ms });
    if (hit) return hit;
  }
  if (best.ref.blocks.length < 12) {      // 背景のテクスチャが弱い場合の最後の手段：判定基準を緩めて取り直す
    const cand = { ref:buildRef(g, w, h, best.mask, true), mask:best.mask, guardScale:best.guardScale, maskScale:best.maskScale };
    cand.spread = blockSpread(cand.ref.blocks, w, h);
    if (score(cand) > bestScore) best = cand;
  }
  return best;
}
function stabAutoDecision(blocks, sd, p2p, vw){      // 自動ON判定（純粋な判定だけを切り出し、模擬検証できるようにする）
  const sdMax = Math.max(sd[0], sd[1]), p2pMax = Math.max(p2p[0], p2p[1]);
  if (blocks >= 12) return sdMax > 0.004 * vw || p2pMax > 0.012 * vw;
  // ブロックが少なくても、ずれが桁違いに大きい場合は背景の揺れと判断する
  // （人物の動きだけでは中央値のずれがここまで大きくならない）
  return blocks >= 8 && (sdMax > 0.01 * vw || p2pMax > 0.03 * vw);
}
function stabRestoreEnabled(saved, auto){      // 復元時にスタビライズをONにするか（純粋な判定だけを切り出し、模擬検証できるようにする）
  // 揺れが大きいと判定した動画は、立ち上げ時（復元時）に必ずONにする。
  // 前版では手動OFFの記録（stabManual=false）を尊重していたが、比較のために一度
  // OFFにした記録が残ると、次回以降の立ち上げでもOFFのままになり
  // 「立ち上げた時にONになっていない」と再報告された（2026-12-25 3回目）。
  // 手動OFFはその画面で使っている間だけ有効とし、立ち上げ直し・読み込み直しでは
  // 自動判定を優先する。自動判定がOFFでも、手動ON・保存時ONならONのままにする
  return !!(auto || (saved && saved.stabEnabled) || (saved && saved.stabManual === true));
}
function stabShouldRetry(shaky, usedFast, mjpeg){      // 自動判定がOFFだったときに、取得経路を変えて再測定するか（純粋な判定だけを切り出し、模擬検証できるようにする）
  // 高速復号で取った画が実機でずれている・古い画を繰り返している場合、揺れ量が
  // 小さく潰れて「小さいためOFF」になる。対象動画はローカル実測ではどの区間でも
  // 標準偏差が閾値の数倍あり、判定式ではONになるため、実機でOFFになるのは
  // 取得経路か保存値の上書きが原因とみて、シーク方式でも測り直す。
  // 最初からシーク方式だった場合と、JPEGフレーム列が正確なMJPEG方式では繰り返さない
  return !shaky && !!usedFast && !mjpeg;
}
function stabProvenSmall(m, vw){      // 「揺れが小さい」と言い切れる測定かどうか（純粋な判定だけを切り出し、模擬検証できるようにする）
  // 背景ブロック・有効コマ・画の違いが十分にそろい、標準偏差と振幅の両方が
  // 閾値以下だった場合だけ「小さい」と証明できたことにする。同じ画の繰り返し
  // 取得やブロック不足では、揺れ量が小さく潰れて見えるだけなので証明にならない
  if (!m || m.blocks < 12 || m.valid < 10 || !m.distinct) return false;
  return Math.max(m.sd[0], m.sd[1]) <= 0.004 * vw && Math.max(m.p2p[0], m.p2p[1]) <= 0.012 * vw;
}
function stabLaunchOn(measurements, vw){      // 立ち上げ・読み込み時にスタビライズをONにするか（純粋な判定だけを切り出し、模擬検証できるようにする）
  // 従来は「揺れが大きいと判定できた場合だけON」で、実機の測定が何らかの理由で
  // 小さく潰れる・失敗するとOFFのままになり、3回の修正でも直らなかった
  // （2026-12-25 11:30「どうして直らないのですか」）。そこで判定を反転し、
  // 「揺れが小さいと証明できた場合だけOFF、それ以外はON」とする。
  // 三脚固定など本当に揺れていない動画は、十分な測定で小さいと証明できてOFFになる。
  // 測定が不十分・失敗した動画はONになり、不要なら設定でOFFにできる
  // （手動OFFはその画面で使っている間だけ有効）
  const ms = measurements || [];
  if (ms.some(m => m && m.shaky)) return true;
  return !ms.some(m => stabProvenSmall(m, vw));
}
function framesDistinct(frames){      // 取得した縮小画像が実際に違うコマかどうか（同じ画の繰り返し取得を検出する）
  if (!frames || frames.length < 2) return false;
  const a = frames[0], b = frames[frames.length - 1], c = frames[frames.length >> 1];
  if (!a || !b || !c || a.length !== b.length || a.length !== c.length) return false;
  let d1 = 0, d2 = 0, n = 0;
  for (let i = 0; i < a.length; i += 997) { d1 += Math.abs(a[i] - b[i]); d2 += Math.abs(a[i] - c[i]); n++; }
  return n > 0 && Math.max(d1, d2) / n > 1.0;
}
function buildMask(box, w, h){                  // 人物（とクラブ）の範囲は、背景の位置合わせに使わない（矩形で返す）
  if (!box) return null;
  const sx = w / S.vw, sy = h / S.vh;
  return { x0:Math.max(0, Math.floor(box.x0*sx)), x1:Math.min(w-1, Math.ceil(box.x1*sx)), y0:Math.max(0, Math.floor(box.y0*sy)), y1:Math.min(h-1, Math.ceil(box.y1*sy)) };
}
function robustShift1D(a){      // 上下25%を除いた平均（トリム平均）。中央値・窓内平均よりコマごとの推定のばらつきが小さく、振動状の残り揺れが減る（対象動画102コマ実測：5コマ移動平均からの残差 p90 が 3.1px→1.4px）
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  if (s.length < 8) return median(s);
  const k = Math.floor(s.length / 4), t = s.slice(k, s.length - k);
  return t.reduce((x, y) => x + y, 0) / t.length;
}
function estShiftInfo(g, fast){                           // 現在のフレームの、基準フレームに対するずれ（動画座標のpx）と合ったブロック数。そのフレームの画像だけから決める（直前のフレームの値など履歴には頼らない）。fast は再生中だけの間引き推定
  const st = S.stab;
  if (!st || !st.ref || !st.ok) return { v:[0, 0, 0, 0, 0, 0, 0, 0], matched:0 };
  const r = matchBlocks(st.ref, g, fast ? st.ref.blocksPlay : null);
  if (r.dxs.length < 3) return { v:[0, 0, 0, 0, 0, 0, 0, 0], matched:r.dxs.length };         // 合うブロックがほとんど無いフレームは「ずらさない」。以前は直前の値を流用していたが、最初に表示したフレームで推定に失敗すると次のフレームで急に正しいずれに切り替わり、修正した補助線がガタンとずれて見えた
  const homo = fitHomographyShift(r.dxs, r.dys, r.pts, r.scores, st.w);
  if (homo) return { v:homographyToShift(homo.h), matched:homo.inliers, candidates:r.dxs.length, homography:true };
  const f = fitSimilarity(r.dxs, r.dys, r.pts);      // 射影変換を安定に推定できないコマは相似変換へ落とす
  return { v:similarityToShift(f, S.vw / st.w, S.vh / st.h), matched:r.dxs.length, candidates:r.dxs.length, homography:false };
}
function estShift(g, fast){ return estShiftInfo(g, fast).v; }
let shiftCache = { key: null, baseKey: null, v: [0, 0], raw: [0, 0], mean: null, fast: false };      // v と raw は同じ値（画像と補助線は常に同じずらし量で描く）
function clearShift(){ shiftCache = { key: null, baseKey: null, v: [0, 0], raw: [0, 0], mean: null, fast: false }; }
function removeSpikes(vals){      // 前後のコマは一致するのに1コマだけ飛んでいる推定ミスを、前後の中間に置き換える（実際の揺れは残す）
  const tol = [S.vw * 0.004, S.vw * 0.004, 0.004, 0.004, 0.004, 0.004, 0.008, 0.008];
  const out = vals.slice();
  for (let k = 1; k + 1 < vals.length; k++) {
    const p = vals[k-1], c = vals[k], n = vals[k+1];
    if (!p || !c || !n) continue;
    out[k] = c.map((x, j) => (Math.abs(n[j] - p[j]) < (tol[j] || 0.004) && Math.abs(x - (p[j] + n[j]) / 2) > 2 * (tol[j] || 0.004)) ? (p[j] + n[j]) / 2 : x);
  }
  return out;
}
function smoothShiftSeries(vals){      // 事前計算した系列だけ、前後対称の [1,2,1]/4 で均す
  // 射影変換はコマごとの推定の跳びが画面の端で拡大しやすい。対称平滑化は
  // 遅れを作らず、対象動画の実測でも左上背景の残差（中央値／上位10%）が
  // 0.63/1.92px → 0.64/1.78px と悪化せず、コマ間の跳びが減った。
  // 画像と補助線は同じ値で描くため、平滑化で線だけが背景からずれることはない
  if (vals.length < 3) return vals;
  return vals.map((c, k) => {
    if (!c) return c;
    const p = vals[Math.max(0, k - 1)] || c, n = vals[Math.min(vals.length - 1, k + 1)] || c;
    return c.map((x, j) => (p[j] + 2 * x + n[j]) / 4);
  });
}
function currentShift(el, force){
  if (!S.stab || !S.stab.enabled || !S.stab.ref) return [0, 0, 0, 0];
  el = el || wv;
  // キャッシュのキーはコマ番号にする。現在時刻そのものをキーにすると、再生中の
  // requestAnimationFrame（iPadでは最大120回/秒）のたびに時刻が変わって毎回
  // ブロックマッチング（最大96ブロックの探索）をやり直し、メインスレッドを
  // 占有して再生が詰まる・止まる（2026-12-16 iPad再生報告）。同じコマでは
  // ずらし量は同じなので、コマ番号で十分
  const frameIdx = Math.floor(el.currentTime * Math.max(1, S.fps || 30) + 1e-4);
  const baseKey = (typeof videoSeq !== 'undefined' ? videoSeq : 0) + ':' + frameIdx;
  // 再生中はブロック数を間引いて推定する（毎コマの読み戻しと探索が再生の詰まりになるため）。
  // 間引き推定は一時停止後の精密推定と混ぜないよう、キャッシュキーを分ける。
  // 黒判定は間引かず、同じ読み戻しの平均輝度を使う
  const fast = !force && typeof playing !== 'undefined' && playing && typeof video !== 'undefined' && el === video;
  const key = baseKey + (fast ? ':play' : '');
  const pre = stabShiftAt(frameIdx);      // 事前計算済みならそれを使う（最初の再生・コマ送り・書き出しで同じ値になる）
  if (pre) {
    const v = pre;      // 画像と補助線は常に同じずらし量で描く（実測値をそのまま使う）
    shiftCache = { key, baseKey, v, raw:pre, mean:shiftCache.mean, fast };
    return v;
  }
  if (!force && (shiftCache.key === key || (shiftCache.baseKey === baseKey && !shiftCache.fast))) return shiftCache.v;
  const small = grabSmall(el);
  let v = estShift(small.g, fast);
  v = clampShift(v, S.stab.mx, S.stab.my);     // 余白（切り出しの余裕）を超える平行移動は余白で止める
  const raw = v;
  // 動画要素で実際に提示されている時刻が対象コマと合わない場合、その画で測った値を
  // 対象コマの値としてキャッシュしない（提示遅れの値がそのコマに固定されてしまうため。
  // 復号画のキャンバス等、提示記録の無い要素は currentTime が画の時刻なのでそのまま保存する）
  let cacheOk = true;
  if (el && el.tagName === 'VIDEO' && typeof presentedOf === 'function') {
    const pt = presentedOf(el);
    if (pt != null && Math.abs(pt - el.currentTime) > 1.6 / Math.max(1, S.fps || 30)) cacheOk = false;
  }
  if (cacheOk) shiftCache = { key, baseKey, v, raw, mean: small.mean, fast };
  return v;
}
async function seekFrames(times){               // シーク方式で縮小画像を取る（提示確認込み）
  const out = [];
  for (const t of times) {
    throwIfIntakeCancelled();
    await seek(t);
    let ok = await framePresented(wv, t, 150);      // 提示前の古いフレームでずれを推定しない（iPadで読み込みごとに補正量が変わる原因になる）
    if (!ok) { await seek(t); await framePresented(wv, t, 600); }      // 見切られたら一度だけ長めに取り直す
    out.push(grabSmall().g);
  }
  return out;
}
async function getFrames(){                      // スタビライズの判定と動き範囲の検出で共用する縮小画像（開始〜終了を等間隔に20枚）
  throwIfIntakeCancelled();
  if (S.frames) return S.frames;
  const M = 20, out = [], times = [];
  for (let k=0; k<M; k++) times.push(S.start + (S.end - S.start) * k / (M - 1));
  // 高速復号が使えれば対象時刻のコマそのもので測る。シーク提示は iPad で遅れる・凍ることがあり、
  // 古い画で測るとずれ量・自動判定・余白・動き範囲が系統的にずれる（2026-12-16 全体検証）
  if (frameFastAvailable()) {
    try {
      const got = await decodeAt(times, src => { out.push(grabSmall(src).g); });
      throwIfIntakeCancelled();      // 中断時はシーク方式へ落とさない
      if (got >= M && framesDistinct(out)) { S.framesViaFast = true; return (S.frames = out); }
      if (got >= M && !srcIsMjpeg() && S.end - S.start > 0.5) out.length = 0;      // 全コマ同じ画＝取得失敗の疑い。揺れ判定が「小さいためOFF」に潰れる前にシーク方式で取り直す（本当に静止した動画ではシークでも同じ結果になるだけ）
      else if (got >= M) { S.framesViaFast = true; return (S.frames = out); }
      if (srcIsMjpeg()) {      // JPEG方式の不足分は直前の画で埋める（動画要素へ落とさない）
        const zero = new Float32Array(Math.max(1, SW * Math.max(8, Math.round(S.vh * SW / S.vw))));
        while (out.length < M) out.push(out.length ? out[out.length - 1] : zero);
        S.framesViaFast = true; return (S.frames = out);
      }
      out.length = 0;
    } catch (e) { if (e && e.gsaIntakeCancel) throw e; if (srcIsMjpeg()) throw e; out.length = 0; }
  }
  if (srcIsMjpeg()) throw new Error('JPEGフレームを取得できませんでした');
  S.framesViaFast = false;
  return (S.frames = await seekFrames(times));
}
function stabShiftAt(idx){      // 事前計算したコマごとのずらし量（無ければ null）。間引き計算した場合は前後を直線補間する
  const st = S.stab;
  if (!st || !st.frameShifts || idx == null || !isFinite(idx)) return null;
  const fs = st.frameShifts;
  if (idx < fs.i0 || idx > fs.i1) return null;
  const pos = (idx - fs.i0) / fs.stride, k = Math.floor(pos), f = pos - k;
  const a = fs.v[Math.min(k, fs.v.length - 1)], b = fs.v[Math.min(k + 1, fs.v.length - 1)];
  if (!a && !b) return null;
  if (!a) return b;
  if (!b || f === 0) return a;
  return a.map((x, j) => x + (b[j] - x) * f);
}
async function precomputeFrameShifts(){      // ワンスイング区間の全コマ（多い場合は間引き）のずらし量を解析中に先に測っておく
  // 最初の再生ではフレームキャッシュがまだそろっておらず、ずらし量が「直近値の流用」と
  // 「キャッシュ完成コマの実測」の間を行き来して画面が振動して見えた（2026-12-25 報告：
  // 最初の再生でかなり振動し、2回目以降はだいぶ止まる）。先に全コマ分を測っておけば、
  // 最初の再生から2回目以降と同じずらし量で描ける
  const st = S.stab;
  if (!st || !st.enabled || !st.ok || st.frameShifts || st.frameShiftsBusy) return;
  // 高速復号が使えない・失敗した環境で事前計算を諦めると、最初の再生では
  // キャッシュ未完成のコマに古いずらし量（構え付近の値）が使われ続け、再生の
  // 最初のところで画像がだんだん縮小／移動して止まって見えなかった
  // （2026-12-25 11:53報告）。その場合は解析中にシーク方式でも測る
  // （点数を絞って補間する。表示中の手動ONでは動画要素を動かさないため行わない）
  const fps = Math.max(1, S.fps || 30);
  const i0 = Math.max(0, Math.floor(S.start * fps)), i1 = Math.max(i0, Math.ceil(S.end * fps));
  const n = i1 - i0 + 1;
  let stride = Math.max(1, Math.ceil(n / (frameFastAvailable() ? 1500 : 360)));
  let idxs = [], vals = [];
  const plan = cap => {
    stride = Math.max(1, Math.ceil(n / cap)); idxs = [];
    for (let i = i0; i <= i1; i += stride) idxs.push(i);
    if (idxs[idxs.length - 1] !== i1) idxs.push(i1);
    vals = new Array(idxs.length).fill(null);
  };
  plan(frameFastAvailable() ? 1500 : 360);
  st.frameShiftsBusy = true;
  const seq = (typeof videoSeq !== 'undefined' ? videoSeq : 0);
  const progress = done => { if (done % 30 === 0 && typeof setPhase === 'function' && S.busy) { try { setPhase('背景の揺れを調べています…（' + done + '/' + idxs.length + 'コマ）', 0.95, ''); } catch (e) {} } };
  try {
    let got = 0;
    if (frameFastAvailable()) {
      const times = idxs.map(i => (i + 0.98) / fps);      // コマ枠の終わり側で取る（再生時のコマ番号 floor(時刻×fps) と同じ画を測り、1コマずれを防ぐ）
      const outW = Math.min(S.vw, 720), outH = Math.max(8, Math.round(S.vh * outW / S.vw));
      let done = 0;
      got = await decodeAt(times, (src, k) => {
        const r = estShiftInfo(grabSmall(src).g);
        if (r.matched >= 3 && k != null && k < vals.length) vals[k] = r.v;      // 復号側の番号で置く（欠けたコマで系列全体がずれないように）
        done++; progress(done);
      }, null, { outW, outH });
      throwIfIntakeCancelled();
    }
    if ((got < idxs.length * 0.9 || !vals.some(v => v)) && !srcIsMjpeg() && S.busy) {
      // 高速復号でそろわなかった場合はシーク方式で測り直す（提示確認込み）
      plan(360);
      let done = 0;
      for (let k = 0; k < idxs.length; k++) {
        throwIfIntakeCancelled();
        const t = (idxs[k] + 0.5) / fps;
        await seek(t);
        let ok = await framePresented(wv, t, 150);
        if (!ok) { await seek(t); await framePresented(wv, t, 600); }
        const r = estShiftInfo(grabSmall().g);
        if (r.matched >= 3) vals[k] = r.v;
        done++; progress(done);
      }
      got = idxs.length;
    }
    if (S.stab !== st || (typeof videoSeq !== 'undefined' && seq !== videoSeq)) return;      // 測っている間に動画が替わったら捨てる
    if (got >= Math.min(idxs.length, 8) && vals.some(v => v)) {
      // 推定できなかったコマは前後の値で埋める（0へ跳んで振動の原因にならないように）
      let last = null;
      for (let k = 0; k < vals.length; k++) { if (vals[k]) last = vals[k]; else if (last) vals[k] = last; }
      last = null;
      for (let k = vals.length - 1; k >= 0; k--) { if (vals[k]) last = vals[k]; else if (last) vals[k] = last; }
      const clean = stride <= 2 ? smoothShiftSeries(removeSpikes(vals)) : removeSpikes(vals);      // 間引きが粗い系列は均さず、実測の間を直線補間する
      // 余白は全コマの実測値から決め直す（足りないと、そのコマだけ止まらずに動いて見える）
      let nx = st.mxAll, ny = st.myAll;
      for (const v of clean) if (v) { const r = shiftReach(v); nx = Math.max(nx, Math.ceil(r[0]) + 2); ny = Math.max(ny, Math.ceil(r[1]) + 2); }
      st.mxAll = Math.min(Math.floor(0.25 * S.vw), nx); st.myAll = Math.min(Math.floor(0.25 * S.vh), ny);
      if (st.enabled) { st.mx = st.mxAll; st.my = st.myAll; if (S.winCrop) clampWS(S.winCrop); }
      st.frameShifts = { i0, i1, stride, v:clean.map(v => v && clampShift(v, st.mxAll, st.myAll)) };
    }
  } catch (e) {
    if (e && e.gsaIntakeCancel) throw e;
    /* 先行計算に失敗したら従来どおり再生中に測る */
  } finally { st.frameShiftsBusy = false; }
}
async function prepareStabilization(){
  throwIfIntakeCancelled();
  const st = S.stab = { enabled:false, auto:false, manual:null, judged:false, ref:null, mask:null, w:SW, h:Math.max(8, Math.round(S.vh * SW / S.vw)), mx:0, my:0, mxAll:0, myAll:0, sd:[0,0], p2p:[0,0] };
  syncStabCheckbox();      // 判定が終わるまでは設定のチェックはOFF・判定理由は空（前の動画のON表示・理由を残さない。2026-12-25 ユーザー依頼）
  const body = bboxOf(poseSamples(S.start, S.end), BODY_IDX);
  const bodySmall = buildMask(body, st.w, st.h);
  clearShift();
  let refViaFast = false;
  const measure = (refG, frames) => {      // 基準フレーム＋20枚から揺れ量と自動判定を測る
    const guarded = buildRefGuarded(refG, st.w, st.h, bodySmall, 1.0 * S.T * st.w / S.vw, 1.3 * S.T * st.h / S.vh);
    const prevRef = st.ref, prevOk = st.ok;
    st.ref = guarded.ref; st.ok = guarded.ref.blocks.length >= 3;      // estShiftInfo は S.stab.ref / ok を見る
    const dxs = [], dys = [], reach = [[0, 0]];
    for (const g of frames) { const r = estShiftInfo(g); if (r.matched >= 3) { dxs.push(r.v[0]); dys.push(r.v[1]); reach.push(shiftReach(r.v)); } }      // 推定できなかったコマの0で揺れ量を薄めない
    if (!dxs.length) { dxs.push(0); dys.push(0); }
    const sd = a => { const m = a.reduce((s,v) => s+v, 0)/a.length; return Math.sqrt(a.reduce((s,v) => s + (v-m)*(v-m), 0)/a.length); };
    const rng = a => Math.max(...a) - Math.min(...a);
    const sdv = [sd(dxs), sd(dys)], p2p = [rng(dxs), rng(dys)];
    const out = { guarded, sd:sdv, p2p, valid:dxs.length, blocks:guarded.ref.blocks.length, distinct:framesDistinct(frames),
      // 余白は20枚のサンプルで測った最大ずれより少し広く取る。サンプルの合間の極値や
      // 区間外のコマでずれが余白を超えると、そこで補正が頭打ちになって揺れが残るため
      mxAll:Math.min(Math.floor(0.25 * S.vw), Math.ceil(Math.max(...reach.map(r => r[0]))) + Math.max(4, Math.round(0.2 * p2p[0]))),
      myAll:Math.min(Math.floor(0.25 * S.vh), Math.ceil(Math.max(...reach.map(r => r[1]))) + Math.max(4, Math.round(0.2 * p2p[1]))),
      shaky:stabAutoDecision(guarded.ref.blocks.length, sdv, p2p, S.vw) };
    st.ref = prevRef; st.ok = prevOk;
    return out;
  };
  let refG = null;
  { // 基準フレームは全判定の元になるため、高速復号が使えれば対象時刻のコマそのものを使う
    if (frameFastAvailable()) {
      try { const got = await decodeAt([S.t0], src => { refG = grabSmall(src).g; }); throwIfIntakeCancelled(); if (got < 1) refG = null; else refViaFast = true; } catch (e) { if (e && e.gsaIntakeCancel) throw e; refG = null; }
    }
    if (refG && !srcIsMjpeg()) {      // 基準フレームが真っ黒＝取得失敗。ブロック0個で自動OFFに潰れる前にシーク方式で取り直す
      let sum = 0, n = 0; for (let i = 0; i < refG.length; i += 997) { sum += refG[i]; n++; }
      if (n && sum / n < 1) { refG = null; refViaFast = false; }
    }
    if (!refG && srcIsMjpeg()) refG = new Float32Array(Math.max(1, st.w * st.h));      // JPEG方式で基準が取れなければ無補正相当にする（動画要素へ落とさない）
    if (!refG) {
      await seek(S.t0);
      let ok = await framePresented(wv, S.t0);      // 提示確認してから取る
      if (!ok) { await seek(S.t0); await framePresented(wv, S.t0, 1000); }
      refG = grabSmall().g;
    }
  }
  let m = measure(refG, await getFrames());
  st.retried = false;
  // 立ち上げ時のON/OFFは「揺れが小さいと証明できた場合だけOFF、それ以外はON」
  // （stabLaunchOn）。証明の材料をそろえるため、揺れが大きいと分からなかった場合は
  // 取得経路を変えて測り直し、それでも小さいと証明できなければ動画全体でも測る。
  // どの測定でも揺れが大きいと分かればON、どれかで小さいと証明できればOFF、
  // どちらでもなければ（測定が不十分・失敗）ONにする
  const measurements = [m];
  const swingTimes = []; for (let k = 0; k < 20; k++) swingTimes.push(S.start + (S.end - S.start) * k / 19);
  const measureSeek = async times => {
    await seek(S.t0);
    let ok = await framePresented(wv, S.t0);
    if (!ok) { await seek(S.t0); await framePresented(wv, S.t0, 1000); }
    const refG2 = grabSmall().g;
    const frames2 = await seekFrames(times);
    return { m:measure(refG2, frames2), frames:frames2 };
  };
  const measureFast = async times => {
    let refG2 = null; const frames2 = [];
    const gotRef = await decodeAt([S.t0], src => { refG2 = grabSmall(src).g; });
    if (gotRef < 1 || !refG2) return null;
    const got = await decodeAt(times, src => { frames2.push(grabSmall(src).g); });
    if (got < times.length) return null;
    return { m:measure(refG2, frames2), frames:frames2 };
  };
  if (!m.shaky && !srcIsMjpeg()) {
    try {
      // 最初の測定と違う取得経路で測り直す（高速復号⇔シーク）。片方の経路で
      // 同じ画を繰り返し取得して揺れが小さく潰れていても、もう片方で証明し直す
      const r = (refViaFast || S.framesViaFast) ? await measureSeek(swingTimes)
        : (frameFastAvailable() ? await measureFast(swingTimes) : null);
      if (r) {
        st.retried = true; measurements.push(r.m);
        if (r.m.shaky || r.m.guarded.ref.blocks.length > m.guarded.ref.blocks.length) { m = r.m; S.frames = r.frames; S.framesViaFast = !(refViaFast || S.framesViaFast); }
      }
    } catch (e) { if (e && e.gsaIntakeCancel) throw e; /* 再測定に失敗したら、証明できないものとしてON側に倒す */ }
  }
  if (!measurements.some(x => x.shaky) && !measurements.some(x => stabProvenSmall(x, S.vw)) && S.dur > 0.5) {
    // スイング区間では小さいとも大きいとも証明できなかった場合、動画全体でも測る
    // （区間の取り方で揺れの大きい部分が外れていた場合を拾う）
    try {
      const times = []; for (let k = 0; k < 20; k++) times.push(Math.max(0, S.dur - 0.05) * k / 19);
      const r = srcIsMjpeg() || frameFastAvailable() ? await measureFast(times) : await measureSeek(times);
      if (r) { st.retried = true; measurements.push(r.m); if (r.m.shaky) m = r.m; }
    } catch (e) { if (e && e.gsaIntakeCancel) throw e; /* 全体測定に失敗したら、証明できないものとしてON側に倒す */ }
  }
  const launchOn = stabLaunchOn(measurements, S.vw);
  st.ref = m.guarded.ref; st.mask = m.guarded.mask; st.guardScale = m.guarded.guardScale; st.maskScale = m.guarded.maskScale;      // 人物の範囲の外にある、テクスチャの強いブロックを基準にする
  st.lowBg = st.ref.blocks.length < 12;                                  // 使えるブロックが少ないと推定が当てにならない
  st.ok = st.ref.blocks.length >= 3;                                     // 合うブロックが3個以上あるフレームで補正を試せるようにする
  st.okX = st.okY = st.ok; st.bgRatio = st.ref.blocks.length;
  st.sd = m.sd; st.p2p = m.p2p; st.mxAll = m.mxAll; st.myAll = m.myAll;
  if (launchOn && !measurements.some(x => x.shaky)) {
    // 小さいと証明できずにONにした場合、測れたずれが小さくても補正が頭打ちに
    // ならないよう、余白を最低限確保する
    st.mxAll = Math.max(st.mxAll, Math.min(Math.floor(0.25 * S.vw), Math.round(0.04 * S.vw)));
    st.myAll = Math.max(st.myAll, Math.min(Math.floor(0.25 * S.vh), Math.round(0.04 * S.vh)));
  }
  st.auto = launchOn; st.enabled = launchOn; st.judged = true;      // ここで初めて判定結果（自動ON／小さいと証明できてOFF）を設定へ出す
  st.autoReason = measurements.some(x => x.shaky) ? 'shaky' : (launchOn ? 'unproven' : 'small');
  st.mx = launchOn ? st.mxAll : 0; st.my = launchOn ? st.myAll : 0;
  clearShift();
  syncStabCheckbox();      // 設定のチェック表示を判定結果へ即座に合わせる（refreshInfo の呼び出し順に依存しない）
  await precomputeFrameShifts();      // 最初の再生から振動しないよう、全コマ分のずらし量を先に測る（ONの場合だけ）
}
function stabFailedFallback(){      // 揺れの判定自体に失敗した場合の状態。OFFのままにせずONとして扱い、設定の説明行で補正が効いていないことを明示する
  S.stab = { enabled:true, auto:true, autoReason:'failed', manual:null, judged:true, ref:null, mask:null, ok:false, lowBg:true,
    w:SW, h:Math.max(8, Math.round(S.vh * SW / Math.max(1, S.vw))), mx:0, my:0, mxAll:0, myAll:0, sd:[0, 0], p2p:[0, 0] };
  syncStabCheckbox();
  return S.stab;
}
function syncStabCheckbox(){      // 設定「背景の揺れを補正する」の表示を現在の状態へ合わせる唯一の入口。動画を取得して自動判定するまでは初期値OFF・判定理由は空（2026-12-25 ユーザー依頼）。判定後は判定結果・手動切替の結果を表示する
  try {
    const judged = !!(S.stab && S.stab.judged);
    const c = document.getElementById('chkStab');
    if (c) {
      c.checked = judged && !!S.stab.enabled;
      c.dataset.gsaPrev = c.checked ? '1' : '0';
    }
    if (!judged) { const info = document.getElementById('stabInfo'); if (info) info.textContent = ''; }
  } catch (e) {}
}
function setStabilize(on, manual){
  const st = S.stab; if (!st) return;
  st.enabled = on; st.mx = on ? st.mxAll : 0; st.my = on ? st.myAll : 0;
  if (typeof manual === 'boolean') st.manual = manual;      // 手動で切り替えた記録（その画面で使っている間のみ有効。立ち上げ直しでは自動判定を優先する）
  clearShift();
  syncStabCheckbox();
  if (on) precomputeFrameShifts().catch(() => {});      // 手動でONにした場合も、最初の再生までに全コマ分を測っておく
}

/* ================= 初期表示範囲の計算 ================= */
function shiftImg(g, w, h, dx, dy){
  if (!dx && !dy) return g;
  const o = new Float32Array(w*h);
  for (let y=0; y<h; y++) { const yy = Math.min(h-1, Math.max(0, y+dy)); for (let x=0; x<w; x++) o[y*w + x] = g[yy*w + Math.min(w-1, Math.max(0, x+dx))]; }
  return o;
}
// 後方：クラブの動きを、セットアップ〜フィニッシュの間の画像の変化（背景からの差）から実測する
async function motionBox(body){
  const M = 20, w = SW, h = Math.max(8, Math.round(S.vh * SW / S.vw)), sx = w / S.vw, sy = h / S.vh;
  const frames = [];
  for (const g0 of await getFrames()) {
    let g = g0;
    if (S.stab && S.stab.enabled) { const sh = estShift(g); g = shiftImgSim(g, w, h, sh); }
    frames.push(g);
  }
  const bg = new Float32Array(w*h), tmp = new Float32Array(M);
  for (let i=0; i<w*h; i++) { for (let k=0; k<M; k++) tmp[k] = frames[k][i]; tmp.sort(); bg[i] = (tmp[(M>>1) - 1] + tmp[M>>1]) / 2; }
  const cnt = new Uint8Array(w*h);
  for (const g of frames) for (let i=0; i<w*h; i++) if (Math.abs(g[i] - bg[i]) > 28) cnt[i]++;
  const T = S.T;
  const R = { x0:Math.max(0, Math.floor((body.x0 - 2.8*T)*sx)), x1:Math.min(w-1, Math.ceil((body.x1 + 2.8*T)*sx)),
              y0:Math.max(0, Math.floor((body.y0 - 1.9*T)*sy)), y1:Math.min(h-1, Math.ceil((body.y1 + 0.8*T)*sy)) };
  const col = new Uint16Array(w), row = new Uint16Array(h);
  for (let y=R.y0; y<=R.y1; y++) for (let x=R.x0; x<=R.x1; x++) if (cnt[y*w + x] >= 3) { col[x]++; row[y]++; }
  let x0 = -1, x1 = -1, y0 = -1, y1 = -1;
  for (let x=R.x0; x<=R.x1; x++) if (col[x] >= 3) { if (x0 < 0) x0 = x; x1 = x; }
  for (let y=R.y0; y<=R.y1; y++) if (row[y] >= 3) { if (y0 < 0) y0 = y; y1 = y; }
  if (x0 < 0 || y0 < 0) return null;
  return { x0:x0 / sx, x1:(x1 + 1) / sx, y0:y0 / sy, y1:(y1 + 1) / sy };
}
// 初期表示は縦長にし：縦はできるだけ広く（動画の高さいっぱい）、横は必要な幅だけ。
// 後方＝体とクラブが入る範囲　／　正面＝体と手元が入る範囲（クラブは手元から少しだけ）
async function computeAutoCrop(){
  throwIfIntakeCancelled();
  const samples = poseSamples(S.start, S.end), T = S.T;
  const body = bboxOf(samples, BODY_IDX) || { x0:S.vw*0.3, x1:S.vw*0.7, y0:S.vh*0.1, y1:S.vh*0.9 };
  const hands = bboxOf(samples, HAND_IDX) || body;
  let box;
  if (S.view === 'front') {
    box = unionBox(expandBox(body, 0.15*T), expandBox(hands, 0.35*T));
  } else {
    if (S.motionBox === undefined || S.motionBox === null) { try { S.motionBox = await motionBox(body); } catch (e) { if (e && e.gsaIntakeCancel) throw e; S.motionBox = null; console.warn('motionBox failed', e); } }
    box = S.motionBox ? unionBox(expandBox(body, 0.15*T), expandBox(S.motionBox, 0.10*T)) : unionBox(expandBox(body, 0.15*T), expandBox(hands, 1.4*T));
  }
  if (S.segs && S.segs.length) {          // 補助線は全て入る範囲にする：表示中の線の端点全体も初期表示範囲に含める
    let lb = null;
    for (const s of S.segs) { if (!s.visible) continue; for (const p of [s.p1, s.p2]) { lb = lb ? { x0:Math.min(lb.x0, p[0]), x1:Math.max(lb.x1, p[0]), y0:Math.min(lb.y0, p[1]), y1:Math.max(lb.y1, p[1]) } : { x0:p[0], x1:p[0], y0:p[1], y1:p[1] }; } }
    if (lb) box = unionBox(box, expandBox(lb, 0.05 * T));
  }
  const my = (S.stab && S.stab.enabled) ? S.stab.my : 0, mx = (S.stab && S.stab.enabled) ? S.stab.mx : 0;
  const H = S.vh - 2*my;
  const Wc = Math.min(S.vw - 2*mx, Math.max(box.x1 - box.x0, 0.45 * H));
  S.winCrop = { baseW:Wc, baseH:H, cx:(box.x0 + box.x1)/2, cy:S.vh/2, zoom:1 };
  clampWS(S.winCrop);
  S.cropBox = box;
}
function clipSegsToWindow(){          // 補助線の端点を表示範囲（窓）の中に収める。ズーム中の窓や手で合わせたカスタム線へ適用すると、表示操作だけで線形状が恒久的に壊れるため、その場合は実データを変更しない（2026-12-16 全体再検証）
  if (S.winCrop && S.winCrop.zoom > 1.01) return;      // 端点は画像の端で止まっていることが多いが、窓は手ブレ補正の余白ぶん内側になるため、そのままだと端点が見えず掴めない。線そのもの（向き）は変えず、窓の内側で切り直す
  if (!S.winCrop || !S.segs || !S.segs.length) return;
  const r = winRect(S.winCrop);
  const ins = Math.max(6, 0.02 * Math.min(r.w, r.h));
  const R = { x: r.x + ins, y: r.y + ins, w: r.w - 2 * ins, h: r.h - 2 * ins };
  if (R.w <= 10 || R.h <= 10) return;
  for (const sg of S.segs) {
    if (!sg || !sg.p1 || !sg.p2 || sg.custom) continue;      // カスタム線・手修正線は切り取らない
    const c = clipSegToRect(sg.p1, sg.p2, R);
    if (c) { sg.p1 = c[0]; sg.p2 = c[1]; }
    else {
      const cl = p => [Math.min(Math.max(p[0], R.x), R.x + R.w), Math.min(Math.max(p[1], R.y), R.y + R.h)];
      sg.p1 = cl(sg.p1); sg.p2 = cl(sg.p2);
    }
  }
}

