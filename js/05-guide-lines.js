/* ---------------- 補助線の幾何（参照動画から読み取ったルール） ---------------- */
function backLines(lm, O, shaftUp, silM){
  const g = i => lm[i];
  const SM = mid(g(11), g(12)), HM = mid(g(23), g(24)), EM = mid(g(7), g(8));
  const T = dist(SM, HM), nose = g(0);
  const dirx = nose[0] > HM[0] ? 1 : -1;
  const [iw, ii, it, ip] = g(16)[2] >= g(15)[2] ? [16,20,22,18] : [15,19,21,17];
  const W = [(g(iw)[0]*2 + g(ii)[0] + g(it)[0] + g(ip)[0])/5, (g(iw)[1]*2 + g(ii)[1] + g(it)[1] + g(ip)[1])/5];
  const Nk = [SM[0] + 0.45*(EM[0]-SM[0]), SM[1] + 0.45*(EM[1]-SM[1])];
  const unit = v => { const n = Math.hypot(v[0], v[1]) || 1; return [v[0]/n, v[1]/n]; };
  // ライトエルボーライン：シャフトの付け根 → 右肘の下側（肘の関節位置から腰側へ約0.105T）
  const elbIdx = (g(14)[2] < 0.3 && g(13)[2] > 0.6) ? 13 : 14;
  const Eb = g(elbIdx);
  const dE0 = unit([Eb[0]-O[0], Eb[1]-O[1]]);
  let nE = [-dE0[1], dE0[0]];
  if ((HM[0]-O[0])*nE[0] + (HM[1]-O[1])*nE[1] < 0) nE = [-nE[0], -nE[1]];
  const Eu = [Eb[0] + 0.105*T*nE[0], Eb[1] + 0.105*T*nE[1]];
  const dB = unit([Eu[0]-O[0], Eu[1]-O[1]]);
  let nrm = [-dB[1], dB[0]];
  if ((HM[0]-O[0])*nrm[0] + (HM[1]-O[1])*nrm[1] < 0) nrm = [-nrm[0], -nrm[1]];
  const Cp = [W[0] + 0.10*T*nrm[0], W[1] + 0.10*T*nrm[1]];
  const dA = unit([Nk[0]-O[0], Nk[1]-O[1]]), dC = shaftUp ? unit(shaftUp) : unit([Cp[0]-O[0], Cp[1]-O[1]]);
  const toY = (d, y) => { const t = Math.abs(d[1]) > 0.05 ? (y - O[1]) / d[1] : 4.2*T; return [O[0] + d[0]*t, O[1] + d[1]*t]; };
  const shy = SM[1];
  const segs = [
    [O, toY(dA, nose[1] - 1.1*T)],
    [O, toY(dB, shy - 0.40*T)],
    [O, toY(dC, shy - 0.15*T)]
  ];
  const cx = nose[0] + 0.10*T*dirx;
  const eyeY = (g(2)[1] + g(5)[1]) / 2, crownB = silM ? (silM.headCrown ?? silM.headTop) : null;
  // 頭頂の妥当範囲は目線基準で判定する（back 40本の実測 (eyeY-crown)/T は0.322〜0.461）。
  // 範囲外の crown は計測フレーム／ランドマークの取り違えとして棄却し、鼻基準の推定へ戻す
  // （IMG_3868.MOV 実機で crown=549、(eyeY-crown)/T≈0.74 となり頭上の線が大きく浮いた。
  // 棄却時の nose-0.5T は同動画で620、実頭頂約640に近い）
  const by = (crownB != null && (eyeY - crownB) / T >= 0.20 && (eyeY - crownB) / T <= 0.58) ? crownB + 0.01*T : nose[1] - 0.5*T;      // 頭頂の接線。実機スクショ8件の換算では capH−実頭頂が −1.0〜−5.2px（−0.01〜−0.02T）でほぼ接線だが系統的にわずかに浮くため +0.01T 下げる（front の crown+0.02Tf と方向を揃える。ローカル正常例 IMG_3856 −3→−1.2px、b121148 −1→+0.7px、参考動画C −1→+0.5px で沈みは1px未満。2026-12-11 実機計測 analysis/head-hip-device-vs-local-20261211.md）
  segs.push([[cx-0.5*T, by], [cx+0.5*T, by]]);
  segs.push([[cx, by-0.35*T], [cx, by+0.6*T]]);
  // お尻の後端は腰中心より背中側（dirx と反対側）にあるはずで、距離も back 40本の実測で
  // 0.245〜0.383T。向きが逆・距離が範囲外の rear は取り違えとして棄却し、腰中心基準の推定へ
  // 戻す（IMG_3868.MOV 実機で rear=521、腰中心447より飛球方向側に出てお尻の線が体の中を通った。
  // 棄却時の HM-0.25T は同動画で392、実臀部後端約391に一致する）
  const hx = (silM && silM.rear != null && dirx * (HM[0] - silM.rear) / T >= 0.10 && dirx * (HM[0] - silM.rear) / T <= 0.60) ? silM.rear + dirx*0.02*T : HM[0] - dirx*0.25*T;      // お尻の線はシルエットの最後部（お尻の端）に合わせる。開始サンプル主値化（18.48）後も実機は系統的に外側で、修正後予測の残差は 2026-11-13-b −3.8px（実測）・2026-11-14-b 約−3px・2026-11-15-b-i シャツ裾比約−7px・IMG_2160 約−2px のため、内側オフセットを0.01T→0.02T にする（残差は約半減。ローカル正常例の沈み増は IMG_3856 +2.4→+4.2px、参考動画C +6.6→+8.1px だが実機マスクは外側に膨らむ分だけ小さいはず。2026-12-11 実機計測）
  segs.push([[hx, HM[1]-0.5*T], [hx, HM[1]+0.45*T]]);
  return segs;
}
function frontLines(lm, silM, headDx){
  const g = i => lm[i];
  const S_ = dist(g(11), g(12));
  const SMf = mid(g(11), g(12)), HMf = mid(g(23), g(24)), Tf = dist(SMf, HMf);
  const ear = mid(g(7), g(8)), eyeY = (g(2)[1] + g(5)[1]) / 2;
  // 頭部線の中心：耳中心は頭の向きで頭部シルエット中心から系統的にずれる（飛球方向を向くと耳中心が
  // 画面右へ寄る。f-1W-補助線ありの参照用で理想中心より0.25S右）。シルエット頭部の中心が測れれば
  // そちらへ寄せる（移動量は±0.15Sで制限）。headDx は構え中の頭の移動への補正（03で計測）
  let cx = ear[0] + (headDx || 0);
  if (silM && silM.headL != null && silM.headR != null) {
    const cxSil = (silM.headL + silM.headR) / 2;
    cx += Math.max(-0.15 * S_, Math.min(0.15 * S_, cxSil - cx));
  }
  let by = eyeY - 0.62*S_, lt = eyeY - 0.47*S_, lb = eyeY + 0.34*S_;
  const crown = silM ? (silM.headCrown ?? silM.headTop) : null;
  if (crown != null && crown < g(0)[1] && Math.abs(crown - by) < 0.9*S_) {
    by = crown + 0.02*Tf;                       // 頭頂（接する位置）
    lt = by + 0.16*S_;
    lb = Math.max(g(0)[1] + 0.26*S_, lt + 0.5*S_);
  }
  const segs = [
    [[cx-0.41*S_, by], [cx+0.41*S_, by]],
    [[cx-0.33*S_, lt], [cx-0.215*S_, lb]],
    [[cx+0.33*S_, lt], [cx+0.215*S_, lb]]
  ];
  const sides = [[23,27],[24,28]].sort((a,b) => g(a[0])[0] - g(b[0])[0]);
  sides.forEach(([h,a], i) => {
    const sgn = i === 0 ? -1 : 1;
    // 体側線はシルエット外縁への接線が基準。外縁が実測できればそこに合わせ（移動量は暴走防止に制限）、
    // できなければランドマーク＋固定オフセット（足首は実測中央値0.19Sに寄せて0.18S）
    let topX = g(h)[0] + sgn*0.30*S_, botX = g(a)[0] + sgn*0.18*S_;
    const hipOut = silM ? (i === 0 ? silM.hipOutL : silM.hipOutR) : null;
    const ankOut = silM ? (i === 0 ? silM.ankOutL : silM.ankOutR) : null;
    if (hipOut != null) topX += Math.max(-0.15 * S_, Math.min(0.15 * S_, hipOut - topX));
    if (ankOut != null) botX += Math.max(-0.20 * S_, Math.min(0.20 * S_, ankOut - botX));
    segs.push([[topX, g(h)[1] + 0.15*S_], [botX, g(a)[1] + 0.19*S_]]);
  });
  return segs;
}
const BACK_IDS = ['A', 'B', 'C', 'capH', 'capV', 'hip'];
const FRONT_IDS = ['headBar', 'headL', 'headR', 'bodyL', 'bodyR'];
const LABELS = { A:'首の線', B:'ライトエルボーライン', C:'シャフトの線', capH:'頭上の線', capV:'顔の縦線', hip:'お尻の線',
                 headBar:'頭上の線', headL:'頭の線（画面左）', headR:'頭の線（画面右）', bodyL:'体の線（画面左）', bodyR:'体の線（画面右）' };
/* ================= 線データ ================= */
function ruleSegsRaw(){
  if (!S.setup) return [];
  if (S.layoutMode === 'center') return centerLayout();
  if (S.view === 'front') return frontLines(S.setup, S.silM, S.headAnchorDx || 0);
  if (!S.O) return [];
  return backLines(S.setup, S.O, S.Oauto ? S.shaftUp : null, S.silM);
}
// アングルを手動で選んだとき（＝自動判定が外れたとき）：すべての端点が表示画面の中、中央付近に入る初期配置にする。手で正しい位置へ直せる。
function centerLayout(){
  const w = curWin(), cx = w.x + w.w/2, cy = w.y + w.h/2;
  const P = (fx, fy) => [cx + fx*w.w, cy + fy*w.h];
  if (S.view === 'front') return [
    [P(-0.09,-0.31), P(0.09,-0.31)], [P(-0.07,-0.29), P(-0.05,-0.19)], [P(0.07,-0.29), P(0.05,-0.19)],
    [P(-0.14,-0.02), P(-0.17,0.30)], [P(0.14,-0.02), P(0.17,0.30)]
  ];
  if (!S.O) S.O = P(0.18, 0.22);
  const O = S.O;
  return [
    [O, P(-0.10,-0.32)], [O, P(-0.22,-0.12)], [O, P(-0.28,-0.02)],
    [P(-0.10,-0.36), P(0.10,-0.36)], [P(0,-0.40), P(0,-0.22)], [P(-0.30,-0.02), P(-0.30,0.14)]
  ];
}
/* 補助線の端点を必ず表示画像（動画座標 0..vw × 0..vh）の中に入れるための道具 */
function clampPointRect(p){ return [Math.min(Math.max(p[0], 0), S.vw), Math.min(Math.max(p[1], 0), S.vh)]; }
function clipSegRect(a, b){                       // 線分の方向を保ったまま画像矩形で切り取る（Liang–Barsky）。全体が外なら null
  let t0 = 0, t1 = 1;
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const P = [-dx, dx, -dy, dy], Q = [a[0], S.vw - a[0], a[1], S.vh - a[1]];
  for (let i = 0; i < 4; i++) {
    if (Math.abs(P[i]) < 1e-12) { if (Q[i] < 0) return null; continue; }
    const r = Q[i] / P[i];
    if (P[i] < 0) { if (r > t1) return null; if (r > t0) t0 = r; }
    else { if (r < t0) return null; if (r < t1) t1 = r; }
  }
  if (t1 < t0) return null;
  return [[a[0] + t0 * dx, a[1] + t0 * dy], [a[0] + t1 * dx, a[1] + t1 * dy]];
}
function clipSegToRect(a, b, r){                  // 同じ切り取りを任意の矩形 r={x,y,w,h} で行う。全体が外なら null
  let t0 = 0, t1 = 1;
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const P = [-dx, dx, -dy, dy], Q = [a[0] - r.x, r.x + r.w - a[0], a[1] - r.y, r.y + r.h - a[1]];
  for (let i = 0; i < 4; i++) {
    if (Math.abs(P[i]) < 1e-12) { if (Q[i] < 0) return null; continue; }
    const q = Q[i] / P[i];
    if (P[i] < 0) { if (q > t1) return null; if (q > t0) t0 = q; }
    else { if (q < t0) return null; if (q < t1) t1 = q; }
  }
  if (t1 < t0) return null;
  return [[a[0] + t0 * dx, a[1] + t0 * dy], [a[0] + t1 * dx, a[1] + t1 * dy]];
}
function keepSegInside(seg, mode){
  if (!seg || !S.vw || !S.vh) return;
  if (mode === 'move') {                          // 線全体の移動：形を変えずに、はみ出した分だけ押し戻す
    const x0 = Math.min(seg.p1[0], seg.p2[0]), x1 = Math.max(seg.p1[0], seg.p2[0]);
    const y0 = Math.min(seg.p1[1], seg.p2[1]), y1 = Math.max(seg.p1[1], seg.p2[1]);
    let sx = 0, sy = 0;
    if (x0 < 0) sx = -x0; else if (x1 > S.vw) sx = S.vw - x1;
    if (y0 < 0) sy = -y0; else if (y1 > S.vh) sy = S.vh - y1;
    if (sx || sy) { seg.p1 = [seg.p1[0] + sx, seg.p1[1] + sy]; seg.p2 = [seg.p2[0] + sx, seg.p2[1] + sy]; }
    seg.p1 = clampPointRect(seg.p1); seg.p2 = clampPointRect(seg.p2);      // 線が画像より大きい場合の保険
    return;
  }
  const cl = clipSegRect(seg.p1, seg.p2);
  if (cl) { seg.p1 = cl[0]; seg.p2 = cl[1]; }
  else { seg.p1 = clampPointRect(seg.p1); seg.p2 = clampPointRect(seg.p2); }
}
function regenerate(full){
  const raw = ruleSegsRaw();
  const ids = S.view === 'front' ? FRONT_IDS : BACK_IDS;
  const old = {}; if (!full && S.segs) for (const s of S.segs) if (!s.custom) old[s.id] = s;
  const autoSegs = ids.map((id, i) => {
    const a = raw[i]; if (!a) return null;
    let auto = [[a[0][0], a[0][1]], [a[1][0], a[1][1]]];
    const cl = clipSegRect(auto[0], auto[1]); if (cl) auto = cl; else auto = [clampPointRect(auto[0]), clampPointRect(auto[1])];      // 端点は必ず画像の中へ
    const o = old[id];
    if (o && o.edited) { o.auto = auto; return o; }
    return { id, label:LABELS[id], p1:[auto[0][0], auto[0][1]], p2:[auto[1][0], auto[1][1]], auto, edited:false, visible:true };
  }).filter(Boolean);
  S.customs = S.customs || [];
  for (const s of autoSegs) keepSegInside(s);      // 手で直した線も含め、端点が画像の外に出たままにしない
  S.segs = autoSegs.concat(S.customs);
  if (full || !S.segs.some(s => s.id === S.sel)) S.sel = null;
  if (full) clearUndo();          // 解析し直し・アングル変更の前後ではundo履歴を引き継がない（線の意味が変わるため）
  updateSelUI();
}
/* 「元に戻す」＝補助線編集のundo。編集の直前の状態（線・選択・付け根）を積んでおき、押すたびに1手戻す。
   以前は「選択中の自動線を自動位置へ戻す」だけだったため、＋線で追加した後・削除した後・付け根を動かした後など
   大半の場面でボタンが無効化され「機能が発揮されていない」と報告された（2026-12-11）。 */
const undoStack = [];
function pushUndo(){
  undoStack.push({
    segs: JSON.parse(JSON.stringify(S.segs || [])),
    sel: S.sel, selPt: S.selPt ? { id:S.selPt.id, pt:S.selPt.pt } : null,
    O: S.O ? S.O.slice() : null, Oauto: S.Oauto, Onote: S.Onote, customN: S.customN || 0
  });
  if (undoStack.length > 50) undoStack.shift();
}
function discardUndo(){ undoStack.pop(); }         // 線追加が短すぎて取り消された場合など、積んだ直前の履歴を取り下げる
function clearUndo(){ undoStack.length = 0; }
function doUndo(){
  const s = undoStack.pop(); if (!s) return false;
  S.segs = s.segs; S.customs = S.segs.filter(x => x.custom);
  S.sel = s.sel; S.selPt = s.selPt;
  S.O = s.O; S.Oauto = s.Oauto; S.Onote = s.Onote; S.customN = s.customN;
  updateSelUI(); repaint(); refreshInfo();
  return true;
}
// 線を描く：win（動画座標の表示範囲）を W 幅のキャンバスに対応させる。線の太さは動画の横幅を基準にする
function drawLinesWin(ctx, win, W, useSnapshot){      // useSnapshot のときだけ書き出し開始時点の補助線・太さを使う（プレビュー編集は画面へ即反映する）
  const k = W / win.w, thick = (useSnapshot && S.expSnapshot && S.expSnapshot.thick != null) ? S.expSnapshot.thick : parseFloat((thickEl || (thickEl = $('#thick'))).value);      // 再生中の毎コマ要素検索を避ける（thickEl は js/07 の控え）      // 書き出し中は開始時点の太さで固定する
  ctx.save();
  ctx.setTransform(k, 0, 0, k, -win.x*k, -win.y*k);
  ctx.strokeStyle = '#ff1010'; ctx.lineCap = 'butt'; ctx.lineJoin = 'miter';
  ctx.lineWidth = Math.max(2 / k, S.vw * 0.0030 * thick);
  ctx.beginPath();
  for (const s of ((useSnapshot && S.expSnapshot && S.expSnapshot.segs) || S.segs || [])) { if (!s.visible) continue; ctx.moveTo(s.p1[0], s.p1[1]); ctx.lineTo(s.p2[0], s.p2[1]); }      // 書き出し中は開始時点の補助線で固定する（途中の編集で後半だけ線が変わらない）
  ctx.stroke();
  ctx.restore();
}

