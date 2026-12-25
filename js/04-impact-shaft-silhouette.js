/* ---------------- 打球位置（クラブヘッド）の自動検出：構え時と打球後の差分 ---------------- */
/* 計測用の画を解析キャンバス（actx）へ描く。高速復号が使えるファイルでは復号経路で
   対象時刻を含むコマそのものを取り、使えない場合はシーク＋提示確認で取る。
   戻り値は「目的時刻の画であることが確認できたか」。シーク方式で提示確認が
   見切られた場合は false を返し、呼び出し側がサンプル棄却・再試行を選べるようにする
   （以前は成否を捨てて古い画をそのまま測っていた。2026-12-16 全体検証）。
   復号経路は demux 済みでなくても試す（decodeAt 自身が demux と向き確認を行う。
   アングル変更からの再検出でも効かせるため）。形式非対応で失敗した場合は
   js/08 が同じURLでは再試行しない印を付けるので、毎回ファイル全体を読み直すことはない */
async function drawAnalysisFrame(t){
  throwIfIntakeCancelled();
  if (frameFastAvailable()) {
    let drew = false;
    try {
      let decodeFailed = false;
      const got = await decodeAt([t], src => { actx.drawImage(src, 0, 0, aw, ah); drew = true; decodeFailed = !!src._gsaDecodeFailed; });
      throwIfIntakeCancelled();
      if (srcIsMjpeg()) return got >= 1 && drew && !decodeFailed;      // JPEG方式は対象コマそのもの。暗い場面でもシークで取り直さず、復号失敗だけ未確認にする
      if (got >= 1 && drew) {
        // 復号画が真っ黒（取得失敗）ならシーク方式で取り直す。平均2未満は取得失敗の黒
        const d0 = actx.getImageData(0, 0, aw, ah).data;
        let sm = 0, nn = 0;
        for (let i = 0; i < d0.length; i += 64) { sm += (d0[i] + d0[i+1] + d0[i+2]) / 3; nn++; }
        if (!nn || sm / nn >= 2) return true;
      }
    } catch (e) { if (e && e.gsaIntakeCancel) throw e; /* 復号で取れなければシーク方式へ */ }
  }
  if (srcIsMjpeg()) return false;      // JPEG方式では動画要素へ落とさない
  await seek(t); throwIfIntakeCancelled();
  let ok = await framePresented(wv, t);      // 提示前の古いフレームを掴むと、シャフト・差分チェックが別時刻の画で判定して読み込みごとに結果が変わる（iPad。書き出し先頭コマ問題と同種）
  if (!ok) { await seek(t); ok = await framePresented(wv, t, 1000); }      // 見切られたら一度だけ長めに取り直す
  actx.drawImage(wv, 0, 0, aw, ah);
  return ok;
}
async function grabGray(t){
  // 付け根検出の画像は復号経路を優先する。動画要素のシーク提示は iPad で遅れる・凍ることがあり、
  // 提示確認が見切られると別時刻の画を掴む。特に refineOriginDiff の比較相手（打球後）が
  // 構えの画のまま残ると差分が消えて補正が不発になり、付け根が影の縁（参考動画C-b-1W.mov
  // 実機 tf=261、正常は287〜298）で止まる
  const ok = await drawAnalysisFrame(t);
  if (!ok) return null;      // 提示が確認できない画は測らない（古い画で付け根・差分を判定して読み込みごとに結果が変わるのを防ぐ。2026-12-16 全体再検証）
  const d = actx.getImageData(0, 0, aw, ah).data;
  const g = new Float32Array(aw*ah);
  for (let i=0, j=0; i<d.length; i+=4, j++) g[j] = 0.299*d[i] + 0.587*d[i+1] + 0.114*d[i+2];
  return g;
}
async function detectOriginDiff(){
  const lm = S.setup, T = S.T, s = aw / S.vw, dirx = S.dirx;
  const toes = [lm[31], lm[32]], heels = [lm[29], lm[30]];
  const toeFront = dirx > 0 ? Math.max(toes[0][0], toes[1][0]) : Math.min(toes[0][0], toes[1][0]);
  const groundY = (toes[0][1] + toes[1][1] + heels[0][1] + heels[1][1]) / 4;
  const fallback = () => ([ toeFront + dirx*1.9*T, groundY ]);
  try {
    const gA = await grabGray(addrTime(0.15));
    const gB = await grabGray(Math.min(Math.max(0, S.dur - 0.06), (S.tp != null ? S.tp : (S.t0 || 0)) + 2.5));
    if (!gA || !gB) throw new Error('unconfirmed');      // 未確認の画では差分を取らず推定フォールバックへ      // 比較相手は打球の少し後にする（動画の最後だと、長尺動画では別の場面になっていて差分が意味を失う）。インパクト時刻は S.tp
    const Ta = T * s;
    const xa = toeFront * s + dirx * 0.45 * Ta, xb = toeFront * s + dirx * 3.4 * Ta;
    const x0 = Math.max(0, Math.floor(Math.min(xa, xb))), x1 = Math.min(aw-1, Math.ceil(Math.max(xa, xb)));
    const y0 = Math.max(0, Math.floor(groundY*s - 0.62*Ta)), y1 = Math.min(ah-1, Math.ceil(groundY*s + 0.38*Ta));
    const W = x1 - x0 + 1, H = y1 - y0 + 1;
    if (W < 8 || H < 8) throw new Error('roi');
    const m = new Uint8Array(W*H);
    for (let y=0;y<H;y++) for (let x=0;x<W;x++){
      const k = (y0+y)*aw + (x0+x);
      m[y*W+x] = Math.abs(gA[k] - gB[k]) > 38 ? 1 : 0;
    }
    // 積分画像でボックス密度が最大の位置を探す
    const ii = new Int32Array((W+1)*(H+1));
    for (let y=1;y<=H;y++){ let row=0; for (let x=1;x<=W;x++){ row += m[(y-1)*W+(x-1)]; ii[y*(W+1)+x] = ii[(y-1)*(W+1)+x] + row; } }
    const b = Math.max(4, Math.round(0.22*Ta));
    let best = -1, bx = 0, by = 0;
    for (let y=0;y+b<=H;y++) for (let x=0;x+b<=W;x++){
      const sum = ii[(y+b)*(W+1)+x+b] - ii[y*(W+1)+x+b] - ii[(y+b)*(W+1)+x] + ii[y*(W+1)+x];
      if (sum > best) { best = sum; bx = x; by = y; }
    }
    if (best < 0.14*b*b) throw new Error('weak');
    let cx=0, cy=0, cn=0;
    for (let y=by;y<by+b;y++) for (let x=bx;x<bx+b;x++) if (m[y*W+x]) { cx+=x; cy+=y; cn++; }
    cx = x0 + cx/cn; cy = y0 + cy/cn;
    S.Oauto = true; S.Onote = '自動検出（差分）';
    return [ cx/s - dirx*0.10*T, cy/s ];
  } catch (e) { if (e && e.gsaIntakeCancel) throw e;
    S.Oauto = false; S.Onote = '推定（クリックで修正してください）';
    return fallback();
  }
}


/* ---------------- シャフトの検出：手元から伸びる細い線を探し、その先端＝シャフトの付け根 ---------------- */
function findShaft(g, lmF){
  // lmF が渡されれば、そのフレーム時刻の姿勢でグリップ・地面・T を計算する（セットアップ中央値の姿勢を
  // 別の時刻の画像に使うと、手の位置がずれて線の探索が別の線に落ちるため）
  const lm = lmF || S.setup, s = aw / S.vw;
  const T = (lmF ? dist(mid(lm[11], lm[12]), mid(lm[23], lm[24])) : S.T) * s;
  const dirx = lmF ? (lm[0][0] > (lm[23][0] + lm[24][0]) / 2 ? 1 : -1) : S.dirx;
  const [iw, ii, it, ip] = lm[16][2] >= lm[15][2] ? [16,20,22,18] : [15,19,21,17];
  const G = [ (lm[iw][0]*2 + lm[ii][0] + lm[it][0] + lm[ip][0]) / 5 * s,
              (lm[iw][1]*2 + lm[ii][1] + lm[it][1] + lm[ip][1]) / 5 * s ];
  const bil = (x, y) => {
    if (x < 1 || y < 1 || x >= aw-2 || y >= ah-2) return NaN;
    const x0 = x|0, y0 = y|0, fx = x-x0, fy = y-y0, i = y0*aw + x0;
    return g[i]*(1-fx)*(1-fy) + g[i+1]*fx*(1-fy) + g[i+aw]*(1-fx)*fy + g[i+aw+1]*fx*fy;
  };
  const ks = [Math.max(3, Math.round(aw * 0.0035)), Math.max(4, Math.round(aw * 0.006)), Math.max(5, Math.round(aw * 0.009))];
  // 細い線らしさ：中心が両側より暗い（または明るい）。段差（エッジ）は0になる。複数の太さで試して最大を採る
  const ridge = (px, py, nx, ny) => {
    const c0 = bil(px, py), c1 = bil(px-nx, py-ny), c2 = bil(px+nx, py+ny);
    if (isNaN(c0 + c1 + c2)) return 0;
    const cmin = Math.min(c0, c1, c2), cmax = Math.max(c0, c1, c2);
    let best = 0;
    for (const k of ks) {
      const a = bil(px+k*nx, py+k*ny), b = bil(px-k*nx, py-k*ny);
      if (isNaN(a + b)) continue;
      best = Math.max(best, Math.min(a, b) - cmin, cmax - Math.max(a, b));
    }
    return best;
  };
  const t0 = 0.9*T, t1 = 2.9*T, dt = 1.5, ns = Math.floor((t1 - t0) / dt) + 1;
  const score = (th, off) => {
    const rad = th*Math.PI/180, dx = dirx*Math.cos(rad), dy = Math.sin(rad), nx = -dy, ny = dx;
    const sx = G[0] + nx*off, sy = G[1] + ny*off;
    let sc = 0;
    for (let t = t0; t <= t1; t += dt) sc += Math.min(ridge(sx + dx*t, sy + dy*t, nx, ny), 50);
    return { sc, th, off, sx, sy, dx, dy, nx, ny };
  };
  let best = null;
  for (let th = 22; th <= 80; th += 0.5)
    for (let off = -0.10*T; off <= 0.10*T; off += 2) { const r = score(th, off); if (!best || r.sc > best.sc) best = r; }
  if (!best) return null;
  const c = best;                               // 局所精密化
  for (let th = c.th - 1; th <= c.th + 1; th += 0.1)
    for (let off = c.off - 3; off <= c.off + 3; off += 0.5) { const r = score(th, off); if (r.sc > best.sc) best = r; }
  // 1本のレイ（角度・オフセット）について、追跡・終端決定まで行い結果を返す
  const finish = B => {
  const mean = B.sc / ns;
  const rs = [];
  for (let tt = t0; tt <= t1; tt += dt) rs.push(ridge(B.sx + B.dx*tt, B.sy + B.dy*tt, B.nx, B.ny));
  const hitThr = Math.min(14, Math.max(8, 0.5 * median(rs)));
  // 先端（付け根）の探索：手元から続く細い線が途切れる位置
  const { sx, sy, dx, dy, nx, ny } = B;
  // 付け根は足の接地線のすぐ上にある（約0.13T上）。これを探索の上限・検出の安全網として使う
  let groundY = (lm[29][1] + lm[30][1] + lm[31][1] + lm[32][1]) / 4 * s;
  // 足ランドマークが大きく外れている動画では、シルエット下端（靴底）の実測を地面位置に使う
  // （2026-11-14-b：足ランドマークの地面427に対し実際の靴底約475で、事前位置が付け根より
  // かなり手前に出て、明シャフトの追跡喪失を救えなかった）
  if (S.silGroundY != null && Math.abs(S.silGroundY - groundY / s) > 0.25 * (T / s)) groundY = S.silGroundY * s;
  const yPrior = groundY - 0.13*T;
  const tPrior = dy > 0.05 ? (yPrior - sy) / dy : 3.0*T;
  const tCapOld = tPrior + 0.2*T, tCapNew = tPrior + 0.7*T;
  // 細い線の連続（ヒット）をたどる。従来は付け根の事前位置（足の接地線）+0.2T で打ち切っていたが、頭が足元より手前（画面の下側）に写る動画では、付け根の手前（グリップ側）で止まってしまう。
  // そこで、さらに先（+0.7T まで）も調べ、細い線がほぼ途切れずに続く（ヒットが6割以上）範囲までは延ばす
  let first = -1, lastOld = -1, last = -1;
  const hits = new Map();
  for (let t = 0.6*T; t <= Math.min(4.6*T, tCapNew); t += 1) {
    const hit = ridge(sx + dx*t, sy + dy*t, nx, ny) >= hitThr; hits.set(Math.round(t), hit);
    if (hit) { if (first < 0 && t >= t0) first = t; if (first >= 0) last = t; if (t <= tCapOld && first >= 0) lastOld = t; }
    else if (first >= 0 && t - last > 0.45*T) break;   // 明るい背景などでシャフトが一時的に見えなくなる区間は許容する（途中で打ち切ると付け根よりシャフト側に寄る）
  }
  if (first < 0) return null;
  if (lastOld < 0) lastOld = Math.min(last, tCapOld);
  if (last > lastOld) {
    const wL = Math.max(Math.round(0.2*T), 30); let lastDense = lastOld;
    for (let t = Math.round(lastOld) + 1; t <= Math.round(last); t++) {
      let c = 0; for (let q = t - wL; q <= t; q++) if (hits.get(q)) c++;
      if (c / (wL + 1) >= 0.6 && hits.get(t)) lastDense = t;
      else if (t - lastDense > 0.06*T) break;                          // 途切れたら、そこで終わり
    }
    last = Math.max(lastOld, Math.min(last, lastDense));
  }
  // ヘッドが現れる位置：シャフト中間部の「線の両側の明るさ」を基準に、そこから大きく変わる点が付け根
  const sideAt = (tt, sgn) => {
    const px = sx + dx*tt, py = sy + dy*tt; let a = 0, n = 0;
    for (const u of [4, 5, 6]) { const v = bil(px + sgn*u*nx, py + sgn*u*ny); if (!isNaN(v)) { a += v; n++; } }
    return n ? a / n : NaN;
  };
  // 細い線の終端付近（手前35px）で、線の両側の明るさが最も大きく段差になる位置＝ヘッドの始まり
  const sideMean = (tt, sgn, q0, q1) => { let a = 0, n = 0; for (let q = q0; q <= q1; q++) { const v = sideAt(tt + q, sgn); if (!isNaN(v)) { a += v; n++; } } return n ? a / n : NaN; };
  let bestT = -1, bestStep = 0;
  for (let tt = Math.max(first + 20, last - Math.max(36, 0.3*T)); tt <= last - 1; tt += 1) {
    const stp = Math.max(Math.abs(sideMean(tt, 1, 3, 9) - sideMean(tt, 1, -9, -3)),
                         Math.abs(sideMean(tt, -1, 3, 9) - sideMean(tt, -1, -9, -3)));
    if (stp > bestStep) { bestStep = stp; bestT = tt; }
  }
  const tEnd = bestStep >= 15 ? bestT - 1 : last + 1;
  // ヘッドの入口：シャフトの軸に沿った明るさが、シャフト部分からヘッド部分へ大きく変わる位置（最初の強い段差の中心）
  const axis = tt => { let a = 0, n = 0; for (const u of [-1, 0, 1]) { const v = bil(sx + dx*tt + u*nx, sy + dy*tt + u*ny); if (!isNaN(v)) { a += v; n++; } } return n ? a / n : NaN; };
  const axMean = (tt, q0, q1) => { let a = 0, n = 0; for (let q = q0; q <= q1; q++) { const v = axis(tt + q); if (!isNaN(v)) { a += v; n++; } } return n ? a / n : NaN; };
  const j0 = Math.round(last - Math.max(0.55*T, 24)), j1 = Math.round(last + 0.12*T);      // 探索窓を手前にも広げる：細い線の追跡がヘッド側へ行き過ぎた場合でも、ヘッドの入口の段差を拾えるように
  const steps = [];
  for (let tt = j0; tt <= j1; tt++) { const v = Math.abs(axMean(tt, 2, 8) - axMean(tt, -8, -2)); steps.push(isNaN(v) ? 0 : v); }
  let jT = -1;
  const sM = Math.max(0, ...steps);
  if (sM >= 20) {
    let i0 = steps.findIndex(v => v >= 0.5 * sM);
    while (i0 + 1 < steps.length && steps[i0 + 1] >= steps[i0]) i0++;                 // 最初の山の頂上へ
    let lo = i0, hi = i0;
    while (lo > 0 && steps[lo - 1] >= 0.85 * steps[i0]) lo--;
    while (hi + 1 < steps.length && steps[hi + 1] >= 0.85 * steps[i0]) hi++;
    jT = j0 + (lo + hi) / 2;
  }
  // 影の縁も「明るさの段差」になるため、段差の先に細い線（シャフト）の信号が長く続く場合は、その段差はヘッドの入口ではない（影の縁）とみなして捨てる
  if (jT >= 0) {
    const wEnd = jT + 0.6 * T; let cnt = 0;
    for (let tt = Math.round(jT) + 1; tt <= Math.round(wEnd); tt++) if (hits.get(tt)) cnt++;
    if (cnt > 0.5 * (wEnd - jT)) jT = -1;
  }
  // 従来の検出位置から離れすぎた段差（ヘッドの先・影・ボールとの境など）は採用しない
  // 従来の検出位置が、すでにヘッドの内側（軸方向の明るさがシャフト部分から大きく変わった所）に入っているときは、補正しない
  const tOld = tEnd - 0.012*T;      // 引き戻しは最小限にする（大きく戻すと端点がグリップ方向へ寄る）
  const axRange = (a, b) => { let s_ = 0, n_ = 0; for (let tt = Math.round(a); tt <= Math.round(b); tt++) { const v = axis(tt); if (!isNaN(v)) { s_ += v; n_++; } } return n_ ? s_ / n_ : NaN; };
  const shaftLv = axRange(tOld - 0.12*T, tOld - 0.04*T);
  let farDev = 0;
  for (let tt = Math.round(tOld); tt <= Math.round(tOld + 0.15*T); tt++) { const v = axis(tt); if (!isNaN(v) && Math.abs(v - shaftLv) > farDev) farDev = Math.abs(v - shaftLv); }
  const gOld = axRange(tOld - 1, tOld + 1);
  const alreadyInHead = farDev >= 20 && Math.abs(gOld - shaftLv) >= 0.3 * farDev;
  const useAxis = jT >= 0 && jT >= tEnd - 0.5*T && jT <= tEnd + 0.12*T && !alreadyInHead;      // 手前側の許容を広げる：追跡がヘッドの外側まで行き過ぎても、入口の段差で止める
  // 付け根（ホーゼル）の直接検出：軸を含む暗い連続帯の幅が、シャフト部の幅の3倍以上に広がり、その先でも広がり続ける最初の点＝ヘッドの手前縁。
  // 段差方式（tEnd/jT）はヘッドの奥の縁・影・ボールで発火して付け根より先へ行き過ぎることが多い（ユーザーの手修正との比較で確認）。
  // 幅方式が既存方式より手前で縁を見つけた場合にだけ、そちらへ引き戻す
  const darkRunSplit = t => {
    const px = sx + dx*t, py = sy + dy*t;
    const band = [];
    for (const o of [-24, -20, 20, 24]) { const v = bil(px + nx*o, py + ny*o); if (!isNaN(v)) band.push(v); }
    if (!band.length) return [0, 0, 0];
    band.sort((a, b) => a - b);
    const thr = Math.min(150, Math.max(85, band[band.length >> 1] - 18));
    const isD = k => { const v = bil(px + nx*k, py + ny*k); return !isNaN(v) && v < thr; };
    // 軸の点そのものが暗くなくても、±2px以内に暗い帯があればその帯の幅を返す（軸の1pxのずれや
    // 2px刻みのサンプリングで幅が0になり、判定が不安定になるのを防ぐ）
    let cen = -1;
    for (const k of [0, -1, 1, -2, 2]) if (isD(k)) { cen = k; break; }
    if (cen < 0) return [0, 0, 0];
    let klo = cen; while (klo > -28 && isD(klo - 1)) klo--;
    let khi = cen; while (khi < 28 && isD(khi + 1)) khi++;
    return [khi - klo + 1, cen - klo, khi - cen];
  };
  const darkRunW = t => darkRunSplit(t)[0];
  // 明るい線（スチールシャフト等）の幅：軸を含む「明るい帯」の幅。考え方は darkRunW と同じ
  const brightRunW = t => {
    const px = sx + dx*t, py = sy + dy*t, band = [];
    for (const q of [-24, -20, 20, 24]) { const v = bil(px + nx*q, py + ny*q); if (!isNaN(v)) band.push(v); }
    if (!band.length) return 0;
    band.sort((a, b) => a - b);
    const thr = Math.min(230, Math.max(120, band[band.length >> 1] + 25));
    const isB = k => { const v = bil(px + nx*k, py + ny*k); return !isNaN(v) && v > thr; };
    let cen = -1;
    for (const k of [0, -1, 1, -2, 2]) if (isB(k)) { cen = k; break; }
    if (cen < 0) return 0;
    let klo = cen; while (klo > -28 && isB(klo - 1)) klo--;
    let khi = cen; while (khi < 28 && isB(khi + 1)) khi++;
    return khi - klo + 1;
  };
  let tHosel = -1, wShaft = 0, wShaftB = 0, tBrightEnd = -1, hoselFall = false, brightFired = false, tHoselA = -1, shadowFire = false;
  {
    const ws = [];
    for (let t = first; t <= Math.min(last, first + 0.5*T); t += 2) ws.push(darkRunW(t));
    ws.sort((a, b) => a - b);
    wShaft = ws.length ? ws[ws.length >> 1] : 0;
    const needW = Math.max(15, 3.0 * wShaft);
    if (wShaft >= 2) {      // シャフト自体が暗い帯として測れない動画（明るいシャフト等）では幅方式を使わない
      // 発火点の先 0.12T〜0.6T でシャフト幅の細い線が過半続いている場合、その広がりはヘッドではなく
      // シャフト途中の影・地面の縁（先にまだシャフトが続いている）なので採用せず、さらに先を探す
      // （IMG_3856：影の縁で発火し、付け根が約0.6T手前に出た）。本物のヘッドの先では線は終わるか塊が続く。
      // 探索範囲は線の追跡終端 last の少し先まで広げる（ヘッドの縁が追跡終端の直後にある場合があるため）。
      // 候補が全て「途中の影」だった場合は最初の候補に戻し、従来の動作を保つ（2026-11-13-b の影の線など）
      let tFire = -1, tFall = -1;
      for (let t = Math.max(first + 10, 0.9*T); t <= last + 0.3*T; t += 2) {
        if (darkRunW(t) >= needW) {
          // その先でも広がり続け（ヘッドに入っていく）、かつ有限の幅で戻る（地面のような無限に暗い領域ではない）ことを確認する
          let mx = 0; for (let q = t + 2; q <= t + 0.06*T; q += 2) mx = Math.max(mx, darkRunW(q));
          let drops = false; for (let q = t + 0.1*T; q <= t + 0.5*T; q += 2) if (darkRunW(q) < needW) { drops = true; break; }
          if (mx >= needW * 1.35 && drops) {
            let tn = 0, nn = 0;
            for (let q = t + 0.12*T; q <= t + 0.6*T; q += 2) { const w = darkRunW(q); nn++; if (w > 0 && w < needW) tn++; }
            if (nn && tn / nn >= 0.5) { if (tFall < 0) tFall = t; continue; }
            tFire = t; break;
          }
        }
      }
      if (tFire < 0 && tFall >= 0) { tFire = tFall; hoselFall = true; }      // 全候補が「途中の影」として棄却され、最初の候補に戻した（付け根が手前にある疑いが残る）
      // 線の終端 tEnd より 0.1T 以上奥の発火はヘッドではなく影の塊（b-1W-4swings：h=304 に対し e=273、真のネック約265）
      if (tFire > tEnd + 0.1 * T) { tFire = -1; hoselFall = false; shadowFire = true; }
      if (tFire >= 0) {
        tHosel = tFire;
        // 発火点が「かすめ」（軸が暗い塊の縁を通っているだけ：マットの縁など）なら、軸が塊の中を
        // 通る位置まで進める。ヘッドの入り口でかすめてから中に入るのが正しい付け根の入り方
        const sp0 = darkRunSplit(tFire);
        if (Math.min(sp0[1], sp0[2]) < Math.max(4, 0.22 * sp0[0])) {
          for (let q = tFire + 2; q <= tFire + 0.2*T; q += 2) {
            const spq = darkRunSplit(q);
            if (spq[0] >= needW && Math.min(spq[1], spq[2]) >= Math.max(4, 0.22 * spq[0])) { tHosel = q - 0.02*T; break; }
          }
        }
      }
    }
  }
  let tFinal = tEnd, usedPrior = false;
  if (useAxis) { tFinal = (jT + tEnd) / 2; }      // 2つの段差検出は影のある動画で逆向きに外れる（軸方向の段差は手前に、両側の段差は奥に寄る）ため、中間を採ると付け根に寄る
  else if (S.view !== 'front' && Math.abs((tEnd - tPrior) * dy) > 0.45*T) { tFinal = tPrior; usedPrior = true; }      // 正面では原点を使わないため、事前位置への置換もしない（正常例 f142741 の原点が動くのを防ぐ）      // 事前位置（足の接地線）から離れすぎた検出は事前位置にする。0.8T では、明シャフトが明るい地面境界で追跡を失う動画（2026-11-14-b：tEnd=126、事前位置196、差の縦成分64=0.75T）がわずかに届かず、付け根がシャフト中ほどに残った
  else { tFinal = tEnd - 0.012*T; }
  // 明るいシャフト（スチール等）：暗い幅が測れない場合は明るい幅で同じ判定をする。
  // 広がりが見つからなければ「明るい帯の終わり」（クラブの見た目の終端＝ヘッドの遠端）を終端とする
  {
    const wsB = [];
    for (let t = first; t <= Math.min(last, first + 0.5*T); t += 2) wsB.push(brightRunW(t));
    wsB.sort((a, b) => a - b);
    wShaftB = wsB.length ? wsB[wsB.length >> 1] : 0;
    if (wShaft < 2 && wShaftB >= 3) {
      const needB = Math.max(15, 3 * wShaftB);
      let tHB = -1;
      for (let t = Math.max(first + 10, 0.9*T); t <= last; t += 2) {
        if (brightRunW(t) >= needB) {
          let mx = 0; for (let q = t + 2; q <= t + 0.06*T; q += 2) mx = Math.max(mx, brightRunW(q));
          let drops = false; for (let q = t + 0.1*T; q <= t + 0.5*T; q += 2) if (brightRunW(q) < needB) { drops = true; break; }
          if (mx >= needB * 1.35 && drops) { tHB = t; break; }
        }
      }
      if (tHB > 0) { brightFired = true; if (tHB < tFinal - 0.05*T) tFinal = tHB - 0.01*T; }
      else {
        for (let t = Math.max(first + 10, 0.9*T); t <= last + 0.3*T; t += 2) {
          if (brightRunW(t) === 0) {
            let stays = true; for (let q = t + 2; q <= t + 0.08*T; q += 2) if (brightRunW(q) > 0) { stays = false; break; }
            if (stays) { tBrightEnd = t; break; }
          }
        }
        if (tBrightEnd > 0) tFinal = tBrightEnd - 0.01*T;
      }
    }
  }
  // シャフト部の暗幅が測れない動画（wShaft<2：上部が明るく下部が暗背景に沈む等）でも、ヘッド自体の暗い塊は
  // 存在することがある（2022-09-22-102733 はヘッド内部まで行き過ぎ、2026-11-15-b は手前で止まった）。
  // tEnd 付近で「暗幅が絶対基準以上に跳ね上がる遷移」をヘッド入口として拾う。暗背景で最初から幅が大きい
  // 区間を誤って拾わないよう、遷移の直前は基準未満であることを条件にする
  if (S.view !== 'front' && (wShaft < 2 || wShaft > 19) && tHosel <= 0 && !brightFired) {      // wShaft が大きすぎる場合も幅方式は実質無効（needW が幅の上限57を超える。2022-09-22-102733 は wShaft=57）
    const needA = Math.max(18, 0.09 * T); var aDbg = `needA=${Math.round(needA/s)} dw:` + [0.7,0.8,0.9,1.0,1.1,1.2,1.3,1.4,1.5,1.6,1.7].map(k => Math.round(darkRunW(k*T)/s)).join(',');
    for (let t = Math.max(first + 10, tEnd - 0.25 * T); t <= tEnd + 0.1 * T; t += 2) {
      if (darkRunW(t) >= needA && darkRunW(t - 0.04 * T) < needA) {
        let mx = 0; for (let q = t + 2; q <= t + 0.06 * T; q += 2) mx = Math.max(mx, darkRunW(q));
        let drops = false; for (let q = t + 0.1 * T; q <= t + 0.8 * T; q += 2) if (darkRunW(q) < needA) { drops = true; break; }      // ヘッド＋影の暗い塊が長く続く動画があるため、低下の確認は広めの窓で行う
        let tn = 0, nn = 0;
        for (let q = t + 0.12 * T; q <= t + 0.6 * T; q += 2) { const w = darkRunW(q); nn++; if (w > 0 && w < needA) tn++; }
        if (mx >= needA * 1.2 && drops && !(nn && tn / nn >= 0.5)) { tHoselA = t; tHosel = t; break; }
      }
    }
  }
  // 付け根とみなした点から先に、どれだけ暗い帯が続いているか。ヘッド本体なら帯はすぐ終わるが、
  // 影の縁で発火した場合は帯だけが長く続く（参考動画C-b-1W：影の縁で止まり、ヘッドはその先にあった）。
  // detectOriginInner がこの値を見て、打球後フレームとの差分でヘッドの実位置を探し直す
  let runEnd = -1, massEnd = -1;
  if (tHosel > 0) { runEnd = tHosel; let z = 0; for (let q = tHosel + 2; q <= tHosel + 0.8*T; q += 2) { if (darkRunW(q) > 0) { runEnd = q; z = 0; } else if (++z >= 3) break; } }
  if (tHosel > 0) { const ndW = Math.max(15, 3.0 * wShaft); massEnd = tHosel; let z = 0; for (let q = tHosel + 2; q <= tHosel + 0.8*T; q += 2) { const w = darkRunW(q); if (w >= ndW) { massEnd = q; z = 0; } else if (w === 0) { if (++z >= 3) break; } else z = 0; } }      // ヘッド級の幅（needW以上）が続く区間の終端。細い影の線だけが続く先はヘッドではない
  if (tHosel > 0 && tHosel < tFinal - 0.05*T) tFinal = tHosel - 0.01*T;      // 幅方式の付け根が手前にあれば、そこまで引き戻す
  else if (tHoselA > 0 && tHoselA > tFinal + 0.01*T && tHoselA <= tEnd + 0.03*T) tFinal = tHoselA + 0.02*T;      // 終端より奥の遷移は影への再入の疑いがあるため進めない（2022-09-22-102733）      // 遷移の始まりはヘッド輪郭の手前縁なので、ネックは少し先      // 暗幅遷移の入口が終端より奥にあれば、そこまで進める（2026-11-15-b）
  if (!usedPrior) tFinal = Math.min(tFinal, tEnd + 0.03 * T);
  if (shadowFire && !usedPrior && tFinal < tEnd - 0.05*T) tFinal = tEnd - 0.02*T;      // 奥の影の発火を棄却した場合、軸方向の段差（手前に寄る）との平均まで戻さず、線の終端付近を付け根とする（b-1W-4swings：平均204、終端273、真のネック約265）      // 終端より奥へは進めない（影の塊で発火してヘッドの下の影まで行くケース。b-1W-4swings）
  // シャフト区間だけ（〜2.2T）の線らしさ平均。影の線は遠方で稼ぐため、角度の良し悪しはこちらが素直に出る
  let ssc = 0, ssn = 0;
  for (let i = 0, tt = t0; tt <= t1; tt += dt, i++) if (tt <= 2.2*T) { ssc += Math.min(rs[i], 50); ssn++; }
  ssc = ssn ? ssc / ssn : 0;
  return { aDbg: (typeof aDbg !== 'undefined' ? aDbg : null), usedPrior, hoselFall, wDark: wShaft, wBright: wShaftB, tPrior, O: [(sx + dx*tFinal) / s, (sy + dy*tFinal) / s], up: [-dx, -dy], mean, len: (last - first) / T, th: B.th, wShaft: Math.max(wShaft, wShaftB >= 3 ? 2 : 0), tHosel, tBrightEnd, ssc, tEnd, runEnd, massEnd, Gv: [G[0] / s, G[1] / s], Tv: T / s, off: B.off / s, tFin: tFinal / s, sc: s };
  };
  let res = finish(best);
  // 検証：選ばれたレイについて「付け根が幅で確認できていない」場合（軸がシャフトに乗っていない、
  // または終端が段差検出だけに頼っている）、地面の影の線など別の線を拾って角度が外れ、レイが
  // ネックの下をくぐってヘッドの先に届いている疑いがある。近傍の角度を試し、軸がシャフトに乗り
  // （幅が測れ）、付け根の幅の広がりも見つかるレイがあれば、そちらに差し替える
  // 角度の探し直し（常時）：シャフト区間のスコア ssc で近傍を探し直す。ssc は正しい角度で鋭くピークに
  // なる（影の線は区間内で外れる）ため、15%以上良い角度があれば、そちらのレイで終端まで決め直す。
  // 全窓スコアの argmax が影の線に引っ張られて数度ずれるケースへの対策（付け根の有無に依存しない）
  if (res) {
    const sscOf = (th, off) => {
      const rad = th*Math.PI/180, dx2 = dirx*Math.cos(rad), dy2 = Math.sin(rad), nx2 = -dy2, ny2 = dx2;
      const sx2 = G[0] + nx2*off, sy2 = G[1] + ny2*off;
      let sc = 0, n = 0;
      for (let t = t0; t <= 2.2*T; t += dt) { sc += Math.min(ridge(sx2 + dx2*t, sy2 + dy2*t, nx2, ny2), 50); n++; }
      return n ? sc / n : 0;
    };
    let bestAlt = null;
    for (let dth = -6; dth <= 6.0001; dth += 0.5) {
      if (Math.abs(dth) < 0.01) continue;
      const th2 = best.th + dth;
      if (th2 < 22 || th2 > 80) continue;
      for (let off = -0.10*T; off <= 0.10*T; off += 2) {
        const v = sscOf(th2, off);
        if (!bestAlt || v > bestAlt.ssc) bestAlt = { th: th2, off, ssc: v };
      }
    }
    if (bestAlt && bestAlt.ssc >= res.ssc * 1.15) {
      const r2 = finish(score(bestAlt.th, bestAlt.off));
      if (r2) res = r2;
    }
  }
  return res;
}
/* 構え（アドレス）の画像を取る時刻：テイクバック開始の少し前。スローモーションではテイクバックがゆっくりでクラブが動き始めているので、倍率に応じてさらに前にする */
function addrTime(extra){
  // 構えの静止区間の末端（S.addrT）が分かれば、それを基準にする（実測の静止フレームなので最も確実）
  if (S.addrT != null) return Math.max(0, S.addrT - extra * 0.5);
  const base = (S.setupT != null ? S.setupT : S.t0 - 0.35);
  return Math.max(0, base - extra * 0.5 - ((S.slow || 1) >= 5 ? 0.08 * (S.slow - 1) : 0));
}   // 構えの画像はセットアップ窓の中央（S.setupT）で取る。倍率5以上（かなりゆっくりした振り）のときだけさらに前にする
/* 付け根が手前に止まった疑いがある場合、打球後のフレームとの差分でヘッドの実位置を探し直す。
   影は両フレームに残るため差分に出ないが、ヘッドは打球後にその場から消えるため差分に現れる。
   起動条件は複数ある。いずれも「シャフトが付け根候補より先に続いている」証拠がある場合だけに限る：
   (1) 付け根の先に長い暗い帯が続く（参考動画C：影の縁で止まった）
   (2) 線の終端 e と付け根 tf の乖離が大きい（参考動画H-b・参考動画G・IMG_405：e-tf が約0.9T）
   (3) 全候補棄却のフォールバックで、かつ乖離が大きい（参考動画G）
   (4) 幅方式が不発（h<=0）で、乖離があるか明帯終端で止まった（IMG_405・参考動画I・2026-11-14-b）
   差分の塊が付け根から十分先で始まる場合だけ、その手前縁へ原点を移す。(4) では手前への
   引き戻しも行う（行き過ぎた終端を塊の位置へ戻す） */
async function refineOriginDiff(rep, repT){
  if (S.view === 'front') return null;      // 正面では原点を使わない
  const sc = rep.sc, Ta = rep.Tv * sc, tH = rep.tHosel, tCur = rep.tFin * sc, tEnd = rep.tEnd;
  const div = tEnd - tCur;
  const trigLong = tH > 0 && rep.runEnd > tH && (rep.runEnd - tH) >= 0.28 * Ta;
  const trigDiv = div >= 0.5 * Ta;
  const trigFall = !!rep.hoselFall && div >= 0.35 * Ta;
  const trigNoH = !(tH > 0) && (div >= 0.2 * Ta || rep.tBrightEnd > 0);
  if (!trigLong && !trigDiv && !trigFall && !trigNoH) return null;
  const tImp = (S.tp != null ? S.tp : S.t0);      // インパクト時刻は S.tp（S.ti という項目はない）
  if (tImp == null || S.dur == null) return null;
  const tB = Math.min(Math.max(0, S.dur - 0.06), tImp + 2.5);      // 比較相手は detectOriginDiff と同じ打球の少し後
  if (tB <= repT + 0.3) return null;
  const gA = await grabGray(repT), gB = await grabGray(tB);
  if (!gA || !gB) { rep.refineDbg = 'unconfirmed'; return null; }      // 未確認なら補正なし（他の候補で試す。診断で不発と区別する）
  const th = rep.th * Math.PI / 180, dx = Math.cos(th), dy = Math.sin(th), nx = -dy, ny = dx;
  const P0x = rep.Gv[0] * sc + nx * rep.off * sc, P0y = rep.Gv[1] * sc + ny * rep.off * sc;
  const smp = (g, x, y) => {
    if (x < 0 || y < 0 || x >= aw - 1 || y >= ah - 1) return 0;
    const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0, i = y0 * aw + x0;
    return (g[i] * (1 - fx) + g[i + 1] * fx) * (1 - fy) + (g[i + aw] * (1 - fx) + g[i + aw + 1] * fx) * fy;
  };
  const pdiff = t => { let sm = 0, nn = 0; for (const a of [-3, 0, 3]) for (const b of [-6, -3, 0, 3, 6]) { sm += Math.abs(smp(gA, P0x + dx * (t + a) + nx * b, P0y + dy * (t + a) + ny * b) - smp(gB, P0x + dx * (t + a) + nx * b, P0y + dy * (t + a) + ny * b)); nn++; } return nn ? sm / nn : 0; };
  const pushMode = trigLong || trigDiv || trigFall;
  const lo = pushMode ? (tH > 0 ? tH : tCur) : Math.max(0.7 * Ta, tCur - 0.35 * Ta);
  let hi = lo;
  if (trigLong) hi = Math.max(hi, rep.runEnd + 0.05 * Ta);
  if (trigDiv || trigFall) hi = Math.max(hi, tEnd + 0.15 * Ta);
  if (trigNoH) hi = Math.max(hi, tCur + 0.45 * Ta);
  rep.refineDbg = `trig=${trigLong?'L':''}${trigDiv?'D':''}${trigFall?'F':''}${trigNoH?'N':''} lo=${Math.round(lo/sc)} hi=${Math.round(hi/sc)} me=${Math.round((rep.massEnd||0)/sc)}`;
  let blob = -1, run = 0, pdMax = 0;
  for (let t = lo; t <= hi; t += 2) { const v = pdiff(t); if (v > pdMax) pdMax = v; if (v >= 34) { if (++run >= 3)      /* 38 では IMG_406（pdMax=37、真のネック約150）が届かなかった */ { blob = t - 4; break; } } else run = 0; }
  rep.refineDbg += ` blob=${blob < 0 ? -1 : Math.round(blob/sc)} pdMax=${Math.round(pdMax)}`;
  if (blob < 0) return null;
  let tHead = blob + 0.065 * Ta;      // 差分の塊の手前縁はヘッドの輪郭の始まりで、ネック（シャフトの入り口）はその少し先にある（参考動画C：輪郭283、ネック約294、T=147）
  if (pushMode) {
    if (blob < lo + 0.08 * Ta) return null;      // 塊が付け根のすぐ先から始まる＝今の付け根で合っている
    // 差分の塊は原則「ヘッド級の幅の暗い帯」の中で始まらなければならない（細い影の線の先にある別の変化は
    // ヘッドではない。2026-11-13-b の歩行による塊はこれで棄却される）。ただし塊が線の終端 e の近傍に
    // ある場合は、帯の終端をわずかに超えていてもヘッドとみなす（IMG_406：塊145、帯の終端約135、e=143。
    // 参考動画G・参考動画H-b も塊が e の近傍にある）
    if (tH > 0 && rep.massEnd > 0 && blob > rep.massEnd + 0.02 * Ta && !(Math.abs(blob - tEnd) <= 0.12 * Ta && blob - rep.massEnd <= 0.25 * Ta)) return null;      // e近傍でも帯の終端から遠い塊は別物（2026-11-13-b：塊約183、帯終端約129、e=193）
    /* 線の終端を上限の基準にできるのは、終端が付け根候補 lo より十分先まで追跡できている
       場合だけ。終端が lo とほぼ同じ位置で止まっている候補では、シャフト追跡も幅方式も
       同じ影の縁で止まっており、終端はヘッドの位置を表していない。その終端で上限を掛けると
       正しい塊を手前へ引き戻す（2026-12-14 実機 参考動画C-b-1W.mov th=39.1 tf=263、リングが
       ヘッド手前に離れた。ローカル候補 t=1.55秒 th=37.8・lo=261・終端264・塊289・帯終端319、
       t=2.07秒 th=38.5・lo=264・終端264・塊285 では cap=2 が塊-0.13T=270/266 へ引き戻すが、
       塊はヘッドの手前縁で正しい付け根は塊+0.065T≈298/295。代表候補 t=1.85秒は終端316 で
       上限に掛からず tf=296 だったため、実機で代表候補がずれると再現する。
       逆に 2026-12-11-b-2026年12月後.MOV は lo=102・終端163、b-1W-4swings.mp4 は
       lo=205・終端273、参考動画H-b-1W-補助線あり.mp4 は lo=151・終端271 と終端が十分先にあり、
       上限は従来どおり効く） */
    const esValid = tEnd > lo + 0.15 * Ta;
    if (esValid && tHead > tEnd + 0.18 * Ta) {
      // 塊が暗い帯の中で始まっている場合は、終端付近までで止める（b-1W-4swings：塊295、終端273、真のネック約265。
      // 候補中央値の原点がシャフト途中まで戻っており、棄却するとそのまま残ってしまう）
      if (rep.massEnd > 0 && blob <= rep.massEnd + 0.02 * Ta) tHead = (blob > tEnd + 0.01 * Ta) ? blob - 0.13 * Ta : tEnd + 0.03 * Ta;
      else return null;      // 線の終端から大きく先の塊は別の変化
    } else if (esValid && tHead > tEnd + 0.03 * Ta) {
      // 押し込み先は線の終端+0.03Tまで（findShaft の tFinal 上限と同じ）。ヘッドが暗いマットに沈む動画では
      // 差分の塊がヘッドの遠縁・ボールで初めて閾値を超え、塊+0.065T がヘッドの外（シャフトの延長方向）へ
      // 出る（2026-12-11-b-2026年12月後.MOV：塊166、終端163、押し込み先171はヘッド下端より下で実機報告。
      // 上限165ではヘッド下端の内側に収まる。69本でこの上限に掛かるのは参考動画H-b-1W-補助線あり tf281→275のみ）
      // ただし塊自体が線の終端より先で始まる場合は、塊はヘッドの手前縁ではなく遠縁・ボールの塊であり、
      // 終端+0.03Tでもネックより先に残る（同動画：ネックtf約155、終端163、上限166では実機で
      // 「変わっていない」と報告された。2026-12-14）。この場合は差分レイの終端インセットと同じ
      // 塊-0.13Tを付け根とする（同動画 tf166→156でネック付近。69本では塊が終端+0.01Tより先なのは
      // b-1W-4swings 塊295/終端273→277、b-1W-ストレート 塊441/終端407→413 で、どちらも従来値と同等。
      // 参考動画H-b-1W-補助線あり 塊272/終端271 はこの条件に掛からず上限275のまま）
      if (blob > tEnd + 0.01 * Ta) { tHead = blob - 0.13 * Ta; rep.refineDbg += ' cap=2'; }
      else { tHead = tEnd + 0.03 * Ta; rep.refineDbg += ' cap=1'; }
    }
  } else {
    if (Math.abs(tHead - tCur) > 0.45 * Ta) return null;
    if (tHead > tCur && tHead < tCur + 0.08 * Ta) return null;      // 少しだけ奥＝今の付け根で合っている
    if (tHead < tCur && tHead > tCur - 0.1 * Ta) return null;
  }
  return [ (P0x + dx * tHead) / sc, (P0y + dy * tHead) / sc ];
}
/* 時間差分チェック（back のみ、疑わしい場合だけ）：表示開始フレーム A=S.start と、クラブが
   アドレス位置から離れたフレーム群 B（テークバック t0+0.30sf / t0+0.55sf、フォロー tp+0.60sf /
   tp+1.20sf、打球後 min(dur-0.06, tp+2.5)。sf=S.slow、インパクトは S.tp）の差分を画素ごとの
   最小値で集約すると、静止したフェンス影・背景が消え、アドレス位置のシャフト／ヘッドだけが
   細いリッジとして残る（2026-12-11 試作 analysis/diff-angle-prototype-20261211.md、全69本計測）。
   2026-11-13-b は現行 th=43.3° が正しく（差分43.8°、34°方向の差分スコアは1.5のみ。従来の
   「真角度34°・真ホーゼル(315,253)」は誤り）、問題は tf=108 がネック tf≈186 より約78px手前なこと。
   refineOriginDiff は塊182を見つけながら massEnd ガードで棄却しているため、差分レイ上の
   連続性を根拠に付け根レスキューで覆す。2026-11-14-b-20261114_055619470 は差分60.7°
   （現行65.6°、実機71.3°）・ネック tf≈140〜150 で角度補正とレスキューの両方が対象。
   front では差分ピークが脚・体の縦エッジ（約80°）に落ちるため実行しない。
   トリガ: ssc≤30 または tf<1.45T または hoselFall（69本中 back 15本程度）。
   角度補正の採用: |Δth|≥2.5° かつ差分スコア≥15 かつ現行角での差分スコアの1.4倍以上 かつ
   ssc≤30（試作では 2022-09-22-102733・2026-11-14-b・b-i-補助線ありの参照用・参考動画I-b-i-c
   の4本。ssc 条件は焼き込み補助線ケース 参考動画H最新スイング集-b-1W-補助線有り ssc=50 の悪化を防ぐ）。
   付け根レスキューの採用: tf<1.45T かつ差分スコア≥15 かつ差分プロファイル終端 end が
   tf+0.35T 以上先（かつ end≤2.6T）。tf_est=end−0.13T（終端近くにボール／ヘッド塊の
   山がある場合は end−0.07T。下のインセット判定参照）へ差分レイ上で O を移す
   （試作では 2026-11-13-b 重複2本 108→194、2026-11-14-b 108→142、IMG_202611091942406 100→143。
   差分スコア下限は試作の20から15へ下げた：解析解像度＋開始フレームの G ではスコアが系統的に
   低く出て、2026-11-14-b は試作25.2→16.7、2022-09-22-102733 は17.6→15.4、b-i-補助線ありの
   参照用は19.8→16.7 だった。tf<1.45T の候補は69本中この4本だけなので、下限を下げても
   他の動画はレスキュー対象にならない）。
   B の位置合わせは既存のブロックマッチング（js/06 buildRef/matchBlocks、関数宣言なので
   ここから呼べる）を縮小画像で流用する。カメラドリフトのある参考動画C-b-1W では位置合わせ
   なしだと差分角度が37.3→38.0°に悪化した（同動画は ssc=36・tf=296 でトリガ対象外）。
   トリガ対象16本で位置合わせ有無を比べると採用判定は16/16一致したが、終端 end は
   位置合わせありの方が素直だった（2026-11-13-b-IMG_0003-trs end316 対 なし475、
   参考動画I-b-i-c 227 対 251、参考動画H-b-1W-補助線あり 282 対 311）ため位置合わせを残す。
   ブロックが取れない・ずれが画面の8%超の場合は位置合わせなし（2022-09-22-102733 は
   ブロック不足で位置合わせなしのまま角度補正が効いた）。 */
async function diffShaftCheck(rep, Ocur, lmAt){
  if (S.view === 'front' || !rep || !Ocur) return null;
  const sc = rep.sc || (aw / S.vw);
  // G・T・dirx は表示開始フレームの姿勢から取る（線が描かれる姿勢そのもの。取れなければ代表候補の値）
  const lm = (lmAt && S.start != null) ? lmAt(S.start) : null;
  let G, Ta, dirx;
  if (lm) {
    const [iw, ii, it, ip] = lm[16][2] >= lm[15][2] ? [16, 20, 22, 18] : [15, 19, 21, 17];
    G = [(lm[iw][0] * 2 + lm[ii][0] + lm[it][0] + lm[ip][0]) / 5 * sc,
         (lm[iw][1] * 2 + lm[ii][1] + lm[it][1] + lm[ip][1]) / 5 * sc];
    Ta = dist(mid(lm[11], lm[12]), mid(lm[23], lm[24])) * sc;
    dirx = lm[0][0] > (lm[23][0] + lm[24][0]) / 2 ? 1 : -1;
  } else if (rep.Gv && rep.Tv) {
    G = [rep.Gv[0] * sc, rep.Gv[1] * sc]; Ta = rep.Tv * sc;
    dirx = S.dirx || (Ocur[0] >= rep.Gv[0] ? 1 : -1);
  } else return null;
  if (!(Ta > 0)) return null;
  const tfCur = Math.hypot(Ocur[0] * sc - G[0], Ocur[1] * sc - G[1]);
  const ssc = rep.ssc || 0;
  if (!(ssc <= 30 || tfCur < 1.45 * Ta || rep.hoselFall)) return null;
  const aT = S.start;
  const sf = S.slow || 1, tp = (S.tp != null ? S.tp : S.t0);
  if (aT == null || S.t0 == null || tp == null || S.dur == null) return null;
  const bTimes = [...new Set([S.t0 + 0.30 * sf, S.t0 + 0.55 * sf, tp + 0.60 * sf, tp + 1.20 * sf,
    Math.min(Math.max(0, S.dur - 0.06), tp + 2.5)].map(t => +t.toFixed(3)))]
    .filter(t => t > aT + 0.05 && t <= S.dur - 0.03);
  if (bTimes.length < 2) return null;
  const gA = await grabGray(aT);
  if (!gA) return null;      // 構えの画が確認できなければ差分チェック自体を行わない
  // 位置合わせ用の縮小画像と基準ブロック（人物の範囲は除外。js/06 の手ブレ補正と同じ考え方）
  const smallOf = g => {
    const w = Math.min(240, aw), h = Math.max(8, Math.round(ah * w / aw)), o = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const sx = Math.min(aw - 1, (x + 0.5) * aw / w), sy = Math.min(ah - 1, (y + 0.5) * ah / h);
      const x0 = Math.floor(sx), y0 = Math.floor(sy), fx = sx - x0, fy = sy - y0;
      const x1 = Math.min(aw - 1, x0 + 1), y1 = Math.min(ah - 1, y0 + 1);
      o[y * w + x] = (g[y0 * aw + x0] * (1 - fx) + g[y0 * aw + x1] * fx) * (1 - fy)
                   + (g[y1 * aw + x0] * (1 - fx) + g[y1 * aw + x1] * fx) * fy;
    }
    return { g: o, w, h };
  };
  let ref = null, sw = 0, sh2 = 0;
  if (S.diffAlign !== false && typeof buildRefGuarded === 'function' && typeof matchBlocks === 'function') {
    try {
      const smA = smallOf(gA); sw = smA.w; sh2 = smA.h;
      let bodySmall = null, ex = 0, ey = 0;
      const lmG = lm || S.setup;
      if (lmG) {
        const idx = [0, 2, 5, 7, 8, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32];
        const xs = idx.map(i => lmG[i][0]), ys = idx.map(i => lmG[i][1]), Tv = Ta / sc;
        bodySmall = { x0: Math.min(...xs) * sw / S.vw, x1: Math.max(...xs) * sw / S.vw,
                      y0: Math.min(...ys) * sh2 / S.vh, y1: Math.max(...ys) * sh2 / S.vh };
        ex = 1.0 * Tv * sw / S.vw; ey = 1.3 * Tv * sh2 / S.vh;
      }
      const r0 = buildRefGuarded(smA.g, sw, sh2, bodySmall, ex, ey).ref;      // 除外範囲が画面全体を覆う場合は広げ分を縮めて背景ブロックを確保する（手ブレ補正と同じ）
      if (r0.blocks.length >= 12) ref = r0;      // 使えるブロックが少なければ位置合わせしない
    } catch (e) { if (e && e.gsaIntakeCancel) throw e; ref = null; }
  }
  const diff = new Float32Array(aw * ah).fill(Infinity);
  const shifts = [];
  let usedB = 0;
  for (const bt of bTimes) {
    const gB = await grabGray(bt);
    if (!gB) { shifts.push('unconf'); continue; }      // 未確認の比較相手は除外する（古い画で差分を消さない）
    // 提示遅れで B が A（構え）と同じ画のまま残ると、画素ごとの最小値集約で差分全体が
    // 消えて角度補正・付け根レスキューが不発になる。A との平均差が極小の B は除外する
    { let sm = 0, nn = 0;
      for (let i = 0; i < gA.length; i += 97) { sm += Math.abs(gA[i] - gB[i]); nn++; }
      if (nn && sm / nn < 1.0) { shifts.push('same'); continue; } }
    usedB++;
    let dxa = 0, dya = 0, aligned = false;
    if (ref) {
      try {
        const smB = smallOf(gB), r = matchBlocks(ref, smB.g);
        if (r.dxs.length >= 3) {
          const mdx = median(r.dxs), mdy = median(r.dys);
          if (Math.abs(mdx) <= 0.08 * sw && Math.abs(mdy) <= 0.08 * sh2) {
            dxa = mdx * aw / sw; dya = mdy * ah / sh2; aligned = true;
          }
        }
      } catch (e) { if (e && e.gsaIntakeCancel) throw e; /* 位置合わせできなければそのまま差分を取る */ }
    }
    shifts.push(aligned ? Math.round(dxa / sc) + ',' + Math.round(dya / sc) : 'x');
    // B を A に位置合わせして |A-B| を取り、画素ごとの最小値で集約する（全ての B で変化した画素だけが残る）
    for (let y = 0; y < ah; y++) {
      const yy = Math.min(ah - 1, Math.max(0, y + dya)), y0 = Math.floor(yy), fy = yy - y0, y1 = Math.min(ah - 1, y0 + 1);
      for (let x = 0; x < aw; x++) {
        const xx = Math.min(aw - 1, Math.max(0, x + dxa)), x0 = Math.floor(xx), fx = xx - x0, x1 = Math.min(aw - 1, x0 + 1);
        const v = (gB[y0 * aw + x0] * (1 - fx) + gB[y0 * aw + x1] * fx) * (1 - fy)
                + (gB[y1 * aw + x0] * (1 - fx) + gB[y1 * aw + x1] * fx) * fy;
        const d = Math.abs(gA[y * aw + x] - v), i = y * aw + x;
        if (d < diff[i]) diff[i] = d;
      }
    }
  }
  if (usedB < 2) return null;      // 使える比較フレームが足りなければ、誤った差分で判定せず補正なしにする
  const bil = (x, y) => {
    if (x < 1 || y < 1 || x >= aw - 2 || y >= ah - 2) return NaN;
    const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = y0 * aw + x0;
    return diff[i] * (1 - fx) * (1 - fy) + diff[i + 1] * fx * (1 - fy) + diff[i + aw] * (1 - fx) * fy + diff[i + aw + 1] * fx * fy;
  };
  const ks = [Math.max(3, Math.round(aw * 0.0035)), Math.max(4, Math.round(aw * 0.006)), Math.max(5, Math.round(aw * 0.009))];
  const ridge = (px, py, nx, ny) => {
    const c0 = bil(px, py), c1 = bil(px - nx, py - ny), c2 = bil(px + nx, py + ny);
    if (isNaN(c0 + c1 + c2)) return 0;
    const cmin = Math.min(c0, c1, c2), cmax = Math.max(c0, c1, c2);
    let best = 0;
    for (const k of ks) {
      const a = bil(px + k * nx, py + k * ny), b = bil(px - k * nx, py - k * ny);
      if (isNaN(a + b)) continue;
      best = Math.max(best, Math.min(a, b) - cmin, cmax - Math.max(a, b));
    }
    return best;
  };
  // 角度走査：G から th=20〜82°（findShaft と同じ th 定義。dirx=-1 では dx が負になる）、
  // オフセット ±0.12T、t=0.55〜2.3T 区間の ridge 平均（50でクリップ）が最大のレイ
  const dt = Math.max(1.5, Ta / 160), offStep = Math.max(1, Ta / 60);
  const scoreRay = (th, off) => {
    const rad = th * Math.PI / 180, dx = dirx * Math.cos(rad), dy = Math.sin(rad), nx = -dy, ny = dx;
    const sx = G[0] + nx * off, sy = G[1] + ny * off;
    let sm = 0, nn = 0;
    for (let t = 0.55 * Ta; t <= 2.3 * Ta; t += dt) { sm += Math.min(ridge(sx + dx * t, sy + dy * t, nx, ny), 50); nn++; }
    return nn ? sm / nn : 0;
  };
  const bestAtTh = th => {
    let b = null;
    for (let off = -0.12 * Ta; off <= 0.12 * Ta + 1e-9; off += offStep) {
      const v = scoreRay(th, off);
      if (!b || v > b.sc) b = { sc: v, th, off };
    }
    return b;
  };
  let best = null;
  for (let th = 20; th <= 82.001; th += 0.5) { const b = bestAtTh(th); if (!best || b.sc > best.sc) best = b; }
  if (!best) return null;
  for (let th = best.th - 0.5; th <= best.th + 0.501; th += 0.1) {
    if (th < 20 || th > 82) continue;
    for (let off = best.off - offStep; off <= best.off + offStep + 1e-9; off += Math.max(0.5, offStep / 4)) {
      const v = scoreRay(th, off);
      if (v > best.sc) best = { sc: v, th, off };
    }
  }
  const curBest = bestAtTh(rep.th);
  const dth = best.th, dsc = best.sc, dcur = curBest ? curBest.sc : 0;
  // 差分プロファイル：差分レイ上で法線 ±3px（動画px換算）平均、約0.04T の半窓で平滑化し、
  // p≥6 が続く最後の t（0.5T までの途切れを許容）を終端 end とする。閾値は試作の8から6へ
  // 下げた：解析解像度ではプロファイル振幅が低く出て、IMG_202611091942406 は p≥8 だと
  // 終端94（真のネック約150の手前）で止まり、ヘッド塊までの途切れが0.5Tを超えてレスキューが
  // 不発になった。p≥6 ではシャフト区間が長く続き、途切れ許容の範囲でヘッド塊に接続する
  // 2026-11-13-b は影帯横断で t116〜128 が1〜4に低下した後 t186〜198 にヘッド塊54〜94があり、
  // 途切れ許容が無いと終端が影帯で止まる。2026-11-14-b は白帯 t114〜132 で0〜4に途切れた先の
  // ボール／ヘッド塊 t138〜150 まで届く必要がある
  const rad = dth * Math.PI / 180, dx = dirx * Math.cos(rad), dy = Math.sin(rad), nx = -dy, ny = dx;
  const P0x = G[0] + nx * best.off, P0y = G[1] + ny * best.off;
  const dtP = Math.max(1, Ta / 100), prof = [];
  for (let t = 0; t <= 2.75 * Ta; t += dtP) {
    let sm = 0, nn = 0;
    for (const b of [-3, -1.5, 0, 1.5, 3]) {
      const v = bil(P0x + dx * t + nx * b * sc, P0y + dy * t + ny * b * sc);
      if (!isNaN(v)) { sm += v; nn++; }
    }
    prof.push({ t, v: nn ? sm / nn : 0 });
  }
  const wHalf = Math.max(1, Math.round(0.04 * Ta / dtP));
  const profSm = prof.map((p, i) => {
    let sm = 0, nn = 0;
    for (let j = Math.max(0, i - wHalf); j <= Math.min(prof.length - 1, i + wHalf); j++) { sm += prof[j].v; nn++; }
    return nn ? sm / nn : 0;
  });
  let end = -1, lowSince = -1;
  for (let i = 0; i < prof.length; i++) {
    if (prof[i].t < 0.5 * Ta) continue;
    const v = profSm[i];
    if (v >= 6) end = prof[i].t;
    else if (end >= 0 && prof[i].t - end > 0.5 * Ta) break;
    // 深い途切れ（p<2）が0.3T超続いたら、そこから先はシャフト／ヘッドではなく影等の別の変化とみなす。
    // IMG_202611091942406 はヘッド塊（t≈147〜154）の先に影の塊（t≈190）があり、浅い途切れの
    // 連鎖で終端が192まで延びて tf=181（真≈150）に行き過ぎた。影帯・白帯の途切れは深くても短い
    // （2026-11-13-b は約0.07T、2026-11-14-b は約0.17T）ため、この条件では切れない
    if (v < 2) { if (lowSince < 0) lowSince = prof[i].t; }
    else lowSince = -1;
    if (end >= 0 && lowSince >= 0 && prof[i].t - lowSince > 0.3 * Ta) break;
  }
  /* 終端 end から付け根までのインセットは通常0.13T（back 39本で end−現行tf の中央値。
     ヘッド遠縁・ボール・影の分だけ end が奥に出る）。ただし終端のすぐ手前に差分の山
     （ボール／ヘッド塊）があり、その山へ向けてプロファイルが立ち上がっている場合は、
     end は塊の遠縁で付け根は山の位置に近いため、インセットを0.07Tに縮める
     （2026-12-12、2026-11-14-b-20261114_055619470.mov 実機 tf=124・dend=136 で
     リングがヘッドの付け根から少し離れた。実フレーム計測では付け根 tf≈131、差分プロファイルの
     山は t≈132・値19、end=137。同じ形は IMG_202611091942406.MOV（山147・end150・真≈150）、
     2022-09-22-102733.mp4（山261・end273・真≈275）、b-i-補助線ありの参照用.mov（山115・end120）。
     逆に 2026-11-13-b-2026年11月後.mov は山191・end204・ネック≈186 で山が終端から遠く、
     参考動画I-b-i-c.mp4 は終端近くに山が無いため、どちらも従来の0.13Tのまま） */
  let inset = 0.13 * Ta;
  if (end > 0) {
    let pkT = -1, pkV = 0, baseV = null;
    for (let i = 0; i < prof.length; i++) {
      if (baseV == null && prof[i].t >= end - 0.25 * Ta) baseV = profSm[i];
      if (prof[i].t >= end - 0.25 * Ta && prof[i].t <= end && profSm[i] > pkV) { pkV = profSm[i]; pkT = prof[i].t; }
    }
    if (pkV >= 8 && pkT >= end - 0.12 * Ta && baseV != null && baseV <= 0.7 * pkV) inset = 0.07 * Ta;
  }
  let tfEst = end >= 0 ? end - inset : -1;
  const angAdopt = Math.abs(dth - rep.th) >= 2.5 && dsc >= 15 && dsc >= 1.4 * dcur && ssc <= 30;
  const rescue = tfCur < 1.45 * Ta && dsc >= 15 && end >= tfCur + 0.35 * Ta && end <= 2.6 * Ta;
  /* 採用時の行き過ぎ防止：差分終端 end はヘッド遠縁・ボール・マットまで伸びることがあり、
     インセット（0.07〜0.13T）だけでは付け根を過ぎる。独立に測った線の終端 rep.tEnd を
     上限の基準にする（findShaft の tFinal・refineOriginDiff と同じ終端+0.03T）。
     さらに救済で end が線の終端より0.18T超先まで伸びている場合は、end はヘッドではなく
     その先のボール・マットの遠縁であり、線の終端自体もヘッド内へ入り込んでいるため、
     終端-0.07Tまで戻す（2026-12-14 実機 2026-12-11-b-2026年12月後.MOV：refineOriginDiff が
     実機で効かず短い付け根のまま救済が発火し tf=176 でリングがヘッド右下のマット上に出た。
     ローカル強制実行では ctf=99・dend=182・線の終端163・T≈79 で dtf=171、ネックは tf≈155。
     上限163-0.07T≈157 でネック付近に収まる。69本で救済が発火する
     2026-11-13-b-2026年11月後.mov（dend204・終端193）・
     2026-11-14-b-20261114_055619470.mov（137・126）・IMG_202611091942406.MOV（150・143）は
     いずれも超過0.13T以下でこの強い上限には掛からず、通常上限でも最大1pxの変化）。
     採用されない場合の dtf 診断値は従来どおり変えない。なお線の終端が現行の付け根より
     手前にある候補（参考動画C-b-1W.mov の候補 t=1.55秒 終端264 対 付け根約296 のように
     追跡が影の縁で止まったもの）では終端は上限の基準にならないため上限を掛けない。
     69本で dd が採用される動画は全て終端が現行 tf より先にあり、この条件で変わらない */
  let dcap = 0;
  if ((rescue || angAdopt) && tfEst > 0 && rep.tEnd > tfCur) {
    const farEnd = rescue && end > rep.tEnd + 0.18 * Ta;
    let cap = farEnd ? rep.tEnd - 0.07 * Ta : rep.tEnd + 0.03 * Ta;
    if (rescue) cap = Math.max(cap, tfCur);      // 救済で現行の付け根より手前へは戻さない
    if (tfEst > cap) { tfEst = cap; dcap = farEnd ? 2 : 1; }
  }
  let O = null, up = null, tfNew = null;
  if (rescue || angAdopt) {
    // 付け根は差分レイ上の終端推定を優先する（2022-09-22-102733 は終端291−0.13T≈266 が
    // 真ネック約275に最も近く、現行 tf=311 の維持は行き過ぎ）。終端が妥当範囲外なら現行 tf を維持する
    const tNew = (rescue || (end > 0 && end <= 2.6 * Ta && tfEst >= 0.9 * Ta)) ? tfEst : tfCur;
    O = [(P0x + dx * tNew) / sc, (P0y + dy * tNew) / sc];
    tfNew = Math.round(Math.hypot(O[0] - G[0] / sc, O[1] - G[1] / sc));
    if (angAdopt) up = [-dx, -dy];
  }
  const dbg = `dth=${dth.toFixed(1)} dsc=${dsc.toFixed(1)} dcur=${dcur.toFixed(1)} doff=${Math.round(best.off / sc)}`
    + ` dend=${end < 0 ? -1 : Math.round(end / sc)} dtf=${tfEst < 0 ? -1 : Math.round(tfEst / sc)}`
    + ` cth=${rep.th.toFixed(1)} ctf=${Math.round(tfCur / sc)} ang=${angAdopt ? 1 : 0} res=${rescue ? 1 : 0}${dcap ? ' dcap=' + dcap : ''} sh=${shifts.join('/')}`;
  return { O, up, dbg, th: angAdopt ? +dth.toFixed(1) : null, tf: tfNew, changed: !!(O || up) };
}
/* 原点 O を固定したまま、シャフトラインの角度だけを付け根側の区間で再フィットする。
   候補フレームの中央値角度は移動フレームや影に引かれて1〜2°偏ることがあり、原点が合っていても
   ラインがシャフトから離れる（参考動画E-b・参考動画F-b は約2°急、参考動画D-b-SW は差分検出で
   角度を測っておらず約2°緩い）。O からグリップ方向へ 0.25tf〜0.9tf の区間で線らしさを評価し、
   ±3°以内で1%以上良くなる角度があれば採用する */
async function refitShaftAngle(O, up0, repT, sc, tf){
  if (!O || !up0 || !(tf > 0)) return null;
  const g = await grabGray(repT);
  if (!g) return null;      // 未確認の画では角度を直さない
  const bil = (x, y) => {
    if (x < 1 || y < 1 || x >= aw - 2 || y >= ah - 2) return NaN;
    const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = y0 * aw + x0;
    return g[i] * (1 - fx) * (1 - fy) + g[i + 1] * fx * (1 - fy) + g[i + aw] * (1 - fx) * fy + g[i + aw + 1] * fx * fy;
  };
  const ks = [Math.max(3, Math.round(aw * 0.0035)), Math.max(4, Math.round(aw * 0.006)), Math.max(5, Math.round(aw * 0.009))];
  const ridge = (px, py, nx, ny) => {
    const c0 = bil(px, py), c1 = bil(px - nx, py - ny), c2 = bil(px + nx, py + ny);
    if (isNaN(c0 + c1 + c2)) return 0;
    const cmin = Math.min(c0, c1, c2), cmax = Math.max(c0, c1, c2);
    let best = 0;
    for (const k of ks) {
      const a = bil(px + k * nx, py + k * ny), b = bil(px - k * nx, py - k * ny);
      if (isNaN(a + b)) continue;
      best = Math.max(best, Math.min(a, b) - cmin, cmax - Math.max(a, b));
    }
    return best;
  };
  const Ox = O[0] * sc, Oy = O[1] * sc, tfA = tf * sc;
  const score = ang => {
    const dx = Math.cos(ang), dy = Math.sin(ang), nx = -dy, ny = dx;
    let sm = 0, nn = 0;
    for (let t = 0.25 * tfA; t <= 0.9 * tfA; t += Math.max(2, 0.02 * tfA)) { sm += Math.min(ridge(Ox + dx * t, Oy + dy * t, nx, ny), 50); nn++; }
    return nn ? sm / nn : 0;
  };
  const a0 = Math.atan2(up0[1], up0[0]);
  const base = score(a0);
  let bestA = a0, bestS = base;
  for (let d = -3; d <= 3.0001; d += 0.25) {
    if (Math.abs(d) < 0.01) continue;
    const a = a0 + d * Math.PI / 180, v = score(a);
    if (v > bestS) { bestS = v; bestA = a; }
  }
  S.refitDbg = `base=${base.toFixed(1)} best=${bestS.toFixed(1)} d=${((bestA - a0) * 180 / Math.PI).toFixed(2)}`;
  if (bestA !== a0 && bestS >= base * 1.01 && base > 3) return [Math.cos(bestA), Math.sin(bestA)];
  return null;
}
async function detectOrigin(){
  // シャフトは細いので、長辺が1000px未満の動画は、長辺1280pxに拡大した画像で探す（姿勢推定の画像サイズには影響させない）
  const keep = [aw, ah], mx = Math.max(S.vw, S.vh);
  if (mx < 1000) { const sc = 1280 / mx; aw = Math.round(S.vw * sc); ah = Math.round(S.vh * sc); an.width = aw; an.height = ah; }
  try { return await detectOriginInner(); }
  finally { aw = keep[0]; ah = keep[1]; an.width = aw; an.height = ah; }
}
async function detectOriginInner(){
  S.shaftUp = null; S.Odbg = null; S.OrepT = null;
  try {
    // 構えの画像は1枚だけに頼らない：複数の候補時刻で探し、「互いに一致する検出の集まり」の中央値を採る。
    // 構えで静止しているフレーム同士は角度・付け根が一致するが、テイクバックが始まったフレーム（手はまだ
    // 静かでもヘッドは回り始める）は検出がばらつき、単純な中央値はそちらに引きずられる（t0 の推定が
    // わずかに遅いだけで、候補の半分が動き始めのフレームになる）。一致する集まりの方が正しい構えの検出
    // 候補は「表示開始フレーム S.start」付近を主に使う：S.start は区間の定義上かならず構えの姿勢であり、
    // 線もその姿勢に合わせて描かれる。t0 やセットアップ窓は推定が遅れるとテイクバック初期に掛かる
    const st = (S.setupT != null ? S.setupT : S.t0 - 0.35);
    const s0 = (S.start != null ? S.start : addrTime(0.12));
    const times = [...new Set([s0, s0 + 0.3, s0 + 0.6, addrTime(0.12), Math.max(0, S.t0 - 0.12)].map(t => +Math.max(0, t).toFixed(2)))];
    const lmAt = t => {
      if (!S.F2 || !S.F2.length) return null;
      let bestF = null, bd = 1e9;
      for (const f of S.F2) { const d = Math.abs(f.t - t); if (d < bd) { bd = d; bestF = f; } }
      return bd <= 0.35 ? bestF.lm : null;
    };
    const ok = [], okT = [];
    for (const t of times) {
      try {      // 1候補の取得・検出で例外が出ても、残りの候補を試す（全候補を捨てて差分方式へ落とさない）
        const gg = await grabGray(t); if (!gg) continue;      // 未確認候補は棄却し、他の候補で判定する
        const r = findShaft(gg, lmAt(t));
        if (r && ((r.mean >= 12 && r.len >= 0.8) || (r.mean >= 15 && r.len >= 0.55))) { ok.push(r); okT.push(t); }
      } catch (e) { if (e && e.gsaIntakeCancel) throw e; /* この候補は捨てて次へ */ }
    }
    if (ok.length) {
      let use = ok;
      if (ok.length >= 3) {
        let bestCl = null, bestKey = null;
        for (let i = 0; i < ok.length; i++) {
          const r = ok[i];
          const cl = ok.filter(q => Math.abs(q.th - r.th) <= 5 && Math.hypot(q.O[0] - r.O[0], q.O[1] - r.O[1]) <= 0.15 * (S.T || 150));
          const key = [cl.length, -Math.min(...cl.map(q => okT[ok.indexOf(q)]))];
          if (!bestKey || key[0] > bestKey[0] || (key[0] === bestKey[0] && key[1] > bestKey[1])) { bestCl = cl; bestKey = key; }
        }
        if (bestCl && bestCl.length >= 2 && bestCl.length < ok.length) use = bestCl;
      }
      const med = arr => { const s = [...arr].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
      let O = [med(use.map(r => r.O[0])), med(use.map(r => r.O[1]))];
      let up = [med(use.map(r => r.up[0])), med(use.map(r => r.up[1]))];
      const un = Math.hypot(up[0], up[1]) || 1; up = [up[0] / un, up[1] / un];
      const rep = use[Math.floor(use.length / 2)];
      S.Odbg = { mean: +rep.mean.toFixed(1), len: +rep.len.toFixed(2), th: +rep.th.toFixed(1), prior: !!rep.usedPrior, ssc: +(rep.ssc || 0).toFixed(0), ths: ok.map(r => +r.th.toFixed(1)).join('/'), G: rep.Gv ? rep.Gv.map(v => Math.round(v)).join(',') : '', Tv: rep.Tv ? Math.round(rep.Tv) : 0, hs: rep.tHosel != null && rep.sc ? Math.round(rep.tHosel / rep.sc) : -1, es: rep.tEnd != null && rep.sc ? Math.round(rep.tEnd / rep.sc) : -1, off: rep.off != null ? Math.round(rep.off) : 0, tf: rep.tFin != null ? Math.round(rep.tFin) : 0, fall: !!rep.hoselFall, be: rep.tBrightEnd > 0 && rep.sc ? Math.round(rep.tBrightEnd / rep.sc) : -1, pr: rep.tPrior != null && rep.sc ? Math.round(rep.tPrior / rep.sc) : -1, wd: rep.wDark || 0, wb: rep.wBright || 0 };
      S.Oauto = true; S.Onote = '自動検出（シャフトの付け根）'; S.shaftUp = up; S.OrepT = okT[ok.indexOf(rep)];      // 付け根を検出したフレームの時刻（基準フレーム座標への変換に使う）
      // 付け根の先に長い暗い帯が続いている場合（影の縁で止まった疑い）は、差分でヘッドの実位置に直す。
      // 代表候補1つだけで判定すると、その候補で差分の塊が棄却・不発だった場合に、他の候補では
      // 直せる場合でも未補正のまま残る（参考動画C-b-1W.mov 実機 tf=261。ローカルでは候補7時刻
      // すべて tf=287〜298 に直る）。代表候補で直らなければ、集まりの他の候補でも順に試す。
      // 成功した候補の時刻を OrepT に合わせる（原点はそのフレームの座標のため）
      let rdDbg = null;
      try {
        const repIdx = use.indexOf(rep);
        const order = use.map((r, i) => i).sort((a, b) => Math.abs(a - repIdx) - Math.abs(b - repIdx) || a - b);
        for (const ci of order) {
          const cand = use[ci], candT = okT[ok.indexOf(cand)];
          let O2 = null;
          try { O2 = await refineOriginDiff(cand, candT); } catch (e) { if (e && e.gsaIntakeCancel) throw e; O2 = null; }
          if (cand.refineDbg) rdDbg = cand.refineDbg + (ci === repIdx ? '' : ' retry=' + candT);
          // 代表候補で補正自体が発火しなかった場合でも、他の候補では発火することがある
          // （トリガ条件は候補ごとの帯・乖離で決まるため）。発火しない候補は
          // refineOriginDiff が画像取得前に戻るので、全候補を試しても余分な取得は起きない
          if (O2) {
            O = O2; S.OrepT = candT;
            if (S.Odbg) { const tf2 = Math.round(Math.hypot(O[0] - cand.Gv[0], O[1] - cand.Gv[1])); S.Odbg.tf = tf2; S.Odbg.hs = tf2; }
            break;
          }
        }
      } catch (e) { if (e && e.gsaIntakeCancel) throw e; /* 差分で直せなければシャフト検出の結果を使う */ }
      if (S.Odbg && rdDbg) S.Odbg.rd = rdDbg;
      if (S.Odbg && rep.aDbg) S.Odbg.ad = rep.aDbg;
      if (S.view !== 'front') {
        try {
          const up2 = await refitShaftAngle(O, up, S.OrepT != null ? S.OrepT : okT[ok.indexOf(rep)], rep.sc, Math.hypot(O[0] - rep.Gv[0], O[1] - rep.Gv[1]));
          if (up2) S.shaftUp = up2;
        } catch (e) { if (e && e.gsaIntakeCancel) throw e; /* 角度を直せなければ候補中央値の角度を使う */ }
        if (S.Odbg && S.refitDbg) S.Odbg.fd = S.refitDbg;
        // 時間差分チェック（back のみ、疑わしい場合だけ内部で判定）。角度再フィットの後に置き、
        // 採用された差分角度を再フィットが引き戻さないようにする。O が差分レイへ移った場合は
        // 開始フレームの座標になるため、基準フレーム変換用の時刻も S.start に合わせる
        try {
          const dc = await diffShaftCheck(rep, O, lmAt);
          // 2026-12-12 のスクショ2件は旧ビルド2026.12.11.18.48（dd表示なし）で撮られており、
          // 「時間差分チェックが不発」なのか「旧ビルド」なのか診断だけでは切り分けにくかった。
          // back では不発（トリガ外・条件不足）でも dd[skip] を必ず残し、新ビルドで実行された
          // ことと不発であることが診断表示から分かるようにする（検出結果自体は変えない）
          if (!dc && S.Odbg) S.Odbg.dd = 'skip';
          if (dc) {
            if (dc.O) O = dc.O;
            if (dc.up) S.shaftUp = dc.up;
            if (dc.changed) S.OrepT = S.start;
            if (S.Odbg) {
              S.Odbg.dd = dc.dbg;
              if (dc.th != null) S.Odbg.th = dc.th;
              if (dc.tf != null) { S.Odbg.tf = dc.tf; S.Odbg.hs = dc.tf; }
            }
          }
        } catch (e) { if (e && e.gsaIntakeCancel) throw e;
          /* 差分で直せなければシャフト検出の結果を使う。例外も診断に残す（2026-12-12、
             2026-11-13-b-2026年11月後.mov と 2026-11-14-b-20261114_055619470.mov の
             実機確認で、不発と例外を切り分けられるようにするため） */
          if (S.Odbg) S.Odbg.dd = 'err:' + String(e && e.message || e).slice(0, 60);
        }
      }
      return O;
    }
    S.Odbg = null;
  } catch (e) { if (e && e.gsaIntakeCancel) throw e; console.warn('shaft detect failed', e); }
  S.OrepT = addrTime(0.15);                     // 差分方式の付け根はこの時刻のフレームの座標
  const Od = await detectOriginDiff();          // シャフトが見つからないときは従来の差分方式
  if (S.view !== 'front' && S.Oauto && Od && S.setup) {
    // 差分方式ではシャフト角度を測っていないため、ライン方向は手元への方向で代用されてずれる。
    // 原点を固定して角度だけ再フィットする（参考動画D-b-SW）
    try {
      const lm = S.setup;
      const [iw, ii, it, ip] = lm[16][2] >= lm[15][2] ? [16, 20, 22, 18] : [15, 19, 21, 17];
      const W = [(lm[iw][0] * 2 + lm[ii][0] + lm[it][0] + lm[ip][0]) / 5, (lm[iw][1] * 2 + lm[ii][1] + lm[it][1] + lm[ip][1]) / 5];
      const dv = [W[0] - Od[0], W[1] - Od[1]], dn = Math.hypot(dv[0], dv[1]) || 1;
      const up2 = await refitShaftAngle(Od, [dv[0] / dn, dv[1] / dn], S.OrepT, aw / S.vw, dn);
      if (up2) S.shaftUp = up2;
    } catch (e) { if (e && e.gsaIntakeCancel) throw e; /* 角度を測れなければ従来どおり手元方向で描く */ }
  }
  return Od;
}


/* ---------------- 人物シルエット：頭の最上部・お尻の最後部を実測する ---------------- */
function maskToArray(m){
  const c = document.createElement('canvas'); c.width = aw; c.height = ah;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(m, 0, 0, aw, ah);
  const d = x.getImageData(0, 0, aw, ah).data;
  let rmin = 255, rmax = 0, amin = 255, amax = 0;
  for (let i=0; i<d.length; i+=16) { rmin = Math.min(rmin, d[i]); rmax = Math.max(rmax, d[i]); amin = Math.min(amin, d[i+3]); amax = Math.max(amax, d[i+3]); }
  const useR = (rmax - rmin) >= (amax - amin);
  const lo = useR ? rmin : amin, hi = useR ? rmax : amax, th = (lo + hi) / 2, off = useR ? 0 : 3;
  const out = new Uint8Array(aw*ah);
  if (hi - lo < 40) return null;
  for (let i=0, j=0; i<d.length; i+=4, j++) out[j] = d[i+off] > th ? 1 : 0;
  return out;
}
function edgeProfile(gray, cx0, cx1, ya, yb, d, sg){
  // 画像を少しぼかし、各行の「上下の明るさの差」の平均（横方向のエッジの強さ）を返す
  const r = Math.max(1, Math.ceil(sg*2.5));
  const X0 = Math.max(0, cx0 - r), X1 = Math.min(aw-1, cx1 + r), Y0 = Math.max(0, ya - d - r), Y1 = Math.min(ah-1, yb + d + r);
  const W = X1 - X0 + 1, H = Y1 - Y0 + 1;
  const kern = []; let ks = 0;
  for (let i=-r;i<=r;i++) { const v = Math.exp(-i*i/(2*sg*sg)); kern.push(v); ks += v; }
  for (let i=0;i<kern.length;i++) kern[i] /= ks;
  const tmp = new Float32Array(W*H), out = new Float32Array(W*H);
  for (let y=0;y<H;y++) for (let x=0;x<W;x++) { let a = 0; for (let i=-r;i<=r;i++) { const xx = Math.min(W-1, Math.max(0, x+i)); a += kern[i+r]*gray[(Y0+y)*aw + X0 + xx]; } tmp[y*W+x] = a; }
  for (let y=0;y<H;y++) for (let x=0;x<W;x++) { let a = 0; for (let i=-r;i<=r;i++) { const yy = Math.min(H-1, Math.max(0, y+i)); a += kern[i+r]*tmp[yy*W+x]; } out[y*W+x] = a; }
  const res = [];
  for (let y=ya; y<=yb; y++) {
    let a = 0, n = 0;
    for (let x=cx0; x<cx1; x++) { const y1 = y + d - Y0, y0 = y - d - Y0, xx = x - X0; if (y1 < 0 || y1 >= H || y0 < 0 || y0 >= H) continue; a += Math.abs(out[y1*W+xx] - out[y0*W+xx]); n++; }
    res.push(n ? a / n : 0);
  }
  return res;
}
function silMeasures(sil, lm, gray){
  const s = aw / S.vw;
  const SM = mid(lm[11], lm[12]), HM = mid(lm[23], lm[24]);
  const T = dist(SM, HM) * s;
  const nose = [lm[0][0]*s, lm[0][1]*s], hm = [HM[0]*s, HM[1]*s];
  const dirx = nose[0] > hm[0] ? 1 : -1;
  // マスクの飛び地ノイズ除去：腰の点を含む連結成分（なければ最大の成分）だけを残す（半解像度でラベリング）。
  // 画面収録動画などでは頭の上にマスクの飛び地が残り、頭の線が上にずれるため
  let silF = sil;
  {
    const hw = Math.ceil(aw / 2), hh = Math.ceil(ah / 2);
    const small = new Uint8Array(hw * hh);
    for (let y = 0; y < hh; y++) for (let x = 0; x < hw; x++) {
      let v = 0;
      for (let dy2 = 0; dy2 < 2 && !v; dy2++) for (let dx2 = 0; dx2 < 2 && !v; dx2++) {
        const X = x * 2 + dx2, Y = y * 2 + dy2;
        if (X < aw && Y < ah && sil[Y * aw + X]) v = 1;
      }
      small[y * hw + x] = v;
    }
    const lab = new Int32Array(hw * hh).fill(-1);
    const hx = Math.round(hm[0] / 2), hy = Math.round(hm[1] / 2);
    let seedLab = -1, bestLab = -1, bestCnt = 0, nLab = 0;
    for (let i = 0; i < small.length; i++) {
      if (!small[i] || lab[i] >= 0) continue;
      const stack = [i]; lab[i] = nLab; let cnt = 0, hasSeed = false;
      while (stack.length) {
        const p = stack.pop(); cnt++;
        const px2 = p % hw, py2 = (p / hw) | 0;
        if (px2 === hx && py2 === hy) hasSeed = true;
        if (px2 > 0 && small[p - 1] && lab[p - 1] < 0) { lab[p - 1] = nLab; stack.push(p - 1); }
        if (px2 < hw - 1 && small[p + 1] && lab[p + 1] < 0) { lab[p + 1] = nLab; stack.push(p + 1); }
        if (py2 > 0 && small[p - hw] && lab[p - hw] < 0) { lab[p - hw] = nLab; stack.push(p - hw); }
        if (py2 < hh - 1 && small[p + hw] && lab[p + hw] < 0) { lab[p + hw] = nLab; stack.push(p + hw); }
      }
      if (hasSeed) seedLab = nLab;
      if (cnt > bestCnt) { bestCnt = cnt; bestLab = nLab; }
      nLab++;
    }
    const keep = seedLab >= 0 ? seedLab : bestLab;
    if (keep >= 0) {
      silF = new Uint8Array(aw * ah);
      for (let y = 0; y < ah; y++) for (let x = 0; x < aw; x++) {
        if (sil[y * aw + x] && lab[(y >> 1) * hw + (x >> 1)] === keep) silF[y * aw + x] = 1;
      }
    }
  }
  const at = (x, y) => (x >= 0 && y >= 0 && x < aw && y < ah) ? silF[(y|0)*aw + (x|0)] : 0;
  // 頭の最上部：鼻の周囲の列で、上から見て最初にシルエットが現れる行。ただしマスクのノイズ（飛び地）で上に飛ばないよう、その行だけでなく少し下の行にもシルエットが続いていることを条件にする
  let headTop = null;
  const x0 = Math.round(nose[0] - 0.40*T), x1 = Math.round(nose[0] + 0.40*T);
  const rowCnt = yy => { if (yy < 0 || yy >= ah) return 0; let c = 0; for (let x = x0; x <= x1; x++) c += at(x, yy); return c; };
  const thrRow = Math.max(5, 0.07*T);
  for (let y = Math.max(0, Math.round(nose[1] - 1.0*T)); y <= nose[1]; y++) {
    if (rowCnt(y) >= thrRow && rowCnt(y + 2) >= thrRow && rowCnt(y + 4) >= thrRow && rowCnt(y + 6) >= thrRow) { headTop = y; break; }
  }
  if (headTop === null) for (let y = Math.max(0, Math.round(nose[1] - 1.0*T)); y <= nose[1]; y++) { if (rowCnt(y) >= thrRow) { headTop = y; break; } }
  // お尻の最後部：腰の高さの帯で、背中側から見て最初にシルエットが現れる列（の最も外側）
  let rear = null;
  const yA = Math.round(hm[1] - 0.22*T), yB = Math.round(hm[1] + 0.28*T);
  const rearEdge = {};      // 行ごとの後端（衣服突出の判定に使う）
  for (let y = yA; y <= yB; y++) {
    for (let k = Math.round(0.9*T); k >= 0; k--) {
      const x = hm[0] - dirx*k;
      if (at(x, y) && at(x + dirx, y) && at(x + 2*dirx, y)) { rearEdge[y] = x; rear = rear === null ? x : (dirx > 0 ? Math.min(rear, x) : Math.max(rear, x)); break; }
    }
  }
  if (rear !== null) {
    // 衣服の突出（ベストの裾など）が臀部より外に出ている場合は、その尖端ではなく直下の臀部端を採る。
    // 条件は複合：最外端を支持する行が少なく（<0.10T）、極端部が腰より上だけにあり、直下で大きく
    // 内側へ跳ぶ（IMG_3866：ベスト裾384、臀部約400。支持行数だけでは正常例 IMG_3856 も小さいため単独では判定しない）
    const tol = Math.max(1.5, 0.01 * T);
    const supRows = Object.keys(rearEdge).map(Number).filter(y => dirx * (rearEdge[y] - rear) <= tol);
    if (supRows.length < 0.10 * T && supRows.length) {
      const yLast = Math.max(...supRows);
      if (yLast < hm[1]) {
        const below = [];
        for (let y = Math.round(yLast + 0.03 * T); y <= yLast + 0.11 * T; y++) if (rearEdge[y] != null) below.push(rearEdge[y]);
        if (below.length >= 3) {
          below.sort((a, b) => a - b);
          const medBelow = below[Math.floor(below.length / 2)];
          if (dirx * (medBelow - rear) >= 0.05 * T) rear = medBelow;
        }
      }
    }
  }
  if (rear !== null && gray && dist(lm[11], lm[12]) * s / T <= 0.45) {      // 正面ではお尻の後端を使わないため精密化もしない（後段サンプルだけ動くと統合の外れ値判定が変わる）
    // マスクが臀部の外側へ漏れている場合の精密化：夜間・暗い背景ではセグメンテーションが
    // 背後のポールやネットまで体に含め、後端が実臀部より外に出てお尻の線が離れる
    // （20261206_063015805.mp4：マスク後端236、実臀部後端約247、線241で約6px離れた）。
    // 行ごとに「後端の外側の明るさ」と「内側（臀部）の明るさ」の中点を横切る位置を
    // 明るさの遷移＝実際の輪郭として求め、その位置がマスク後端より系統的に内側にある
    // （行ごとの差の中央値が0.007T以上）ときだけ、後端を遷移位置の中央値へ移す。
    // 69本backの開始サンプルでこの条件に掛かるのは6本で、いずれも線が臀部から離れている
    // 動画だった（2026-参考動画H最新スイング集-b-6i・IMG_202611091942405・参考動画D-b-SW・
    // 参考動画H-b-1W-補助線あり等。残り34本の後端は不変）。移動量は0.12Tまで
    const rY = Math.max(1, Math.round(0.01 * T)), rX = Math.max(1, Math.round(0.008 * T));
    const xLo = Math.max(0, Math.floor(Math.min(rear, hm[0]) - 0.12 * T)), xHi = Math.min(aw - 1, Math.ceil(Math.max(rear, hm[0]) + 0.05 * T));
    const yLo = Math.max(0, yA - rY), yHi = Math.min(ah - 1, yB + rY);
    const gs = new Float32Array((yHi - yLo + 1) * (xHi - xLo + 1));      // 縦方向に平滑化した明るさ（対象範囲だけ）
    for (let y = yLo; y <= yHi; y++) for (let x = xLo; x <= xHi; x++) {
      let a = 0, n = 0;
      for (let dy = -rY; dy <= rY; dy++) { const yy = y + dy; if (yy >= 0 && yy < ah) { a += gray[yy * aw + x]; n++; } }
      gs[(y - yLo) * (xHi - xLo + 1) + (x - xLo)] = n ? a / n : 0;
    }
    const smooth = (x, y) => {      // 横方向にも平滑化した明るさ
      if (y < yLo || y > yHi) return NaN;
      let a = 0, n = 0;
      for (let dx = -rX; dx <= rX; dx++) { const xx = Math.round(x) + dx; if (xx >= xLo && xx <= xHi) { a += gs[(y - yLo) * (xHi - xLo + 1) + (xx - xLo)]; n++; } }
      return n ? a / n : NaN;
    };
    const cands = [], diffs = [];
    for (const yStr of Object.keys(rearEdge)) {
      const y = Number(yStr), xe = rearEdge[y];
      const level = (d0, d1) => {
        const vals = [];
        for (let d = Math.round(d0 * T); d <= Math.round(d1 * T); d++) { const v = smooth(xe + dirx * d, y); if (!isNaN(v)) vals.push(v); }
        return vals.length ? median(vals) : null;
      };
      const bg = level(-0.07, -0.03), inn = level(0.10, 0.16);
      if (bg === null || inn === null || Math.abs(bg - inn) < 15) continue;
      const midLv = (bg + inn) / 2;
      const x0 = xe - dirx * Math.round(0.06 * T);
      for (let k = 0; k <= Math.round(0.22 * T); k++) {
        const x = x0 + dirx * k, v = smooth(x, y);
        if (isNaN(v)) break;
        if ((bg > inn && v <= midLv) || (bg < inn && v >= midLv)) { cands.push(x); diffs.push(dirx * (x - xe)); break; }
      }
    }
    if (cands.length >= 8 && median(diffs) >= 0.007 * T) {
      const move = dirx * (median(cands) - rear);
      if (move > 0) rear += dirx * Math.min(move, 0.12 * T);
    }
  }
  // 頭頂：マスクの最上端付近で、明るさが最初に大きく変わる行（帽子・髪の上端）。背後のバッグ等の突起を避ける
  let headCrown = headTop;
  if (headTop !== null && gray) {
    const sg = Math.max(0.8, T/80), d = Math.max(2, Math.round(T/45));
    const cx0 = Math.max(1, Math.round(nose[0] - 0.22*T)), cx1 = Math.min(aw-1, Math.round(nose[0] + 0.22*T));
    const eyeYa = (lm[2][1] + lm[5][1]) / 2 * s;
    const Sw = dist(lm[11], lm[12]) * s, shY = SM[1] * s;
    const frontView = Sw / T > 0.45;
    if (!frontView) {
      // 後方：マスク最上端の付近で、最初に強いエッジになる行
      const ya = Math.max(d, Math.round(headTop) - 2, Math.round(eyeYa - 1.0*T)), yb = Math.min(ah - d - 1, Math.round(ya + 0.5*T));
      const e = edgeProfile(gray, cx0, cx1, ya, yb, d, sg), mx = Math.max(...e);
      if (mx > 6) { for (let i = 0; i < e.length; i++) if (e[i] >= 0.5*mx) { headCrown = ya + i; break; } }
      // 頭頂の妥当範囲は目線から T（胴の長さ）基準で決める（後方では肩幅 Sw が極端に小さくなり基準にならない）。
      // マスク/エッジの結果が範囲を大きく外れる場合は範囲内に収める（白い帽子をマスクが拾えず低くなる・背後のネットに引っ張られて高くなる、の両方向を抑える）
      const priorT = eyeYa - 0.38*T;
      headCrown = Math.round(Math.min(Math.max(headCrown, priorT - 0.13*T), priorT + 0.13*T));
    } else {
      // 正面：肩の位置から予想される範囲で、2つの候補（最初の強いエッジ／最も強いエッジの上端）を求め、
      // 目・耳・鼻から予測した頭頂の高さに近い方を採る（背後のバッグ等と、髪の生え際のどちらにも惑わされにくい）
      const ya = Math.max(d, Math.round(headTop) - 2, Math.round(shY - 1.3*Sw)), yb = Math.min(ah - d - 1, Math.round(shY - 0.55*Sw));
      if (yb > ya + 4) {
        const e = edgeProfile(gray, cx0, cx1, ya, yb, d, sg), mx = Math.max(...e);
        if (mx > 6) {
          let A = ya; for (let i = 0; i < e.length; i++) if (e[i] >= 0.5*mx) { A = ya + i; break; }
          let k = 0; for (let i = 1; i < e.length; i++) if (e[i] > e[k]) k = i;
          let j = k; while (j > 0 && e[j-1] >= 0.5*e[k]) j--;
          const B = ya + j;
          const earYa = (lm[7][1] + lm[8][1]) / 2 * s, noseYa = lm[0][1] * s;
          const prior = ((eyeYa - 0.58*Sw) + (earYa - 0.54*Sw) + (noseYa - 0.70*Sw)) / 3;
          headCrown = Math.abs(A - B) <= 0.08*Sw ? A : (Math.abs(A - prior) <= Math.abs(B - prior) ? A : B);
        }
      }
      // 暗い髪が暗い背景に沈むと、頭頂のエッジが弱く、生え際・額のエッジを頭頂と誤認して
      // 頭の線が頭頂より下に来る（2026-12-11-f-2026年12月前.MOV：マスク最上端83、エッジ計測93〜95、
      // 線93で実頭頂約84より約9px下）。目線から頭頂までの距離が妥当範囲を大きく下回り
      // （0.29T未満。69本frontの開始サンプルは最小0.267で次点0.317、対象動画は0.167〜0.193）、
      // マスク最上端の方が妥当範囲にある場合は、マスク最上端を頭頂とする。
      // 69本で開始サンプルが変わるのは VID_20261013_211654752.mp4 のみ（線479→約465、帽子の上端へ）
      if (eyeYa - headCrown < 0.29 * T && eyeYa - headTop >= 0.29 * T) headCrown = headTop;
    }
  }
  // 正面の線はシルエット外縁への接線が基準（左足外側のくるぶしに接する等）。ランドマーク＋固定
  // オフセットでは外縁までの距離のばらつき（肩幅比0.09〜0.36）を吸収できないため、頭部・腰・足首の
  // 外縁をマスクから実測する（f-1W-補助線ありの参照用の理想線、2026-11-14-f-IMG_3759 の左脚）
  let headL = null, headR = null, ankOutL = null, ankOutR = null, hipOutL = null, hipOutR = null;
  const SwA = dist(lm[11], lm[12]) * s;
  if (SwA / T > 0.45) {
    const earX = (lm[7][0] + lm[8][0]) / 2 * s, eyeYa2 = (lm[2][1] + lm[5][1]) / 2 * s;
    const rowExtreme = (y0, y1, x0, x1, wantMin) => {
      const vals = [];
      for (let y = Math.round(y0); y <= y1; y++) {
        let v = null;
        for (let x = Math.round(x0); x <= x1; x++) if (at(x, y)) { if (v === null || (wantMin ? x < v : x > v)) v = x; }
        if (v !== null) vals.push(v);
      }
      if (vals.length < 3) return null;
      vals.sort((a, b) => a - b);
      return vals[Math.floor(vals.length / 2)] / s;
    };
    headL = rowExtreme(eyeYa2 - 0.25 * T, eyeYa2 + 0.05 * T, earX - 0.6 * SwA, earX, true);
    headR = rowExtreme(eyeYa2 - 0.25 * T, eyeYa2 + 0.05 * T, earX, earX + 0.6 * SwA, false);
    const sides = [[23, 27], [24, 28]].sort((a, b) => lm[a[0]][0] - lm[b[0]][0]);
    sides.forEach(([h, a], i) => {
      const sgn = i === 0 ? -1 : 1;
      const ankX = lm[a][0] * s, ankY = lm[a][1] * s, hipX = lm[h][0] * s, hipY = lm[h][1] * s;
      const ank = rowExtreme(ankY - 0.05 * SwA, ankY + 0.19 * SwA,
                             sgn < 0 ? ankX - 0.45 * SwA : ankX - 0.1 * SwA,
                             sgn < 0 ? ankX + 0.1 * SwA : ankX + 0.45 * SwA, sgn < 0);
      const hip = rowExtreme(hipY + 0.09 * SwA, hipY + 0.21 * SwA,
                             sgn < 0 ? hipX - 0.45 * SwA : hipX - 0.1 * SwA,
                             sgn < 0 ? hipX + 0.1 * SwA : hipX + 0.45 * SwA, sgn < 0);
      if (i === 0) { ankOutL = ank; hipOutL = hip; } else { ankOutR = ank; hipOutR = hip; }
    });
  }
  // 地面位置：腰の列付近でシルエットが最も下にある行（靴底）
  let groundY = null;
  {
    const gx0 = Math.round(hm[0] - 0.6 * T), gx1 = Math.round(hm[0] + 0.6 * T);
    const thrG = Math.max(3, 0.03 * T);
    for (let y = ah - 1; y > hm[1]; y--) {
      let c = 0; for (let x = gx0; x <= gx1; x++) c += at(x, y);
      if (c >= thrG) { groundY = y / s; break; }
    }
    if (groundY != null && (groundY < HM[1] || groundY > HM[1] + 2.2 * (T / s))) groundY = null;
  }
  return { headTop: headTop === null ? null : headTop / s, headCrown: headCrown === null ? null : headCrown / s, rear: rear === null ? null : rear / s,
           headL, headR, ankOutL, ankOutR, hipOutL, hipOutR, groundY,
           hm: [HM[0], HM[1]], eyeY: (lm[2][1] + lm[5][1]) / 2 };
}
/* 複数時刻のシルエット計測を統合する。計測フレームと表示開始フレームの時刻差の間に頭・腰が動くため、
   1時刻だけの計測では線が浮く／沈む／離れる（頭部4本・お尻2本の主因）。各サンプルを「開始フレームの
   体の位置」へ寄せてから基準フレーム座標へ変換する：値 + (開始時の体位置 - 計測時の体位置) - 開始時の
   カメラずれ。頭頂と正面外縁は開始サンプルを主値とする。お尻も開始サンプルを主値とする
   （2026-12-11 ユーザー報告「お尻のラインがお尻から離れる傾向」：腰中心ランドマークはアドレス中に
   回転で前方へ動きやすく、臀部後端そのものはあまり動かないため、腰中心差分で寄せた後段サンプルの
   中央値は系統的に外側へずれた。IMG_3744 は後端445で全時刻不変なのに腰中心が+16px動いて統合値430、
   b-1W-補助線なしのテスト用は開始1036→統合1018、参考動画B は391→382。開始フレームの臀部に接する
   ことが初期表示の基準なので、開始サンプルを採り、妥当範囲外のときだけ従来の中央値へ戻す） */
function combineSilSamples(samples, hmStart, eyeYStart, T, shiftStart){
  if (!samples || !samples.length) return null;
  const sh = shiftStart || [0, 0];
  const med = arr => { const a = arr.filter(v => v != null).sort((x, y) => x - y); return a.length ? a[Math.floor(a.length / 2)] : null; };
  const startS = samples[0];
  // 開始フレームの体の位置へ寄せた後、基準コマの座標へは射影変換の逆変換で直す。
  // 平行移動だけ引くと回転・拡大成分が残り、画面中心から遠い頭頂など上部の線ほど
  // 誤差が大きくなる（2026-12-25 12:09「補助線の下側は安定しているが上の方が
  // ズレが大きい」）。x だけ・y だけの計測値は、もう一方の座標をその部位の高さ・
  // 体中心で近似して点として変換する。回転・拡大が無い場合は従来と一致する
  const toRef = p => (typeof unshiftPoint === 'function' && typeof shiftHasTransform === 'function' && shiftHasTransform(sh)) ? unshiftPoint(p, sh) : [p[0] - sh[0], p[1] - sh[1]];
  const convX = (sm, v, yApprox) => v == null ? null : toRef([v + (hmStart[0] - sm.hm[0]), yApprox == null ? hmStart[1] : yApprox])[0];
  const convY = (sm, v) => v == null ? null : toRef([hmStart[0], v + (eyeYStart - sm.eyeY)])[1];
  // 開始サンプルだけが他の2サンプル（互いに一致）から大きく外れている場合は、開始サンプルの
  // 計測フレーム／ランドマークの取り違えを疑って開始サンプルを棄却する（参考動画B.MOV 実機:
  // 通常 sil=630/400・635/382 に対し、ある読み込みだけ sil=549/521 と頭・お尻とも大きくずれた。
  // back 40本で開始サンプルと他サンプル中央値の差はお尻最大0.08T・頭頂最大0.034T なので、
  // 0.12T 超かつ他サンプルのばらつき0.08T未満のときだけ棄却すれば正常例は変わらない）
  const startOutlier = (vals) => {
    if (vals.length < 3 || vals[0] == null || T <= 0) return false;
    const others = vals.slice(1).filter(v => v != null);
    if (others.length < 2) return false;
    return Math.abs(vals[0] - med(others)) > 0.12 * T && (Math.max(...others) - Math.min(...others)) < 0.08 * T;
  };
  // お尻は開始サンプル主値（腰中心からの距離が妥当範囲 0.15〜0.55T のとき。back 40本の実測は
  // 0.245〜0.383T）。範囲外・マスク欠落・開始サンプル外れ値のときは腰中心寄せしたサンプルの中央値
  const rearVals = samples.map(sm => convX(sm, sm.rear));
  const rearOut = startOutlier(rearVals);
  const rearSane = !rearOut && startS.rear != null && T > 0 && Math.abs(hmStart[0] - startS.rear) / T >= 0.15 && Math.abs(hmStart[0] - startS.rear) / T <= 0.55;
  const rear = rearSane ? convX(startS, startS.rear) : med(rearOut ? rearVals.slice(1) : rearVals);
  let crown = null, headTop = null;
  const crownVals = samples.map(sm => convY(sm, sm.headCrown));
  const crownOut = startOutlier(crownVals);
  const crownSane = !crownOut && startS.headCrown != null && T > 0 && (eyeYStart - startS.headCrown) / T >= 0.25 && (eyeYStart - startS.headCrown) / T <= 0.50;
  if (crownSane) { crown = convY(startS, startS.headCrown); headTop = convY(startS, startS.headTop); }
  else {
    crown = med(crownOut ? crownVals.slice(1) : crownVals);
    const topVals = samples.map(sm => convY(sm, sm.headTop));
    headTop = med(crownOut ? topVals.slice(1) : topVals);
  }
  const pickX = key => {      // 正面の外縁も開始サンプル主値。ただし他のサンプルから極端に外れている場合は棄却する（マスクの漏れ・別時刻の画で線が跳ぶのを防ぐ）。外縁は構え中の体の揺れで開始サンプルと後段が0.17T程度ずれる正常例があるため（69本実測）、頭・お尻の0.12Tより緩い0.22T超だけを外れ値とする
    const yApprox = key.startsWith('head') ? eyeYStart : key.startsWith('ank') ? (startS.groundY != null ? startS.groundY : hmStart[1] + T) : hmStart[1];
    const vals = samples.map(sm => convX(sm, sm[key], yApprox));
    const others = vals.slice(1).filter(v => v != null);
    const outlier = vals.length >= 3 && vals[0] != null && others.length >= 2 && T > 0 &&
      Math.abs(vals[0] - med(others)) > 0.22 * T && (Math.max(...others) - Math.min(...others)) < 0.08 * T;
    if (startS[key] == null || outlier) return med(outlier ? vals.slice(1) : vals);
    return convX(startS, startS[key], yApprox);
  };
  const pairX = (lk, rk) => {      // 左右が逆転している対はマスクの取り違えとして使わない（補助線側のフォールバックへ落とす）
    const l = pickX(lk), r = pickX(rk);
    return (l != null && r != null && l >= r) ? [null, null] : [l, r];
  };
  const [headL, headR] = pairX('headL', 'headR');
  const [ankOutL, ankOutR] = pairX('ankOutL', 'ankOutR');
  const [hipOutL, hipOutR] = pairX('hipOutL', 'hipOutR');
  return { headTop, headCrown: crown, rear, headL, headR, ankOutL, ankOutR, hipOutL, hipOutR };
}
async function computeSilMeasures(){
  // 開始・セットアップ中央・アドレス終盤の3時刻で測る（時刻差による頭・腰の移動を統合で吸収するため）。
  // 戻り値は統合済みの silM で、サンプルは S.silSamples に残す（手ブレ補正量が判明した後に09で統合し直す）
  try {
    const times = [...new Set([S.start, S.setupT, addrTime(0)].filter(t => t != null).map(t => +Math.max(0, t).toFixed(2)))];
    const lmAt = t => {
      if (!S.F2 || !S.F2.length) return S.setup;
      let bestF = null, bd = 1e9;
      for (const f of S.F2) { const d = Math.abs(f.t - t); if (d < bd) { bd = d; bestF = f; } }
      if (bd > 0.35) return S.setup;
      // 単一サンプルのランドマークが構え姿勢（中央値）から大きく外れている場合は、そのサンプルの
      // 推定が暴れた／別時刻の結果が紛れ込んだものとして構え姿勢を使う。マスクとランドマークの
      // 時刻が食い違うと頭・お尻の計測が大きくずれる（参考動画B.MOV 実機 sil=549/521。
      // 69本でシルエット計測時刻間の腰中心の移動は最大0.26T なので、0.45T 超だけを棄却する）
      if (S.setup && S.T > 0) {
        const hm = [(bestF.lm[23][0] + bestF.lm[24][0]) / 2, (bestF.lm[23][1] + bestF.lm[24][1]) / 2];
        const hmS = [(S.setup[23][0] + S.setup[24][0]) / 2, (S.setup[23][1] + S.setup[24][1]) / 2];
        if (Math.hypot(hm[0] - hmS[0], hm[1] - hmS[1]) > 0.45 * S.T ||
            Math.hypot(bestF.lm[0][0] - S.setup[0][0], bestF.lm[0][1] - S.setup[0][1]) > 0.45 * S.T) return S.setup;
      }
      return bestF.lm;
    };
    const samples = [];
    pose.setOptions({ enableSegmentation:true, smoothSegmentation:false });
    for (const t of times) {
      try {
        if (pose.reset) pose.reset();   // 直前フレームからの追跡を引き継がず、このフレームだけで検出する
        const frameOk = await drawAnalysisFrame(t);      // 提示前の古いフレーム（パス2末尾のフィニッシュ等）のマスクを測らない。高速復号が使えれば対象時刻のコマそのものを使う
        if (!frameOk && samples.length) continue;      // 提示が確認できない画は、他の時刻のサンプルがある場合は捨てる（別時刻のマスクを構えのランドマークと組み合わせない）
        lastMask = null;
        await runPose();
        if (!lastMask) continue;
        const sil = maskToArray(lastMask);
        if (!sil) continue;
        const dd = actx.getImageData(0, 0, aw, ah).data, gray = new Float32Array(aw*ah);
        for (let i=0, j=0; i<dd.length; i+=4, j++) gray[j] = 0.299*dd[i] + 0.587*dd[i+1] + 0.114*dd[i+2];
        const m = silMeasures(sil, lmAt(t), gray);
        if (m) samples.push(Object.assign({ t }, m));
      } catch (e) { if (e && e.gsaIntakeCancel) throw e; /* この時刻で測れなければ他の時刻のサンプルを使う */ }
    }
    pose.setOptions({ enableSegmentation:false });
    S.silSamples = samples.length ? samples : null;
    S.silGroundY = samples.length ? samples[0].groundY : null;
    if (!samples.length) return null;
    // 統合の基準位置は開始サンプル自身の値（lmAt で構え姿勢との整合を検証済み）を使う。
    // 別途単一サンプルを引き直すと、暴れたサンプルで統合全体がずれる
    return combineSilSamples(samples, samples[0].hm, samples[0].eyeY, S.T, [0, 0]);
  } catch (e) { try { if (pose) pose.setOptions({ enableSegmentation:false }); } catch (_) {} if (e && e.gsaIntakeCancel) throw e; console.warn('silhouette failed', e); S.silSamples = null; S.silGroundY = null; return null; }      // 中断時もセグメンテーションを戻す（次の解析に持ち越さない）
}
