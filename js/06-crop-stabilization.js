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
const SW = 240;                                   // 揺れの推定に使う縮小画像の幅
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
function buildRef(g, w, h, gd){
  const bs = 16, cand = [];
  for (let y=8; y+bs<=h-8; y+=bs) for (let x=8; x+bs<=w-8; x+=bs) {
    if (gd && x + bs > gd.x0 && x < gd.x1 && y + bs > gd.y0 && y < gd.y1) continue;
    let s = 0, ss = 0, tex = 0;
    for (let j=0; j<bs; j++) for (let i=0; i<bs; i++) { const k = (y+j)*w + x + i, v = g[k]; s += v; ss += v*v; tex += Math.abs(g[k+1] - v) + Math.abs(g[k+w] - v); }
    const n = bs*bs, mean = s/n, vr = ss/n - mean*mean;
    if (tex / n >= 6 && vr >= 40) cand.push({ x, y, tex:tex/n, vr });
  }
  cand.sort((a, b) => b.tex - a.tex);
  const blocks = cand.slice(0, 96);
  const blocksPlay = blocks.filter((_, i) => i % 3 === 0).slice(0, 32);      // 再生中だけ使う間引きブロック（テクスチャの強い順に均等に拾う）
  return { g, h2:half(g, w, h), blocks, blocksPlay, bs, w, h };
}
function matchBlocks(ref, cur, blocks){
  const w = ref.w, h = ref.h, bs = ref.bs, b2 = bs >> 1, r2 = ref.h2, c2 = half(cur, w, h);
  const R2 = Math.max(8, Math.round(0.12 * c2.w)), dxs = [], dys = [];
  for (const b of (blocks || ref.blocks)) {
    const bx2 = b.x >> 1, by2 = b.y >> 1;
    let best = Infinity, bdx = 0, bdy = 0;
    for (let dy=-R2; dy<=R2; dy++) {
      const yy = by2 + dy; if (yy < 0 || yy + b2 > c2.h) continue;
      for (let dx=-R2; dx<=R2; dx++) {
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
    dxs.push(2*bdx + fx + sx); dys.push(2*bdy + fy + sy);
  }
  return { dxs, dys };
}
function buildMask(box, w, h){                  // 人物（とクラブ）の範囲は、背景の位置合わせに使わない（矩形で返す）
  if (!box) return null;
  const sx = w / S.vw, sy = h / S.vh;
  return { x0:Math.max(0, Math.floor(box.x0*sx)), x1:Math.min(w-1, Math.ceil(box.x1*sx)), y0:Math.max(0, Math.floor(box.y0*sy)), y1:Math.min(h-1, Math.ceil(box.y1*sy)) };
}
function estShift(g, fast){                           // 現在のフレームの、基準フレームに対するずれ（動画座標のpx）。そのフレームの画像だけから決める（直前のフレームの値など履歴には頼らない）。fast は再生中だけの間引き推定
  const st = S.stab;
  if (!st || !st.ref || !st.ok) return [0, 0];
  const r = matchBlocks(st.ref, g, fast ? st.ref.blocksPlay : null);
  if (r.dxs.length < 3) return [0, 0];         // 合うブロックがほとんど無いフレームは「ずらさない」。以前は直前の値を流用していたが、最初に表示したフレームで推定に失敗すると次のフレームで急に正しいずれに切り替わり、修正した補助線がガタンとずれて見えた
  return [median(r.dxs) * S.vw / st.w, median(r.dys) * S.vh / st.h];
}
let shiftCache = { key: null, baseKey: null, v: [0, 0], mean: null, fast: false };
function clearShift(){ shiftCache = { key: null, baseKey: null, v: [0, 0], mean: null, fast: false }; }
function currentShift(el, force){
  if (!S.stab || !S.stab.enabled || !S.stab.ref) return [0, 0];
  el = el || wv;
  // キャッシュのキーはコマ番号にする。現在時刻そのものをキーにすると、再生中の
  // requestAnimationFrame（iPadでは最大120回/秒）のたびに時刻が変わって毎回
  // ブロックマッチング（最大96ブロックの探索）をやり直し、メインスレッドを
  // 占有して再生が詰まる・止まる（2026-12-16 iPad再生報告）。同じコマでは
  // ずらし量は同じなので、コマ番号で十分
  const baseKey = (typeof videoSeq !== 'undefined' ? videoSeq : 0) + ':' + Math.floor(el.currentTime * Math.max(1, S.fps || 30) + 1e-4);
  // 再生中はブロック数を間引いて推定する（毎コマの読み戻しと探索が再生の詰まりになるため）。
  // 間引き推定は一時停止後の精密推定と混ぜないよう、キャッシュキーを分ける。
  // 黒判定は間引かず、同じ読み戻しの平均輝度を使う
  const fast = !force && typeof playing !== 'undefined' && playing && typeof video !== 'undefined' && el === video;
  const key = baseKey + (fast ? ':play' : '');
  if (!force && (shiftCache.key === key || (shiftCache.baseKey === baseKey && !shiftCache.fast))) return shiftCache.v;
  const small = grabSmall(el);
  let v = estShift(small.g, fast);
  v = [Math.max(-S.stab.mx, Math.min(S.stab.mx, v[0])), Math.max(-S.stab.my, Math.min(S.stab.my, v[1]))];     // 余白（切り出しの余裕）を超えるずれは余白で止める
  // ここで前フレームの値と混ぜる平滑化はしない。混ぜると、同じフレームでも「どういう順序でたどり着いたか」でずらし量が変わり、最初のフレームで合わせた補助線が1コマ動かしただけでずれてしまう。ずらし量はフレームごとに独立に決める
  // 動画要素で実際に提示されている時刻が対象コマと合わない場合、その画で測った値を
  // 対象コマの値としてキャッシュしない（提示遅れの値がそのコマに固定されてしまうため。
  // 復号画のキャンバス等、提示記録の無い要素は currentTime が画の時刻なのでそのまま保存する）
  let cacheOk = true;
  if (el && el.tagName === 'VIDEO' && typeof presentedOf === 'function') {
    const pt = presentedOf(el);
    if (pt != null && Math.abs(pt - el.currentTime) > 1.6 / Math.max(1, S.fps || 30)) cacheOk = false;
  }
  if (cacheOk) shiftCache = { key, baseKey, v, mean: small.mean, fast };
  return v;
}
async function getFrames(){                      // スタビライズの判定と動き範囲の検出で共用する縮小画像（開始〜終了を等間隔に20枚）
  if (S.frames) return S.frames;
  const M = 20, out = [], times = [];
  for (let k=0; k<M; k++) times.push(S.start + (S.end - S.start) * k / (M - 1));
  // 高速復号が使えれば対象時刻のコマそのもので測る。シーク提示は iPad で遅れる・凍ることがあり、
  // 古い画で測るとずれ量・自動判定・余白・動き範囲が系統的にずれる（2026-12-16 全体検証）
  if (typeof decodeAt === 'function' && S.url && ('VideoDecoder' in window) && !(S.file && S.file.size > 600 * 1024 * 1024)) {
    try {
      const got = await decodeAt(times, src => { out.push(grabSmall(src).g); });
      if (got >= M) return (S.frames = out);
      out.length = 0;
    } catch (e) { out.length = 0; }
  }
  for (const t of times) {
    await seek(t);
    let ok = await framePresented(wv, t, 150);      // 提示前の古いフレームでずれを推定しない（iPadで読み込みごとに補正量が変わる原因になる）
    if (!ok) { await seek(t); await framePresented(wv, t, 600); }      // 見切られたら一度だけ長めに取り直す
    out.push(grabSmall().g);
  }
  return (S.frames = out);
}
async function prepareStabilization(){
  const st = S.stab = { enabled:false, auto:false, ref:null, mask:null, w:SW, h:Math.max(8, Math.round(S.vh * SW / S.vw)), mx:0, my:0, mxAll:0, myAll:0, sd:[0,0], p2p:[0,0] };
  const body = bboxOf(poseSamples(S.start, S.end), BODY_IDX);
  const guard = body ? expandBox(body, 1.0 * S.T, 1.3 * S.T) : null;
  st.mask = buildMask(guard, st.w, st.h);
  clearShift();
  { // 基準フレームは全判定の元になるため、高速復号が使えれば対象時刻のコマそのものを使う
    let refG = null;
    if (typeof decodeAt === 'function' && S.url && ('VideoDecoder' in window) && !(S.file && S.file.size > 600 * 1024 * 1024)) {
      try { const got = await decodeAt([S.t0], src => { refG = grabSmall(src).g; }); if (got < 1) refG = null; } catch (e) { refG = null; }
    }
    if (!refG) {
      await seek(S.t0);
      let ok = await framePresented(wv, S.t0);      // 提示確認してから取る
      if (!ok) { await seek(S.t0); await framePresented(wv, S.t0, 1000); }
      refG = grabSmall().g;
    }
    st.ref = buildRef(refG, st.w, st.h, st.mask);               // 人物の範囲の外にある、テクスチャの強いブロックを基準にする
  }
  st.ok = st.ref.blocks.length >= 12;                                    // 使えるブロックが少ないと推定が当てにならないので、自動ではONにしない
  st.okX = st.okY = st.ok; st.lowBg = !st.ok; st.bgRatio = st.ref.blocks.length;
  const dxs = [], dys = [];
  for (const g of await getFrames()) { const v = estShift(g); dxs.push(v[0]); dys.push(v[1]); }
  const sd = a => { const m = a.reduce((s,v) => s+v, 0)/a.length; return Math.sqrt(a.reduce((s,v) => s + (v-m)*(v-m), 0)/a.length); };
  const rng = a => Math.max(...a) - Math.min(...a);
  st.sd = [sd(dxs), sd(dys)]; st.p2p = [rng(dxs), rng(dys)];
  st.mxAll = Math.ceil(Math.max(...dxs.map(Math.abs))) + 2; st.myAll = Math.ceil(Math.max(...dys.map(Math.abs))) + 2;
  const shaky = !st.lowBg && (Math.max(st.sd[0], st.sd[1]) > 0.004 * S.vw || Math.max(st.p2p[0], st.p2p[1]) > 0.012 * S.vw);
  st.auto = shaky; st.enabled = shaky;
  st.mx = shaky ? st.mxAll : 0; st.my = shaky ? st.myAll : 0;
  clearShift();
}
function setStabilize(on){
  const st = S.stab; if (!st) return;
  st.enabled = on; st.mx = on ? st.mxAll : 0; st.my = on ? st.myAll : 0;
  clearShift();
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
    if (S.stab && S.stab.enabled) { const sh = estShift(g); g = shiftImg(g, w, h, Math.round(sh[0]*sx), Math.round(sh[1]*sy)); }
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
  for (let y=R.y0; y<=R.y1; y++) for (let x=R.x0; x<=R.x1; x++) if (cnt[y*w + x] >= 2) { col[x]++; row[y]++; }
  let x0 = -1, x1 = -1, y0 = -1, y1 = -1;
  for (let x=R.x0; x<=R.x1; x++) if (col[x] >= 2) { if (x0 < 0) x0 = x; x1 = x; }
  for (let y=R.y0; y<=R.y1; y++) if (row[y] >= 2) { if (y0 < 0) y0 = y; y1 = y; }
  if (x0 < 0 || y0 < 0) return null;
  return { x0:x0 / sx, x1:(x1 + 1) / sx, y0:y0 / sy, y1:(y1 + 1) / sy };
}
// 初期表示は縦長にし：縦はできるだけ広く（動画の高さいっぱい）、横は必要な幅だけ。
// 後方＝体とクラブが入る範囲　／　正面＝体と手元が入る範囲（クラブは手元から少しだけ）
async function computeAutoCrop(){
  const samples = poseSamples(S.start, S.end), T = S.T;
  const body = bboxOf(samples, BODY_IDX) || { x0:S.vw*0.3, x1:S.vw*0.7, y0:S.vh*0.1, y1:S.vh*0.9 };
  const hands = bboxOf(samples, HAND_IDX) || body;
  let box;
  if (S.view === 'front') {
    box = unionBox(expandBox(body, 0.15*T), expandBox(hands, 0.35*T));
  } else {
    if (S.motionBox === undefined || S.motionBox === null) { try { S.motionBox = await motionBox(body); } catch (e) { S.motionBox = null; console.warn('motionBox failed', e); } }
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

