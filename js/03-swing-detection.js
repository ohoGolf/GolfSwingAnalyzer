/* ---------------- 特徴量・スイング区間の検出 ---------------- */
function feat(s){
  const lm = s.lm; if (!lm) return null;
  if (Math.min(lm[11][2], lm[12][2], lm[23][2], lm[24][2]) < 0.3) return null;
  const SM = mid(lm[11], lm[12]), HM = mid(lm[23], lm[24]);
  let wx=0, wy=0, ww=0;
  for (const i of [15,16]) { const w = Math.max(lm[i][2], 0.05); wx += lm[i][0]*w; wy += lm[i][1]*w; ww += w; }
  return { t:s.t, lm, SM, HM, T:dist(SM,HM), H:[wx/ww, wy/ww] };
}
function medFilter(F, k){
  const out = F.map(f => ({...f}));
  for (let i=0;i<F.length;i++){
    const xs=[], ys=[];
    for (let j=Math.max(0,i-k); j<=Math.min(F.length-1,i+k); j++){ xs.push(F[j].H[0]); ys.push(F[j].H[1]); }
    out[i].H = [median(xs), median(ys)];
  }
  return out;
}
/* ---------------- スイング区間の検出 ----------------
   サンプリング間隔やスローモーションの倍率に依存しないよう、手の動きを「±0.15秒の窓での速さ」で見る。
   ①静止→動き出す→動き続ける区間（バースト）に分け、速さが最大の半分以上のバーストのうち最後のもの＝最後のスイング
   ②バーストの先頭＝テイクバック開始、手が最も速く下がった区間の終わり（手の最下点）＝インパクト付近、
     その間で手が最も高い所＝トップ
   ③テイクバック開始〜インパクトの時間（通常は約1.15秒）から、スローモーションの倍率 sf を推定する */
const SW_DELTA = 0.15;
function argmax(a){ let b = 0; for (let i=1;i<a.length;i++) if (a[i] > a[b]) b = i; return b; }
function handSpeeds(F, Tm){
  const n = F.length, v = new Array(n).fill(0);
  for (let i=0;i<n;i++){
    let j = i; while (j > 0 && F[i].t - F[j].t < SW_DELTA) j--;
    let k = i; while (k < n-1 && F[k].t - F[i].t < SW_DELTA) k++;
    const dt = F[k].t - F[j].t;
    v[i] = (dt < SW_DELTA || dt > 1.2) ? 0 : dist(F[k].H, F[j].H) / Tm / dt;
  }
  return v.map((_,i) => median(v.slice(Math.max(0,i-1), i+2)));
}
function handDy(F, Tm, i){                       // 手の縦方向の速さ（下向きが正、T/s）
  const n = F.length;
  let j = i; while (j > 0 && F[i].t - F[j].t < SW_DELTA) j--;
  let k = i; while (k < n-1 && F[k].t - F[i].t < SW_DELTA) k++;
  const dt = F[k].t - F[j].t;
  return dt < SW_DELTA ? 0 : (F[k].H[1] - F[j].H[1]) / Tm / dt;
}
/* 映像の切り替わり（スクリーンの再生を撮った動画や、編集された動画）に対応する：胴体の中心が短時間で大きく飛んだまま戻らない所で区切り、最後のシーンから順にスイングを探す */
function detectSwing(samples){
  const F0all = samples.map(feat).filter(Boolean);
  if (F0all.length < 8) return null;
  const TmAll = median(F0all.map(f => f.T));
  const cen = f => [(f.lm[11][0] + f.lm[12][0] + f.lm[23][0] + f.lm[24][0]) / 4, (f.lm[11][1] + f.lm[12][1] + f.lm[23][1] + f.lm[24][1]) / 4];
  const segs = []; let s0 = 0;
  for (let i=1;i<F0all.length;i++) {
    const dt = F0all[i].t - F0all[i-1].t;
    if (dt > 0.35 || dist(cen(F0all[i]), cen(F0all[i-1])) / TmAll <= 0.6) continue;
    if (i + 1 < F0all.length && dist(cen(F0all[i+1]), cen(F0all[i-1])) / TmAll <= 0.4) continue;       // 1コマだけの姿勢推定の乱れは、切り替わりとみなさない
    segs.push(F0all.slice(s0, i)); s0 = i;
  }
  segs.push(F0all.slice(s0));
  for (let k = segs.length - 1; k >= 0; k--) {
    if (segs[k].length < 8) continue;
    const r = detectCore(segs[k], k > 0);          // 2つ目以降のシーンの先頭は切り替わり直後なので、「最初から動いている」とは扱わない
    if (r && r.how === 'y') { r.tStart = Math.max(segs[k][0].t, r.tAddr || 0); r.nScenes = segs.length; return r; }
  }
  const r = detectCore(F0all, false);
  if (r) { r.tStart = Math.max(F0all[0].t, r.tAddr || 0); r.nScenes = segs.length; }
  return r;
}
function detectCore(F0, afterCut){
  if (F0.length < 8) return null;
  const Tm = median(F0.map(f => f.T));
  const F = medFilter(F0, 1), n = F.length;
  const v = handSpeeds(F, Tm), vmax = Math.max(...v);
  const q = Math.min(0.5, Math.max(0.1, 0.06 * vmax));
  const dd = F.map((_, i) => handDy(F, Tm, i));
  const q2 = Math.max(q, 0.1 * vmax);
  const ySorted = F.map(f => f.H[1]).sort((a, b) => a - b), yLowG = ySorted[Math.floor(0.85 * (n - 1))];      // 手が低い（構えの）高さの目安：全体の下位15%ではなく、低い側の85%点
  // ① 動きのまとまり（バースト）：v > q が続く区間。ゆっくりしたテイクバックの始まりまで、先頭を遡る
  let raw = []; let cur = null;
  for (let i=0;i<n;i++) {
    if (v[i] > q) {
      if (cur && F[i].t - F[cur.i1].t < 1.5) { cur.i1 = i; cur.pk = Math.max(cur.pk, v[i]); }
      else { cur = { i0:i, i1:i, pk:v[i] }; raw.push(cur); }
    }
  }
  // 手がほとんど動いていない状態（v ≤ 最大の0.1倍）が1秒以上続く所で、動きを分ける（スイングを2回含む動画で、微小な動きがつながって全体が1つの動きになるのを防ぐ）
  const split = [];
  for (const b of raw) {
    let s0 = b.i0, i = b.i0;
    while (i <= b.i1) {
      if (v[i] <= q2) {
        let j = i; while (j + 1 <= b.i1 && v[j+1] <= q2) j++;
        if (F[j].t - F[i].t >= 1.0 && i > s0 && j < b.i1) { split.push({ i0:s0, i1:i-1, pk:Math.max(...v.slice(s0, i)) }); s0 = j + 1; }
        i = j + 1;
      } else i++;
    }
    split.push({ i0:s0, i1:b.i1, pk:Math.max(...v.slice(s0, b.i1 + 1)) });
  }
  raw = split;
  const qlow = Math.max(0.05, 0.4*q);
  for (const b of raw) { const H1 = F[b.i0].H; while (b.i0 > 0 && v[b.i0-1] > qlow && dist(F[b.i0-1].H, H1) / Tm < 0.15) b.i0--; }      // 遡るのは、手がほとんど動いていない範囲（0.15T 以内）だけ。ゆっくりした動きが続く区間全体を巻き込まない
  // ② トップで手が高い位置に止まっている間（スローの演示など）は、スイングの途中とみなして1つにつなぐ
  const ysAt = i0 => { const t = F[i0].t, ys = F.filter(f => f.t >= t - 0.4 && f.t <= t).map(f => f.H[1]); return ys.length ? median(ys) : F[i0].H[1]; };
  const bursts = [];
  for (const b of raw) {
    const last = bursts[bursts.length - 1];
    if (last) {
      const gap = F[b.i0].t - F[last.i1].t, prevDur = F[last.sub.i1].t - F[last.sub.i0].t, ys = ysAt(last.i0);
      const high = F[last.i1].H[1] <= ys - 0.4*Tm && F[b.i0].H[1] <= ys - 0.4*Tm;
      if (b.i0 <= last.i1 + 1 || (gap <= Math.max(1.5, 1.2*prevDur) && high)) {
        last.i1 = Math.max(last.i1, b.i1); last.pk = Math.max(last.pk, b.pk); last.sub = { i0:b.i0, i1:b.i1 }; continue;
      }
    }
    bursts.push({ i0:b.i0, i1:b.i1, pk:b.pk, sub:{ i0:b.i0, i1:b.i1 } });
  }
  // 振り下ろしの候補を時刻順に調べ、「振り下ろしの後に手が再び上がる（フォロースルー）」ものを優先してインパクトとする。
  // フィニッシュをほどいて腕を下ろす動きは、振り下ろしだけを見ると本物のダウンスイングより速く見えることがあるが、その後は手が上がらないので見分けられる
  const pickDown = (iFrom, i1) => {
    const thr = Math.max(0.15 * vmax, q * 2);
    let first = null, followWin = null;
    for (let i = iFrom; i <= i1; i++) {
      if (dd[i] <= thr) continue;
      if (i > iFrom && dd[i - 1] >= dd[i]) continue;          // 下向きの速さの極大だけを候補にする
      let idn = i; while (idn + 1 <= i1 && dd[idn + 1] > 0.15 * dd[i]) idn++;
      const cand = { idn, iImp:idn };
      if (!first) first = cand;
      let yBot = -Infinity; for (let k = i; k <= Math.min(i1, idn + 2); k++) yBot = Math.max(yBot, F[k].H[1]);      // インパクト付近の手の最下点
      // フォロースルーで手が上がるのを見る窓は、スイングの速さに合わせる：固定0.8秒だとスローモーション（sf約6）では
      // 手の上昇が窓内に収まらず、本物のインパクトを落として後ろの動き（フィニッシュ後の手の上下）を拾ってしまう
      // （2026-12-11-b-2026年12月後.MOV：インパクト17.6秒の上昇が0.8秒で約26px＝0.3T境界となり、20.3秒を拾った）。
      // 窓は最初の候補（＝バックスイングの長さ）で決めて固定する：候補ごとに広げると、後ろの候補ほど
      // 有利になってフィニッシュ後の動きを拾ってしまう（2026-11-15-b-i／f-i で確認）
      if (followWin === null) followWin = Math.min(4, Math.max(0.8, 0.6 * (F[i].t - F[iFrom].t)));
      let yTopAfter = Infinity; for (let k = idn; k <= i1 && F[k].t <= F[idn].t + followWin; k++) yTopAfter = Math.min(yTopAfter, F[k].H[1]);
      if (yBot - yTopAfter >= 0.3 * Tm) return cand;          // 振り下ろしの後に手が 0.3T 以上上がった＝フォロースルーのある本物のインパクト
      i = idn;
    }
    return first;
  };
  // ③ 各バーストのスイングの形（構え→上がる→振り下ろす→最下点）を調べる
  const structure = (bu, early) => {
    const i0 = bu.i0, i1 = bu.i1, ta = F[i0].t;
    let t0 = ta, tAddr = 0, startsHighUsed = false;
    if (i0 === 0 && v[0] > q && !afterCut) {
      // 先頭から動いている：途中から始まる動画、または切り替わり直後の1コマ（前のシーン）が混ざる動画。手が最も低い所（構えの高さ）で静止していた区間があれば、そこから手が離れた時刻を t0 にする
      let yM = -Infinity; for (let i=i0;i<=i1;i++) yM = Math.max(yM, F[i].H[1]);
      const startsHigh = F[i0].H[1] <= yM - 0.5*Tm;           // 先頭の手が構えの高さより高い＝前のシーン（フィニッシュなど）の映像。そうでなければ従来どおり、先頭を t0 とする
      let iLow = i0; while (iLow < i1 && F[iLow].H[1] < yM - 0.03*Tm) iLow++;
      let iRise = iLow; while (iRise < i1 && F[iRise].H[1] > yM - 0.5*Tm) iRise++;
      const addr = F.slice(iLow, iRise + 1).filter(f => f.H[1] >= yM - 0.03*Tm);
      const P0 = [median(addr.map(f => f.H[0])), median(addr.map(f => f.H[1]))];
      let ia = iLow; for (let i=iLow;i<=iRise;i++) if (dist(F[i].H, P0) / Tm <= 0.03) ia = i;
      if (startsHigh && !(iLow === 0 && ia === 0)) t0 = F[Math.min(ia + 1, i1)].t;
      startsHighUsed = startsHigh;
      if (startsHigh && iLow > 0) tAddr = F[iLow].t;                       // 構えより前に別のシーンの映像が混ざっている：それより前は使わない
    } else {               // 先頭から動いている動画（途中から始まる切り抜き）以外は、構えの位置から実際に動き始めた時刻を t0 にする
      // 通常は動き出し直前0.4秒の位置を基準にする。ゆっくりした（スロー）テイクバックでは基準も一緒に動いてしまうので、少し前（1.2〜0.4秒前）の静止区間を基準にする
      let bs = early && i0 > 0 ? F.filter(f => f.t >= ta - 1.2 && f.t <= ta - 0.4) : [];
      if (bs.length >= 2 && median(bs.map(f => f.H[1])) < yLowG - 0.35 * Tm) bs = [];      // 遡った先が構えの高さでない（フィニッシュ等）場合は基準に使わない：そこからの動き出しはテイクバックではない
      let jj = i0;
      if (bs.length >= 2) { jj = F.findIndex(f => f.t >= ta - 0.4); if (jj < 0) jj = i0; }
      else bs = F.filter(f => i0 > 0 ? (f.t >= ta - 0.4 && f.t <= ta) : (f.t >= ta && f.t <= ta + 0.4));
      const H0 = bs.length ? [median(bs.map(f => f.H[0])), median(bs.map(f => f.H[1]))] : F[i0].H;
      while (jj < bu.i1 && dist(F[jj].H, H0) / Tm <= 0.03) jj++;
      t0 = F[jj].t;
    }
    { // t0 の時点で手が構えの高さに無い場合は、テイクバックではなく「フィニッシュ等からクラブを下ろす動き」の始まりを取り違えている。
      // 手が構えの高さまで下りて静止し、そこから動き出す所を t0 に取り直す（姿勢推定のノイズで動きが1つにつながったときに起きる）
      const iT0 = F.findIndex(f => f.t >= t0);
      if (iT0 >= 0 && F[iT0].H[1] < yLowG - 0.35 * Tm) {
        let ia = iT0; while (ia < i1 && F[ia].H[1] < yLowG - 0.15 * Tm) ia++;
        if (ia < i1 && ia > iT0) {
          let ie = ia; while (ie + 1 <= i1 && F[ie + 1].H[1] >= yLowG - 0.15 * Tm && F[ie + 1].t - F[ia].t <= 2.5) ie++;
          if (F[ie].t - F[ia].t >= 0.3) {          // 一瞬だけ手が低い（インパクトの通過など）は構えとみなさない
            const P0 = [median(F.slice(ia, ie + 1).map(f => f.H[0])), median(F.slice(ia, ie + 1).map(f => f.H[1]))];
            let jb = ia; for (let i = ia; i <= ie; i++) if (dist(F[i].H, P0) / Tm <= 0.03) jb = i;
            t0 = F[Math.min(jb + 1, i1)].t;
          }
        }
      }
    }
    const ys = F.filter(f => f.t >= t0 && f.t <= t0 + 0.3).map(f => f.H[1]);        // 動き出し直後の手の高さ（直前を含めると、映像の切り替わりの前のシーンが混ざることがある）
    const ysetup = ys.length ? median(ys) : F[i0].H[1];
    let iR = -1;
    for (let i=i0;i<=i1;i++) if (F[i].H[1] <= ysetup - 0.5*Tm) { iR = i; break; }
    const res = { t0, valid:false, how:'v', itop:0, iImp:0, tAddr };
    if (iR >= 0 && ysetup >= yLowG - 0.35 * Tm) {         // 構えの高さが、動画全体で手が低い高さに近いこと（スイング後に手が上がって下りる動きを、スイングと取り違えない）
      const pd = pickDown(iR, i1);
      if (pd) {
        let itop = iR; for (let i=iR;i<=pd.idn;i++) if (F[i].H[1] < F[itop].H[1]) itop = i;
        Object.assign(res, { valid:true, how:'y', itop, iImp:pd.iImp });
      }
    }
    if (res.valid) {
      // 動き出しは、トップから遡って「手の上昇が全体の10%を超えた所」で取り直す。構えの基準点からの離脱で決めると、ワッグルや姿勢推定のノイズで手が少し動いただけで早すぎる時刻になり、前のシーン（フィニッシュやクラブを下ろす動き）まで区間に含めてしまうため
      const yTop = F[res.itop].H[1], thr10 = ysetup - 0.1 * (ysetup - yTop);
      let it = res.itop; while (it > i0 && F[it].H[1] < thr10) it--;
      const tNew = F[Math.min(it + 1, res.itop)].t; if (tNew > res.t0) res.t0 = tNew;
    }
    if (res.valid) {
      // 同じ動きのまとまりの中に、さらに後のスイングが続いている場合（スイングを2回含む動画）は、最後のスイングを採る：
      // インパクト後に手が構えの高さ近くまで戻り、そこから再び 0.5T 以上上がって、振り下ろす動き
      let ysCur = ysetup;
      for (let guard=0; guard<4; guard++) {
        let k = -1; for (let i=res.iImp + 1; i<=i1; i++) if (F[i].H[1] >= ysCur - 0.25*Tm) { k = i; break; }
        if (k < 0) break;
        let yMax = F[k].H[1], iR2 = -1;
        for (let i=k; i<=i1; i++) { yMax = Math.max(yMax, F[i].H[1]); if (F[i].H[1] <= yMax - 0.5*Tm) { iR2 = i; break; } }
        if (iR2 < 0) break;
        let calmFrom = -1, calm = false;                                  // 構えで手が静止している区間（0.8秒以上）があること。なければ、スイング後に手を下ろして上げるだけの動き
        for (let i=k; i<=iR2; i++) { if (v[i] <= q2) { if (calmFrom < 0) calmFrom = i; if (F[i].t - F[calmFrom].t >= 0.8) { calm = true; break; } } else calmFrom = -1; }
        if (!calm) break;
        const pd2 = pickDown(iR2, i1);
        if (!pd2) break;
        const idn2 = pd2.idn;
        let itop2 = iR2; for (let i=iR2;i<=idn2;i++) if (F[i].H[1] < F[itop2].H[1]) itop2 = i;
        const imp2 = pd2.iImp;
        // 構えの高さ（k〜iR2 のうち手が最も低い所）に手が最後にあった時刻の次を、このスイングの動き出しとする
        let ia2 = k; for (let i=k; i<=iR2; i++) if (F[i].H[1] >= yMax - 0.05*Tm) ia2 = i;
        Object.assign(res, { t0:F[Math.min(ia2 + 1, iR2)].t, itop:itop2, iImp:imp2, tAddr:Math.max(res.tAddr || 0, F[k].t) });
        ysCur = yMax;
      }
    }
    if (!res.valid) { let im = i0; for (let i=i0;i<=i1;i++) if (v[i] > v[im]) im = i; res.itop = im; res.iImp = im; }
    return res;
  };
  // ④ 候補：ピークが 0.5×vmax 以上で長さ 0.3秒以上のバースト。スイングの形をしたものの中で、最後のものを採る（練習スイング→本番、スイング後に手を下ろす動きは除く）
  let cand = bursts.filter(b => b.pk >= 0.5 * vmax && F[b.i1].t - F[b.i0].t >= 0.3);
  if (!cand.length) {
    if (bursts.length) cand = [bursts.reduce((a, b) => (b.pk > a.pk ? b : a))];
    else { const im = argmax(v); cand = [{ i0:Math.max(0, im-5), i1:Math.min(n-1, im+5), pk:v[im] }]; }
  }
  const info = cand.map(b => {
    let r = structure(b, false);
    if ((F[r.iImp].t - r.t0) / 1.15 >= 2.5) r = structure(b, true);       // スローモーション（倍率2.5以上）では、動き出しの基準を静止区間から取り直す
    return { b, r };
  });
  // 時刻の前後が矛盾する候補（動き出しより前にインパクトがある等）は、スイングの形が確認できたとは扱わない。
  // 最後に選んでから無効にすると、前に本物のスイングがあっても全体が「見つからない」になってしまうため、
  // 候補の段階で外す（20261206_063015805.mp4：最後にカメラへ歩いてクラブを置く動きが候補になり、
  // t0=280.0 > ti=278.8 と矛盾して、240秒付近の本物のスイングまで捨てられていた）
  for (const x of info) {
    if (x.r.valid && !(x.r.t0 < F[x.r.iImp].t && F[x.r.itop].t >= x.r.t0 && F[x.r.itop].t <= F[x.r.iImp].t)) { x.r.valid = false; x.r.how = 'v'; }
  }
  const okc = info.filter(x => x.r.valid);
  const pick = (okc.length ? okc : info)[(okc.length ? okc : info).length - 1];
  const r = pick.r, t0 = r.t0, itop = r.itop, iImp = r.iImp, ti = F[iImp].t;
  if (!(t0 < ti) || F[itop].t < t0 || F[itop].t > ti) r.how = 'v';          // 時刻の前後が矛盾する検出（動き出しより前にインパクトがある等）は、スイングの形が確認できたとは扱わない。途中の区間だけを見たときに、フォロースルーやクラブを下ろす動きから「らしく見える形」を組み立ててしまうことがあるため
  const sf = Math.min(8, Math.max(1, (ti - t0) / 1.15));       // スローモーション倍率（通常の速さなら1付近）
  // フィニッシュ：インパクト後に手元が静止。静止が見つからない場合の既定値は ti+2sf だと長すぎる：
  // ゆっくりしたスイングでは sf が大きく出て、フィニッシュで止まった後も数秒残ってしまう
  // （2026-12-17 実機：フィニッシュ後も区間が長く残った。69本でも45本は静止が見つからず既定値で
  // 区間末尾が決まっていた）。静止が見つかった69本の te-ti は大半が 0.5〜0.75sf なので、
  // 既定値はそれより少し長めの max(1.0, 0.95sf) にする（スローモーションでも sf に比例して伸びる）
  let te = ti + Math.max(1.0, 0.95*sf); const hold = Math.min(0.3*sf, 0.8);      // 静止とみなす持続時間も sf に比例させすぎない：sf が大きいと窓が長くなり、姿勢推定の跳ね1点で静止判定が全滅する
  for (let j=0; j<n; j++) {
    const t = F[j].t; if (t < ti + 0.3*sf) continue;
    if (t + hold > F[n-1].t) break;
    // 窓内の全サンプルが静止している必要はない：暗い室内や手が体に隠れるフィニッシュでは
    // ランドマークが時々跳ね、その1点で静止判定が落ち続けて既定値まで区間が伸びる。
    // 中央値が静止域にあり、静止域のサンプルが7割以上あれば止まったとみなす
    const vs = []; for (let k=j; k<n && F[k].t <= t + hold; k++) vs.push(v[k]);
    if (vs.length && median(vs) <= q*1.6 && vs.filter(x => x <= q*1.6).length >= 0.7 * vs.length) { te = t; break; }
  }
  te = Math.max(te, ti + 0.5*sf);      // 下限はフォロースルー途中の一瞬の静止を拾わないためのもの。0.9*sf だと、ゆっくりしたスイング（sf が大きい）で「手が止まった時刻＝フィニッシュ」より大きく後ろへずれてしまう（IMG_3868: 静止検出 24.9s に対し下限 26.3s）
  te = Math.min(te, ti + Math.max(1.2, 1.1*sf));      // 上限：フィニッシュで止まらずクラブを下ろし続ける・歩き出す動画では、最初に静止する所はフィニッシュではなく下ろし終わった所になる。69本で静止が見つかったものの te-ti は IMG_2316.mov（2.95sf）を除き1.05sf以下だったため、それより少し長めで切る
  return { F0, F, Tm, v, q, vmax, t0, ttop:F[itop].t, ti, sf, te, how:r.how, nBursts:bursts.length, tAddr:r.tAddr || 0 };
}
function addrEvidence(list){      // 正面/後方判定に使う構え証拠の絞り込み：手が構えの高さ（低い所）にあり、できれば静止しているサンプルだけを使う
  // t0 の推定が遅れると（ゆっくりしたテイクバックは動きのまとまりとして検出されるのが遅く、
  // 動き出しの取り直しもその先頭より前へは遡れない）、「t0 より前」のサンプルの大半が
  // 肩の回転したバックスイング中になり、正面では肩幅比が小さく・鼻が肩の外に出て後方と誤判定する
  // （2026-12-17 実機：構えでは肩幅比約0.71・鼻は肩の間なのに back 判定）。
  // 手が上がったサンプルは構えではないので除く。絞り込んで3点未満になる場合は従来どおり全体を使う
  if (list.length < 3) return list;
  const Tm = median(list.map(f => f.T));
  const ys = list.map(f => f.H[1]).sort((a, b) => a - b), yLow = ys[Math.floor(0.85 * (ys.length - 1))];      // 手が低い高さの目安（外れ値1点に引っ張られないよう85%点）
  const low = list.filter(f => f.H[1] >= yLow - 0.25 * Tm);
  if (low.length < 3) return list;
  const still = low.filter(f => {
    const i = list.indexOf(f), a = list[Math.max(0, i - 1)], b = list[Math.min(list.length - 1, i + 1)], dt = b.t - a.t;
    return dt <= 0 || dist(b.H, a.H) / Tm / dt <= 0.35;      // 構えの静止区間（S.addrT）と同じ静止の目安
  });
  return still.length >= 3 ? still : low;
}
function setPass1Evidence(r){      // パス1の証拠を残す。正面/後方判定に使うのは構え区間だけ（スイング中は肩が回転し、正面では肩幅比が小さく、後方では大きく出るため、全区間の中央値を証拠にすると逆向きに働く）
  S.ratio1 = median(r.F0.map(f => Math.abs(f.lm[11][0] - f.lm[12][0]) / f.T));      // 従来値（保存・診断互換のため残す）
  // 証拠は「t0 より前で最後の、手が低く静止した区間（＝構え）」から取る。t0 の手前の固定窓だけだと、
  // ゆっくりしたテイクバックで t0 の推定が大きく遅れた場合に窓自体がバックスイング中に入り、
  // パス2窓にも構えが入らなくなる（正面では肩幅比が小さく出て後方と誤判定する）。
  // 静止区間の終わりが t0 から離れている場合は、構えではなく「カメラを向いて立っていた」等の
  // 別の静止の可能性があるため使わず、従来の固定窓（手の高さ・静止で絞ったもの）に戻す
  let addr = null;
  S.addr1Run = false;
  {
    const list = r.F0.filter(f => f.t <= r.t0 + 0.02 && f.t >= (r.tStart || 0));
    if (list.length >= 5) {
      const Tm = median(list.map(f => f.T));
      const v = list.map((f, i) => {
        const a = list[Math.max(0, i - 1)], b = list[Math.min(list.length - 1, i + 1)], dt = b.t - a.t;
        return dt > 0 ? dist(b.H, a.H) / Tm / dt : 0;
      });
      let runs = [], cur = null;
      for (let i = 0; i < list.length; i++) {
        if (v[i] <= 0.35) { if (!cur) cur = { s:i, e:i }; else cur.e = i; }
        else if (cur) { runs.push(cur); cur = null; }
      }
      if (cur) runs.push(cur);
      runs = runs.filter(x => list[x.e].t - list[x.s].t >= 0.3);
      if (runs.length) {
        const yOf = x => median(list.slice(x.s, x.e + 1).map(f => f.H[1]));
        const yLow = Math.max(...runs.map(yOf));
        const okRuns = runs.filter(x => yOf(x) >= yLow - 0.2 * Tm);
        if (okRuns.length) {
          const run = okRuns[okRuns.length - 1];
          if (list[run.e].t >= r.t0 - Math.max(1.0, 1.0 * r.sf)) {
            const ev = addrEvidence(list.slice(run.s, run.e + 1));
            if (ev.length >= 3) { addr = ev; S.addr1Run = true; }
          }
        }
      }
    }
  }
  if (!addr) addr = addrEvidence(r.F0.filter(f => f.t <= r.t0 + 0.02 && f.t >= Math.max(r.tStart || 0, r.t0 - (1.2 + 0.4 * Math.max(1, r.sf)))));
  S.ratio1Addr = addr.length ? median(addr.map(f => Math.abs(f.lm[11][0] - f.lm[12][0]) / f.T)) : null;
  S.nose1Addr = addr.length ? addr.reduce((a, f) => a + ((f.lm[0][0] >= Math.min(f.lm[11][0], f.lm[12][0]) && f.lm[0][0] <= Math.max(f.lm[11][0], f.lm[12][0])) ? 1 : 0), 0) / addr.length : null;
  S.addr1N = addr.length;
}
function coarse(samples1){
  const r = detectSwing(samples1);
  if (!r) throw new Error('人物（ゴルファー）を検出できませんでした。全身が写っている動画でお試しください。');
  setPass1Evidence(r);
  return { t0:r.t0, ti:r.ti, sf:r.sf, tStart:r.tStart || 0 };
}
function fine(samples2, dt2){
  const F2raw = samples2.map(feat).filter(Boolean);
  if (F2raw.length < 12) throw new Error('スイング区間の姿勢を十分に検出できませんでした。');
  S.F2 = F2raw;      // シャフト検出で「そのフレーム時刻の姿勢」を使うため保持する
  const r = detectSwing(samples2);
  const t0 = r.t0, sf = r.sf;
  S.t0 = t0; S.tp = r.ti; S.ttop = r.ttop; S.tStart = r.tStart || 0; S.detectHow = r.how;
  S.start = Math.max(S.tStart, 0, t0 - 1.2*sf);          // 映像が切り替わっている動画では、最後のシーンの先頭より前は使わない
  S.end = Math.min(S.dur, r.te + Math.min(0.8*sf, 0.5));      // 区間の終わりはフィニッシュで手が止まった所＋少しだけ。0.8*sf だと sf が大きい動画でフィニッシュ後にクラブを下ろす所まで入ってしまう
  S.slow = sf;
  {          // 前のスイングの終わりが区間に入らないようにする：動き出し（t0）より前に大きな手の動きがあり、その後 0.6*sf 秒以上の静止（＝このスイングの構え）があるなら、区間の開始はその動きの終わりまでにする
    let lastMove = -1;
    for (let i = 1; i < F2raw.length; i++) {
      if (F2raw[i].t >= t0 - 0.05) break;
      const dt = F2raw[i].t - F2raw[i - 1].t; if (dt <= 0) continue;
      if (dist(F2raw[i].H, F2raw[i - 1].H) / F2raw[i].T / dt > 0.9) lastMove = i;
    }
    if (lastMove >= 0) {
      const tePrev = F2raw[lastMove].t;
      if (tePrev > S.start && (t0 - tePrev) >= 0.6 * sf) S.start = Math.min(tePrev + 0.05, t0);
    }
  }

  /* 構えの静止区間の末端 S.addrT：t0 の推定が遅れると、セットアップ窓もシャフト検出の候補フレームも
     テイクバック初期（手はまだ静かでもヘッドは回り始める）に入ってしまい、付け根がずれる。
     手の速度が持続的に小さい区間（ラン）のうち、手の高さがアドレスらしい（最も低い）ものの最後の終わりを基準時刻とする */
  S.addrT = null;
  {
    const af = F2raw.filter(f => f.t <= t0 + 0.02);
    if (af.length >= 5) {
      const Tm = median(af.map(f => f.T));
      const v = af.map((f, i) => {
        const a = af[Math.max(0, i - 1)], b = af[Math.min(af.length - 1, i + 1)], dt = b.t - a.t;
        return dt > 0 ? dist(b.H, a.H) / Tm / dt : 0;
      });
      let runs = [], cur = null;
      for (let i = 0; i < af.length; i++) {
        if (v[i] <= 0.35) { if (!cur) cur = { s: i, e: i }; else cur.e = i; }
        else if (cur) { runs.push(cur); cur = null; }
      }
      if (cur) runs.push(cur);
      runs = runs.filter(r => af[r.e].t - af[r.s].t >= 0.3);
      if (runs.length) {
        const yOf = r => median(af.slice(r.s, r.e + 1).map(f => f.H[1]));
        const yLow = Math.max(...runs.map(yOf));
        const okRuns = runs.filter(r => yOf(r) >= yLow - 0.2 * Tm);
        if (okRuns.length) S.addrT = af[okRuns[okRuns.length - 1].e].t;
      }
    }
  }

  /* セットアップ姿勢＝テイクバック直前の静止姿勢（中央値） */
  const tw = t0 - 0.08 * Math.max(0, sf - 1);               // スローモーションでは、テイクバックがゆっくりで手が動き始めているので、さらに前の静止姿勢を使う
  let win = F2raw.filter(f => f.t >= Math.max(tw - 0.7, S.tStart) && f.t <= tw);
  // 静止区間が窓より前に終わっている場合（窓がテイクバック初期に掛かっている）、窓を静止区間に取り直す
  if (S.addrT != null && S.addrT < tw - 0.25) {
    const w2 = F2raw.filter(f => f.t >= S.addrT - 0.7 && f.t <= S.addrT + 0.02);
    if (w2.length >= 3) win = w2;
  }
  if (win.length < 3) win = F2raw.filter(f => f.t <= t0 + 0.1).slice(-6);
  if (win.length < 1) win = F2raw.slice(0, 4);
  const lm = [];
  for (let i=0;i<33;i++) lm.push([ median(win.map(f=>f.lm[i][0])), median(win.map(f=>f.lm[i][1])), median(win.map(f=>f.lm[i][2])) ]);
  S.setup = lm;
  S.setupT = win.length ? median(win.map(f => f.t)) : t0 - 0.35;      // セットアップ窓の中央の時刻：シャフト検出やシルエット計測に使う「構えの画像」は、窓の端（テイクバック開始直前）ではなく中央で取る（端ではクラブが浮き始めていることがある）
  const SM = mid(lm[11], lm[12]), HM = mid(lm[23], lm[24]);
  S.T = dist(SM, HM);
  S.dirx = lm[0][0] > HM[0] ? 1 : -1;
  const ratio = Math.abs(lm[11][0] - lm[12][0]) / S.T;   // 構え姿勢の肩幅比で判定（スイング中は肩が回転するため）
  // 構え区間（パス2の先頭〜テイクバック開始）全体でも集計する。セットアップ一瞬の推定が外れると肩幅比が小さく出て、正面を後方と誤判定することがあるため、区間の中央値で安定させる。
  // ただし t0 より前＝構えとは限らない：t0 の推定が遅れるとバックスイング中（肩が回転し、正面では肩幅比が
  // 小さく出る）のサンプルが大半を占めるため、証拠は手が低く静止したサンプルに絞る（addrEvidence）。
  // 構えの静止区間の末端 S.addrT が分かっている場合は、その手前の窓を優先する（セットアップ窓の
  // 取り直しと同じ考え方。以前はセットアップ姿勢だけ取り直し、判定の証拠は取り直していなかった）
  const addrF = F2raw.filter(f => f.t <= t0 + 0.02);
  let addrE = addrEvidence(addrF);
  if (S.addrT != null && S.addrT >= t0 - Math.max(2.0, 1.5 * sf) && addrF.length >= 3) {
    const nearRaw = addrF.filter(f => f.t <= S.addrT + 0.02 && f.t >= Math.max(S.tStart || 0, S.addrT - (1.2 + 0.4 * Math.max(1, sf))));
    // ゆっくりしたテイクバック自体が「静止区間」に入ると S.addrT がバックスイング中まで進み、
    // その近傍だけを見ると肩の回転した証拠になる。近傍の手が構えの高さ（addrF全体で手が低い所）
    // から離れている場合は近傍を優先せず、全体から絞った証拠を使う
    const TmA = median(addrF.map(f => f.T)), ysA = addrF.map(f => f.H[1]).sort((a, b) => a - b);
    const yLowA = ysA[Math.floor(0.85 * (ysA.length - 1))];
    if (nearRaw.length >= 3 && median(nearRaw.map(f => f.H[1])) >= yLowA - 0.25 * TmA) {
      const near = addrEvidence(nearRaw);
      if (near.length >= 3) addrE = near;
    }
  }
  let ratioA = ratio, noseA = -1;
  if (addrE.length >= 3) {
    ratioA = median(addrE.map(f => Math.abs(f.lm[11][0] - f.lm[12][0]) / f.T));
    noseA = addrE.reduce((a, f) => a + ((f.lm[0][0] >= Math.min(f.lm[11][0], f.lm[12][0]) && f.lm[0][0] <= Math.max(f.lm[11][0], f.lm[12][0])) ? 1 : 0), 0) / addrE.length;      // 鼻が左右の肩の間にある割合：正面では高く、後方（飛球線後方）では鼻は肩の外側に出る
  }
  // 顔の見えやすさ（鼻・目の visibility）は、後方からでも高く出ることが実測で分かったため、正面/後方の判別には使わない
  if (r.how !== 'y') S.viewAuto = (ratioA > 0.5 && noseA >= 0.6) ? 'front' : 'back';      // スイングの形が確認できていない動画では、正面の証拠が強いときだけ正面にする（スイング無しの後方動画に正面線を描かない）。69本の構え証拠は正面が肩幅比0.54以上・後方が0.22以下と大きく離れているため、境界はパス1の正面証拠（0.5）とそろえる
  else if (ratioA > 0.45) S.viewAuto = 'front';
  else if (ratioA < 0.35) S.viewAuto = noseA >= 0.6 ? 'front' : 'back';
  else S.viewAuto = noseA >= 0.5 ? 'front' : 'back';      // 中間帯は鼻の位置で決める。判定は構え区間全体の中央値（ratioA）を主に使う：セットアップ一瞬の値は、窓がテイクバックに掛かると肩の回転で大きくずれるため
  // パス1の構え証拠の併用。パス1で「最後の構え静止区間」から取れた強い証拠は、パス2の証拠より優先する：
  // t0 の推定が大きく遅れるとパス2窓に構えが入らず、パス2の証拠は肩の回転したバックスイング中の
  // ものになるため、はっきり後方らしく見えても当てにならない（2026-12-17 実機）。
  // 69本のパス1静止区間証拠は正面が肩幅比0.54以上・鼻1.0、後方が0.19以下・鼻0と大きく離れている。
  // 静止区間から取れなかった場合（固定窓の証拠）は、従来どおり曖昧な場合だけ併用する
  if (S.addr1N >= 3 && S.ratio1Addr != null && S.nose1Addr != null) {
    const pass1Front = S.ratio1Addr > 0.5 && S.nose1Addr >= 0.6;
    const pass1Back = S.ratio1Addr < 0.3 && S.nose1Addr < 0.4;
    // ただしパス2の証拠が明確に反対（後方なら肩幅比0.22以下、正面なら0.55以上）の場合は上書きしない：
    // 構え前にカメラを向いて立っていた等の静止区間を構えと取り違えた場合に、本物の判定を壊さないため
    if (S.addr1Run && S.ratio1Addr > 0.55 && S.nose1Addr >= 0.6 && ratioA >= 0.22) S.viewAuto = 'front';
    else if (S.addr1Run && S.ratio1Addr < 0.25 && S.nose1Addr <= 0.3 && ratioA <= 0.55) S.viewAuto = 'back';
    else if (addrE.length < 3 && r.how === 'y') {
      if (pass1Front) S.viewAuto = 'front';
      else if (pass1Back) S.viewAuto = 'back';
    } else if (r.how !== 'y' && pass1Front && ratioA > 0.45 && noseA >= 0.5) {
      S.viewAuto = 'front';      // 形未確認でも、パス1・パス2の両方に正面の証拠がある場合だけ正面にする
    } else if (r.how === 'y' && ratioA >= 0.35 && ratioA <= 0.45 && noseA >= 0.4 && noseA <= 0.6) {
      if (pass1Front) S.viewAuto = 'front';
      else if (pass1Back) S.viewAuto = 'back';
    }
  }
  S.view = S.viewAuto;

  /* 正面の線は全てセットアップ姿勢から作るため、構えの最中に体が動く（ワッグル・体重移動）と、表示開始フレームの体と線全体が一方向にずれる。
     開始フレームでも構え姿勢なら、セットアップ姿勢の位置を開始フレームの体の位置に合わせてから線を作る */
  S.anchorD = null; S.anchorRaw = null; S.headAnchorDx = 0;
  if (S.view === 'front') {
    // セットアップ姿勢を取り直す：構え区間のうち「手が構え位置にある」サンプルだけを使い、テイクバック開始に最も近い最大10点の中央値にする
    // （通常の窓はテイクバック初期の姿勢が混ざり、体の位置がずれることがある。正面の線は全てこの姿勢から作るので、影響が大きい）
    if (addrF.length >= 3) {
      const hA = [median(addrF.map(f => f.H[0])), median(addrF.map(f => f.H[1]))];
      const still = addrF.filter(f => Math.hypot(f.H[0] - hA[0], f.H[1] - hA[1]) <= 0.18 * S.T);
      const use = still.slice(-10);
      if (use.length >= 3) S.setup = S.setup.map((_, i) => [median(use.map(f => f.lm[i][0])), median(use.map(f => f.lm[i][1])), median(use.map(f => f.lm[i][2]))]);
    }
    // 表示開始フレームでも構え姿勢なら、線の基準位置をそのフレームの体の位置（肩と腰の平均）に合わせる。開始がパス2の窓より少し前でも、最も近いサンプルで判定する
    const stF = [...F2raw].sort((a, b) => Math.abs(a.t - S.start) - Math.abs(b.t - S.start)).slice(0, 10).filter(f => Math.abs(f.t - S.start) <= 1.0);
    if (stF.length >= 2) {
      const lm2 = S.setup;
      const smS = [median(stF.map(f => f.SM[0])), median(stF.map(f => f.SM[1]))];
      const hmS = [median(stF.map(f => f.HM[0])), median(stF.map(f => f.HM[1]))];
      const smSetup = [(lm2[11][0] + lm2[12][0]) / 2, (lm2[11][1] + lm2[12][1]) / 2];
      const hmSetup = [(lm2[23][0] + lm2[24][0]) / 2, (lm2[23][1] + lm2[24][1]) / 2];
      const dSM = [smS[0] - smSetup[0], smS[1] - smSetup[1]];
      const dHM = [hmS[0] - hmSetup[0], hmS[1] - hmSetup[1]];
      // 肩と腰の差分が大きく食い違う場合は腰ランドマークの跳ね（スカート等で開始直後の腰位置が不安定）を疑い、
      // 肩の差分だけを使う（IMG_202611091942407：肩差約-1pxに対し腰差約-20pxで、全線が12.7px上へずれた）
      const d = Math.hypot(dSM[0] - dHM[0], dSM[1] - dHM[1]) > 0.15 * S.T ? dSM
              : [(dSM[0] + dHM[0]) / 2, (dSM[1] + dHM[1]) / 2];
      const hS = [median(stF.map(f => f.H[0])), median(stF.map(f => f.H[1]))];
      const hSetup = [(lm2[15][0] + lm2[16][0]) / 2, (lm2[15][1] + lm2[16][1]) / 2];
      // ここで測った差は「生の座標」の差で、カメラ自体の移動も含んでいる。手ブレ補正が効く動画では表示時にカメラ移動が取り除かれるため、
      // 実際に姿勢へ適用するのは09（補正の準備が終わった後）：開始フレームの補正量を差し引いた「体の移動分だけ」を S.anchorRaw として渡す
      if (Math.hypot(hS[0] - hSetup[0], hS[1] - hSetup[1]) < 0.5 * S.T && Math.hypot(d[0], d[1]) > 0.02 * S.T && Math.hypot(d[0], d[1]) < 0.6 * S.T) S.anchorRaw = d;
      else S.anchorRaw = null;
      // 頭だけの位置合わせ：体中心が合っていても、構え中に頭の向きが変わると耳中心だけがずれる
      // （2026-11-13-f-IMG_0024：耳中心が開始509→セットアップ489と20px動き、頭の線2本が全体にずれた）。
      // アンカーで動く分を差し引いた残りを、頭部線の中心への補正量として渡す
      const earS = median(stF.map(f => (f.lm[7][0] + f.lm[8][0]) / 2));
      const earSetup = (lm2[7][0] + lm2[8][0]) / 2;
      const resid = (earS - earSetup) - (S.anchorRaw ? S.anchorRaw[0] : 0);
      if (Math.abs(resid) > 0.04 * S.T) S.headAnchorDx = Math.max(-0.15 * S.T, Math.min(0.15 * S.T, resid));
    }
  }
}
/* 指定した時刻の姿勢を順に取得する。姿勢推定を行っている間に、次の時刻へのシーク（デコード）を先に始めて待ち時間を重ねる。
   presFloor を指定すると、提示確認が3回連続で上限（120ms）まで待った場合に待ちをその値まで短くする
   （提示通知が当てにならない環境では、毎回120ms待っても確認できず、数百サンプルで数十秒の無駄になるため。
   通知が働く環境では提示済みで即戻るか上限内に確認できるので、この短縮は効かない） */
function newScanStat(){ return { n:0, seek:0, pres:0, presNg:0, pose:0, draw:0, other:0 }; }      // 処理時間ログの内訳計測用（スイング探索・詳細解析）
function finishScanStat(stat, totalSec){      // スキャン以外の時間（候補判定・詳細解析の集計等）を「その他」に寄せ、内訳の合計が処理時間と一致するようにする
  if (!stat) return;
  stat.other += Math.max(0, totalSec - (stat.seek + stat.pres + stat.pose + stat.draw + stat.other));
}
function scanStatText(stat, totalSec, dig){      // 内訳の表示文（処理時間ログと設定「検出結果」で共通）。シーク待ちは姿勢推定と並行して進んだ分を除く「実際に待った時間」
  if (!stat || totalSec == null) return '';
  const f = x => x.toFixed(dig == null ? 2 : dig);
  const pc = x => totalSec > 0 ? '（' + Math.round(x / totalSec * 100) + '%）' : '';
  return `シーク・復号待ち ${f(stat.seek)}秒${pc(stat.seek)}／提示確認 ${f(stat.pres)}秒${pc(stat.pres)}・未確認${stat.presNg}回／姿勢推定 ${f(stat.pose)}秒${pc(stat.pose)}／描画・その他 ${f(stat.draw + stat.other)}秒${pc(stat.draw + stat.other)}`;
}
async function scanTimesSeek(times, onStep, presFloor, stat, base){      // 従来方式：1コマずつシーク＋提示確認して姿勢推定する。base は進捗表示用の通し番号の開始値
  const out = [];
  if (!times.length) return out;
  let pend = seek(times[0]);
  let presTimeouts = 0;
  for (let i=0;i<times.length;i++){
    let tMark = performance.now();
    await pend;
    if (stat) stat.seek += (performance.now() - tMark) / 1000;      // 次コマのシークは姿勢推定中に先行開始するため、ここで測れるのは重なりを除いた待ち時間（壁時計への寄与そのもの）
    tMark = performance.now();
    let presOk = await framePresented(wv, times[i], presFloor && presTimeouts >= 3 ? presFloor : 120);      // seeked 後も提示フレームが遅れる環境（iPad）では、前の時刻の画で推定してサンプル時刻と姿勢が食い違う。提示済みなら即戻るので、遅れる場合だけ短く待つ
    if (!presOk && presTimeouts < 3) {      // 見切られたら一度だけ長めに取り直す（別時刻の画の姿勢をその時刻のサンプルとして混入させない）。連続して見切られる環境では速度を優先して従来通り進む
      await seek(times[i]);
      presOk = await framePresented(wv, times[i], 600);
    }
    if (stat) { stat.pres += (performance.now() - tMark) / 1000; if (!presOk) stat.presNg++; }
    presTimeouts = presOk ? 0 : presTimeouts + 1;
    tMark = performance.now();
    actx.drawImage(wv, 0, 0, aw, ah);
    if (stat) stat.draw += (performance.now() - tMark) / 1000;
    if (i + 1 < times.length) pend = seek(times[i+1]);
    tMark = performance.now();
    const lm0 = await runPose();
    if (stat) stat.pose += (performance.now() - tMark) / 1000;
    const lm = (!presOk && presTimeouts < 3) ? null : lm0;      // 提示が確認できない孤立サンプルは、別時刻の姿勢をその時刻として使わず欠測にする。連続して確認できない環境では速度優先の従来動作を保つ
    out.push({ t: times[i], lm });
    if (onStep) { tMark = performance.now(); onStep((base || 0) + i, times[i]); if (stat) stat.other += (performance.now() - tMark) / 1000; }
  }
  return out;
}
/* 高速復号スキャン（2026-12-15）：処理時間ログの内訳でシーク待ちが最大（スイング探索の43%・
   詳細解析の35%、提示確認は3〜4%で未確認0回）だったため、書き出し用の高速復号（js/08 decodeAt）を
   スキャンにも使う。対象時刻を含むコマを連続復号で取り出すので、選ばれるコマはシーク提示時と同じで、
   姿勢推定の順序も同じ。使えない環境・途中で止まった場合は、残りを従来のシーク方式で取得する。
   復号した画で人物がほとんど検出できない場合（向き・色の取り違え等）は、シーク方式で取り直して
   検出できた方を採用する（人物が写っていない区間では取り直し分だけ余分にかかるが、誤った画のまま
   「スイング無し」と判定して読み込みに失敗する事態を防ぐため） */
async function scanTimes(times, onStep, presFloor, stat){
  if (stat) stat.n += times.length;
  const span = times.length ? times[times.length - 1] - times[0] : 0;
  const canFast = times.length >= 24 && span <= 90 && S.url && typeof decodeAt === 'function' &&
    ('VideoDecoder' in window) && !(S.file && S.file.size > 600 * 1024 * 1024);
  // 区間が長い・間隔が粗いスキャンでは、使わないコマまで全部復号することになるため従来方式にする。
  // ファイル全体をメモリへ読む方式のため、巨大ファイルでも従来方式にする（demux 側でも同じ上限）
  if (!canFast) return scanTimesSeek(times, onStep, presFloor, stat, 0);
  const out = [];
  let poseMs = 0, drawMs = 0, stepMs = 0;
  const tStart = performance.now();
  const got = await decodeAt(times, async (src, k) => {
    let tMark = performance.now();
    actx.drawImage(src, 0, 0, aw, ah);
    drawMs += performance.now() - tMark;
    tMark = performance.now();
    const lm = await runPose();
    poseMs += performance.now() - tMark;
    out.push({ t: times[k], lm });
    if (onStep) { tMark = performance.now(); onStep(k, times[k]); stepMs += performance.now() - tMark; }
  }, () => {      // 復号が極端に遅い環境では、残りをシーク方式に任せる（シークが1コマ1秒以上かかる実機報告もあるため、判定は緩めにする）
    const el = performance.now() - tStart;
    return el > 3000 && out.length >= 10 && el / out.length > 250;
  });
  if (stat) {
    stat.pose += poseMs / 1000; stat.draw += drawMs / 1000; stat.other += stepMs / 1000;
    stat.seek += Math.max(0, performance.now() - tStart - poseMs - drawMs - stepMs) / 1000;      // 復号・ファイル読み出し・最初のコマの一致確認の待ちは「シーク・復号待ち」に寄せる
  }
  if (got >= times.length) {
    const hit = out.filter(s => s.lm).length;
    if (hit >= Math.max(3, times.length * 0.2)) return out;
    const redo = await scanTimesSeek(times, onStep, presFloor, stat, 0);      // 人物がほとんど検出できない：画の取り違えを疑い、従来方式で取り直す
    return redo.filter(s => s.lm).length > hit ? redo : out;
  }
  if (got > 0) {      // 途中まで復号できた：残りだけ従来方式で取得し、姿勢推定の順序は保つ
    const rest = await scanTimesSeek(times.slice(got), onStep, presFloor, stat, got);
    return out.concat(rest);
  }
  return scanTimesSeek(times, onStep, presFloor, stat, 0);      // 高速復号が使えなかった：従来どおり
}
function setAnalysisSize(maxSide){               // 姿勢推定用の画像サイズ：元の大きさ（横幅が1280pxを超えるときは縮小）。maxSide があれば長辺をそれ以下にする
  let sc = S.vw > 1280 ? 1280 / S.vw : 1;
  if (maxSide) sc = Math.min(sc, maxSide / Math.max(S.vw, S.vh));
  aw = Math.max(64, Math.round(S.vw * sc)); ah = Math.max(64, Math.round(S.vh * sc));
  if (an.width !== aw || an.height !== ah) { an.width = aw; an.height = ah; }
}
async function analyze(){
  S.frames = null;
  setAnalysisSize(0);       // 拡大はしない（拡大すると人物の検出が不安定になる動画があるため）
  const rp = window.__GSA_REPLAY;           // 検証用：取得済みサンプルの再利用
  if (rp) { coarse(rp.samples1); fine(rp.samples2, rp.dt2); S.cap = rp; return; }

  /* パス1：スイングの位置を探す（粗いスキャン）。長い動画では末尾の区間から探し、見つからなければ区間を前に広げる（最後のスイングが目的のため。流し撮りを止めた直後に素早く表示したいケース向け） */
  const dbg = window.__GSA_DT || {};
  const dt1 = dbg.dt1 || Math.min(0.2, Math.max(0.1, S.dur / 60));
  const longVideo = S.dur > 60 && !dbg.noShrink;      // 長い動画はパス1の取得回数自体が支配的になる（289秒動画で末尾チャンク434サンプル、実機で探索に5分弱。2026-12-14 報告）。検証指定時は従来条件にする
  setAnalysisSize(dbg.noShrink ? 0 : (longVideo ? 640 : 1024));      // 長い動画のパス1は長辺640で取得する（パス2は従来どおり元の大きさ。姿勢推定の内部入力は256前後なので、粗い位置探しには十分）
  const resetPose = () => { try { if (pose && pose.reset) pose.reset(); } catch (e) {} };      // 前の動画・前のパスの追跡状態を引き継がない（結果の再現性のため）
  const tA = performance.now();
  const scan1 = newScanStat();      // スイング探索の内訳（シーク待ち・提示確認・姿勢推定・描画その他）。処理時間ログで支配的な待ちを特定するため
  let samples1 = null, cr = null, scanned1 = 0;      // scanned1＝パス1で実際に取得した総コマ数（処理時間ログ用。最終サンプル数だけでは再取得分が見えない）
  if (dbg.dt1 || dbg.noShrink || S.dur <= 25) {          // 検証指定時と短い動画は従来どおり全体スキャン
    const n1 = Math.floor((S.dur - 0.05)/dt1);
    const t1 = []; for (let i=0;i<=n1;i++) t1.push(i*dt1);
    resetPose();
    scanned1 = t1.length;
    samples1 = await scanTimes(t1, (i, t) => { if (i % 3 === 0) setPhase('スイングを探しています…', 0.05 + 0.40*i/Math.max(1,n1), `${fmt(t)} / ${fmt(S.dur)}`); }, 25, scan1);
    cr = coarse(samples1);
  } else {
    // 初回チャンクは末尾最大60秒（従来は動画長の30%で、289秒動画では86.8秒＝434サンプル取得していた）。
    // 見つからず前に広げるときは取得済みの区間を再取得せず、新規区間だけ取得して統合する
    // （2026-12-15：33秒の動画で候補の構え文脈が0.12秒足りず、取得済み75コマを捨てて150コマを
    // 取り直し、合計225コマ取得して探索に356秒かかった実機報告。区間ごとに姿勢推定をリセット
    // して統合するためサンプルはわずかに変わり得るが、69本のキャッシュサンプルで旧手順と比較し
    // 採用結果（t0/ti/sf）の差分0を確認した）
    // 初回チャンクは末尾最大20秒（2026-12-20：録画が長くなっても後ろから
    // 探索して再生までの待ちを短くするため、従来の最大60秒から縮めた。
    // 最後のスイングは後ろにあるため通常はこの区間で見つかり、構えの文脈が
    // 足りなければ不足分だけ、見つからなければ倍に広げて取得済みを再利用する。
    // 採用条件は従来と同じなので、同じスイングが選ばれる）
    let chunk = dbg.noShrink ? Math.min(S.dur, Math.max(15, S.dur * 0.3)) : Math.min(S.dur, Math.max(12, Math.min(20, S.dur * 0.2)));
    const dtC = longVideo ? dt1 * 2 : dt1;      // 長い動画はまず0.4秒間隔で候補を探し、候補の前後だけ0.2秒間隔で取り直して確認する（下記）
    let prevCs = S.dur, prevSmp = [];
    while (true) {
      const cs = Math.max(0, S.dur - chunk);
      const ts = []; const n = Math.floor((Math.min(S.dur - 0.05, prevCs - 1e-9) - cs)/dtC); for (let i=0;i<=n;i++) ts.push(cs + i*dtC);
      resetPose();
      scanned1 += ts.length;
      const seg = await scanTimes(ts, (i, t) => { if (i % 3 === 0) setPhase('スイングを探しています（末尾から）…', 0.05 + 0.40*i/Math.max(1, n), `${fmt(t)} / ${fmt(S.dur)}`); }, 25, scan1);
      const smp = seg.concat(prevSmp);
      prevCs = cs; prevSmp = smp;
      let r = null; try { r = detectSwing(smp); } catch (e) { r = null; }
      // スイングの形が確認でき、動き出しより前に構えの文脈が足りているものだけ採用する。
      // 文脈の必要量はパス2窓の開始余白（1.2+0.4*sf 秒）：スローモーションでは動き出しの1秒前でも
      // まだバックスイングの途中であり、そのまま採用すると区間開始がバックスイング開始より後へ切り取られる
      // （2026-12-11-b-2026年12月後.MOV／2026-12-11-f-2026年12月前.MOV：sf約6で文脈は約1〜2.6秒しか無かった）
      if (r && r.how === 'y' && r.t0 >= cs + Math.max(1.0, 1.2 + 0.4 * r.sf)) {
        if (dtC > dt1) {
          // 粗い間隔で見つけた候補は、その前後だけ従来の0.2秒間隔で取り直し、同じスイングが確認できた場合だけ採用する。
          // 確認できなければ採用せず、チャンクを広げて探し直す（全体まで広げても確認できなければ下の従来方式に戻る）
          const rw0 = Math.max(cs, r.t0 - (2.5 + 0.8 * r.sf)), rw1 = Math.min(S.dur - 0.05, r.ti + Math.max(4, 2.5 * r.sf));
          const rt = []; const rn = Math.floor((rw1 - rw0)/dt1); for (let i=0;i<=rn;i++) rt.push(rw0 + i*dt1);
          resetPose();
          scanned1 += rt.length;
          const rsmp = await scanTimes(rt, (i, t) => { if (i % 3 === 0) setPhase('スイングの位置を確認しています…', 0.40 + 0.05*i/Math.max(1, rn), `${fmt(t)} / ${fmt(S.dur)}`); }, 25, scan1);
          let rr = null; try { rr = detectSwing(rsmp); } catch (e) { rr = null; }
          // 同じスイングかは動き出しの近さで見る：通常速度のスイングでは0.4秒間隔だとインパクトを取り違えて
          // ti が2秒以上ずれることがある（f-1W-補助線ありの参照用.mov で確認）ため、ti の近さは条件にしない
          if (rr && rr.how === 'y' && rr.t0 >= cs + Math.max(1.0, 1.2 + 0.4 * rr.sf) && Math.abs(rr.t0 - r.t0) <= 2.0) {
            const byT = new Map(); for (const s of smp) byT.set(Math.round(s.t * 1000), s); for (const s of rsmp) byT.set(Math.round(s.t * 1000), s);
            samples1 = [...byT.values()].sort((a, b) => a.t - b.t);
            setPass1Evidence(rr);
            cr = { t0:rr.t0, ti:rr.ti, sf:rr.sf, tStart:(r.tStart && r.tStart > cs + 1e-6) ? r.tStart : ((rr.tStart && rr.tStart > rw0 + 1e-6) ? rr.tStart : 0) };
            break;
          }
        } else {
          samples1 = smp;
          setPass1Evidence(r);
          // チャンク開始時刻そのものは映像の切り替わりではないので、シーン先頭としてパス2窓を切り取らない
          // （チャンク内で実際に切り替わりが検出された場合だけ、その時刻を tStart とする）
          cr = { t0:r.t0, ti:r.ti, sf:r.sf, tStart:(r.tStart && r.tStart > cs + 1e-6) ? r.tStart : 0 };
          break;
        }
      }
      if (cs <= 0) {
        if (dtC > dt1) {
          // 粗い間隔では確認できなかった：従来どおり0.2秒間隔・長辺1024で全体を取得して判定する（遅いが従来と同じ結果・エラーになる）
          setAnalysisSize(1024);
          const ft = []; const fn = Math.floor((S.dur - 0.05)/dt1); for (let i=0;i<=fn;i++) ft.push(i*dt1);
          resetPose();
          scanned1 += ft.length;
          samples1 = await scanTimes(ft, (i, t) => { if (i % 3 === 0) setPhase('スイングを探しています…', 0.05 + 0.40*i/Math.max(1, fn), `${fmt(t)} / ${fmt(S.dur)}`); }, 25, scan1);
          cr = coarse(samples1);
        } else { samples1 = smp; cr = coarse(smp); }      // 全体まで広げたら従来どおり判定する（人物が見つからない場合のエラーも従来どおり）
        break;
      }
      // スイングの形は確認できたが構えの文脈だけが足りない場合は、チャンクを倍にせず
      // 文脈が足りる位置まで少しだけ前に広げる（不足が0.12秒でも倍に広げると新規区間だけで
      // 75コマ取得することになる。2026-12-15 実機報告）。広げ幅は不足分＋0.6秒で、
      // 次回も同じ候補なら文脈条件を満たす。候補が前に移っても毎回0.6秒以上は進むので終わる
      if (r && r.how === 'y' && r.t0 < cs + Math.max(1.0, 1.2 + 0.4 * r.sf)) {
        chunk = Math.min(S.dur, Math.max(chunk + 0.6, S.dur - Math.max(0, r.t0 - Math.max(1.0, 1.2 + 0.4 * r.sf) - 0.6)));
      } else {
        chunk = Math.min(S.dur, chunk * 2);
      }
    }
  }
  if (S.tm) { S.tm.pass1 = (performance.now() - tA) / 1000; finishScanStat(scan1, S.tm.pass1); S.tm.scan1 = scan1; }

  /* パス2：スイング付近を細かくスキャン（テイクバック開始の少し前〜フィニッシュ後まで。スローモーションなら広く・やや粗く） */
  setAnalysisSize(0);
  let w0 = Math.max(cr.tStart || 0, cr.t0 - (1.2 + 0.4*cr.sf)), w1 = Math.min(S.dur - 0.05, cr.ti + Math.max(2.5, 1.8*cr.sf));
  let dt2 = dbg.dt2 || Math.min(0.2, Math.max(0.05, 0.03*cr.sf, (w1 - w0) / 110)); const n2 = Math.floor((w1 - w0)/dt2);
  const t2 = []; for (let i=0;i<=n2;i++) t2.push(w0 + i*dt2);
  const tB = performance.now();
  const scan2 = newScanStat();      // 詳細解析の内訳（スイング探索と同じ項目で測る）
  resetPose();      // パス1の追跡状態を引き継がず、毎回同じ条件で詳細解析する
  let samples2 = await scanTimes(t2, (i, t) => { if (i % 4 === 0) setPhase('セットアップ〜フィニッシュを特定中…', 0.47 + 0.43*i/Math.max(1,n2), `${fmt(t)}`); }, (longVideo && !dbg.dt2) ? 40 : 0, scan2);      // パス2は補助線に直結するので、提示確認の短縮は長い動画だけ・40msまでにとどめる
  S.cap = { samples1, samples2, dt2 };
  fine(samples2, dt2);
  {      // 区間が異常な場合だけ、窓を広げて一度だけ再探索する。通常の検出では発火しない。
    // パス2窓の切り取りで構え・フィニッシュが欠けると、スイングの形が確認できない／
    // 時刻の前後が矛盾する／区間が異常に長くなることがあるため、その場合に限る
    const suspect = S.detectHow !== 'y' || !(S.start < S.t0 && S.t0 < S.tp && S.tp < S.end) || (S.end - S.start) > Math.max(20, 12 * Math.max(1, cr.sf));
    const rw0 = Math.max(cr.tStart || 0, cr.t0 - (3 + 1.2 * cr.sf));
    const rw1 = Math.min(S.dur - 0.05, cr.ti + Math.max(6, 4 * cr.sf));
    if (suspect && !dbg.dt2 && (rw0 < w0 - 0.5 || rw1 > w1 + 0.5)) {
      const rdt = Math.min(0.2, Math.max(0.05, 0.03 * cr.sf, (rw1 - rw0) / 140));
      const rt = []; const rn = Math.floor((rw1 - rw0) / rdt); for (let i = 0; i <= rn; i++) rt.push(rw0 + i * rdt);
      resetPose();
      const retrySamples = await scanTimes(rt, (i, t) => { if (i % 4 === 0) setPhase('スイング区間を再探索しています…', 0.47 + 0.43 * i / Math.max(1, rn), `${fmt(t)}`); }, (longVideo && !dbg.dt2) ? 40 : 0, scan2);
      let rr = null; try { rr = detectSwing(retrySamples); } catch (e) { rr = null; }
      if (rr && rr.how === 'y' && Math.abs(rr.t0 - cr.t0) <= Math.max(2, 2 * cr.sf)) {
        w0 = rw0; w1 = rw1; dt2 = rdt;
        samples2 = retrySamples;
        S.cap = { samples1, samples2, dt2 };
        fine(samples2, dt2);
      }
    }
  }
  if (S.tm) { S.tm.pass2 = (performance.now() - tB) / 1000; finishScanStat(scan2, S.tm.pass2); S.tm.scan2 = scan2; S.tm.n1 = scanned1 || samples1.length; S.tm.n2 = samples2.length; }      // n1 は最終サンプル数ではなくパス1の総取得コマ数（再取得・拡張分を含む。時間の内訳が分かるように）
  // 高速復号のデータ（dmx）はここでは解放しない。補助線の付け根・シルエット・
  // スタビライズ・表示範囲の計測も復号経路で画を取るため、解放はそれらが終わる
  // js/09（表示範囲の計測後）で行う。ここで解放すると計測が全部シーク提示依存に戻り、
  // iPadの提示遅れで古い画を測る（2026-12-16 全体検証。06.27の付け根対策が
  // この解放のせいで通常経路では発火していなかった）
}

