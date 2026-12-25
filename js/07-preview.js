/* ================= プレビュー ================= */
const view = $('#view'), vctx = view.getContext('2d'), stage = $('#stage');
let previewT = 0, previewTarget = 0, previewBusy = false, previewBusyAt = 0, previewNext = null, playing = false;
let playRecoverGen = 0, playRecovering = false, playRecoverInternal = false, playGen = 0, playStarting = false;      // コマ落ち復帰・再生開始の世代管理（復帰中・開始待ち中の停止操作を確実に効かせるため。paint からも参照するので前方で宣言する）
let playEnded = false;
let playStartT = 0, userOpSeq = 0;      // 再生開始位置（初期位置合わせガードの解除判定用）と、ユーザー操作の通し番号（古い非同期処理が操作を上書きしないため）
function newPlayStats(){ return { n:0, ms:0, max:0, skipped:0, recoveries:0, route:'', maxGap:0, waitMs:0, waits:0 }; }      // 再生描画の計測（カクカクの切り分け用。一時停止後の診断行にだけ出す）。route＝実際に使った経路（キャッシュ／動画）、maxGap＝表示コマ間隔の最大、waitMs/waits＝キャッシュ復号待ち
let playStats = newPlayStats();
let playFromCache = false;
let playSlowCritical = false;      // コマ落ち復帰が起きた再生では、重要区間だけ速度を落として提示が追いつくようにする（復帰の停止を繰り返さないため）      // フレームキャッシュで再生中か（スライダー表示と同じ画を順に表示する経路。動画要素の提示間隔に左右されない）
let viewCssW = 0, chkLinesEl = null, thickEl = null;      // 描画のたびにレイアウト読み取り・要素検索をしないための控え（再生中の強制レイアウト回避）
/* ---- 再生の状態機械 ----
   状態は次のどれか1つだけを取る（フラグの組み合わせで表すが、遷移はここに集約する）。
   停止中: playing=playStarting=playRecovering=false
   開始待ち: playStarting=true（キャッシュ構築・開始コマ提示の確認中。停止操作で取消）
   再生中: playing=true（経路は playFromCache でキャッシュ／動画要素を区別するだけ）
   復帰中: playRecovering=true（重要区間の飛んだコマを表示中。終われば自動再開、操作で取消）
   世代（playGen／playRecoverGen）を進めることが「古い非同期処理の取消」の唯一の手段で、
   開始・復帰の非同期処理は副作用の直前に自分の世代が現行かを確認する。
   終わりまで再生した印は playEnded のみで、位置を動かす操作で消える */
function playActive(){ return playing || playRecovering || playStarting; }      // 再生・開始待ち・復帰のどれか（ボタン表示・停止判定はこれだけを見る）
function cancelPlayAsync(){ playRecoverGen++; playGen++; playRecovering = false; playStarting = false; if (typeof fcBuildForPlay !== 'undefined') fcBuildForPlay = false; if (typeof FC !== 'undefined' && FC) FC.priorityIdx = null; if (typeof previewAbandonedGen !== 'undefined') previewAbandonedGen = -1; }      // 取消の唯一の入口で、再生用構築の印と見捨て再投入の印も消す（取り消した指示・構築が後から復活しないように。2026-12-16 全体再検証）      // 開始待ち・復帰の非同期処理を取り消す唯一の入口（世代を進め、古い処理に触らせない）
function syncPlayBtn(){ const b = $('#btnPlay'); if (b) b.textContent = playActive() ? '⏸' : '▶'; }      // ボタン表示は状態から一元的に決める（復帰取消・動画切替等で⏸が残らないように）
function playBounds(){ return S.rangeMode === 'all' ? [0, S.dur] : [S.start, S.end]; }      // 再生区間はスライダーの区間モードに連動する（全区間では動画全体を再生できる）
function playRateFor(t){ const f = Math.max(1, S.fps || 30); if (!inCritical(t) && !inCritical(t + 0.2)) return 1; if (f > 60) return Math.max(0.05, 50 / f); return playSlowCritical ? 0.6 : 1; }      // 重要区間の手前から減速を始める（区間へ入ったコマを提示した後に落とすと、入口のコマが飛んで復帰停止になるため）      // 表示リフレッシュより速いfpsでは、重要区間だけ速度を落として全コマを提示させる（間引かれて復帰が連鎖するのを防ぐ）      // 再生が区間の終わり（または動画の終わり）に達して止まった状態。次に再生（Bキー・再生ボタン）を押したら、先頭（S.start）から再生し直すための印。表示位置（previewT）だけでは判定できない動画がある：区間の終わりが動画の長さそのもので音声の方が映像より長い場合、最後のコマの提示時刻は終わりより0.05秒以上手前になり得る（Screen Recording 2026-11-13 202748.mp4：終わり7.787秒、最後のコマの提示7.733秒で差0.053秒。2026-12-16「最後まで再生してBボタンをプッシュしても先頭に戻らない」）
let lastFitKey = '';
let fitLock = null;      // 高さだけの変化（Documentsビューアのファイル名バーの出入り）では表示サイズを変えないための固定値。{asp, dpr, stageW, stageH, cw, ch}
let fitFreezeUntil = 0, fitFreezeAsp = null, fitPending = false, fitFreezeTimer = null;      // コマ送り・コマ戻しの最中は表示サイズを変えないための凍結（2026-12-14「Nで進める最中に画像が拡大されたり元に戻ったりする」）。凍結中に来た合わせ直しは、操作が落ち着いてから1回だけ行う
function fitFrozen(){ return Date.now() < fitFreezeUntil; }
function noteStepFitFreeze(){      // コマ操作のたびに凍結を延ばす。縦横比が変わる操作（ズーム等）は fitView 側で凍結を解く
  const ws = activeWS();
  if (ws) { const d = winDims(ws); fitFreezeAsp = d.w / d.h; }
  fitFreezeUntil = Date.now() + 1500;
  scheduleFitAfterFreeze();
}
function scheduleFitAfterFreeze(pending){
  if (pending) fitPending = true;      // ステージの大きさが変わった通知（resize等）から呼ばれた場合は、凍結が解けたら合わせ直す
  if (fitFreezeTimer) clearTimeout(fitFreezeTimer);
  fitFreezeTimer = setTimeout(() => {
    fitFreezeTimer = null;
    if (fitFrozen()) { scheduleFitAfterFreeze(); return; }
    if (!fitPending || !S.analyzed) return;
    if (previewBusy || previewNext !== null || stepQueue.length) { fitFreezeUntil = Date.now() + 300; scheduleFitAfterFreeze(); return; }      // まだコマ操作の処理中なら、終わるまで合わせ直さない
    fitPending = false;
    try { fitView(); paint(); } catch (e) { console.error(e); }
  }, Math.max(30, fitFreezeUntil - Date.now() + 30));
}
function fitView(){
  layoutSideTools();      // 右端ボタン群の重なり回避（js/10）。表示サイズの固定・凍結で早期に返る場合でも、ステージの実寸に合わせて配置だけは追随させる
  const ws = activeWS(); if (!ws) return;
  const W0 = stage.clientWidth, H0 = stage.clientHeight; if (W0 < 20 || H0 < 20) return;
  const d = winDims(ws), asp = d.w / d.h;
  if (fitFrozen()) {
    if (fitFreezeAsp != null && Math.abs(asp - fitFreezeAsp) <= 0.0001) { fitPending = true; scheduleFitAfterFreeze(); return; }      // コマ送り中は、ステージの大きさが揺れてもキャンバスの表示サイズ（style・内部解像度とも）を一切変えない
    fitFreezeUntil = 0; fitFreezeAsp = null; fitPending = false;      // 縦横比が変わった＝ズーム等の意図した変更なので凍結を解く
  }
  const key = W0 + 'x' + H0 + '@' + asp.toFixed(4) + 'x' + (window.devicePixelRatio || 1);
  if (key === lastFitKey && view.width) return;      // 大きさが変わっていないときは合わせ直さない（iPadでタップのたびに上部の表示が切り替わって画面サイズが揺れ、画像が大きくなったり小さくなったりするのを防ぐ）
  if (fitLock && fitLock.asp === asp.toFixed(4) && fitLock.dpr === (window.devicePixelRatio || 1)) {
    const dw = Math.abs(W0 - fitLock.stageW), dh = H0 - fitLock.stageH;
    if (dw <= 2 && dh < 0 && -dh <= 140) {
      return;      // 幅が同じで高さだけが減った＝ファイル名バーが出たとみなし、バーが消えた状態の表示サイズを維持する（lastFitKeyは変えないので、バーが戻っても合わせ直さない）。以前は「高さの25%以内」だったため、ステージの低い表示（2画面並べ等）ではバーの約86pxが25%を超え、バーが出るたびに小さく、消えるたびに大きく合わせ直されていた（2026-12-14 拡大・復帰報告の一因）。バーの高さは絶対値で見る
    }
    if (dw <= 2 && dh >= 0 && H0 <= fitLock.stageH + 2) return;      // 固定した高さへ戻っただけなら合わせ直さない（バーの出入りで往復しない）
    // 高さが固定値を超えて増えた（バーが消えた／ウィンドウが本当に広がった）場合は下の通常処理で
    // 大きい方へ合わせ直す。最初にバーが出た状態で小さく固定してしまうと、バーが消えた後も
    // 動画表示エリアが小さいままになるため（2026-12-12「最初から上に持ち上がった状態で、
    // 動画表示エリアを確保したい」）。ホスト側のバーの初期状態自体はページから制御できないので、
    // 消えた時点で最大化し、以降はその大きさを保つ
  }
  lastFitKey = key;
  let cw = W0, ch = cw / asp; if (ch > H0) { ch = H0; cw = ch * asp; }
  cw = Math.max(1, Math.floor(cw)); ch = Math.max(1, Math.floor(ch));
  fitLock = { asp: asp.toFixed(4), dpr: (window.devicePixelRatio || 1), stageW: W0, stageH: H0, cw, ch };
  view.style.width = cw + 'px'; view.style.height = ch + 'px'; viewCssW = cw;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const iw = Math.min(2000, Math.round(cw * dpr)), ih = Math.max(1, Math.round(iw / asp));
  if (view.width !== iw || view.height !== ih) {
    // キャンバスの内部解像度を変えると描画内容は消去される。リサイズ直後の再描画が
    // 黒コマ判定・提示ガードで見送られると、補助線だけ／真っ黒の画面が残って
    // 「動画が消えた」ように見えるため、消去前に現在の画を控えておく
    // （再生中は控えを更新していないので、ここで控えないと古いコマへ戻る。
    // 2026-12-16 iPadでウィンドウサイズを変更すると動画が消える報告）
    if (S.analyzed && view.width > 1) { const m = frameMeanOf(view); if (m == null || m > 2) saveGoodCanvas(); }
    view.width = iw; view.height = ih;
  }
}
function renderFrame(ctx, W, H, win, shift, el, scale){
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (!playing || win.x + shift[0] < 0 || win.y + shift[1] < 0 || win.x + shift[0] + win.w > S.vw || win.y + shift[1] + win.h > S.vh) { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H); }      // 再生中は全面の黒塗りを省く（描画先は常に全面を覆い、切り出しが画の内側なら黒塗りは見えない。全面塗り＋全面描画の二重のGPU作業が表示間隔の揺れになる）
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = playing ? 'medium' : 'high';      // 再生中は拡大描画を軽くする（1コマの予算を超えると提示コマを取りこぼし、重要区間で復帰が頻発してカクカクする）
  const sc = scale || 1;      // フレームキャッシュの縮小画像を描くときは、切り出し位置も同じ倍率にする（win・shift は動画座標のまま）
  if (typeof shiftHasTransform === 'function' && shiftHasTransform(shift)) {
    // スタビライズ（射影変換）：現在のコマを基準コマの座標へ戻して描く。
    // Canvas 2D には射影変換が無いため、表示範囲を格子に分け、各三角形を
    // アフィン変換で描く。遠近成分が無い場合は格子1枚で従来と同じ描画になる。
    // 補助線は基準座標のまま描かれるので、画像と線で同じ変換を使うことになる
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
    const projective = Math.abs(shift[6] || 0) > 0.0005 || Math.abs(shift[7] || 0) > 0.0005;
    const nx = projective ? Math.max(3, Math.min(6, Math.round(win.w / 260))) : 1;
    const ny = projective ? Math.max(3, Math.min(10, Math.round(win.h / 260))) : 1;
    const overlapX = win.w / Math.max(1, W) * 1.2, overlapY = win.h / Math.max(1, H) * 1.2;      // 格子の継ぎ目に線が出ないよう少し重ねる
    const img = el || wv;
    const drawTri = (src, dst) => {
      const den = (src[1][0] - src[0][0]) * (src[2][1] - src[0][1]) - (src[2][0] - src[0][0]) * (src[1][1] - src[0][1]);
      if (Math.abs(den) < 1e-9) return;
      const a = ((dst[1][0] - dst[0][0]) * (src[2][1] - src[0][1]) - (dst[2][0] - dst[0][0]) * (src[1][1] - src[0][1])) / den;
      const c = ((dst[2][0] - dst[0][0]) * (src[1][0] - src[0][0]) - (dst[1][0] - dst[0][0]) * (src[2][0] - src[0][0])) / den;
      const b = ((dst[1][1] - dst[0][1]) * (src[2][1] - src[0][1]) - (dst[2][1] - dst[0][1]) * (src[1][1] - src[0][1])) / den;
      const d = ((dst[2][1] - dst[0][1]) * (src[1][0] - src[0][0]) - (dst[1][1] - dst[0][1]) * (src[2][0] - src[0][0])) / den;
      ctx.save();
      ctx.beginPath(); ctx.moveTo(dst[0][0], dst[0][1]); ctx.lineTo(dst[1][0], dst[1][1]); ctx.lineTo(dst[2][0], dst[2][1]); ctx.closePath(); ctx.clip();
      ctx.setTransform(a, b, c, d, dst[0][0] - a*src[0][0] - c*src[0][1], dst[0][1] - b*src[0][0] - d*src[0][1]);
      const sx = Math.min(src[0][0], src[1][0], src[2][0]), sy = Math.min(src[0][1], src[1][1], src[2][1]);
      const sw = Math.max(src[0][0], src[1][0], src[2][0]) - sx, sh = Math.max(src[0][1], src[1][1], src[2][1]) - sy;
      ctx.drawImage(img, sx, sy, sw, sh, sx, sy, sw, sh);      // 三角形の外接矩形だけ描く（全面描画を格子の数だけ繰り返さない）
      ctx.restore();
    };
    for (let gy = 0; gy < ny; gy++) for (let gx = 0; gx < nx; gx++) {
      const x0 = win.x + win.w * gx / nx - overlapX, x1 = win.x + win.w * (gx + 1) / nx + overlapX;
      const y0 = win.y + win.h * gy / ny - overlapY, y1 = win.y + win.h * (gy + 1) / ny + overlapY;
      const refPts = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
      const dstPts = refPts.map(q => [(q[0] - win.x) * W / win.w, (q[1] - win.y) * H / win.h]);
      const srcPts = refPts.map(q => { const r = shiftPoint(q, shift); return [r[0] * sc, r[1] * sc]; });
      drawTri([srcPts[0], srcPts[1], srcPts[2]], [dstPts[0], dstPts[1], dstPts[2]]);
      drawTri([srcPts[0], srcPts[2], srcPts[3]], [dstPts[0], dstPts[2], dstPts[3]]);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  } else ctx.drawImage(el || wv, (win.x + shift[0]) * sc, (win.y + shift[1]) * sc, win.w * sc, win.h * sc, 0, 0, W, H);   // 平行移動だけの場合は切り出し位置をずらす
}
function clearView(){ try { vctx.clearRect(0, 0, view.width, view.height); } catch (e) {} }      // キャンバスの描画を消す（空の状態に戻るときに前の動画のフレームが残らないように）
async function showFirstFrame(keep){      // 読み込み直後、解析の前に1フレーム目だけ先に表示する（ファイルを選択した後、その画面や前の画面が長く残らないように）。解析が終われば通常の補助線付き表示に置き換わる
  if (!S.vw || !S.vh) return;
  const W0 = stage.clientWidth, H0 = stage.clientHeight; if (W0 < 20 || H0 < 20) return;
  const asp = S.vw / S.vh;
  let cw = W0, ch = cw / asp; if (ch > H0) { ch = H0; cw = ch * asp; }
  cw = Math.max(1, Math.floor(cw)); ch = Math.max(1, Math.floor(ch));
  view.style.width = cw + 'px'; view.style.height = ch + 'px'; viewCssW = cw;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  view.width = Math.min(2000, Math.round(cw * dpr)); view.height = Math.max(1, Math.round(view.width / asp));
  lastFitKey = '';      // 解析後の fitView で、表示範囲に合わせて表示サイズを合わせ直させる
  fitLock = null; fitFreezeUntil = 0; fitFreezeAsp = null; fitPending = false;      // 新しい動画では表示サイズの固定・凍結をやり直す
  shownIdx = null; shownPt = null; shownSig = null; shownStale = false; stalePt = null; stalePtN = -1; stepQueue.length = 0; stepTargetIdx = null; previewGen++; previewBusy = false; previewNext = null; previewLoopPromise = null; paintSrc = null;      // 表示コマ番号も新しい動画のものとして数え直す（前の動画のコマ番号を基準にコマ送りしない）。前の動画の表示処理も見捨てる。キャッシュ描画中の画像（paintSrc）も残さない（前の動画のコマが新しい動画の表示に混入する経路になるため。2026-12-14 カメラ録画の後にファイル動画を読み込むとカメラのコマが混入する報告）
  if (settleTimer) { clearTimeout(settleTimer); settleTimer = null; } settleToken++;      // 前の動画の落ち着き確認（再シーク＋描き直し）も止める
  view.classList.remove('hidden');
  const f = S.file;
  vctx.setTransform(1, 0, 0, 1, 0, 0); vctx.fillStyle = '#000'; vctx.fillRect(0, 0, view.width, view.height);      // まず黒で画面を切り替える。確認前に動画を描くと、前の動画のフレームが出ることがある（下記）
  if (srcIsMjpeg()) {      // JPEG方式：先頭のJPEGフレームを直接描く（動画要素の提示確認は不要）
    let drew = false;
    try {
      await decodeAt([0], src => {
        if (S.file !== f) return;
        renderFrame(vctx, view.width, view.height, { x:0, y:0, w:S.vw, h:S.vh }, [0, 0], src);
        drew = true;
        if (keep && keep.segs && $('#chkLines').checked) {
          const sx = S.vw / keep.vw, sy = S.vh / keep.vh, saved = S.segs;
          S.segs = keep.segs.map(g => ({ visible:g.visible, p1:[g.p1[0] * sx, g.p1[1] * sy], p2:[g.p2[0] * sx, g.p2[1] * sy] }));
          drawLinesWin(vctx, { x:0, y:0, w:S.vw, h:S.vh }, view.width);
          S.segs = saved;
        }
      });
    } catch (e) {}
    return;
  }
  // 最初のフレームが実際に提示されるまで待ってから描く。loadeddata 直後の drawImage は、WebKit では
  // 前の動画で表示していたフレーム（フィニッシュ等）が返ることがあり、早期表示にフィニッシュが
  // 出てしまう報告があった（書き出し先頭コマ問題と同種で、提示前の drawImage が古いフレームを返す）。
  // 提示確認は rVFC の mediaTime が先頭付近であることで行う。先頭フレームの時刻が 0 ちょうどでない
  // 動画もあるため受け入れ幅は広めにし、最大700msで見切る（画面は黒に切り替わっているので早さは損なわない）
  const headConfirmed = await new Promise(res => {
    if (!('requestVideoFrameCallback' in video)) return res(true);      // 提示確認の手段が無い環境では従来通り描く
    let done = false; const fin = ok => { if (!done) { done = true; res(ok); } };
    const lim = Math.max(0.12, 3 / Math.max(1, S.fps || 30));
    const cb = (now, meta) => {
      if (done) return;
      if (meta && meta.mediaTime <= lim) return fin(true);      // 先頭付近のフレームが提示された
      try { video.requestVideoFrameCallback(cb); } catch (e) { fin(false); }
    };
    try { video.requestVideoFrameCallback(cb); } catch (e) { return res(true); }
    try { if (video.paused && video.currentTime < 0.001) video.currentTime = 0.001; } catch (e) {}      // 一時停止のままだと提示が進まない環境があるため、先頭フレームの範囲内で軽くシークして提示を促す
    setTimeout(() => fin(false), 700);
  });
  if (S.file !== f) return;      // 待っている間に別のファイルに切り替わったら描かない
  if (!headConfirmed) return;      // 先頭フレームの提示が確認できない間は黒のままにする（見切って描くと前の動画の画が出る余地が残る。解析後の初期表示で正しい画が出る）
  try {
    renderFrame(vctx, view.width, view.height, { x:0, y:0, w:S.vw, h:S.vh }, [0, 0], video);
    if (keep && keep.segs && $('#chkLines').checked) {      // 継続読み込み：前の補助線も、動画の大きさに合わせて先に描いておく（解析後の適用は従来通り）
      const sx = S.vw / keep.vw, sy = S.vh / keep.vh, saved = S.segs;
      S.segs = keep.segs.map(g => ({ visible:g.visible, p1:[g.p1[0] * sx, g.p1[1] * sy], p2:[g.p2[0] * sx, g.p2[1] * sy] }));
      drawLinesWin(vctx, { x:0, y:0, w:S.vw, h:S.vh }, view.width);
      S.segs = saved;
    }
  } catch (e) {}
}
let paintSrc = null;      // フレームキャッシュから描いているときの画像 {idx, img, scale, shift, pt, sig}。null のときは動画要素から描く。ズーム・線編集の再描画でも同じコマを描けるよう保持し、再生・通常シークで解除する
let shownIdx = null, shownPt = null, shownSig = null;      // いま画面に描かれているコマの番号（S.fps の格子での番号）・その提示時刻・画の署名。コマ送り・コマ戻しは「表示コマ番号±1」を目標にし、実際に描く画のコマ番号がそれと一致することを確認してから描く（2026-12-14 ユーザー要望）。shownPt が null のときは提示時刻で確認できていない（次回、提示記録から数え直す）
let shownStale = false;      // 動画要素に残った古い画（解析でシークしたフィニッシュ等）を描画ガードで見送り、画面のコマがまだ描かれていない状態。この間、要素の提示記録は「画面に出ている画」ではないので、コマ操作の基準に採用してはいけない（採用すると、読み込み直後のコマ送りで最終フレーム付近へ飛び、スライダーも最後へ移動する。2026-12-14 20:06 の悪化報告）
let initialAlignPending = false;      // 初期表示の静止画を出したが、プレビュー要素の画がその位置に合ったことを署名で確認できていない状態。この間プレビュー要素には解析でシークしたフィニッシュ等の画が残っていることがあり、提示時刻が目的位置を報告しても画自体は古いままのことがある（alignInitialStill 参照）。確認できるまでは、コマ送り・シークも提示時刻を確認して控えた静止画で描き、要素の画は描かない（2026-12-15「動画の先頭から数コマ送るとフィニッシュのフレームが一コマぐらい出て来ます」）
let stalePt = null, stalePtN = -1;      // 提示記録（rVFC）が古い位置のまま凍っていると分かった提示時刻と、そのときの提示回数。iPad では一時停止中のシークで提示確認が発火せず、要素の画自体は目的位置へ移っているのに記録だけフィニッシュ等に残ることがある。提示回数が変わらない間はこの記録を「画面の画」として扱わない。提示が再開すれば通常の判定に戻る
function ptIsStale(pt){ return pt != null && pt === stalePt && (video._presentedN || 0) === stalePtN; }
let stepQueue = [], stepTargetIdx = null;      // 未処理のコマ操作（±1は1件ずつ、±10は1件でまとめて確認する）と、連打分まで含めた最終目標コマ番号。連打しても1回分ずつ順に確認して描くため、押した回数分だけ必ず移動する（最新の指示だけ残して途中を捨てる方式では、処理が遅いときに「2回押して1コマ」や「大きく移動」になる）
let videoSeq = 0, lastMediaSeq = -1;      // 読み込みのたびに増える動画の識別番号。フレームキャッシュのキー・各コマ・表示中画像・提示記録に付け、動画が切り替わったら前の動画のものを一切使わないための印。Blob URL の文字列だけでは識別として不十分（破棄後に同じ文字列が再利用される可能性や、寸法・fps が同じ動画同士ではキーが変わらない経路を排除できない）ため、読み込み回数そのものを識別に使う（2026-12-14 カメラ録画の後にファイル動画を読み込むとカメラのコマが混入する報告）
let lastMediaTime = null;      // 診断用：プレビュー要素が最後に提示したフレームのメディア時刻（rVFCで受動的に記録）
let dbgEl = null, lastDbgTxt = '';      // 診断表示の要素と前回の文字列（再生中の毎フレーム、要素検索と同一文字列の書き直しを避ける）
let lastAppliedShift = null, lastAppliedT = null;      // 直近の描画で使ったずらし量とその目標時刻（落ち着き確認用）
let settleTimer = null, settleToken = 0;
function scheduleSettleCheck(t, tries){ if (srcIsMjpeg()) return;      // JPEG方式は動画要素の落ち着き確認をしない
  // 確定画（キャッシュ・静止画・控えた画）で表示中なら、要素をシークし直して描き替えない（画だけ前後する経路を断つ）
  if (paintSrc && paintSrc.idx === shownIdx && shownPt != null) return;      // シーク直後はデコーダがまだ荒いフレームを出すことがあり（特に解析直後の最初のフレーム）、その画像で推定したずらし量が1コマだけ外れ値になる。少し待って同じフレームをシークし直し、推定をやり直して、違っていたら描き直す。tries は提示が目的位置に届かなかったときの再試行回数
  if (settleTimer) clearTimeout(settleTimer);
  const token = ++settleToken, seq = videoSeq;
  settleTimer = setTimeout(async () => {
    settleTimer = null;
    if (seq !== videoSeq) return;      // 動画が切り替わっていたら、前の動画向けの再シーク・描き直しをしない
    // コマ操作が進行中・待機中なら、シーク自体を行わない。以前はシークした後に確認していたため、
    // コマ送りのシークと並行して同じ動画要素を動かし、表示コマが前後する競合が起き得た。
    // 落ち着き確認は補助的な描き直しなので、競合するくらいなら行わない方がよい
    if (initialAlignPending) return;      // 初期静止画の位置合わせが未確認の間は、落ち着き確認で要素をシーク・描画しない（提示時刻が合っても画がフィニッシュのままのことがあり、確認済みの静止画を上書きしてしまうため。位置合わせは alignInitialStill が署名で確認する）
    if (token !== settleToken || playing || playStarting || S.busy || S.rtExport || (typeof intakeBusy !== 'undefined' && intakeBusy) || S.restoring || previewTarget !== t || !S.analyzed || previewBusy || previewNext !== null || stepQueue.length) return;
    // シーク進行中に同じ位置へ currentTime を代入し直すと、WebKit ではシークが最初から
    // やり直しになり、遅い環境ではいつまでも目的フレームが提示されない（20.06 で
    // 再シークを繰り返したため、読み込み直後が真っ黒のままになった悪化の一因）。
    // 進行中なら再シークせず、提示を待つだけにする
    if (!video.seeking) { try { await seek(t, video); } catch (e) { return; } }
    await framePresented(video, t, 1000);
    if (seq !== videoSeq || token !== settleToken || previewTarget !== t || playing || playStarting || previewBusy || previewNext !== null || stepQueue.length) return;      // 待っている間に再生・次のコマ送り・コマ戻しが始まっていたら、古い位置の画を描かない（フレームが前後して見える原因）。動画の切り替え後も同様
    const now = currentShift(video, true);      // キャッシュを使わず、今のフレームで推定し直す（結果はキャッシュに入るので、次に同じフレームへ来ても同じ値になる）
    { const pt = presentedOf(video), fps = Math.max(1, S.fps || 30);      // 描き直す画が実際に何コマ目かを表示コマ番号へ反映する（次のコマ送りの基準を、画面に出ている画と一致させる）
      if (pt != null && Math.abs(pt - t) <= 1.6 / fps) { shownIdx = Math.floor(pt * fps + 1e-4); shownPt = pt; shownSig = fcSigOf(video); paintSrc = null; }
      else if (pt != null && Math.abs(pt - t) > 2.5 / fps && (tries || 0) >= 20) return;      // 提示が目的位置に届かないまま再試行の上限に達したら、現在の画を推測で描かずに止める。「シーク完了＋現在位置が目的付近なら画も目的位置のはず」という推測で描く経路は、要素にフィニッシュの画が残っている場合にそれをそのまま表示してしまった（2026-12-14 20:21「まだ最初の表示がフィニッシュのフレームになっています」）。読み込み直後の初期表示は、提示時刻を確認して控えた静止画（showInitialStill）で出すため、ここで無理に描く必要はない。画面には直前の画（初期表示の静止画等）が残る
      else if (pt != null && Math.abs(pt - t) > 2.5 / fps && (tries || 0) === 2 && previewTarget === t && !playing) {
        // リサイズ直後などに提示記録が古い位置で凍ったまま再シークだけを繰り返すと、
        // 表示コマ番号・スライダーだけ進んで画が変わらない状態が残る。途中で一度だけ
        // デコーダを起こしてから、提示確認をやり直す
        await recoverPreviewFrame(t, () => seq !== videoSeq || token !== settleToken || previewTarget !== t || playing || playStarting || previewBusy || previewNext !== null || stepQueue.length);
        if (seq !== videoSeq || token !== settleToken || previewTarget !== t || playing || playStarting || previewBusy || previewNext !== null || stepQueue.length) return;
        scheduleSettleCheck(t, (tries || 0) + 1);
        return;
      }
      else if (pt != null && Math.abs(pt - t) > 2.5 / fps && (tries || 0) < 20 && previewTarget === t && !playing) {
        // 提示がまだ目的位置に届いていない（解析でシークしたフィニッシュ等の画が
        // 要素に残っている）。その画を描かず、再シークからやり直す。以前はここで
        // 無条件に描き直していたため、読み込み直後にフィニッシュが表示されたまま
        // コマ送りするまで直らなかった（2026-12-14
        // 参考動画A-f.MOV）。回数に上限を付け、届かない環境でも
        // 固まらせない（上限後は描画側ガードで古い画を出さず、次の操作で取得し直す）。
        // 再試行の間隔は下のタイマーで少しずつ延ばし、シークを邪魔しない
        scheduleSettleCheck(t, (tries || 0) + 1);
        return;
      } }
    // ずらし量が変わらなくても描き直す。シーク直後の描画が提示前の古いフレームを掴んでいた場合
    // （キーフレーム間隔の長い録画動画を後方シークしたとき等）、ここで正しいフレームに直る
    if (sigFarMatchIdx(fcSigOf(video), fcIdxOf(t), true) != null) {      // 画が何コマも先／後なら要素の画を描かず、正確なコマを取り直す
      const op0 = userOpSeq;
      await paintExactStill(fcIdxOf(t), null, () => op0 !== userOpSeq || seq !== videoSeq || token !== settleToken || previewTarget !== t || playing || previewBusy || previewNext !== null || stepQueue.length);
      return;
    }
    let painted = false;
    try { painted = paint(); updateTimeUI(); } catch (e) { console.error(e); }
    if (!painted && shownStale && seq === videoSeq && token === settleToken && previewTarget === t && !playing && !previewBusy && previewNext === null && !stepQueue.length) {
      const op0 = userOpSeq;
      await paintExactStill(fcIdxOf(t), null, () => op0 !== userOpSeq || seq !== videoSeq || token !== settleToken || previewTarget !== t || playing || previewBusy || previewNext !== null || stepQueue.length);
    }
  }, Math.min(2000, 260 + (tries || 0) * 200));
}
(function trackMedia(){ const cb = (now, meta) => { if (meta && typeof meta.mediaTime === 'number') { lastMediaTime = meta.mediaTime; lastMediaSeq = videoSeq; } try { video.requestVideoFrameCallback(cb); } catch (e) {} }; try { if ('requestVideoFrameCallback' in video) video.requestVideoFrameCallback(cb); } catch (e) {} })();
let lastGoodCanvas = null, lastGoodCanvasSeq = -1, lastGoodSaveAt = 0;      // 直前に正常に描けた表示キャンバスの控え。黒い画を描いてしまった／fitView のリサイズでキャンバスが消えた後に黒判定で描画を止めた場合に、補助線だけの真っ黒な画面を残さず直前の画へ戻すため。再生中は全画面コピーを毎コマ行わず間引く（下記 paint）
function saveGoodCanvas(){
  try {
    if (!lastGoodCanvas) lastGoodCanvas = document.createElement('canvas');
    if (lastGoodCanvas.width !== view.width || lastGoodCanvas.height !== view.height) { lastGoodCanvas.width = view.width; lastGoodCanvas.height = view.height; }
    lastGoodCanvas.getContext('2d').drawImage(view, 0, 0);
    lastGoodCanvasSeq = videoSeq;
  } catch (e) {}
}
function restoreGoodCanvas(){
  if (!lastGoodCanvas || lastGoodCanvasSeq !== videoSeq || !lastGoodCanvas.width) return false;
  try { vctx.setTransform(1, 0, 0, 1, 0, 0); vctx.drawImage(lastGoodCanvas, 0, 0, view.width, view.height); return true; } catch (e) { return false; }
}
function elementFrameMatchesShown(pt){      // 動画要素がいま提示しているコマが、表示コマ番号（shownIdx）のコマと一致するか。提示時刻が確認済みの表示コマと違う画は、背景の再描画（キャッシュ構築完了・リサイズ・設定同期等）で描いてはいけない。描くとコマ数字は正しく進んでいるのに画だけ前のコマへ戻って見える（2026-12-17 報告「コマの数字の表示はちゃんと1個進んでいます」）
  if (shownIdx == null) return true;
  if (pt == null) return false;
  const fps = Math.max(1, S.fps || 30);
  if (shownPt != null) return Math.abs(pt - shownPt) <= 0.25 / fps;
  return Math.abs(pt - shownIdx / fps) <= 0.5 / fps + 1e-9;      // 提示時刻が表示コマ番号に最も近い場合だけ一致とみなす
}
function snapshotShownFrame(shift){ if (srcIsMjpeg()) return;      // JPEG方式では動画要素の画を控えない
  // いま要素から描いた画を、表示コマ番号の確定画として控える。控えた画と番号が対になるため、以後の再描画で画だけが前後しない
  try {
    const sc = Math.min(1, 1920 / Math.max(S.vw, S.vh));
    const cv = document.createElement('canvas');
    cv.width = Math.max(2, Math.round(S.vw * sc)); cv.height = Math.max(2, Math.round(S.vh * sc));
    cv.getContext('2d').drawImage(video, 0, 0, cv.width, cv.height);
    paintSrc = { idx:shownIdx, img:cv, seq:videoSeq, scale:cv.width / Math.max(1, S.vw), shift:shift || [0, 0], pt:shownPt, sig:shownSig || fcSigOf(cv), frozen:true };
    if (!shownSig) shownSig = paintSrc.sig;
  } catch (e) {}
}
function commitDisplay(idx, img, opts){      // 表示コマの確定はここだけ。画・番号・提示時刻・署名・位置を対で差し替え、描けなければ前の確定状態へ戻す（番号だけ進む状態を残さない）
  const o = opts || {};
  const prev = { shownIdx, shownPt, shownSig, paintSrc, previewT, previewTarget };
  paintSrc = { idx, img, seq:videoSeq, scale:o.scale != null ? o.scale : ((img.width || FC.cw) / Math.max(1, S.vw)), shift:o.shift || [0, 0], pt:o.pt != null ? o.pt : null, sig:o.sig || null, initial:!!o.initial, frozen:!!o.frozen, kind:o.kind || null };
  shownIdx = idx; shownPt = paintSrc.pt; shownSig = paintSrc.sig; shownStale = false;
  previewT = previewTarget = o.tt != null ? o.tt : idxCenter(idx);
  let painted = false;
  try { painted = paint(); updateTimeUI(); } catch (e) { console.error(e); }
  if (!painted) { shownIdx = prev.shownIdx; shownPt = prev.shownPt; shownSig = prev.shownSig; paintSrc = prev.paintSrc; previewT = prev.previewT; previewTarget = prev.previewTarget; shownStale = true; restoreGoodCanvas(); updateDiagArrow(); updateTimeUI(); }
  return painted;
}
function paint(allowBlack, trustedStep){      // trustedStep はコマ操作・シーク処理自身が確認して描く場合だけ真。背景の再描画では表示コマと違う要素の画を描かない（下の同一性ガード）      // allowBlack は黒コマ判定で何度も描き直しに失敗したときの最終手段（本当に暗い場面をいつまでも表示できない状態にしないため）
  const ws = activeWS(); if (!S.analyzed || !ws) return false;
  if (!playing && !playRecovering && !playStarting && (srcIsMjpeg() || Date.now() >= fcResumeAt)) fcEnsure();      // JPEG方式は構築が無いので再開待ちでも登録状態を合わせる      // コマ落ち復帰中も構築を始めない（構築用デコーダと競合して再開直後にまたコマが飛ぶため）      // 解析直後の表示から背景構築を始める（コマ操作を待たない。構築済みなら何もしない）。再生停止直後と黒コマ再取得中は、構築用デコーダとの競合を避けて少し待ってから再開する
  if (!fitFrozen()) { const d = winDims(ws); if (Math.abs(d.w / d.h - view.width / view.height) > 0.003) fitView(); }       // ズームで縦横比が変わったときは、先にキャンバスを合わせる。コマ送り中（凍結中）は縦横比の丸め差でも合わせ直さない（表示サイズを変えない保証）
  else { const d = winDims(ws); if (fitFreezeAsp != null && Math.abs(d.w / d.h - fitFreezeAsp) > 0.0001) fitView(); }      // 凍結中でも縦横比が本当に変わった（ズーム）ときだけ合わせ直す（fitView 側で凍結を解く）
  // 表示状態（shownIdx/shownPt/shownSig/paintSrc）は paint では書き換えない。
  // 確定は commitDisplay と再生tick（表示コマを決めた側）だけが行い、paint は
  // 確定済みの画を描く。以前は paint 冒頭で previewT から番号を作り直していたため、
  // 背景再描画（リサイズ・設定同期・構築完了等）が番号だけ進めたり、再生中に
  // 要素の先の画を描いて次tickで戻ったりした（2026-12-17 抜本見直し）
  if (playing && !playFromCache && !trustedStep) return true;      // 動画要素再生中の背景再描画は描かない（次の提示tickが正しいコマを描く。ズーム等の反映もそこで行われる）
  if ((playStarting || playRecovering) && !trustedStep && !(paintSrc && paintSrc.idx === shownIdx)) return true;      // 開始待ち・復帰中の背景再描画も、確定済みの画がある場合だけ描く
  const win = winRect(ws), W = view.width, H = view.height, k = W / win.w;
  if (paintSrc && paintSrc.seq !== videoSeq) paintSrc = null;      // 前の動画のキャッシュ画像は、コマ番号が一致しても描かない（動画切り替え時の無効化の二重の守り）
  let fromCache = paintSrc && paintSrc.img && paintSrc.idx === shownIdx;
  if (srcIsMjpeg() && !fromCache && shownIdx != null) {      // JPEG方式では動画要素の画を描かず、表示コマのJPEGフレームへ戻す
    const entry0 = FC.map.get(shownIdx);
    if (entry0 && entry0.seq === videoSeq) {
      const img0 = fcDecodedSync(shownIdx);
      if (img0) return paintCacheIdx(shownIdx, entry0, img0);
      const idx0 = shownIdx, seq0 = videoSeq;
      fcDecode(idx0).then(im2 => { if (im2 && seq0 === videoSeq && shownIdx === idx0 && !(paintSrc && paintSrc.idx === idx0)) paintCacheIdx(idx0, entry0, im2); }).catch(() => {});
    }
    restoreGoodCanvas();
    return false;
  }      // 確定済みの画（キャッシュ・静止画・要素から控えた画）が表示番号と一致する場合は常に出所をそれに一本化する      // キャッシュ描画中は動画要素の現在位置と表示コマが違うことがあるため、ずらし量もキャッシュ側の値を使う。表示コマ番号と一致するキャッシュだけを使う（以前は目標の±1コマまで許していたため、隣のコマの画を描いたまま表示コマが進んだように見える経路があった）
  // 黒コマ対策（2026-12-14 IMG_3852.MOV「再生中に補助線は表示されているのに、動画本体が
  // 真っ暗になるフレームがあります」）：renderFrame は黒で塗ってから動画を描くため、
  // デコーダの競合等で drawImage が黒い画（または何も）返さないと、補助線だけが残った
  // 真っ黒な画面になる。書き出し側（js/08）で確認済みの取得失敗と同種なので、描く前に
  // 平均輝度を測り、黒コマなら直前の正常コマを画面に残す（再生中は次のコマで自然に
  // 回復し、一時停止中は描き直し・再シークを試みる）。判定基準は書き出し側と同じで、
  // 平均10未満かつ直前の正常コマが25超のときだけ取得失敗とみなす（もともと暗い動画を
  // 誤判定しない）。ただし平均2未満（取得失敗の黒は実測約0.5）は、正常コマをまだ
  // 確認できていない場合でも黒コマとして扱う
  let srcMean = null, skipRender = false;
  if (initialAlignPending && !fromCache) {
    // 位置合わせ未確認の間、プレビュー要素の画は提示時刻が目的位置を報告していても
    // フィニッシュ等の古い画のままのことがある。確認済み静止画の署名と大きく違う画、
    // または提示時刻が表示位置から離れている画は描かず、直前の正常画面を残す。
    // 再生で提示時刻と画の両方が表示位置に追いついたら、位置合わせ済みとして通常描画に戻す
    // （実動画 参考動画A-f.MOV で実測：セットアップ連続コマの署名差は
    // 約0.25、スイング中の連続コマでも最大約2.3、セットアップとフィニッシュでは約8.7）
    const ptNow = presentedOf(video);
    const ptFar = ptNow == null || Math.abs(ptNow - previewTarget) > 2.5 / Math.max(1, S.fps || 30);
    // 再生中は初期静止画との署名差で見送り続けない（スイングが動けば差は必ず大きくなり、
    // 画が凍ったままスライダーだけ進む）。開始直後の短時間だけフィニッシュ画の混入を防ぎ、
    // 再生位置が開始位置から進んだら位置合わせ済みとして通常描画に戻す。提示記録が
    // フィニッシュ位置に凍ったまま（ptFar）の場合も同じで、記録が追いつくのを待ち続けると
    // 再生中ずっと画が止まり、最後に来て再生し直しても最後の画のままになる
    // （2026-12-16 参考動画A-f.MOV「最初の再生中に止まり、最後に来て
    // 再生ボタンをクリックしても先頭に戻って再生しないで最後に止まっていました」）。
    // 要素自体は再生で進んでいるため、開始から少し進んだら要素の画を正とする
    if (playing && previewT - playStartT > 0.25) initialAlignPending = false;
    else if (ptFar || (!playing && shownSig && sigMeanDiff(fcSigOf(video), shownSig) > 4) || (playing && shownSig && sigMeanDiff(fcSigOf(video), shownSig) > 4)) { skipRender = true; shownStale = true; restoreGoodCanvas(); }
  }
  // 提示時刻が表示位置から大きく離れている画は描かない。解析中は同じ動画要素を
  // フィニッシュ付近までシークしており、読み込み完了直後の開始位置へのシークが
  // iPad で提示まで届かないと、要素に残ったフィニッシュの画が「最初に表示」されて
  // しまう（2026-12-14 参考動画A-f.MOV。PCでは提示が速く出ない）。
  // 提示時刻で確認できていない（shownPt が null）場合だけに限るので、確認済みの
  // コマの再描画（線編集・ズーム等）は従来どおり描ける。描かなかった場合は
  // 落ち着き確認（再シーク＋提示確認＋描き直し）で開始位置の画に直す
  if (!allowBlack && !playing && !fromCache && shownPt == null) {
    const ptNow = presentedOf(video);
    if (ptNow != null && Math.abs(ptNow - previewTarget) > 2.5 / Math.max(1, S.fps || 30)) {
      // 提示記録が表示位置から離れている間は、要素の現在の画を推測で描かない。
      // 「シークが終わっていて現在位置が目的付近なら画も目的位置のはず」とみなして
      // 描く経路（20.21）は、要素にフィニッシュの画が残っている場合にそれを表示して
      // しまった。逆に見送るだけだと真っ黒になる問題（20.15）は、読み込み直後の
      // 初期表示を提示確認済みの静止画（showInitialStill）で出すことで解消する。
      // ここでは直前に正常に描けた画面の控えへ戻し、補助線だけの真っ黒な画面も残さない
      skipRender = true; shownStale = true;      // 画面のコマはまだ描かれていない。要素の提示記録をコマ操作の基準にしない
      restoreGoodCanvas();
      if (!previewBusy && previewNext === null && !stepQueue.length) scheduleSettleCheck(previewTarget);
    } else if (ptNow != null) stalePt = null;      // 提示記録が表示位置に追いついたら、凍結の印は外す
  }
  if (!trustedStep && !playing && !playRecovering && !playStarting && !fromCache && shownIdx != null && !skipRender &&
      (previewBusy || stepQueue.length || !elementFrameMatchesShown(presentedOf(video)) || sigFarMatchIdx(fcSigOf(video), shownIdx, true) != null)) {      // コマ操作の処理中は、確認済みキャッシュ・静止画以外で動画要素の画を描かない。要素にはシーク先・前の位置の画が残っており、提示時刻の報告が表示コマに合っていても画自体が何コマも先／後のことがあるため、背景再描画で描くと「コマ数→コマ数」の表示中に画だけ飛ぶ／戻る（2026-12-17 報告）。提示時刻が表示コマに合っていても、画自体が何コマも先／後のコマなら描かない（数字は1だけ進むのに画だけ飛ぶ経路）
    // 表示コマ番号と違うコマを動画要素から描かない。キャッシュ表示でコマ送りした後は
    // 動画要素が古い位置に残っており、構築完了・リサイズ等の背景再描画がその画を
    // 描くと、数字は1個ずつ進んでいるのに画が戻って見える。表示コマのキャッシュが
    // 復号済みならそれを描き、無ければ直前の正常画面を残して落ち着き確認へ回す
    const entry = FC.map.get(shownIdx);
    if (entry && entry.seq === videoSeq && !entryIsBlack(entry)) { const img = fcDecodedSync(shownIdx); if (img) return paintCacheIdx(shownIdx, entry, img); }
    skipRender = true; shownStale = true; restoreGoodCanvas();
    if (!previewBusy && previewNext === null && !stepQueue.length) scheduleSettleCheck(previewTarget);
  }
  let preShift = null;
  const critPlay = playing && inCritical(previewT);      // ダウンスイング〜インパクトの再生中は、描画を軽くして1コマも落とさない
  if (playing && !fromCache && !skipRender && S.stab && S.stab.enabled) {
    if (true) {      // 再生中は全区間でキャッシュ済みずらし量（無ければ直近値）を使い、毎コマの推定読み戻しを行わない（描画が予算を超えると提示コマを取りこぼす）
      // ずらし量の推定（読み戻し＋ブロックマッチング）は行わず、キャッシュ済みの
      // そのコマの値、無ければ直近値を使う。推定で描画が1コマ分遅れると、
      // 次のコマが提示されてこのコマが表示されずに飛ばされるため
      const ce = FC.map.get(shownIdx);
      // 事前計算済みのずらし量を最優先（最初の再生で直近値の流用と実測が行き来して振動しないように）。
      // 事前計算もキャッシュも無いコマでは、古いずらし量を使い続けると再生の最初のところで
      // 画像がだんだん縮小／移動して止まって見えないため、重要区間（ダウンスイング〜インパクト）
      // 以外ではそのコマで測る。重要区間ではコマ落ちを避けて直近値を使う
      preShift = stabShiftAt(shownIdx) || ((ce && ce.seq === videoSeq && ce.shift) ? ce.shift : (!critPlay ? currentShift(video) : (typeof shiftCache !== 'undefined' ? shiftCache.v : [0, 0])));
    } else preShift = currentShift(video);      // 再生中は先にずらし量を測り、その読み戻しの平均輝度を黒判定にも使う（読み戻しを1回に統合する）
  }
  const verifiedStill = !!(fromCache && (paintSrc.initial || paintSrc.kind === 'mjpeg'));      // JPEGフレームそのものは暗い場面でもそのまま描く（黒コマ判定で捨てない）      // 提示時刻を確認して控えた初期表示の静止画は、暗い場面でもそのまま描く（黒コマ判定で捨てると、動画要素の古い画へ戻る経路になるため）
  if (!allowBlack && !skipRender && !verifiedStill) {
    // 再生中の黒判定読み戻しは毎コマ行わない（GPU同期が描画予算を超える一因。スライダー表示は
    // 署名平均で済むため滑らかだった）。キャッシュ署名があればそれを使い、無ければ10コマに1回測る
    const mean = fromCache ? sigMean(paintSrc.sig) : (playing ? (shownIdx % 10 === 0 ? videoFrameMean() : ((FC.map.get(shownIdx) || {}).sig ? sigMean(FC.map.get(shownIdx).sig) : null)) : videoFrameMean());
    srcMean = mean;
    if (isBlackFrameMean(mean)) {
      // 一時停止中で動画要素が黒い画しか返さない場合は、同じコマのキャッシュがあれば
      // そちらを描く（2026-12-14 IMG_3906.PNG: fc=282/470 構築中、コマ=137 で真っ黒。
      // 再描画・再シークを繰り返してもデコーダ競合が続くと黒いままで、最後は
      // 「暗い場面」として黒を描いてしまっていた）
      if (!playing && !fromCache && shownIdx != null) {
        const entry = FC.map.get(shownIdx);
        if (entry && entry.seq === videoSeq && !entryIsBlack(entry)) {
          const img = fcDecodedSync(shownIdx);
          if (img) { return paintCacheIdx(shownIdx, entry, img); }      // 内側で描画が見送られたら成功扱いにしない
          const idx0 = shownIdx, seq0 = videoSeq;
          fcDecode(idx0).then(im2 => { if (im2 && !playing && seq0 === videoSeq && shownIdx === idx0) paintCacheIdx(idx0, entry, im2); }).catch(() => {});
        }
      }
      // 平均2未満は取得失敗の黒（実測約0.5）なので、明るい場面では何秒続いても描かない。
      // 暗い場面として描いてよいのは平均2以上（真っ黒ではない）か、直前の正常コマも
      // 明るくなかった場合だけ
      const darkScene = mean >= 2 || lastGoodMean == null || lastGoodMean <= 25;
      if (!(playing && darkScene && ++blackPlayStreak > 90)) {      // 再生中に暗い画が1.5秒以上続く場合は、本当に暗い場面とみなして描く（暗い動画で画が固まったままにならないため）
        // 黒い画は描かず、直前に正常に描けたキャンバスの控えへ戻す。以前は「直前の画が
        // 残る」前提で描画を止めるだけだったが、fitView のリサイズ等でキャンバスが
        // 消えた直後だと、黒い画面のまま補助線だけが残った（2026-12-14 IMG_3910.PNG:
        // fc=174/470 構築中、コマ=133 で真っ黒）。診断行と補助線はこの後で描く
        restoreGoodCanvas();
        handleBlackPaint(fromCache);
        skipRender = true;
      }
    }
    if (!skipRender) {
      if (!isBlackFrameMean(mean)) blackPlayStreak = 0;
      if (mean != null && mean > 25) lastGoodMean = mean;
      if (blackRetryTimer) { clearTimeout(blackRetryTimer); blackRetryTimer = null; } blackRetryN = 0;      // 正常コマが描ける状態に戻ったので、描き直しの予約は取り消す
    }
  }
  // スタビライズのずらし量：画像と補助線は常に同じ値で描く（別々に平滑化すると
  // 補助線が背景に対して動く。2026-12-25 11:32報告）。振動は事前計算系列の平滑化で抑える
  let rawShift = [0, 0], sh = [0, 0];
  if (S.stab && S.stab.enabled) {
    if (fromCache) { rawShift = stabShiftAt(paintSrc.idx != null ? paintSrc.idx : shownIdx) || paintSrc.shift || (!critPlay && paintSrc.img ? clampShift(estShift(grabSmall(paintSrc.img).g), S.stab.mx, S.stab.my) : [0, 0]); sh = rawShift; }      // 画像と補助線は同じずらし量。事前計算もキャッシュ値も無いコマは0で描かずその画で測る（最初の再生で縮小・移動して見えないように）
    else if (preShift) { rawShift = preShift; sh = rawShift; }
    else if (skipRender || srcIsMjpeg()) { sh = shiftCache.v; rawShift = shiftCache.raw || sh; }
    else { sh = currentShift(video); rawShift = shiftCache.raw || sh; }
  }
  const lineOff = [0, 0];      // 補助線だけ余分にずらす方式は廃止（推定のばらつき分だけ線が背景に対して動いた。2026-12-25 11:32報告）
  lastAppliedShift = rawShift; lastAppliedT = previewTarget;      // 停止時の控え（snapshotShownFrame）には実測値を残し、停止後は平滑化の遅れなしで描く
  if (!skipRender) {
    if (fromCache) renderFrame(vctx, W, H, win, sh, paintSrc.img, paintSrc.scale);
    else renderFrame(vctx, W, H, win, sh, video);
    // 描いた結果の検証: 元の画（または直前の正常コマ）は明るいのに表示キャンバスが
    // 真っ黒なら、描画前判定をすり抜けた黒い画（確認済みコマの再利用、キャッシュ画像
    // 自体が黒い、切り出し範囲が画の外、等）を描いてしまっている。全体表示で描き直し、
    // それでも真っ黒なら直前の正常キャンバスへ戻して再取得を予約する。
    // 以前は切り出し範囲が動画の半分より大きい場合だけ検証しており、縦動画の
    // 切り出し表示では検証が働かなかった
    // 再生中はこの検証を行わない。表示キャンバスの読み戻し（getImageData）は
    // GPUとの同期を強いるため、毎コマ行うとiPadで再生が詰まる原因になる。
    // 再生中の黒コマは描画前の videoFrameMean 判定で防いでおり、検証は
    // 一時停止中（真っ黒な画面が残る場面）だけに限る（2026-12-16 iPad再生報告）
    if (!playing && !allowBlack && !verifiedStill && ((srcMean != null && srcMean > 25) || (lastGoodMean != null && lastGoodMean > 25))) {
      let drawnMean = frameMeanOf(view);
      if (drawnMean != null && drawnMean < 2) {
        if (fromCache) renderFrame(vctx, W, H, { x:0, y:0, w:S.vw, h:S.vh }, [0, 0], paintSrc.img, paintSrc.scale);
        else renderFrame(vctx, W, H, { x:0, y:0, w:S.vw, h:S.vh }, [0, 0], video);
        drawnMean = frameMeanOf(view);
        if (drawnMean != null && drawnMean < 2) { restoreGoodCanvas(); handleBlackPaint(fromCache); skipRender = true; }
      }
    }
  }
  // 再生中は診断文字列を作り直さない（ずれ量が毎コマ変わると文字列書き換えでレイアウトが汚れ、直後の寸法読み取りで強制レイアウトになる。診断は停止時に更新される）
  { const dbg = playing ? null : (dbgEl || (dbgEl = $('#dbgInfo'))); if (dbg) { const dd = S.Odbg && S.Odbg.dd ? ' dd[' + (/ang=(\d) res=(\d)/.test(S.Odbg.dd) ? S.Odbg.dd.replace(/.*ang=(\d) res=(\d).*/, 'ang=$1 res=$2') : S.Odbg.dd) + ']' : ''; const txt = '［診断］' + (S.view || '') + (S.Odbg ? ' th=' + S.Odbg.th + ' tf=' + S.Odbg.tf + dd : ' 検出=' + (S.Onote && S.Onote.includes('差分') ? '差分' : '推定')) + (S.silM ? ' sil=' + (S.silM.headCrown == null ? '-' : Math.round(S.silM.headCrown)) + '/' + (S.silM.rear == null ? '-' : Math.round(S.silM.rear)) : '') + (Math.abs(sh[0]) > 0.5 || Math.abs(sh[1]) > 0.5 ? ' ずれ x' + sh[0].toFixed(1) + ' y' + sh[1].toFixed(1) : '') + (S.anchorD ? ' 補正=' + S.anchorD[0].toFixed(0) + ',' + S.anchorD[1].toFixed(0) : '') + (playing ? '' : ' fps=' + S.fps + (S.dupSuspected ? ' 重複' : '') + ' コマ=' + (shownIdx == null ? '-' : shownIdx) + (stepTargetIdx != null && stepTargetIdx !== shownIdx ? '→' + stepTargetIdx : '') + ' 目標=' + previewTarget.toFixed(3) + ' 提示=' + ((fromCache && paintSrc.pt != null ? paintSrc.pt : (shownPt != null ? shownPt : presentedOf(video))) == null ? '-' : (fromCache && paintSrc.pt != null ? paintSrc.pt : (shownPt != null ? shownPt : presentedOf(video))).toFixed(3)) + ' 出所=' + (fromCache ? (paintSrc.frozen ? '控画' : paintSrc.initial ? '静止画' : 'キャッシュ') : '要素') + ' fc=' + FC.map.size + '/' + FC.total + (FC.note ? '(' + FC.note + ')' : '') + (playStats.n ? ' 描画' + Math.round(playStats.ms / playStats.n) + '/' + Math.round(playStats.max) + 'ms 飛' + playStats.skipped + ' 復' + playStats.recoveries + (playStats.route ? ' 経路' + playStats.route : '') + (playStats.maxGap ? ' 間隔最大' + Math.round(playStats.maxGap) + 'ms' : '') + (playStats.waits ? ' 復号待ち' + playStats.waits + '回/' + Math.round(playStats.waitMs) + 'ms' : '') : '') + barHintDbg); if (txt !== lastDbgTxt) { lastDbgTxt = txt; dbg.textContent = txt; } if (!playing) { dbg.style.left = (view.offsetLeft + 8) + 'px'; dbg.style.top = (view.offsetTop + 6) + 'px'; } } }      // 位置の読み取り（offsetLeft）はレイアウト再計算を強いるため、重要区間の再生中は行わない（位置は再生中に変わらない）      // 診断表示は必要最小限に（2026-12-12 ユーザー依頼）：view・th/tf・dd[ang/res]（不発は dd[skip]、例外は dd[err:...]）・sil=crown/rear だけを常時出し、ずれ・補正は値があるときだけ付ける。コマ送りの切り分け用に、一時停止中だけ fps・表示コマ番号（連打の最終目標が違うときは →目標コマ番号）・目標時刻・提示時刻（mediaTime）を付ける。Nキー1回でコマ番号が1増え、Vキー1回で1減ることを実機で確認できる。t0・開始・m/l/s/ths/G/T/h/e/off は表示しない（Odbg 自体は保持する）。再生中の毎フレーム描画で同じ文字列を書き直さない（レイアウト再計算の回避）。診断は動画を動かしても見えるよう、処理時間ログの表示中も含めて動画左上に常時表示する（2026-12-15 ユーザー確認）
  if (!playing && typeof positionTimeLog === 'function') positionTimeLog();      // 再生中は位置読み取りを行わない（位置は再生中に変わらない）      // 処理時間ログ表示中は、窓の大きさ変更等で動画表示が動いても動画の右上の角に追随させる
  const linesOn = (chkLinesEl || (chkLinesEl = $('#chkLines'))).checked;
  if (linesOn) drawLinesWin(vctx, (lineOff[0] || lineOff[1]) ? { x:win.x - lineOff[0], y:win.y - lineOff[1], w:win.w, h:win.h } : win, W);      // 補助線だけ実測との差だけずらし、背景に対して安定させる
  const u = W / Math.max(1, viewCssW || view.clientWidth);      // clientWidth の読み取りは、直前にスライダー・診断等を書き換えていると強制レイアウトになるため、fitView で控えた値を使う          // 画面1px相当のキャンバス座標（getBoundingClientRect より軽い clientWidth で足りる）
  const V = p => [(p[0] + lineOff[0] - win.x) * k, (p[1] + lineOff[1] - win.y) * k];      // 選択中の線・付け根リングも補助線と同じだけずらす
  // 選択中の線の強調と付け根リングも補助線の一部として、「補助線を描く」OFFでは描かない
  // （書き出し側は従来から消えていたが、画面側はリングだけ残っていた。2026-12-12 報告）
  const sel = linesOn ? (S.segs || []).find(s => s.id === S.sel) : null;
  if (sel && sel.visible) {
    const a = V(sel.p1), b = V(sel.p2), lw = Math.max(2, S.vw * 0.003 * parseFloat((thickEl || (thickEl = $('#thick'))).value) * k);
    vctx.save();
    vctx.strokeStyle = 'rgba(255,255,255,0.85)'; vctx.lineWidth = lw + 4*u;
    vctx.beginPath(); vctx.moveTo(a[0], a[1]); vctx.lineTo(b[0], b[1]); vctx.stroke();
    vctx.strokeStyle = '#ff1010'; vctx.lineWidth = lw;
    vctx.beginPath(); vctx.moveTo(a[0], a[1]); vctx.lineTo(b[0], b[1]); vctx.stroke();
    const se = selEnd();                                          // 端点が選ばれているときは、その円を塗りつぶして示す
    [['p1', a], ['p2', b]].forEach(([key, p]) => {
      const on = se === key;
      vctx.beginPath(); vctx.arc(p[0], p[1], (on ? 10 : 8)*u, 0, Math.PI*2);
      vctx.fillStyle = on ? '#1f7a4d' : '#ffffff'; vctx.fill(); vctx.lineWidth = 2*u; vctx.strokeStyle = on ? '#ffffff' : '#1f7a4d'; vctx.stroke();
    });
    vctx.restore();
  }
  if (linesOn && S.view === 'back' && S.O) {
    const o = V(S.O);
    vctx.save(); vctx.strokeStyle = '#ffd400'; vctx.lineWidth = 2*u;
    vctx.beginPath(); vctx.arc(o[0], o[1], 9*u, 0, Math.PI*2); vctx.stroke(); vctx.restore();
  }
  if (!skipRender) { shownStale = false; if (!playing) { lastGoodSaveAt = Date.now(); saveGoodCanvas();
    if (!fromCache && shownIdx != null && !srcIsMjpeg()) snapshotShownFrame(sh);      // 要素から描いた画はその場で控えて確定画にする。以後の背景再描画・落ち着き確認・リサイズで要素を読み直すと、提示遅れで画だけ前後するため
  } }      // 全画面コピーは再生中は行わず、停止時の描画で控える（0.5秒ごとのコピーが周期的な引っかかりになるため）
  return !skipRender;      // 実際に描けたかを返す（描けなかった重要コマをコマ落ち復帰へ回すため）      // 重要区間の再生中は全画面コピーも行わない（区間を過ぎてから控える）      // 正常に描けた画面（補助線込み）を控える。次に黒い画が来たらここへ戻す。再生中は全画面（最大2000px幅）のコピーを毎コマ行うとiPadで再生が詰まるため、0.5秒に1回へ間引く（戻す画が最大0.5秒古くなるだけ。2026-12-16 iPad再生報告）
}
function updateDiagArrow(){      // 診断行のコマ数・→目標だけを更新する。指示時点・処理完了時点で画面全体を描き直すと、確認できていない動画要素の画を描いて画だけ飛ぶ／戻る経路になるため、文字だけを差し替える
  try {
    const dbg = dbgEl || (dbgEl = $('#dbgInfo'));
    if (!dbg || !dbg.textContent) return;
    const txt = dbg.textContent.replace(/コマ=(?:-?\d+|-)(?:→-?\d+)?/, 'コマ=' + (shownIdx == null ? '-' : shownIdx) + (stepTargetIdx != null && stepTargetIdx !== shownIdx ? '→' + stepTargetIdx : ''));
    if (txt !== dbg.textContent) { dbg.textContent = txt; lastDbgTxt = txt; }
  } catch (e) {}
}
const repaint = () => { if (S.analyzed) paint(); };
let scrubEl = null;
let scrubDragging = false;      // スライダーのつまみを指でドラッグ中か（js/10 の自前処理が立てる）
function updateTimeUI(){
  // ドラッグ中はつまみ位置を書き戻さない。読み込み直後はフレームキャッシュ構築や
  // シーク・提示確認で表示処理が遅れがちで、処理済みの古い位置（previewT）を
  // ドラッグ中のつまみへ書き戻すと、指で動かしてもつまみが元の位置へ戻され続けて
  // 「つまみが動かない」状態になる（2026-12-14 報告。バークリックや再生系ボタンで
  // 一度位置が確定し、キャッシュも温まると処理が速くなって動かせるようになっていた）。
  // ドラッグ中のつまみ位置は指の位置から決める自前処理（js/10）が正とし、
  // 指を離した時点で下の同期により表示位置と合わせる
  if (scrubDragging) return;
  // コマ送り・シークの処理中は、処理済みの位置（previewT）ではなく指示された
  // 目標位置をスライダーへ即座に反映する。以前は静止画取得・シーク・提示確認が
  // 終わるまで previewT が更新されず、スライダーが遅れて付いてきた
  // （2026-12-16「コマ送りでスライダーが遅れて付いてきます」）。
  // 連打時は最終目標コマへ合わせ、途中のコマ処理でつまみを戻さない
  const fps = Math.max(1, S.fps || 30);
  const t = stepTargetIdx != null ? Math.min(Math.max(0, S.dur - 0.001), Math.max(0, (stepTargetIdx + 0.5) / fps))
    : (previewNext !== null ? previewNext : (previewBusy ? previewTarget : previewT));
  (scrubEl || (scrubEl = $('#scrub'))).value = t;      // 時刻表示（#tcur）は非表示のため書き込まない。要素検索も毎フレーム行わない
}
/* スライダーの範囲：ワンスイングではスイング区間だけ、全区間では動画全体だけを表示する。
   現在位置が区間外でも範囲を広げない（全区間で最後まで動かしてワンスイングへ戻すと
   スイング開始〜録画の最後まで広がってしまうため。2026-12-20 報告） */
function clampTimeToRangeMode(t){ const b = playBounds(); return Math.min(Math.max(t, b[0]), b[1]); }
function setScrubRange(){
  if (!S.dur) return;
  const b = playBounds();
  S.vStart = Math.max(0, Math.min(b[0], S.dur));
  S.vEnd = Math.max(S.vStart, Math.min(b[1], S.dur));
  const sc = $('#scrub'); sc.min = S.vStart.toFixed(3); sc.max = S.vEnd.toFixed(3);
  updateRangeBar(); updateTimeUI();
}
function resetScrubRange(){                           // 開始・終了を変えたとき：スライダーを新しい区間に合わせ、区間外の現在位置は近い側の端へ移す
  setScrubRange();
  const t = clampTimeToRangeMode(previewT);
  if (t !== previewT) showAt(t);
}
// 動画要素ごとに「最後に提示されたフレームのメディア時刻」を受動的に記録する。
// 解析用の作業要素（wv）でも提示済みなら待たずに済むようにするため（従来はプレビュー要素だけ
// 記録していたので、解析経路では提示済みでも毎回 rVFC の応答か上限待ちになっていた）。
// 記録時の src も控え、ファイルが替わった後の古い記録では即戻りしない
function trackPresented(el){
  if (!el || el._gsaTrack || !('requestVideoFrameCallback' in el)) return;
  el._gsaTrack = true;
  const cb = (now, meta) => {
    if (meta && typeof meta.mediaTime === 'number') { el._presentedT = meta.mediaTime; el._presentedSrc = el.currentSrc; el._presentedSeq = videoSeq; el._presentedN = (el._presentedN || 0) + 1; }      // 提示回数も数える。提示時刻が変わらないときに「同じコマが提示された」のか「提示確認自体が発火していない（記録が凍っている）」のかを区別するため。動画の識別番号も付け、切り替え前の提示記録では即戻りしない（URL文字列が同じでも区別する）
    try { el.requestVideoFrameCallback(cb); } catch (e) {}
  };
  try { el.requestVideoFrameCallback(cb); } catch (e) {}
}
function presentedOf(el){ trackPresented(el); return (el._presentedSeq === videoSeq && el._presentedSrc === el.currentSrc) ? el._presentedT : (el === video && el._presentedSrc === undefined && lastMediaSeq === videoSeq ? lastMediaTime : null); }      // その要素が最後に提示したフレームのメディア時刻（記録が無ければ null）。動画が切り替わる前の記録は、URL文字列が同じでも使わない
function framePresentedInfo(el, target, maxMs, strict){            // 目的の時刻のフレームが実際に提示されるまで待つ。{ok, pt, fired} を返す（pt＝最後に提示されたフレームのメディア時刻、fired＝待っている間に提示確認が実際に発火したか）。strict のときは受け入れ窓を狭くする：コマ送りの目標はコマ中央なので、目的コマの開始時刻は目標の半コマ手前、前のコマは1.5コマ手前にある。窓が広いと、S.fps が実fpsより大きいときに「前のコマのまま」を確認済みと誤認し、Nキーを複数回押さないと1コマ進まなくなる
  return new Promise(res => {
    const lo = strict ? 0.85 : 1.05, hi = strict ? 0.15 : 0.3;
    if (!('requestVideoFrameCallback' in el) || target == null) return res({ ok:false, pt:presentedOf(el), fired:false });
    const fps = Math.max(1, S.fps || 30);
    // 既に目的フレームが提示されているなら待たない（解析スキャンのようにシークを先行させている経路では、
    // 提示が済んでいることが多く、毎回待つと解析が遅くなる）
    const pt0 = presentedOf(el), n0 = el._presentedN || 0;
    if (pt0 != null && pt0 >= target - lo / fps && pt0 <= target + hi / fps) return res({ ok:true, pt:pt0, fired:false });
    let done = false, fired = false, lastPt = null;
    // 提示時刻は、このコールバックが受け取った mediaTime そのものを返す。受動記録
    // （presentedOf）を読み直すと、記録側のコールバックがまだ走っていない場合に
    // 1コマ前の提示時刻を返し、目的コマの画に前のコマの時刻が付いてしまう
    // （フレームキャッシュへ番号と画がずれたまま保存される一因。2026-12-16
    // 参考動画K-f_1w.MP4「ダウンスイング開始近辺のコマが飛ばされる」）
    const fin = ok => { if (!done) { done = true; res({ ok:!!ok, pt: lastPt != null ? lastPt : presentedOf(el), fired: fired || (el._presentedN || 0) !== n0 }); } };
    const cb = (now, meta) => {
      if (done) return;
      fired = true;      // 窓の外のフレームでも、提示確認が発火したこと自体は記録する（記録が凍っている状態と区別する）
      if (meta && typeof meta.mediaTime === 'number') lastPt = meta.mediaTime;
      if (meta && (meta.mediaTime >= target - lo / fps && meta.mediaTime <= target + hi / fps)) return fin(true);      // 目的フレーム（そのフレームの表示区間内）ならOK
      try { el.requestVideoFrameCallback(cb); } catch (e) { fin(false); }
    };
    try { el.requestVideoFrameCallback(cb); } catch (e) { return res({ ok:false, pt:pt0, fired:false }); }
    setTimeout(() => fin(false), maxMs == null ? 350 : maxMs);
  });
}
function framePresented(el, target, maxMs){ return framePresentedInfo(el, target, maxMs).then(r => r.ok); }      // 従来の呼び出し側向け（成否だけ）
function presentedTime(){          // いま実際に表示されているフレームの時刻（mediaTime）を1回だけ受け取る。シーク直後の currentTime は「指示した位置」を返すだけで、表示されているフレームと食い違うことがあるため、判定にはこちらを使う
  return new Promise(res => {
    if (!('requestVideoFrameCallback' in video)) return res(null);
    let done = false; const fin = v => { if (!done) { done = true; res(v); } };
    try { video.requestVideoFrameCallback((now, meta) => fin(meta ? meta.mediaTime : null)); } catch (e) { return res(null); }
    setTimeout(() => fin(null), 300);
  });
}
async function playForwardTo(tt, stale){          // キーフレーム位置表が無い動画用：直接シークすると Chrome は次の本物のキーフレームの絵を出す（時刻表示だけが目的位置になる）ため、「表示されているフレームの時刻」だけを信じて進める。stale が真になったら（新しい指示が来たら）途中でやめる（再生・シークを続けて新しい指示と競合しないため）
  const f = Math.max(1, S.fps || 30), targetIdx = Math.floor(tt * f + 1e-6), frameStart = targetIdx / f;
  // 手順1：シークして、表示フレームが目的フレーム以前になる位置まで戻る（表示が目的より後なら、戻る量を倍にしてやり直す）
  let back = 2.0, mt = null;
  for (let i = 0; i < 4; i++) {
    if (stale && stale()) return;
    try { await seek(Math.max(0, tt - back), video); } catch (e) {}
    if (stale && stale()) return;
    mt = await presentedTime();
    if (mt == null || mt <= frameStart + 0.001) break;
    back *= 2;
  }
  if (mt != null && mt > frameStart + 0.001) return;          // どれだけ戻っても表示が目的より後（先頭付近など）：これ以上は近づけない
  // 手順2：再生し、表示フレームが目的フレームに一致した瞬間に止める
  for (let attempt = 0; attempt < 2; attempt++) {
    if (stale && stale()) return;
    await new Promise(res => {
      let done = false; const fin = () => { if (!done) { done = true; if (!playing) { try { video.pause(); } catch (e) {} } res(); } };      // 後から始まった通常再生を止めない
      const cb = (now, meta) => {
        if (done) return;
        if (stale && stale()) return fin();                    // 新しい指示が来たら再生を止めてやめる
        const m = meta && meta.mediaTime;
        if (m != null) {
          video.playbackRate = (frameStart - m) > 0.5 ? 3 : 1;          // 遠い間は3倍速、近づいたら等速（止める誤差を小さくする）
          if (m >= frameStart - 0.001) return fin();                    // 目的フレームが表示された
          if (m > tt + 1.0) return fin();                               // 大きく過ぎた
        }
        try { video.requestVideoFrameCallback(cb); } catch (e) { fin(); }
      };
      if (!('requestVideoFrameCallback' in video)) return fin();
      try { video.requestVideoFrameCallback(cb); } catch (e) { return fin(); }
      video.playbackRate = 3;
      video.play().catch(fin);
      setTimeout(fin, 9000);
    });
    video.playbackRate = 1;
    mt = await presentedTime();
    if (mt == null) return;
    if (Math.floor(mt * f + 1e-4) === targetIdx) return;               // 目的フレームで止まれた
    if (mt > frameStart) return;                                       // 過ぎた場合は受け入れる（巻き戻しシークでは戻せない）
    // 手前で止まっていたら、シークし直さずにもう一度再生して進める
  }
}
/* ================= フレームキャッシュ =================
   ワンスイング区間のコマを縮小JPEGとして保持し、コマ送り・コマ戻し・スライダーでは
   シークせずキャッシュから即時描画する（2026-12-13 ユーザー提案）。
   原寸RGBAのままでは、3秒×60fps＝180コマでも1920×1080で約1.5GBになり現実的でない。
   JPEG（画質0.82、約0.18バイト/画素と見積もる）なら同じ条件で約67MB、長辺1280へ
   縮小すれば約30MBに収まる。保持量の上限を64MBとし、区間のコマ数から縮小率を決める。
   描画用に復号した画像は別に上限32MBのLRUで保持する（960×540のRGBAで約2MB/コマ）。
   キャッシュ構築は専用の動画要素で背景で少しずつ行い、操作・再生・書き出し中は止める。
   キャッシュに無いコマは従来のシークで表示し、そのコマをキャッシュへ追加する。 */
const FC = {
  map: new Map(),          // コマ番号 -> {blob, bytes, pt, shift}（pt＝実際に提示されたコマのメディア時刻）
  bytes: 0, capBytes: 64 * 1024 * 1024,
  decoded: new Map(),      // コマ番号 -> 復号済み画像（ImageBitmap等）
  decoding: new Map(),     // コマ番号 -> 復号中のPromise（同じコマを二重に復号しない）
  decBytes: 0, decCapBytes: 32 * 1024 * 1024,
  key: null, gen: 0, building: false, buildMode: '', builtRange: '', note: '', retryAt: 0, priorityIdx: null,      // buildMode は構築中だけ 'fast'（高速復号）／'seek'（シーク構築）。コマ操作で止めるのはシーク構築だけにする（下記 fcPauseForOperation）      // 再生開始待ちの間だけ、開始位置のコマ番号を入れる。構築はそこから先を先にそろえる（区間先頭から順に構築していると、途中から再生を始めたときに構築が開始位置へ届くまで画が凍る。2026-12-16 スクリーンショット IMG_3930.PNG: 診断「キャッシュ構築中 fc=216/386」、スライダーは区間の約65%）
  el: null, elSrc: null, cw: 0, ch: 0, scale: 1, total: 0, unsupported: false
};
let fcResumeAt = 0, fcResumeTimer = null;      // この時刻まではキャッシュ構築を再開しない（再生停止直後・黒コマ再取得中・読み込み直後の開始フレーム提示中は構築用デコーダと競合させない）。再開時刻になったらタイマーで構築を始める（操作が無くても構築が始まるように）
function scheduleFcResume(){
  if (fcResumeTimer) return;
  fcResumeTimer = setTimeout(() => { fcResumeTimer = null; if (S.analyzed && !playing) { try { if (previewBusy || previewNext !== null || stepQueue.length) fcEnsure(); else paint(); } catch (e) { console.error(e); } } }, Math.max(30, fcResumeAt - Date.now() + 30));      // コマ操作中は背景の再描画で動画要素の古い画を描かない（表示コマ番号は進んでいるのに画だけ戻る一因。構築開始だけ行う）
}
function delayFcBuild(ms){ fcResumeAt = Math.max(fcResumeAt, Date.now() + ms); scheduleFcResume(); }
let fcBuildForPlay = false;      // 再生開始待ちのためにキャッシュ構築を進めている間は真。構築側の中断判定が playStarting を見て止まると、開始待ちが構築完了を待つ一方で構築自体が進まず、上限まで待たされる（2026-12-16「読み込み直後にBを押してもすぐに再生せず、しばらく放置しておくと再生が始まります」）
// 画の同一性判定用の小さな署名（32×18の輝度）。カメラ側の重複フレームは提示時刻が
// 違っても画が同じため、提示時刻だけでは「同じ画」を飛ばせない（2026-12-13 続報7）
let fcSigCanvas = null;
function fcSigOf(el){
  try {
    if (!fcSigCanvas) fcSigCanvas = document.createElement('canvas');
    fcSigCanvas.width = 32; fcSigCanvas.height = 18;
    const ctx = fcSigCanvas.getContext('2d');
    ctx.drawImage(el, 0, 0, 32, 18);
    const d = ctx.getImageData(0, 0, 32, 18).data, sig = new Array(32 * 18);
    for (let i = 0; i < sig.length; i++) sig[i] = Math.round((d[i * 4] * 3 + d[i * 4 + 1] * 6 + d[i * 4 + 2]) / 10);
    return sig;
  } catch (e) { return null; }
}
function fcSameSig(a, b){      // 画の署名がほぼ一致するか。提示時刻で確認できないときの補助判定にだけ使う
  if (!a || !b || a.length !== b.length) return false;
  let sum = 0, mx = 0;
  for (let i = 0; i < a.length; i++) { const d = Math.abs(a[i] - b[i]); sum += d; if (d > mx) mx = d; }
  // 重複フレームの再圧縮では差はごく小さい。ただし静止に近い場面では隣の実コマでも
  // この範囲に収まることがあるため、署名の一致だけでコマを飛ばしてはいけない
  // （静止場面でVキーが何コマも戻る一因。2026-12-14）。飛ばしてよいのは提示時刻が
  // 一致するときだけ（＝格子のコマ番号が実フレームに対応していないとき）で、
  // 提示時刻が1コマ分進んでいるなら、画が同じでもそれがちょうど1コマ移動である
  return sum / a.length < 0.6 && mx < 8;
}
function fcSamePic(entry, prevPt, prevSig){      // キャッシュのコマが直前に表示していた画と同じかどうか（提示時刻の一致、または署名のほぼ一致）
  if (!entry) return false;
  if (entry.pt != null && prevPt != null && Math.abs(entry.pt - prevPt) <= 1e-4) return true;
  return fcSameSig(entry.sig, prevSig);
}
function fcSigExact(a, b){      // 同じ画の重複コマとみなせるほど署名が一致するか。静止に近い実コマ同士でも平均差0.1前後になるため、fcSameSig より厳しくする
  if (!a || !b || a.length !== b.length) return false;
  let sum = 0, mx = 0;
  for (let i = 0; i < a.length; i++) { const d = Math.abs(a[i] - b[i]); sum += d; if (d > mx) mx = d; }
  return sum / a.length < 0.05 && mx <= 2;
}
function sigFarMatchIdx(sig, idx, allowSelf){      // 画の署名が、目標コマから2コマ以上離れたキャッシュコマと完全一致するか。一致すれば、提示時刻は目標コマを報告していても画自体はその離れたコマのものである（画だけ何コマも飛ぶ／戻るのに数字は1だけ進む。2026-12-17 報告）。間のコマも同じ画なら重複コマ・静止場面の続きなので対象にしない。allowSelf は要素の画の確認用で、目標コマのキャッシュ自体と一致するなら正しい画として扱う（キャッシュエントリ自身の確認では使わない）
  if (!sig || idx == null) return null;
  const self = FC.map.get(idx);
  if (allowSelf && self && self.seq === videoSeq && fcSigExact(sig, self.sig)) return null;
  for (let d = -12; d <= 12; d++) {
    if (Math.abs(d) < 2) continue;
    const e = FC.map.get(idx + d);
    if (!e || e.seq !== videoSeq || !fcSigExact(sig, e.sig)) continue;
    let contiguous = true;
    for (let k = Math.sign(d); Math.abs(k) < Math.abs(d); k += Math.sign(d)) {
      const m = FC.map.get(idx + k);
      if (!m || m.seq !== videoSeq || !fcSameSig(sig, m.sig)) { contiguous = false; break; }      // 間のコマが完全一致でなくても「ほぼ同じ画」なら静止に近い場面の続きであり、別コマの画とは判定しない。完全一致だけを条件にすると、静止場面で署名がわずかに揺れるたびに正しい画まで別コマ扱いになり、取り直しも同じ理由で拒否されて画も数字も進まなくなる（2026-12-17 報告）
    }
    if (!contiguous) return idx + d;
  }
  return null;
}
function dupSkipIdx(fromIdx, dir, targetIdx){      // 目標コマが表示中の画の重複コマなら、画が変わる最初のコマを探す。録画でカメラの実コマより速いfpsで保存されると、提示時刻は進んでも画が同じコマが並び、コマ送りで数字だけ増えて画が変わらない（2026-12-17 報告）
  const entry = FC.map.get(targetIdx);
  if (!entry || !shownSig || !fcSigExact(entry.sig, shownSig)) return null;
  const prev = FC.map.get(fromIdx - dir);
  if (prev && fcSigExact(prev.sig, shownSig)) return null;      // 前のコマも同じ画なら静止場面の続きとみなし、飛ばさない（静止場面で何コマも移動しないため）
  for (let j = targetIdx + dir, g = 0; g < 8; j += dir, g++) {
    const e = FC.map.get(j);
    if (!e) return { seek:j };      // 先が未構築なら、そこへシークして画の変化を確認する
    if (e.sig && !fcSigExact(e.sig, shownSig)) return { idx:j };
  }
  return null;
}
/* ---- 黒コマ判定（再生・キャッシュ共通。考え方は書き出し側 js/08 と同じ） ---- */
let lastGoodMean = null;      // 直前に確認できた正常コマの平均輝度。動画が切り替わったら無効化する（前の動画の明るさで新しい動画の暗い場面を誤判定しない）
let blackGoodKey = '';      // 一時停止中に輝度確認済みのコマ（同じコマの線編集等での再描画で毎回測り直さない）
let blackRetryTimer = null, blackRetryN = 0, blackRetryKey = '';
let blackPlayStreak = 0;      // 再生中に黒コマ判定が連続した回数（本当に暗い場面で画を固めないための逃げ道）
function sigMean(sig){      // 画の署名（32×18の輝度）の平均。キャッシュ保存時・使用時の黒判定に使う
  if (!sig || !sig.length) return null;
  let s = 0;
  for (let i = 0; i < sig.length; i++) { s += sig[i]; if (s > 25 * sig.length) return 26; }      // 平均25超が確定したら打ち切る（判定に使うのは「10未満か」「25超か」だけ）
  return s / sig.length;
}
function isBlackFrameMean(mean){      // 平均がほぼ黒で、直前の正常コマは明るかった場合だけ取得失敗とみなす。平均2未満は取得失敗の黒（実測約0.5）とみなし、正常コマ未確認でも黒として扱う
  return mean != null && mean < 10 && (mean < 2 || (lastGoodMean != null && lastGoodMean > 25));
}
function entryIsBlack(entry){ return !!entry && entry.kind !== 'mjpeg' && isBlackFrameMean(sigMean(entry.sig)); }      // JPEGフレームそのものは取得失敗の黒ではない（暗い場面として扱う）      // 黒いまま保存されてしまったキャッシュコマか（署名が無いコマは判定できないので従来どおり使う）
let frameSampleCv = null, frameSampleCtx = null;
function frameMeanOf(el){      // 動画要素の現在の画の平均輝度（16×16へ縮小して測る。書き出し側と同じ方法）
  try {
    if (!frameSampleCv) { frameSampleCv = document.createElement('canvas'); frameSampleCv.width = 16; frameSampleCv.height = 16; frameSampleCtx = frameSampleCv.getContext('2d', { willReadFrequently:true }); }
    frameSampleCtx.setTransform(1, 0, 0, 1, 0, 0);
    frameSampleCtx.fillStyle = '#000'; frameSampleCtx.fillRect(0, 0, 16, 16);      // 先に黒で塗る。drawImage が何も描かない取得失敗でも、前の測定値が残らず黒として測れる
    frameSampleCtx.drawImage(el, 0, 0, 16, 16);
    const d = frameSampleCtx.getImageData(0, 0, 16, 16).data;
    let s = 0;
    for (let i = 0; i < d.length; i += 4) {
      s += (d[i] + d[i + 1] + d[i + 2]) / 3;
      if (s > 25 * 256) return 26;
    }
    return s / 256;
  } catch (e) { return null; }
}
function videoFrameMean(){      // プレビュー要素の現在の画の平均輝度。一時停止中に確認済みのコマは測り直さない（線のドラッグ等の再描画を重くしない）。再生中はコマが進むたびに測る（16×16なので再生の滑らかさへの影響は小さい）
  if (!video.videoWidth || video.readyState < 2) return 0;      // フレームが取得できない状態では描き直さず、直前の画を残す（書き出し側の readyState 判定と同じ）
  const pt = presentedOf(video);
  const key = videoSeq + '|' + (pt != null ? pt.toFixed(4) : fcIdxOf(video.currentTime));
  // 以前は確認済みコマ（blackGoodKey）の測定を省略していたが、同じ提示時刻でも
  // デコーダ競合で後から黒い画が返ることがあり、判定をすり抜けた。16×16の測定は
  // 軽いので毎回測る
  // ずらし量推定で同じコマを読み戻し済みなら、その平均輝度を使う（再生中の読み戻し統合）
  if (typeof shiftCache !== 'undefined' && shiftCache.mean != null && shiftCache.baseKey === videoSeq + ':' + Math.floor(video.currentTime * Math.max(1, S.fps || 30) + 1e-4)) {
    if (shiftCache.mean > 25) blackGoodKey = key;
    return shiftCache.mean;
  }
  const mean = frameMeanOf(video);
  if (mean != null && mean > 25) blackGoodKey = key;
  return mean;
}
function handleBlackPaint(fromCache, resched){      // 黒コマを描かずに直前の正常コマを残したときの後始末。resched は操作中のため先送りした再取得の再開
  if (srcIsMjpeg()) return;      // JPEG方式では原寸フレームを捨てず、動画要素の再取得もしない
  if (fromCache && paintSrc) { fcDeleteEntry(paintSrc.idx); paintSrc = null; }      // 黒いキャッシュコマは捨てる（次回はシークで取得し直す）
  if (playing) return;      // 再生中は次のコマの描画で自然に回復するのを待つ（直前コマが残るので黒画面にはならない）
  fcPauseForPlay();      // 再取得中はキャッシュ構築用デコーダとの競合を止める（構築中 fc=282/470 で黒いままだった実機報告）。構築再開は少し遅らせる
  fcResumeAt = Date.now() + 2000;
  const key = videoSeq + '|' + previewTarget.toFixed(3) + '|' + shownIdx;
  if (key !== blackRetryKey) { blackRetryKey = key; blackRetryN = 0; }
  if (blackRetryTimer || blackRetryN >= 6) return;
  if (!resched) blackRetryN++;
  const seq = videoSeq, tt = previewTarget, n = Math.max(1, blackRetryN);
  blackRetryTimer = setTimeout(async () => {
    blackRetryTimer = null;
    if (seq !== videoSeq || playing || S.busy || S.rtExport || (typeof intakeBusy !== 'undefined' && intakeBusy) || S.restoring) return;
    if (previewBusy || previewNext !== null || stepQueue.length) {
      // コマ操作中は競合させないが、再取得自体は捨てない。以前はここで打ち切っていたため、
      // 黒コマ回避で直前の画を残したままコマ番号だけ進み、操作を止めても画が追いつかず
      // 「途中から止まって進まない」ように見えた（2026-12-14 IMG_3852.MOV）。
      // 操作が終わるまで先送りし、終わったら現在コマを描き直す
      blackRetryTimer = setTimeout(() => { blackRetryTimer = null; if (seq === videoSeq && !playing) handleBlackPaint(false, true); }, 300);
      return;
    }
    if (n === 4) {      // 何度描き直しても黒い場合は、同じ位置へシークし直してデコーダに取得し直させる（書き出し側の再取得と同じ考え方）
      paintSrc = null;
      try { await seek(tt, video); } catch (e) {}
      await framePresentedInfo(video, tt, 300);
      if (seq !== videoSeq || playing || previewBusy || previewNext !== null || stepQueue.length) return;
    }
    // 最後まで黒い場合でも、平均2未満（取得失敗の黒）で直前の正常コマが明るかったら
    // 黒を描かない。直前の画かキャッシュの画を残し、次の操作で取得し直す
    // （以前は6回目で黒を描き、補助線だけの真っ黒な画面が残った。2026-12-14 IMG_3906.PNG）
    const m = videoFrameMean();
    try { paint(n >= 6 && (m == null || m >= 2 || lastGoodMean == null || lastGoodMean <= 25)); } catch (e) { console.error(e); }
  }, 180);
}
function fcIdxOf(t){ if (srcIsMjpeg()) return mjpegIdxAtTime(t); return Math.floor(t * Math.max(1, S.fps || 30) + 1e-6); }      // JPEG方式は時刻→実フレームの格子番号（pts基準。格子の空き・衝突で番号と画をずらさない）
function criticalRange(){      // ダウンスイング開始（トップ）からインパクトまでの区間（前後2コマの余裕付き）。この区間は1コマが重要で、再生でもコマ送りでも絶対にコマ落ちさせないため、キャッシュ構築の優先・提示待ちの延長・再生描画の軽量化に使う（2026-12-16 ユーザー要望）
  const fps = Math.max(1, S.fps || 30);
  if (!(S.tp > 0)) return null;
  const a = (S.ttop > 0 && S.ttop < S.tp) ? S.ttop : (S.t0 > 0 && S.t0 < S.tp ? S.t0 : S.tp - 0.5);
  return [Math.max(0, a - 2 / fps), S.tp + 2 / fps];
}
function inCritical(t){ const r = criticalRange(); return !!r && t >= r[0] && t <= r[1]; }
function fcVideoKey(){      // キャッシュがどの動画・どの格子のものかを表すキー。読み込み回数（videoSeq）を先頭に置くため、ファイル名・サイズ・URL文字列・寸法・fps がすべて同じでも、読み込み直せば必ず別のキーになる。ファイル名・サイズ・更新時刻も併記する（診断・切り分け用）
  const f = S.file;
  return videoSeq + '|' + (S.src && S.src.kind || 'mp4') + '|' + (f ? (f.name || '') + ':' + (f.size || 0) + ':' + (f.lastModified || 0) : '') + '|' + (srcIsMjpeg() ? (S.src.frames.length + ':' + (S.src.totalBytes || 0)) : S.url) + '|' + S.vw + 'x' + S.vh + '|' + Math.max(1, S.fps || 30);
}
function fcReleaseEl(){      // 構築用動画要素を手放す。古い要素を残すと、破棄済みURLでも読み込み済みの前の動画（カメラ録画等）を再生・取得し続けて新しいキャッシュへ混入させる経路になるため、動画・格子が変わるたびに必ず作り直す
  if (!FC.el) { FC.elSrc = null; return; }
  try { FC.el.pause(); FC.el.removeAttribute('src'); FC.el.load(); FC.el.remove(); } catch (e) {}
  FC.el = null; FC.elSrc = null;
}
function fcClear(){
  const keepPaint = (paintSrc && paintSrc.seq === videoSeq && paintSrc.idx === shownIdx) ? paintSrc : null;      // 初期表示・復元直後の確認済み静止画は、キャッシュ初期化で捨てない。捨てると要素の古い画を描画ガードで見送り、控えの画のままコマ番号・スライダーだけ進む経路になる
  FC.gen++; FC.map.clear(); FC.bytes = 0; FC.total = 0; FC.builtRange = ''; FC.note = '構築待ち';
  FC.building = false;      // 構築中の処理は世代違いで終わる。ここで下ろさないと、古い構築の finally が世代違いで building を下ろせず、新しい動画の構築が二度と始まらない（キャッシュが効かず、シーク描画で提示前の古いフレームを掴む経路が残る）
  fcReleaseEl();
  for (const img of FC.decoded.values()) { if (!keepPaint || keepPaint.img !== img) { try { if (img.close) img.close(); } catch (e) {} } }
  FC.decoded.clear(); FC.decoding.clear(); if (typeof fcDecodingInner !== 'undefined') fcDecodingInner.clear(); FC.decBytes = 0; paintSrc = keepPaint;      // 実復号Promiseも世代をまたいで残さない（同じコマ番号が恒久的に復号不能になるのを防ぐ）
}
function invalidatePreviewForNewVideo(){      // 動画が切り替わる時点で、前の動画の表示・キャッシュ・構築中処理・提示記録をまとめて無効化する。handleFile（js/09）と復元（js/11）が読み込み開始時に呼ぶ。解析が終わるまで fcEnsure は動かないため、無効化を fcEnsure のキー比較だけに任せると、解析中も前の動画の構築が進み続け、表示画像（paintSrc）や提示記録も残ってしまう（2026-12-14 カメラ録画の後にファイル動画を読み込むとカメラのコマが混入する報告）。戻り値は新しい動画の識別番号で、読み込み処理が途中で別の読み込みに取って代わられたかを確認するために使う
  videoSeq++;
  if (playing) stopPlay();
  FC.gen++; FC.key = null; FC.map.clear(); FC.bytes = 0; FC.total = 0; FC.builtRange = ''; FC.note = '構築待ち'; FC.priorityIdx = null;
  FC.building = false; FC.cw = 0; FC.ch = 0; FC.unsupported = false;      // JPEG化の1回失敗で恒久的に無効化しない（動画が変われば再試行する）。解析中はコマを保存させない（fcCapture は cw が 0 なら何もしない）。寸法は解析後の fcEnsure が新しい動画のものに設定する
  fcReleaseEl();
  for (const img of FC.decoded.values()) { try { if (img.close) img.close(); } catch (e) {} }
  FC.decoded.clear(); FC.decoding.clear(); if (typeof fcDecodingInner !== 'undefined') fcDecodingInner.clear(); FC.decBytes = 0; paintSrc = null;
  shownIdx = null; shownPt = null; shownSig = null; shownStale = false; stalePt = null; stalePtN = -1; initialAlignPending = false; fpsLearnCand = 0; fpsLearnN = 0;
  stepQueue.length = 0; stepTargetIdx = null; previewNext = null; previewStepDir = 0;
  playRecovered.clear(); playRecoverGen++; playRecovering = false; playGen++; playStarting = false; playing = false; playFromCache = false; syncPlayBtn(); playStats = { n:0, ms:0, max:0, skipped:0, recoveries:0, route:'', maxGap:0, waitMs:0, waits:0 };
  previewGen++; previewBusy = false; previewLoopPromise = null; previewT = 0; previewTarget = 0; playEnded = false;
  if (settleTimer) { clearTimeout(settleTimer); settleTimer = null; } settleToken++;
  lastGoodMean = null; blackGoodKey = ''; blackRetryKey = ''; blackRetryN = 0; blackPlayStreak = 0; lastGoodCanvasSeq = -1;      // 黒コマ判定も新しい動画のものとして数え直す（前の動画の明るさ・画面の控えで新しい動画を誤判定／混入させない）
  if (blackRetryTimer) { clearTimeout(blackRetryTimer); blackRetryTimer = null; }
  lastMediaTime = null; lastMediaSeq = -1;
  try { video._presentedT = undefined; video._presentedSrc = undefined; video._presentedSeq = -1; video._presentedN = 0; } catch (e) {}      // 前の動画の提示記録で「提示済み」と誤認して、提示前の古いフレーム（カメラのコマ等）を描かないようにする
  clearView();      // 前の動画のフレームを画面に残さない（読み込み中は黒／空の状態にする）
  return videoSeq;
}
function fcInvalidateKeepPaint(){ if (srcIsMjpeg()) { FC.key = fcVideoKey(); return; }      // JPEG方式は格子を作り直さず、登録済みフレームを捨てない
  // fps学習で格子が変わったとき：旧格子のコマ番号で保持したキャッシュは使えないので捨てるが、表示中の画（paintSrc）自体は正しいコマなので残す（捨てると再描画で動画要素の古い位置の画に戻ってしまう）。新しい格子での構築は fcEnsure が始める
  FC.gen++; FC.map.clear(); FC.bytes = 0; FC.builtRange = ''; FC.note = '構築待ち';
  FC.building = false; fcReleaseEl();      // 旧格子の構築は世代違いで終わる。構築用要素も作り直し、古い構築と新しい構築が同じ要素をシークし合わないようにする
  for (const [k, img] of FC.decoded) { if (!paintSrc || paintSrc.img !== img) { try { if (img.close) img.close(); } catch (e) {} } }
  FC.decoded.clear(); FC.decoding.clear(); FC.decBytes = 0;
  FC.key = fcVideoKey();      // fcEnsure に「格子は新しいもの」と伝え、paintSrc を消す作り直しをさせない（縮小率は旧格子のまま使う。コマ数が減る方向なので上限内に収まる）
  if (paintSrc) { paintSrc.idx = shownIdx; FC.decoded.set(shownIdx, paintSrc.img); FC.decBytes = FC.cw * FC.ch * 4; }
}
function fcEnsure(initOnly){      // JPEG方式では構築を起動せず、登録済みフレームの寸法・総数だけ合わせる
  if (srcIsMjpeg()) {
    if (!S.analyzed || !S.vw || !S.vh) return;
    if (FC.key !== fcVideoKey() || !FC.map.size) fcRegisterMjpeg();
    else {
      const i0 = Math.max(0, fcIdxOf(S.start)), i1 = Math.min(fcIdxOf(Math.max(0, S.dur - 0.001)), fcIdxOf(S.end));
      FC.total = Math.max(0, i1 - i0 + 1);
      FC.builtRange = fcIdxOf(S.start) + '-' + fcIdxOf(S.end);
      FC.building = false; FC.buildMode = ''; FC.note = '';
    }
    return;
  }
  // 動画・fpsが変わったら作り直し、未構築の範囲があれば背景構築を始める。initOnly のときは寸法・総数の初期化だけを行い、構築用デコーダは作らない（コマ操作・リサイズ直後の競合回避）。キーフレーム情報が無い動画（録画直後の断片化MP4等）でも構築する：シーク先の画は提示時刻で検証し、ずれたら実際の提示コマとして保存し、それでも合わない場合は再生しながら取得する（続報7。以前は構築自体を止めていたため、録画動画ではキャッシュが効かなかった）
  if (!S.analyzed || !S.url || !S.vw || !S.vh) return;
  if (!initOnly && Date.now() < fcResumeAt) {      // 構築の再開待ち：構築用要素を作ること自体がデコーダ競合になるため、要素作成も含めて一切始めない。読み込み直後は開始フレームの提示を優先する（2026-12-14 参考動画A-f.MOV「フィニッシュのフレームが最初に表示され、コマ送りするとすぐにセットアップから表示されます」）。再開時刻にタイマーで始め直す
    scheduleFcResume();
    return;
  }
  if (FC.unsupported) { FC.note = 'JPEG化不可'; return; }
  if (S.rtExport || S.busy) return;      // 書き出し中は構築を始めない（構築用要素のデコーダが書き出しと競合する。fcReleaseForExport 参照）
  const fps = Math.max(1, S.fps || 30);
  const key = fcVideoKey();      // 読み込み回数を含むため、動画が切り替われば寸法・fps・URL文字列が同じでも必ず作り直しになる
  if (FC.key !== key) {
    fcClear(); FC.key = key;
    // 区間のコマ数から縮小率を決める：上限64MBに収まる画素数まで落とし、長辺は最大1280
    const frames = Math.max(1, Math.round(Math.max(0.2, S.end - S.start) * fps));
    const maxPx = (FC.capBytes / frames) / 0.18;
    let sc = Math.min(1, Math.sqrt(maxPx / (S.vw * S.vh)), 1280 / Math.max(S.vw, S.vh));
    sc = Math.max(sc, Math.min(1, 320 / Math.max(S.vw, S.vh)));      // 小さくしすぎると線の確認に使えないため、長辺320は下限とする（上限を超えた分は古いコマから捨てる）
    FC.scale = sc; FC.cw = Math.max(2, Math.round(S.vw * sc)); FC.ch = Math.max(2, Math.round(S.vh * sc));
  }
  const range = fcIdxOf(S.start) + '-' + fcIdxOf(S.end);
  FC.total = Math.max(0, Math.min(fcIdxOf(S.dur - 0.001), fcIdxOf(S.end)) - Math.max(0, fcIdxOf(S.start)) + 1);      // 構築が始まる前から総数を出す（診断が fc=0/0 だと、構築が進んでいないのか総数が未定なのか切り分けられない。2026-12-16 実機スクショ fc=0/0(構築中)）
  if (initOnly) return;
  // コマ操作中でも構築は始める。高速復号構築はコマ操作で止めず（fcPauseForOperation）、
  // シーク構築は構築ループ側が操作中は待つため、始めること自体は競合にならない。
  // 以前は操作中の描画で開始を600ms遅らせていたため、コマ送りを続けると構築が
  // いつまでも始まらず、録画動画では毎回シーク提示待ちでカクカクした（2026-12-17 報告）
  if (!FC.building && Date.now() >= FC.retryAt) {
    // 「構築済み」の印だけでは判断しない。構築後に追い出し・黒コマ削除で重要区間が
    // 欠けたり、取得率が下がったりした場合に、不足分だけ補完構築する
    // （印が残ったままだと、その読み込みでは二度とキャッシュ再生に入れない）
    let need = FC.builtRange !== range;
    if (!need && FC.total > 0) {
      let present = 0; const i0 = Math.max(0, fcIdxOf(S.start)), i1 = Math.min(fcIdxOf(S.dur - 0.001), fcIdxOf(S.end));
      for (let i = i0; i <= i1; i++) if (cacheEntryUsable(i, fps)) present++;
      need = present < FC.total * 0.9;
      if (!need) { const cr = criticalRange(); if (cr) for (let i = Math.max(i0, fcIdxOf(cr[0])); i <= Math.min(i1, fcIdxOf(cr[1])); i++) if (!cacheEntryUsable(i, fps)) { need = true; break; } }
    }
    if (need) fcBuild(FC.gen, range);
  }
}

function fcRegisterMjpeg(){      // JPEG方式：原寸JPEG Blobをフレームキャッシュへ参照登録する（再圧縮しない。sig/shiftは復号時に遅延計算）
  if (!srcIsMjpeg() || !S.vw || !S.vh) return false;
  const fps = Math.max(1, S.fps || 30);
  const key = fcVideoKey();
  if (FC.key !== key) {
    fcClear(); FC.key = key;
    const frames = Math.max(1, Math.round(Math.max(0.2, S.end - S.start) * fps));
    const maxPx = (FC.capBytes / frames) / 0.18;
    let sc = Math.min(1, Math.sqrt(maxPx / (S.vw * S.vh)), 1280 / Math.max(S.vw, S.vh));
    sc = Math.max(sc, Math.min(1, 320 / Math.max(S.vw, S.vh)));
    FC.scale = sc; FC.cw = Math.max(2, Math.round(S.vw * sc)); FC.ch = Math.max(2, Math.round(S.vh * sc));
  }
  FC.map.clear(); FC.bytes = 0;
  const src = S.src;
  let prevIdx = -1, prevEntry = null;
  for (let i = 0; i < src.frames.length; i++) {
    const idx = mjpegIdxOfFrame(i);      // ptsの揺れで同じ格子に入るコマも次の空き格子へずらして全実コマを残す（mjpegFrameIdxList）
    const blob = src.frames[i];
    for (let g = prevIdx + 1; g < idx; g++) {
      // ptsの間隔が開いて格子が空く場所は直前の実コマの重複で埋める。空きのままにすると
      // 再生でその格子を飛ばし（コマが飛ぶ）、重要区間では復号待ち上限で再生が止まって
      // エラーになる（2026-12-24 実機報告）。重複格子は再生・コマ送りで実コマとして数えない
      FC.map.set(g, { blob: prevEntry ? prevEntry.blob : blob, bytes: 0, pt: prevEntry ? prevEntry.pt : src.ptsSec[i], shift: null, sig: null, kind: 'mjpeg', dup: true, seq: videoSeq, frameIndex: prevEntry ? prevEntry.frameIndex : i });
    }
    const entry = { blob, bytes: blob && blob.size || 0, pt: src.ptsSec[i], shift: null, sig: null, kind: 'mjpeg', dup: false, seq: videoSeq, frameIndex: i };
    FC.map.set(idx, entry);
    FC.bytes += blob && blob.size || 0;
    prevIdx = idx; prevEntry = entry;
  }
  const i0 = Math.max(0, fcIdxOf(S.start)), i1 = Math.min(fcIdxOf(Math.max(0, S.dur - 0.001)), fcIdxOf(S.end));
  FC.total = Math.max(0, i1 - i0 + 1);
  FC.builtRange = fcIdxOf(S.start) + '-' + fcIdxOf(S.end);
  FC.building = false; FC.buildMode = ''; FC.note = ''; FC.unsupported = false;
  const frameBytes = Math.max(1, FC.cw * FC.ch * 4);
  FC.decCapBytes = Math.max(FC.decCapBytes, frameBytes * 40);      // 初回再生の先読み分を追い出さない
  return true;
}
function fcAheadCount(){ return (S.fps || 30) > 60 ? 24 : 16; }      // 初回再生で止まらないための先読み実コマ数
async function fcDecodeMany(idxs){      // 同時復号を絞って先読みを完了させる（初期表示用）
  const list = [...new Set(idxs)].filter(i => FC.map.has(i));
  let pos = 0;
  const worker = async () => { while (pos < list.length) { const i = list[pos++]; const e = FC.map.get(i); if (e) e.decodeNgUntil = 0; try { await Promise.race([fcDecodeInner(i), new Promise(r => setTimeout(r, 2500))]); } catch (e) {} } };      // 実復号の完了を待つが、戻らない復号1件で初期表示全体を止めない（復号自体は裏で続き、再生側の待ちで吸収する）
  await Promise.all([worker(), worker(), worker(), worker()]);
  return list.filter(i => FC.decoded.has(i)).length;
}
function fcPredecodeAhead(idx){      // 開始位置から先読み分＋重要区間を復号済みにする（初回再生の止まり対策。待たない版）
  if (!FC.cw || idx == null) return Promise.resolve(0);
  const frameBytes = Math.max(1, FC.cw * FC.ch * 4);
  FC.decCapBytes = Math.max(FC.decCapBytes, frameBytes * 40);
  const idxs = [];
  for (let d = -3; d <= fcAheadCount(); d++) idxs.push(idx + d);
  const cr = criticalRange();
  if (cr) {
    const c0 = Math.max(0, fcIdxOf(cr[0])), c1 = fcIdxOf(cr[1]);
    FC.decCapBytes = Math.max(FC.decCapBytes, frameBytes * Math.min(96, Math.max(40, c1 - c0 + 1 + fcAheadCount())));
    for (let i = c0; i <= c1 && idxs.length < 160; i++) idxs.push(i);
  }
  return fcDecodeMany(idxs);
}
async function fcPredecodeInitial(idx){      // 初期表示時点で先読みを済ませてから再生可能にする（JPEG方式・構築完了時）
  return fcPredecodeAhead(idx);
}
function fcDeleteEntry(idx){      // キャッシュコマの削除は容量・復号済み画像も含めて一括で行う（残すと容量の二重計上や、再保存後に古い画を使う経路になる）
  const e = FC.map.get(idx);
  if (e) { FC.bytes -= e.bytes; FC.map.delete(idx); }
  const img = FC.decoded.get(idx);
  if (img && !(paintSrc && paintSrc.idx === idx && paintSrc.img === img)) { FC.decBytes -= FC.cw * FC.ch * 4; FC.decoded.delete(idx); try { if (img.close) img.close(); } catch (err) {} }
  else if (img) { FC.decoded.delete(idx); FC.decBytes -= FC.cw * FC.ch * 4; }      // 表示中の画自体は paintSrc が保持するので閉じない
}
function fcStore(idx, entry){
  entry.seq = videoSeq;      // どの動画のコマかを各コマにも付ける（描く直前に確認し、前の動画のコマを描かないための二重の守り）
  if (FC.map.has(idx)) fcDeleteEntry(idx);      // 差し替え時は旧コマの復号済み画像も捨てる（古い画が新しい番号の画として描かれるのを防ぐ）
  FC.map.set(idx, entry); FC.bytes += entry.bytes;
  if (srcIsMjpeg()) return;      // JPEG方式のBlobは S.src が保持する原本への参照で、追い出してもメモリは空かず区間内コマを失うだけなので消さない
  while (FC.bytes > FC.capBytes && FC.map.size > 1) {      // 上限を超えたら古いものから捨てる（表示中のコマと重要区間のコマは残す。重要区間は最初に構築するため、単純な古い順では真っ先に捨てられてしまう）
    let k = null; for (const kk of FC.map.keys()) { if (kk !== idx && !(paintSrc && paintSrc.idx === kk) && !inCritical(idxCenter(kk))) { k = kk; break; } }
    if (k == null) break;      // 捨てられるコマが無ければ上限超過を許容する（表示中コマだけが候補だと、回し続けても進まず無限ループになる）
    fcDeleteEntry(k);
  }
  // 現在位置の近くのコマが保存されたら、先に復号しておく。キー入力時に復号待ちになると、
  // 復号中に次の入力が来て途中コマの描画が破棄され「1回目は画が変わらず、2回目で2コマ先」
  // になるため（2026-12-13 続報8）
  if (Math.abs(idx - fcIdxOf(previewTarget)) <= 3) fcPredecode(fcIdxOf(previewTarget));
}
async function fcCapture(el, idx, canvas, gen0, pt0, kind){      // kind='fast' は高速復号（提示時刻が画自体に結び付く）、それ以外は要素経由（提示記録と画の対応は傍証）      // 要素に提示されているコマを縮小JPEGとして保存する。描画は同期で行い、圧縮は非同期に任せる。gen0 は構築処理が開始時の世代を渡すもの：動画が切り替わった後に古い構築から呼ばれても、前の動画の要素の画を新しいキャッシュへ保存しない。pt0 は呼び出し側が提示確認で受け取った mediaTime そのもの（受動記録の読み直しでは1コマ前の時刻になることがあるため、確認済みの値を渡す）
  const gen = gen0 != null ? gen0 : FC.gen, seq = videoSeq;
  if (gen !== FC.gen || !FC.cw || cacheEntryUsable(idx, Math.max(1, S.fps || 30))) return;      // 使えるコマが既にあれば保存し直さない。提示時刻がずれた・黒いまま保存されたコマは、作り直して差し替える（残すと開始位置付近がそろわず、開始待ちが上限まで長引く）
  if (el === FC.el && FC.elSrc !== S.url) return;      // 構築用要素が今の動画を開いていないなら保存しない
  if (el === video && S.url && video.currentSrc && video.currentSrc !== S.url) return;      // プレビュー要素が今の動画を開いていないなら保存しない
  canvas.width = FC.cw; canvas.height = FC.ch;
  const ctx = canvas.getContext('2d');
  try { ctx.drawImage(el, 0, 0, FC.cw, FC.ch); } catch (e) { return; }
  const pt = pt0 != null ? pt0 : presentedOf(el);
  if (pt == null) return;      // 提示時刻が確認できない画は、そのコマ番号の画として保存しない（番号と画の食い違いをキャッシュに固定しない。保存しなければそのコマはシーク表示に回る）
  // 提示時刻がこのコマ番号の開始時刻から0.9コマ分以上離れている画は保存しない。
  // 提示が遅れて1コマ前の画のまま保存されると、その番号のコマは表示されずに
  // 飛ばされる（コマ送り側は提示時刻が同じコマを「格子が細かい」とみなして
  // 次へ進むため）。保存しなければそのコマはシーク表示に回り、正しく表示される
  // （2026-12-16 参考動画K-f_1w.MP4。キーフレームが先頭の1つだけの動画では、
  // 離れた位置へのシーク提示が iPad で遅れ、読み込みごとに遅れ方が変わる）
  const ptOff = Math.abs(pt - idx / Math.max(1, S.fps || 30)) > 0.9 / Math.max(1, S.fps || 30);
  // 高速復号の画は、要求時刻を含む実コマそのものである。カメラの実コマ間隔
  // （画面収録 2026-12-17 10.16.10.mov では約37.6fps）より格子（59.94fps）が
  // 細かい録画では、実コマが無い格子スロットが約12/229コマ生じ、その画の
  // 提示時刻はスロット開始から0.9コマ分以上離れる。ここで捨てるとキャッシュが
  // 永遠にそろわず（fc=217/229のまま）、キャッシュ再生に入れないまま動画要素
  // 経路で重複スロットを「飛んだ重要コマ」と誤認して400msの復帰停止を繰り返す。
  // 高速復号由来は重複スロットとして印を付けて保存し、要素経由（提示遅れで
  // 前の画が入る）だけ従来どおり捨てる
  if (ptOff && kind !== 'fast') return;
  const dup = ptOff && kind === 'fast';
  if (dup) S.dupSuspected = true;      // 重複スロットが実在した動画。コマ送りの重複飛ばしを有効にし、診断にも「重複」と出す（下の共有経路でも立てるため、保存方法によらずここで立てる）
  // 直前スロットと同じ提示時刻なら同じ実コマの繰り返しであり、画・署名・ずらし量は
  // 直前の保存をそのまま共有できる。JPEG化し直すと、キャッシュ再生中の構築が
  // 実コマ数より約1.6倍の圧縮を行って描画・JPEG復号と競合し、復号待ちと表示間隔の
  // 揺れを招く（画面収録 2026-12-17 10.37.52.mov）。容量は共有分を二重に数えない
  const prevEntry = FC.map.get(idx - 1);
  if (prevEntry && prevEntry.seq === seq && prevEntry.pt != null && Math.abs(prevEntry.pt - pt) <= 1e-4 && prevEntry.blob) {
    fcStore(idx, { blob: prevEntry.blob, bytes: 0, pt, shift: prevEntry.shift, sig: prevEntry.sig, kind: kind || 'seek', dup });
    return;
  }
  const sig = fcSigOf(canvas);      // 縮小済みキャンバスから署名を作る（同じ画の判定用）
  if (kind !== 'fast' && sigFarMatchIdx(sig, idx, true) != null) return;      // 提示時刻はこのコマでも画が何コマも先／後なら保存しない（番号と画の不一致をキャッシュに固定しない）。高速復号由来は提示時刻が画自体に結び付くため対象にしない（重複スロットの画は隣のコマと完全一致する）
  const mean = sigMean(sig);
  if (isBlackFrameMean(mean)) return;      // 黒コマはキャッシュに入れない。構築用要素のデコーダ競合等で取得に失敗した黒い画を保存すると、後でそのコマへ来たときに補助線だけの真っ黒な画面になる（2026-12-14 IMG_3852.MOV 報告）。保存しなければそのコマはシーク表示に回り、正しい画が表示される
  if (mean != null && mean > 25) lastGoodMean = mean;
  let shift = [0, 0];
  if (S.stab && S.stab.enabled && S.stab.ref && S.stab.ok) {      // スタビライズ有効時にキャッシュ描画でも同じずらし量を使えるよう、保存時に測っておく（無効時は推定自体を行わず構築を速くする）
    try { const v = estShift(grabSmall(el).g); shift = clampShift(v, S.stab.mxAll || 0, S.stab.myAll || 0); } catch (e) {}
  }
  // JPEG化に上限を付ける。メモリ圧迫時に toBlob のコールバックが戻らないと、
  // 構築処理全体がそのコマで止まり、診断が「構築中」のまま進まなくなる
  // （2026-12-16「キャッシュ構築中で止まるみたいです」）。時間切れの場合は
  // そのコマだけ保存せず構築を続ける（不足分は完全性確認で補完構築される）。
  // JPEG化自体が使えない場合（即座に null が返る）だけキャッシュを無効化する
  let blobTimedOut = false;
  const blob = await Promise.race([
    new Promise(res => { try { canvas.toBlob(res, 'image/jpeg', 0.82); } catch (e) { res(null); } }),
    sleep(1500).then(() => { blobTimedOut = true; return null; })
  ]);
  if (gen !== FC.gen || seq !== videoSeq) return;      // 圧縮を待っている間に動画・格子が替わったら捨てる（JPEG化不可の判定より先に確認する。切り替え直後の失敗でキャッシュ自体を無効化しないため）
  if (!blob) { FC.jpegNg = (FC.jpegNg || 0) + 1; if (!blobTimedOut && FC.jpegNg >= 3) { FC.unsupported = true; FC.note = 'JPEG化不可'; } return; }      // 1回のJPEG化失敗（メモリ圧迫等）でその動画のキャッシュを恒久無効化しない。連続3回失敗したときだけ従来のシーク表示に戻る
  FC.jpegNg = 0;
  fcStore(idx, { blob, bytes: blob.size, pt, shift, sig, kind:kind || 'seek', dup });
}
function fcDecodedSync(idx){      // 復号済みなら同期的に返す（キー入力時に待ちなしで描画するため）
  const hit = FC.decoded.get(idx);
  if (hit) { FC.decoded.delete(idx); FC.decoded.set(idx, hit); }
  return hit || null;
}
function fcPredecode(idx){      // 現在コマの手前と、開始位置から先読み分（16〜24コマ）を先に復号しておく（初回再生で止まらないため。キー入力時は同期描画になる）
  const seenPt = new Set();      // 同じ提示時刻の繰り返しスロットは同じ画なので復号しない（再生中の構築から呼ばれると実コマの復号と競合するため）
  let started = 0;
  for (let d = -3; d <= fcAheadCount(); d++) {
    const i = idx + d, e = FC.map.get(i);
    if (!e || e.dup) continue;
    if (e.pt != null && seenPt.has(e.pt)) continue;
    if (e.pt != null) seenPt.add(e.pt);
    if (!FC.decoded.has(i) && !FC.decoding.has(i) && !(e.decodeNgUntil > Date.now())) { if (++started > 6) { const ii = i; setTimeout(() => { if (FC.map.has(ii) && !FC.decoded.has(ii)) fcDecode(ii); }, started * 8); } else fcDecode(i); }      // 復号が時間切れになったコマを繰り返し復号し直して、メモリ・デコーダを圧迫しない。一度に大量の復号を始めず少しずらす
  }
}
function fcDecode(idx){      // キャッシュのJPEGを描画できる画像へ復号する（復号済みはLRUで保持）
  const hit = fcDecodedSync(idx);
  if (hit) return Promise.resolve(hit);
  const entry = FC.map.get(idx);
  if (entry && entry.decodeNgUntil > Date.now()) return Promise.resolve(null);      // 直前に復号が時間切れになったコマは、しばらくシーク表示に回す（毎回待ち続けてコマ送りが止まらないようにする）
  const flying = FC.decoding.get(idx);
  if (flying) return flying;      // 同じコマの復号が進行中ならそれを待つ（二重復号で遅らせない）
  // 復号待ちに上限を付ける。iPad ではメモリ圧迫時に createImageBitmap や画像読み込みが
  // 戻ってこないことがあり、上限が無いとコマ操作のループがこの復号を待ち続けて占有され、
  // キーを押しても途中から進まなくなる（2026-12-14 IMG_3852.MOV コマ=351 fc=65/470
  // 構築待機中）。時間切れならそのコマはシーク表示に回す。実処理そのものは
  // fcDecodeInner 側で単一化し、時間切れ後も同じ復号を共有する
  const inner = fcDecodeInner(idx);
  const p = Promise.race([
    inner,
    sleep(800).then(() => { const e2 = FC.map.get(idx); if (e2 && !FC.decoded.has(idx)) e2.decodeNgUntil = Date.now() + 15000; return null; })
  ]);
  FC.decoding.set(idx, p);
  inner.then(() => { if (FC.decoding.get(idx) === p) FC.decoding.delete(idx); }, () => { if (FC.decoding.get(idx) === p) FC.decoding.delete(idx); });      // 時間切れで待ちを終えても、実処理が終わるまでは進行中として残し、同じコマの復号を量産しない
  return p;
}
const fcDecodingInner = new Map();      // コマ番号 -> 実復号のPromise（時間切れ後も共有し、同じJPEGを毎フレーム復号し直さない）
function fcDecodeInner(idx){
  const key = videoSeq + '|' + idx;      // 動画世代をキーに含める（前動画の未完了復号を新動画の同じコマ番号で待ち続けない）
  const flying = fcDecodingInner.get(key);
  if (flying) return flying;
  const p = fcDecodeInnerOnce(idx);
  fcDecodingInner.set(key, p);
  p.then(() => { if (fcDecodingInner.get(key) === p) fcDecodingInner.delete(key); }, () => { if (fcDecodingInner.get(key) === p) fcDecodingInner.delete(key); });
  return p;
}
async function fcDecodeInnerOnce(idx){
  const seq = videoSeq;
  const entry = FC.map.get(idx); if (!entry) return null;
  if (entry.seq !== seq) { fcDeleteEntry(idx); return null; }      // 前の動画のコマは復号も描画もしない
  let img = null;
  try {
    if (typeof createImageBitmap === 'function') {
      if (entry.kind === 'mjpeg' && FC.cw && FC.ch && ((S.src && S.src.rotation) || FC.cw < S.vw || FC.ch < S.vh)) {
        // 原寸Blobは保持したまま、表示用復号だけキャッシュ寸法へ縮小する（復号済みメモリと復号時間を抑える）。
        // 回転が必要な場合も、回転前の寸法（横向きなら縦横入れ替え）へ縮小してから下で回転する。
        // 以前は回転時に原寸（最大2K級）を毎コマ復号していたため、2台同時使用等で復号が
        // 再生に追いつかずコマが飛び、待ち上限でエラーになった（2026-12-24 実機報告）
        const rot0 = ((S.src && S.src.rotation || 0) % 360 + 360) % 360, side0 = rot0 % 180 !== 0;
        try { img = await createImageBitmap(entry.blob, { resizeWidth: side0 ? FC.ch : FC.cw, resizeHeight: side0 ? FC.cw : FC.ch, resizeQuality: 'medium' }); }
        catch (e) { img = null; }
      }
      if (!img) img = await createImageBitmap(entry.blob);
    } else throw new Error('no createImageBitmap');
  } catch (e) {
    img = await new Promise(res => {
      const url = URL.createObjectURL(entry.blob), im = new Image();
      im.onload = () => { URL.revokeObjectURL(url); res(im); };
      im.onerror = () => { URL.revokeObjectURL(url); res(null); };
      im.src = url;
    });
  }
  if (img && entry.kind === 'mjpeg' && ((S.src && S.src.rotation) || img.width !== FC.cw || img.height !== FC.ch)) {
    // 回転適用と表示寸法への縮小をここで行い、以後の描画は通常キャッシュと同じ扱いにする
    try {
      const cv = document.createElement('canvas'); cv.width = FC.cw; cv.height = FC.ch;
      const cx = cv.getContext('2d'), rot = ((S.src && S.src.rotation || 0) % 360 + 360) % 360, side = rot % 180 !== 0;
      const dw = side ? FC.ch : FC.cw, dh = side ? FC.cw : FC.ch;
      cx.fillStyle = '#000'; cx.fillRect(0, 0, FC.cw, FC.ch);
      cx.translate(FC.cw / 2, FC.ch / 2); cx.rotate(rot * Math.PI / 180);
      cx.drawImage(img, -dw / 2, -dh / 2, dw, dh);
      if (img.close) { try { img.close(); } catch (e) {} }
      img = cv;
    } catch (e) {}
  }
  if (img && entry.kind === 'mjpeg') {      // sig/shiftは遅延計算（登録時に全フレームを測らない）
    if (!entry.sig) { try { entry.sig = fcSigOf(img); } catch (e) {} }
    if (entry.shift == null) {
      entry.shift = [0, 0];
      if (S.stab && S.stab.enabled && S.stab.ref && S.stab.ok) {
        try { const v = estShift(grabSmall(img).g); entry.shift = clampShift(v, S.stab.mxAll || 0, S.stab.myAll || 0); } catch (e) {}
      }
    }
  }
  if (!img) { entry.decodeFailed = true; return null; }      // 復号できないコマの印（再生ではそのコマだけ飛ばして続け、再生全体を止めない）
  entry.decodeFailed = false;
  if (seq !== videoSeq || FC.map.get(idx) !== entry) { try { if (img.close) img.close(); } catch (e) {} return null; }      // 復号中に動画が替わった／コマが差し替わったら捨てる（古い画を新しいコマ番号の画として保持しない）
  const oldImg = FC.decoded.get(idx);
  if (oldImg && oldImg !== img) { FC.decBytes -= FC.cw * FC.ch * 4; try { if (oldImg.close) oldImg.close(); } catch (e) {} }      // 置換時は旧画像を閉じて容量も差し引く（二重計上で先読み済みコマを追い出さない）
  FC.decoded.set(idx, img); if (oldImg !== img) FC.decBytes += FC.cw * FC.ch * 4;
  while (FC.decBytes > FC.decCapBytes && FC.decoded.size > 1) {      // 復号済みは上限を超えたら古いものから手放す（表示中のコマは残す）
    // 次に表示するコマは追い出さない。先読み復号したコマは表示されるまで触られないため、
    // 単純な古い順では「次に表示するコマ」が真っ先に追い出され、表示直前に復号し直しに
    // なって再生が途中で止まる（キャッシュ完成後の再生でも起きる。2026-12-16
    // 「１回再生後でも途中で止まることがあります」）。表示位置の前後（コマ戻し用に
    // 手前3スロット、先読み実コマ16〜24コマ分に相当する40スロット）は守り、それ以外
    // （過ぎたコマ）から手放す。守る範囲しか無い場合は上限超過を許容する
    // （先読み範囲自体が上限内に収まる）
    let k = null; for (const kk of FC.decoded.keys()) { if (!(paintSrc && paintSrc.idx === kk) && (shownIdx == null || kk < shownIdx - 3 || kk > shownIdx + 40)) { k = kk; break; } }
    if (k == null) break;
    const v = FC.decoded.get(k); FC.decoded.delete(k); FC.decBytes -= FC.cw * FC.ch * 4;
    try { if (v.close) v.close(); } catch (e) {}
  }
  return img;
}
async function fcBuildPlay(gen, i0, i1, fps, el, seq){      // シーク先の画が当てにならない動画用：区間を再生しながら、提示されたコマをその場で保存する。表示リフレッシュより速いfpsでは一部コマが間引かれるが、保存できた範囲ではキャッシュ表示と重複飛ばしが効く。要素と動画の識別番号は構築開始時のものを受け取り、動画が切り替わったら保存も再生も止める。区間の最後まで取得できたら真、再生・書き出し等の開始で中断したら偽を返す（呼び出し側は構築済みにせず、止まった後に再開させる）
  if (!el || gen !== FC.gen || seq !== videoSeq) return false;
  FC.note = '再生取得中';
  try { await seek(Math.max(0, i0 / fps), el); } catch (e) {}
  if (gen !== FC.gen || seq !== videoSeq || (playing && !playFromCache)) return false;      // 動画要素の再生が始まっていたら再生取得を始めない（キャッシュ再生中はプレビュー要素が止まっているため、再生しながら先のコマをそろえてよい）（構築用要素と同時に再生するとデコーダが競合し、再生中の画が真っ黒になることがある。2026-12-14 IMG_3852.MOV 報告）
  await framePresentedInfo(el, i0 / fps, 500);
  if (gen !== FC.gen || seq !== videoSeq || (playing && !playFromCache)) return false;
  const pending = [];
  let lastPt = null, completed = false;
  await new Promise(res => {
    let done = false;
    const fin = ok => { if (!done) { done = true; completed = !!ok; try { el.pause(); } catch (e) {} res(); } };
    const cb = (now, meta) => {
      if (done) return;
      if (gen !== FC.gen || seq !== videoSeq || FC.unsupported || S.busy || S.rtExport || (playing && !playFromCache)) return fin(false);      // 書き出し・プレビュー再生が始まったら再生取得も止める（構築用要素が再生し続けると、相手側のデコードと競合してシークが極端に遅くなったり、再生中の画が真っ黒になったりする。2026-12-14 書き出し停止・IMG_3852.MOV 黒コマ報告）。動画が切り替わった場合も同様で、前の動画を再生し続けてコマを混入させない
      const pt = meta && meta.mediaTime;
      if (pt != null && pt !== lastPt) {
        lastPt = pt;
        const idx = Math.floor(pt * fps + 1e-4);
        if (idx >= i0 && idx <= i1 && !cacheEntryUsable(idx, fps)) pending.push(fcCapture(el, idx, document.createElement('canvas'), gen, pt));
        if (pt > i1 / fps) return fin(true);
      }
      try { el.requestVideoFrameCallback(cb); } catch (e) { fin(false); }
    };
    if (!('requestVideoFrameCallback' in el)) return fin(false);
    try { el.requestVideoFrameCallback(cb); } catch (e) { return fin(false); }
    el.playbackRate = 1;
    el.play().catch(() => fin(false));
    setTimeout(() => { FC.retryAt = Date.now() + 10000; fin(false); }, (i1 - i0) / fps * 1000 + 8000);      // 区間長＋余裕で見切る（固まらせない）。見切った場合は構築済みにせず、間隔を置いて不足分を補完する
  });
  await Promise.all(pending);
  return completed;
}
async function ensureFcEl(url){      // キャッシュ構築用動画要素を用意する（高速復号の向き確認とシーク構築で共用。プレビュー要素は動かさない）
  if (FC.el && FC.elSrc === url) return FC.el;
  fcReleaseEl();      // 前の動画の要素は使い回さない（URL文字列が同じでも、要素の中身は前の動画のままのことがある）
  const el = document.createElement('video');
  el.muted = true; el.playsInline = true; el.preload = 'auto'; el.src = url;
  // 画面に置いていない・極小の要素では提示確認（rVFC）が発火しない環境があるため、
  // プレビュー要素と同じ160×90で画面に置く（2pxでは毎コマ提示待ちが上限までかかり、
  // 構築が進まないまま「構築中」で止まって見える。2026-12-16 報告）
  el.style.cssText = 'position:fixed;left:0;top:0;width:160px;height:90px;opacity:0.01;pointer-events:none;z-index:-1';
  document.body.appendChild(el);
  FC.el = el; FC.elSrc = url;
  const loaded = await new Promise(res => { el.onloadeddata = () => res(true); el.onerror = () => res(false); setTimeout(() => res(el.readyState >= 2), 10000); });
  if (!loaded) { if (FC.el === el) fcReleaseEl(); return null; }      // 開けなかった要素を保持し続けると構築が二度と始まらないため、破棄して次回作り直す
  return el;
}
async function fcBuild(gen, range){      // ワンスイング区間を背景で構築する。まず高速復号（連続復号）で一気にそろえ、使えない・欠けた分だけ従来のシーク構築で補う
  const seq = videoSeq, url = S.url;
  FC.building = true; FC.buildMode = ''; FC.note = '構築中';
  try {
    const fps0 = Math.max(1, S.fps || 30);
    const i00 = Math.max(0, fcIdxOf(S.start)), i10 = Math.min(fcIdxOf(S.dur - 0.001), fcIdxOf(S.end));
    FC.total = Math.max(0, i10 - i00 + 1);
    /* 高速復号でキャッシュを構築する（2026-12-16 再生カクカク再調査）。
       従来のシーク構築は1コマずつシーク＋提示確認のため、258コマの区間でも
       そろうまで長くかかり、読み込み直後に再生するとキャッシュ再生に入れず
       動画要素経路で提示コマが飛び、コマ落ち復帰の停止を繰り返してカクカクした
       （実機診断: fc=0/0(構築中) 描画1/5ms 飛6 復6 経路動画 間隔最大67ms。
       スライダー表示（キャッシュの画）は滑らかで、iPadでは正常だった）。
       解析・書き出し・計測は既に高速復号へ移っていたが、キャッシュ構築だけが
       シーク方式のまま残っていた。向き確認済みのファイルだけ使う（確認が済んで
       いないと、向き確認のためにプレビュー要素をシークして表示位置を動かすため）。
       実際に復号したコマの提示時刻をそのまま保存するので、番号と画の対応と
       重複コマ判定はシーク構築と同じになる */
    const missing = [];
    for (let i = i00; i <= i10; i++) if (!cacheEntryUsable(i, fps0)) missing.push(i);      // 保存されていても使えないコマ（提示時刻ずれ・黒コマ）は不足分として作り直す
    // 向き確認が済んでいないファイルでも高速復号構築を使う。確認は構築用要素と
    // 比べて行い、プレビュー表示位置は動かさない。以前は確認済みの場合だけ
    // 高速復号を使っていたため、提示確認が取れず未確認のままの動画
    // （参考動画A-f.MOV）では1コマずつのシーク構築になり、
    // 構築が再生速度に追いつかずカクカクし、診断も「構築中」のままだった
    if (missing.length && frameFastAvailable()) {
      FC.buildMode = 'fast'; FC.note = '構築中(高速)';
      const verifyEl = (typeof decodeVerifiedForFile === 'function' && decodeVerifiedForFile()) ? null : await ensureFcEl(url);
      if (gen !== FC.gen || seq !== videoSeq) return;
      let abortedFast = false;
      const pendingFast = [];
      const trackFast = pr => { pendingFast.push(pr); pr.then(() => { const k = pendingFast.indexOf(pr); if (k >= 0) pendingFast.splice(k, 1); }, () => {}); };
      const decodeList = async list => {
        if (!list.length || abortedFast) return;
        await decodeAt(list.map(i => idxCenter(i)), async (src, k, ptActual) => {
          if (gen !== FC.gen || seq !== videoSeq) return;
          const idx = list[k];
          // キャッシュ再生中は、再生位置より先へ離れすぎない範囲で構築する。
          // 先のコマまで一気に構築すると、iPadでは復号・JPEG化が再生の描画・
          // JPEG復号と競合し、途中で一瞬止まって見える。再生位置の約1秒先まで
          // そろっていれば再生は止まらないため、それ以上先は再生が進んでから作る
          // （2026-12-16「iPadで再生中に途中で一瞬止まります」）
          while (playFromCache && playing && gen === FC.gen && seq === videoSeq &&
                 idx > (shownIdx == null ? i00 : shownIdx) + Math.max(24, Math.round(fps0))) await sleep(40);
          if (gen !== FC.gen || seq !== videoSeq) return;
          if (ptActual != null) trackFast(fcCapture(src, idx, document.createElement('canvas'), gen, ptActual, 'fast'));      // 実際に復号したコマの提示時刻が無い画は、目標時刻を捏造して保存しない      // 描画は同期で行われ、JPEG化だけ非同期に任せる
          // キャッシュ再生中は構築のJPEG化を1件ずつに絞る。再生と同速度でJPEG化が並行すると、描画・JPEG復号と競合して表示間隔が揺れる（書き出しは再生と同時に行わないため滑らか）
          if (pendingFast.length >= (playFromCache ? 1 : ((playing || previewBusy || stepQueue.length) ? 2 : 12))) await Promise.race(pendingFast);      // JPEG化が滞留しすぎないよう、一定数たまったら1件終わるまで待つ。キャッシュ再生中は描画・復号と競合させないよう滞留を少なくする
        }, () => {
          const stop = gen !== FC.gen || seq !== videoSeq || S.busy || S.rtExport || document.hidden;      // コマ送り・シークでは高速復号構築を止めない。止めると、録画動画（断片化MP4・キーフレーム間隔が長い）ではキャッシュがいつまでもそろわず、毎回シーク提示待ちになってカクカクし、提示遅れでコマが戻って見える（2026-12-17 報告）。JPEG化の滞留は上で絞る      // 高速復号構築は動画要素再生中も続ける（再生開始を構築待ちで止めず、そろったらキャッシュ再生へ切り替えるため。シーク構築は従来どおり再生中は止まる）      // キャッシュ再生中・再生開始待ちのための構築は止めない（再生しながら先のコマをそろえる。止めると開始待ちが上限まで長引く／再生途中でキャッシュが尽きる）
          if (stop) abortedFast = true;
          return stop;      // 操作・再生・書き出しを優先する。保存済みのコマは残り、次回の構築は欠けた分だけ続ける
        }, { outW: FC.cw, outH: FC.ch, verifyEl });      // 復号画はキャッシュ寸法へ直接描く（二重の大きな描画を避けて構築を速くする）
      };
      // 構築は区間の先頭から再生順にそろえる。先頭付近がそろえば全区間の完成を
      // 待たずにキャッシュ再生を始められ、再生しながら先のコマを構築できる
      // （2026-12-16「読み込み直後にBを押してもすぐに再生せず、しばらく放置して
      // おくと再生が始まります」）。以前は重要区間を先に構築していたが、その間の
      // コマが未構築のまま残り、再生位置がそこへ来たときに構築待ちで一瞬止まった
      // （同日「iPadで再生中に途中で一瞬止まります」）。再生順なら、重要区間も
      // 再生位置が到達する前にそろう。
      // ただし再生開始待ちの間は、開始位置から先を先にそろえる。途中（ダウンスイング等）
      // から再生を始めたときに区間先頭から順に構築していると、構築が開始位置へ
      // 届くまで開始待ちの画が凍る（同日スクリーンショット IMG_3930.PNG:
      // 診断「キャッシュ構築中 fc=216/386」、スライダーは区間の約65%で一時停止表示）。
      // 開始位置より手前の不足分は、キャッシュ再生中は作らず（復号・JPEG化で
      // 再生と競合させない）、止まった後の描画で不足分として補完構築する
      const pri = FC.priorityIdx;
      const first = pri == null ? missing : missing.filter(i => i >= pri);
      const rest = pri == null ? [] : missing.filter(i => i < pri);
      await decodeList(first);
      const restDeferred = rest.length > 0 && playFromCache && playing;
      if (rest.length && !restDeferred) await decodeList(rest);
      await Promise.all(pendingFast);
      if (gen !== FC.gen || seq !== videoSeq) return;
      if (FC.unsupported) { FC.note = 'JPEG化不可'; return; }
      if (restDeferred && !abortedFast) { FC.note = '構築待機中'; return; }      // 手前の不足分は構築済みにせず、止まった後の補完構築に回す（シーク構築へ落として再生と競合させない）
      const cr0 = criticalRange();
      let present = 0; for (let i = i00; i <= i10; i++) if (cacheEntryUsable(i, fps0)) present++;
      let criticalOk = true;
      if (cr0) for (let i = Math.max(i00, fcIdxOf(cr0[0])); i <= Math.min(i10, fcIdxOf(cr0[1])); i++) if (!cacheEntryUsable(i, fps0)) { criticalOk = false; break; }
      if (present >= FC.total * 0.9 && criticalOk) {
        FC.builtRange = range;
        FC.note = present >= FC.total ? '' : '一部のみ取得';
        fcPredecodeAhead(fcIdxOf(previewTarget));      // 構築完了時点で開始位置から先読み分＋重要区間を復号済みにし、初回再生で止まらないようにする
        if (!playing && !playStarting && !previewBusy && previewNext === null && !stepQueue.length) { try { paint(); } catch (e) {} }      // コマ操作中は背景再描画しない（要素の古い画で表示が戻らないように。診断は次の描画で更新される）      // 構築完了を診断表示へ反映する
        return;
      }
      if (abortedFast) { FC.note = '構築待機中'; return; }      // 操作で中断した場合はシーク構築も始めず、止まった後の描画で再開させる
      // 高速復号でそろわなかった分（黒コマ・形式都合等）だけ、下のシーク構築で補う
    }
    FC.buildMode = 'seek'; FC.note = '構築中(シーク)';
    await ensureFcEl(url);
    if (gen !== FC.gen || seq !== videoSeq || url !== S.url) return;      // 待っている間に動画が切り替わったら、古い要素・古い区間で構築を続けない
    const el = FC.el;
    if (!el || el.videoWidth !== S.vw || el.videoHeight !== S.vh) { if (gen === FC.gen) FC.note = '構築用動画を開けない'; return; }
    const fps = Math.max(1, S.fps || 30);
    const i0 = Math.max(0, fcIdxOf(S.start)), i1 = Math.min(fcIdxOf(S.dur - 0.001), fcIdxOf(S.end));
    FC.total = Math.max(0, i1 - i0 + 1);
    const order = [];
    // 高速復号構築と同じく、区間の先頭から再生順にそろえる。重要区間だけ先に
    // 構築すると、その手前のコマが未構築のまま残り、再生位置がそこへ来たときに
    // 構築待ちで一瞬止まる（2026-12-16「iPadで再生中に途中で一瞬止まります」）。
    // 保存できなかったコマは、構築後の完全性確認で不足分として補完構築される。
    // 再生開始待ちの間だけ、開始位置から先を先にそろえる（高速復号構築と同じ理由）
    const pri = FC.priorityIdx;
    if (pri != null && pri > i0) { for (let i = Math.max(i0, pri); i <= i1; i++) order.push(i); for (let i = i0; i < Math.min(pri, i1 + 1); i++) order.push(i); }
    else for (let i = i0; i <= i1; i++) order.push(i);
    const canvas = document.createElement('canvas');
    const pendingCap = [], pendingIdx = new Set(); const trackCap = (pr, idx) => { pendingCap.push(pr); pr.then(() => { const k = pendingCap.indexOf(pr); if (k >= 0) pendingCap.splice(k, 1); if (idx != null && !cacheEntryUsable(idx, fps)) pendingIdx.delete(idx); }, () => { if (idx != null) pendingIdx.delete(idx); }); };      // 保存できなかったコマは再試行できるよう印を外す（重要区間の優先再取得を効かせる）      // JPEG化の完了を待たずに次のコマのシークへ進む（構築を速くし、再生開始までにキャッシュがそろうようにする）
    let tried = 0, mismatched = 0, aborted = false;
    for (let oi = 0; oi < order.length; oi++) {
      const idx = order[oi];
      if (gen !== FC.gen || seq !== videoSeq || FC.unsupported) return;
      if (cacheEntryUsable(idx, fps) || pendingIdx.has(idx)) continue;
      if (pri != null && idx < pri && playFromCache && playing) { aborted = true; break; }      // 開始位置より手前の不足分はキャッシュ再生中に作らない（復号・JPEG化で再生と競合させない）。構築済みにせず、止まった後の補完構築に回す
      while ((playing && !playFromCache) || (playStarting && !fcBuildForPlay && !playFromCache) || previewBusy || previewNext !== null || stepQueue.length || S.busy || S.rtExport || document.hidden ||
             (playFromCache && playing && idx > (shownIdx == null ? i0 : shownIdx) + Math.max(24, Math.round(fps)))) {      // 操作・動画要素再生・書き出しを優先し、その間は構築を止める（キャッシュ再生中と再生開始待ちのための構築は止めない）。キャッシュ再生中は再生位置の約1秒先までだけ構築し、復号・JPEG化で再生と競合して一瞬止まるのを防ぐ
        if (gen === FC.gen) FC.note = '構築待機中';
        await sleep(playFromCache && playing ? 40 : 200);
        if (gen !== FC.gen || seq !== videoSeq) return;
      }
      if (gen === FC.gen) FC.note = '構築中';
      const tt = Math.min(S.dur - 0.001, (idx + 0.5) / fps);
      try { await seek(tt, el); } catch (e) { continue; }
      let info = await framePresentedInfo(el, tt, 300, true);
      // 提示が目的コマより手前で遅れている場合は、もう少し待つ。キーフレームが
      // 先頭の1つだけの動画（参考動画K-f_1w.MP4）では、離れた位置へのシークは
      // 先頭から復号し直すため iPad で提示が300msを超えることがあり、そのまま
      // 見切ると1コマ前の画がこの番号で保存されて、そのコマが飛ばされる。
      // 読み込みごとに遅れ方が変わるため「読み込み直すと大丈夫」にもなる
      if (!info.ok && (info.pt == null || info.pt < tt)) info = await framePresentedInfo(el, tt, 900, true);
      if (gen !== FC.gen || seq !== videoSeq) return;
      if ((playing && !playFromCache) || previewBusy || previewNext !== null || stepQueue.length) { oi--; continue; }      // シーク中に再生・コマ操作が始まったら、このコマの保存は行わず後で取り直す（デコーダ競合で提示が遅れる・画が真っ黒になるのを防ぐ）。上の待機で操作終了まで止まる
      tried++;
      if (!info.ok || info.pt == null) {
        // 目的コマの提示が確認できない場合は、この番号では保存しない（以前は
        // 提示時刻が1.6コマ分以内なら保存していたため、1コマ前の画がこの番号に
        // 入り、コマ送りでそのコマが飛ばされた）。実際に提示されているコマの
        // 番号で保存できる場合だけそちらへ入れ、この番号はシーク表示に回す
        mismatched++;
        if (info.pt != null) {
          const aidx = Math.floor(info.pt * fps + 1e-4);
          if (aidx >= i0 && aidx <= i1 && !cacheEntryUsable(aidx, fps) && !pendingIdx.has(aidx)) { pendingIdx.add(aidx); trackCap(fcCapture(el, aidx, document.createElement('canvas'), gen, info.pt), aidx); }
        }
        // 最初の20回で半数以上ずれるなら、シーク先の画が当てにならない動画とみなし、
        // 再生しながら取得する方式へ切り替える
        if (tried >= 20 && mismatched > tried / 2) { aborted = !(await fcBuildPlay(gen, i0, i1, fps, el, seq)); break; }      // 再生・書き出しの開始で中断した場合は構築済みにせず、止まった後の描画で再開させる
        continue;
      }
      pendingIdx.add(idx); trackCap(fcCapture(el, idx, document.createElement('canvas'), gen, info.pt), idx);
      if (pendingCap.length >= 6) await Promise.race(pendingCap);      // JPEG化が滞留しすぎないよう、一定数たまったら1件終わるまで待つ
    }
    await Promise.all(pendingCap);
    if (gen === FC.gen) {
      if (aborted) { FC.note = '構築待機中'; }      // 中断した構築は済んだことにしない（builtRange を空のままにし、次の描画の fcEnsure で不足分から再開する）
      else {
        // 取得率と重要区間の完全性を確認してから構築済みにする。不足したまま
        // 済みにすると、その読み込みでは二度とキャッシュ再生に入れない。
        // 不足時は間隔を置いて補完構築する（描画のたびに重い構築を繰り返さない）
        let present = 0; for (let i = i0; i <= i1; i++) if (cacheEntryUsable(i, fps)) present++;
        let criticalOk = true; const cr2 = criticalRange();
        if (cr2) for (let i = Math.max(i0, fcIdxOf(cr2[0])); i <= Math.min(i1, fcIdxOf(cr2[1])); i++) if (!cacheEntryUsable(i, fps)) { criticalOk = false; break; }
        if (present >= FC.total * 0.9 && criticalOk) { FC.builtRange = range; FC.note = present >= FC.total ? '' : '一部のみ取得'; }
        else { FC.builtRange = ''; FC.note = '一部のみ取得'; FC.retryAt = Date.now() + 10000; }
        fcPredecodeAhead(fcIdxOf(previewTarget));      // 構築完了時点で開始位置から先読み分＋重要区間を復号済みにし、初回再生で止まらないようにする
        if (!playing && !playStarting && !previewBusy && previewNext === null && !stepQueue.length) { try { paint(); } catch (e) {} }      // コマ操作中は背景再描画しない（要素の古い画で表示が戻らないように。診断は次の描画で更新される）      // 構築完了を診断表示へ反映する
      }
    }
  } catch (e) { if (gen === FC.gen) { FC.note = '構築失敗'; FC.retryAt = Date.now() + 10000; } /* 構築に失敗しても従来のシーク表示で使える。描画のたびに再試行しないよう間隔を置く */ }
  finally {
    if (gen === FC.gen) { FC.building = false; FC.buildMode = ''; }
    // 高速復号のために読み出したファイル全体のメモリは、構築が終わったら解放する。
    // 保持したままだと、JPEGキャッシュ・復号済み画像と合わせてメモリを圧迫し、
    // キャッシュ完成後の再生でも復号・JPEG化が停滞して途中で止まることがある
    // （2026-12-16「１回再生後でも途中で止まることがあります」）。
    // 向き確認の結果は残るため、不足分の補完構築で読み直しても確認は繰り返さない。
    // 世代が変わっていたら解放しない（開始位置優先で構築を作り直した直後に、
    // 古い構築の後始末が新しい構築の使うファイル全体を解放して読み直しになるため。
    // 動画が切り替わった場合はURLが合わず次回読み直すので、古い画は使われない）
    if (gen === FC.gen && typeof dmx !== 'undefined') dmx = null;
  }
}
function fcReleaseForExport(){      // 書き出し前にフレームキャッシュの構築を止め、構築用動画要素のデコーダと復号済み画像を手放す。iPadでは同時デコード数とメモリに制限があり、構築用要素が残っていると書き出し側のシーク・提示確認がコマごとに上限まで待つ状態になり、数分止まったままに見えることがある（2026-12-14 2026-12-13-b-IMG_0004.mov 書き出し停止報告）。JPEGキャッシュ自体は残し、書き出し後の描画で不足分だけ再構築する
  FC.gen++; FC.building = false; FC.builtRange = ''; FC.note = '構築待ち';
  fcReleaseEl();
  for (const img of FC.decoded.values()) { try { if (img.close) img.close(); } catch (e) {} }
  FC.decoded.clear(); FC.decoding.clear(); FC.decBytes = 0; paintSrc = null;
  if (settleTimer) { clearTimeout(settleTimer); settleTimer = null; } settleToken++;      // 落ち着き確認の再シークが書き出しのシークと競合しないように止める
}
function fcPauseForPlay(){      // プレビュー再生の前にフレームキャッシュ構築を止め、構築用動画要素のデコーダを手放す。構築中の要素が残っていると再生側のデコードと競合し、再生中の画が真っ黒になることがある（2026-12-14 IMG_3852.MOV「再生中に補助線は表示されているのに、動画本体が真っ暗になるフレームがあります」。当時 fc=281/470 構築中だった）。JPEGキャッシュと構築済みの印は残し、再生を止めた後の描画で不足分だけ再構築する。復号済み画像（最大32MB）も手放し、再生側デコーダのメモリ圧迫を減らす（JPEGから復号し直せる）
  if (FC.building || FC.el) {
    FC.gen++; FC.building = false;
    if (!FC.builtRange) FC.note = '構築待機中';
    fcReleaseEl();
  }
  // 復号済み画像は重要区間の分だけ残す（コマ落ち復帰で毎回JPEG復号から始めると停止が長くなる）
  for (const [k, img] of [...FC.decoded]) { if (!inCritical(idxCenter(k))) { try { if (img.close) img.close(); } catch (e) {} FC.decoded.delete(k); } }
  FC.decoding.clear(); FC.decBytes = FC.decoded.size * FC.cw * FC.ch * 4;
  const cr = criticalRange(); if (cr) fcPredecode(fcIdxOf((cr[0] + cr[1]) / 2));
}
function fcPauseForOperation(ms, force){      // リサイズ・コマ送り・シークを優先し、シーク構築と構築用デコーダを止める。保存済みJPEGと復号済み画像は残すので、再開時は不足分だけ構築する。止めないと、キーフレームが先頭だけの動画では構築側のシークと操作側の提示・静止画取得が競合し、スライダーが遅れて付いてきても画が変わらないことがある（2026-12-16 参考動画K-f_1w.MP4）。一方、高速復号構築は連続復号でシーク競合が無く、コマ送りのたびに止めて再開を800ms遅らせると、録画動画ではキャッシュがそろう前に次のコマ送りが来て永遠にそろわず、毎回シーク提示待ちでカクカクする（2026-12-17 報告）。そのため高速復号構築は止めず、JPEG化の滞留だけ絞る（fcBuild 側）。静止画取得・デコーダ起こしのように要素の提示を最優先する場面だけ force で止める
  if (FC.building && FC.buildMode === 'fast' && !force) return;
  if (FC.building || FC.el) {
    FC.gen++; FC.building = false; FC.buildMode = '';
    if (!FC.builtRange) FC.note = '構築待機中';
    fcReleaseEl();
  }
  delayFcBuild(ms || 800);
}
let previewStepDir = 0;      // 直近のコマ送り・コマ戻しの向き（スライダー等の通常シークでは0）
let previewGen = 0, previewLoopPromise = null, previewAbandonedGen = -1;      // 見捨てられた表示ループの世代（再生開始・書き出し・動画切替で取り消された指示は再投入しないための区別）      // 表示処理ループの世代。4秒以上終わらない処理を見捨てて新しいループを始めたとき、古いループは描画も表示コマ番号の更新もせずに終わる（古いコマを後から描いて前後させないため）
// コマ送り・コマ戻し・スライダーは、指示を1つのループで順に処理する。
// 2026-12-13 18.16 で「単一ワーカー直列化＋世代管理で古い処理を打ち切る」方式にしたが、
// 実機（iPad Documentsビューア）ではコマ送りもスライダーも動かなくなった。新しい指示のたびに
// 処理中のジョブを描画前に打ち切る方式は、提示確認（rVFC）が遅い・発火しない環境では、
// キーを押し直すたび・スライダーを動かすたびに描画が先送りされ続け、一切描かれなくなる。
// そのため、効いていた18.05時点のループ方式を土台にしつつ、2026-12-14 の報告
// （Nを2回押して1コマ進む／Vで大きく移動する）を受けて、コマ操作だけは次の方式にした：
// - 表示コマ番号（shownIdx）を状態として保持し、N/V の目標は常に対象コマ番号±1とする。
//   基準位置を指示位置と提示コマの max/min で選ぶ旧方式は、提示が1コマ遅れていると
//   Vで基準が後退して二重に引き（大きく戻る）、提示が先行しているとNで1コマ飛ばした。
// - 連打分はキューに積み、1回分ずつ順に確認して描く。最新の指示だけ残す方式では、
//   処理が遅い間に押し直すと途中コマの確認が省かれ、「2回押して1コマ」になった。
// - 描く前に、実際に描く画のコマ番号が目標と一致することを確認する（キャッシュは
//   コマ番号と提示時刻、シークは提示時刻の移動量）。行き過ぎた画は描かずに目標へ
//   シークし直す。同じ画のままなら半コマずつ進めるが、その前にその場で提示を待ち直す
//   （提示が遅れているだけのときに進め続けると、提示が追いついた時点で大きく移動する）。
// - キー・スライダーが必ず効くことを最優先し、確認できない場合も上限時間で見切って
//   目標コマとして描く（表示コマ番号は進め、提示時刻は未確認として次回数え直す）。
const fpsNow = () => Math.max(1, S.fps || 30);
const idxCenter = idx => Math.min(Math.max(0, S.dur - 0.001), Math.max(0, srcIsMjpeg() ? mjpegTimeOfIdx(idx) + 0.25 / fpsNow() : (idx + 0.5) / fpsNow()));      // コマ番号の中央の時刻（シーク先。コマの開始ちょうどだと前のコマが提示されることがある）。JPEG方式は実フレームのpts基準
const clampIdx = idx => Math.min(srcIsMjpeg() ? mjpegMaxIdx() : Math.max(0, Math.floor(Math.max(0, S.dur - 0.001) * fpsNow() + 1e-6)), Math.max(0, idx));
function syncShown(){      // 表示コマ番号が未確定・未確認のときに、いま画面に出ている画から数え直す
  if (paintSrc && paintSrc.seq !== videoSeq) paintSrc = null;      // 前の動画の表示画像を基準にコマ送りしない
  if (paintSrc && paintSrc.idx != null) {
    shownIdx = paintSrc.idx;
    if (paintSrc.pt != null) shownPt = paintSrc.pt;
    if (paintSrc.sig) shownSig = paintSrc.sig;
    return shownIdx;
  }
  const fps = fpsNow(), pt = srcIsMjpeg() ? null : presentedOf(video);
  if (srcIsMjpeg()) {      // JPEG方式の基準は表示コマ番号だけ（動画要素の提示記録は使わない）
    if (shownIdx == null) { shownIdx = clampIdx(fcIdxOf(previewTarget)); const e = FC.map.get(shownIdx); shownPt = e ? e.pt : null; shownSig = e ? e.sig : null; }
    return shownIdx;
  }
  if (shownStale && shownIdx != null) return shownIdx;      // 古い画を見送って画面のコマが未描画の間は、要素に残った提示記録（フィニッシュ等）を基準にしない。表示コマ番号（開始位置等）からコマ操作を続ける（2026-12-14「コマ送りすると最終フレームの数フレーム前に飛びます。スライダーも一番最後に移動します」）
  if (shownIdx == null) {
    if (pt != null && Math.abs(pt - previewTarget) <= 2.5 / fps) { shownIdx = clampIdx(Math.floor(pt * fps + 1e-4)); shownPt = pt; }
    else { shownIdx = clampIdx(fcIdxOf(previewTarget)); shownPt = null; }
    shownSig = fcSigOf(video);
  } else if (shownPt == null && pt != null && !ptIsStale(pt) && Math.abs(pt - idxCenter(shownIdx)) > 0.9 / fps && !previewBusy && previewNext === null && !stepQueue.length) {      // 凍った提示記録（stalePt）は画面の画ではないので基準にしない。提示が再開して回数が変われば、通常どおり画面の画から数え直す
    // 前回、提示時刻で確認できないまま描いた画が実際は別のコマだった場合（行き過ぎ等）。
    // 次のコマ操作は、画面に出ている画のコマ番号を基準にする（ずれを積み上げない）
    shownIdx = clampIdx(Math.floor(pt * fps + 1e-4)); shownPt = pt; shownSig = fcSigOf(video);
  }
  return shownIdx;
}
let fpsLearnCand = 0, fpsLearnN = 0;      // fps学習の候補値と連続確認回数。1回の長い間隔だけで格子を作り直さないため
function learnFpsFromInterval(moved, ptAfter){ if (srcIsMjpeg()) return false;      // JPEG方式はpts基準の格子を保ち、キャッシュ登録を捨てない
  // 1コマ分の提示時刻の移動量から、S.fps が実fpsより大きく外れている場合だけ寄せ直す。格子が変わるので表示コマ番号も新しい格子で数え直す
  if (S.dupSuspected) return false;      // 重複スロットが確認できた動画は、格子を保ったまま重複飛ばし・キャッシュ再生で扱う。ここでfpsを寄せるとキャッシュが丸ごと捨てられ（画面収録 2026-12-17 10.16.10.mov：コマ送り中にfps=59.94→37.59、fc=217/229→0/144）、以後はシーク待ちでカクカクする
  if (!(moved > 0) || ptAfter == null) return false;
  const fps = fpsNow();
  // 移動量が想定の1.4コマ分未満なら、位相や提示の遅れでも起こり得るため触らない。
  // 以前は1.15コマ分から学習していたため、行き過ぎた移動量でfpsを不当に小さくし、
  // 以降の1回の移動量が大きくなって「Vで大きく移動する」状態を固定し得た。
  // 学習するのは、同じ画の格子を飛ばした／半コマ進めて初めて次の画に届いた場合だけ
  // （呼び出し側で保証する）で、ここでは倍率の範囲も確認する
  if (moved * fps < 1.4 || moved * fps > 4.6) { fpsLearnCand = 0; fpsLearnN = 0; return false; }      // 通常間隔が来たら候補を捨てる
  const nf = snapFps(1 / moved);
  if (!(nf >= 5 && nf <= 1000) || nf >= fps * 0.85) { fpsLearnCand = 0; fpsLearnN = 0; return false; }      // 実fpsが想定以上の場合は移動量が想定どおりになるため、ここでは下げ方向だけ直す
  // 録画動画は可変フレームレートで、カメラのコマ落ち・重複により間隔が1回だけ
  // 2倍前後になることがある。その1回でfpsを半分に寄せると格子が作り直され、
  // 表示コマ番号が数え直されてコマが戻って見え、キャッシュも捨てられて
  // 以後のコマ送りがシーク待ちでカクカクする（2026-12-17 録画動画の報告）。
  // 格子が本当に細かい場合は毎回ほぼ同じ長い間隔になるため、同じ候補が
  // 3回連続したときだけ学習する。確認中のコマ自体は呼び出し側で描かれている
  if (fpsLearnCand && Math.abs(nf - fpsLearnCand) / fpsLearnCand < 0.12) fpsLearnN++;
  else { fpsLearnCand = nf; fpsLearnN = 1; }
  if (fpsLearnN < 3) return false;
  fpsLearnCand = 0; fpsLearnN = 0;
  S.fps = nf;
  shownIdx = clampIdx(Math.floor(ptAfter * nf + 1e-4));
  shownPt = ptAfter;
  return true;
}
function paintCacheIdx(idx, entry, img){      // 確認済みのキャッシュのコマを確定表示にする
  FC.map.delete(idx); FC.map.set(idx, entry);      // 使ったコマを新しいものとして扱う（上限で捨てられにくくする）
  const painted = commitDisplay(idx, img, { shift:entry.shift, pt:entry.pt, sig:entry.sig, kind:entry.kind });
  fcPredecode(idx);      // 前後数コマを先に復号し、次のキー入力を同期描画にする
  return painted;      // 描けなかった場合は呼び出し側でシーク・静止画取得へ回す（番号とスライダーだけ進めない）
}
async function paintExactStill(idx, gen, shouldAbort){      // 目標コマちょうどの画を、提示時刻を確認して控えた静止画で描く。要素の提示記録が凍っている／描画ガードで見送られた場合の最終取得経路
  const seq = videoSeq, tt = idxCenter(idx);
  if ((gen != null && gen !== previewGen) || (shouldAbort && shouldAbort())) return false;
  if (!srcIsMjpeg()) fcPauseForOperation(800, true);      // 静止画取得用デコーダとキャッシュ構築を競合させない
  const still = await captureStillAt(tt, seq, idx, gen, true);
  if (seq !== videoSeq || (gen != null && gen !== previewGen) || (shouldAbort && shouldAbort())) return false;
  if (!still || still.idx !== idx) return false;
  const painted = commitDisplay(still.idx, still.img, { scale:still.img.width / Math.max(1, S.vw), shift:still.shift, pt:still.pt, sig:still.sig, initial:true, tt, kind:srcIsMjpeg() ? 'mjpeg' : null });
  if (painted && initialAlignPending && !srcIsMjpeg()) alignInitialStill(tt, paintSrc, seq);      // 要素側の位置合わせは裏で続け、確認できたら通常描画へ戻す
  return painted;
}
async function recoverPreviewFrame(tt, shouldAbort){      // 一時停止中のシークで提示が凍った要素を起こす。少し先へ寄せて短く再生し、止めて目標へ戻す。キャンバスは描き直さないので再生の動きは画面に出ない
  if (playing || srcIsMjpeg()) return false;      // JPEG方式では動画要素を起こさない
  fcPauseForOperation(800, true);
  const seq = videoSeq, fps = fpsNow();
  const aborted = () => seq !== videoSeq || playing || (shouldAbort && shouldAbort());
  try {
    await seek(Math.min(Math.max(0, S.dur - 0.06), tt + 0.04), video, 1200);
    if (aborted()) return false;
    const pr = video.play(); if (pr) await Promise.race([pr, sleep(700)]);
    if (!playing) { try { video.pause(); } catch (e) {} }
    if (aborted()) return false;
    await seek(tt, video, 1200);
    if (aborted()) return false;
    const info = await framePresentedInfo(video, tt, 700, false);
    return !!(info && info.pt != null && Math.abs(info.pt - tt) <= 2.5 / fps);
  } catch (e) { if (!playing) { try { video.pause(); } catch (err) {} } return false; }
}
async function tryCacheStep(fromIdx, dir, targetIdx, gen){      // フレームキャッシュでちょうど1コマ移動できるか確認して描く。できない場合はシーク経路へ回す
  const fps = fpsNow();
  const prevState = { shownIdx, shownPt, shownSig, paintSrc, previewT, previewTarget };
  const paintCacheOrRestore = (idx, e, img) => {
    if (paintCacheIdx(idx, e, img)) return true;
    shownIdx = prevState.shownIdx; shownPt = prevState.shownPt; shownSig = prevState.shownSig; paintSrc = prevState.paintSrc; previewT = prevState.previewT; previewTarget = prevState.previewTarget;
    fcDeleteEntry(idx);      // 描けなかったキャッシュは使わず、シーク・静止画取得で取り直す
    return false;
  };
  const entry = FC.map.get(targetIdx);
  if (!entry) return { done:false };
  if (entry.seq !== videoSeq) { fcDeleteEntry(targetIdx); return { done:false }; }      // 前の動画のコマは描かず、シーク経路で今の動画のコマを表示する
  if (entry.kind === 'mjpeg') {      // JPEGフレームそのものが目標コマ。pts間隔・署名判定で飛ばさず、ちょうどその実コマを描く
    let idxM = targetIdx, entryM = entry;
    while (entryM && entryM.dup) {      // 重複格子（ptsの空きを埋めた同じ画）は実コマではないため、指示方向の次の実コマまで進める（1回でちょうど1実コマ）
      idxM += dir;
      if (idxM < 0 || idxM > clampIdx(idxM)) { previewT = previewTarget = idxCenter(fromIdx); return { done:true, verified:true }; }
      entryM = FC.map.get(idxM);
      if (!entryM || entryM.seq !== videoSeq) return { done:false };
    }
    if (entryM.decodeFailed) entryM.decodeFailed = false;      // コマ送りでは復号を試し直す（再生で飛ばしたコマも確認できる）
    const imgM = fcDecodedSync(idxM) || await fcDecode(idxM);
    if (gen !== previewGen) return { done:true, stale:true };
    if (shownIdx !== fromIdx) return { done:true, verified:false };
    if (FC.map.get(idxM) !== entryM) return { done:false };
    if (!imgM) return { done:false };
    if (!paintCacheIdx(idxM, entryM, imgM)) return { done:false };
    return { done:true, verified:true, fromCache:true };
  }
  if (entryIsBlack(entry)) { fcDeleteEntry(targetIdx); return { done:false }; }      // 黒いまま保存されたコマは描かず、シーク経路で取得し直す（補助線だけの真っ黒な画面を出さない）
  if (!entry.dup && entry.pt != null && Math.abs(entry.pt - targetIdx / fps) > 0.9 / fps) return { done:false };      // 重複スロットは提示時刻が離れていてもその時刻の画であり、下の同じ提示時刻の飛ばしで処理する      // 1コマ分ずれたキャッシュ（提示遅れで前の画が入ったもの）を使うと、そのコマが飛ばされるため、0.9コマ分を超えたらシークで確認する      // 番号と提示時刻が食い違うキャッシュは、別コマの画をこの番号で描かないよう使わない
  { const behind = entry.kind === 'fast' ? null : FC.map.get(fromIdx - dir);      // 提示時刻は目標コマでも、画自体が1つ後ろのコマのまま保存されたキャッシュは使わない（提示確認が目標を報告しても drawImage が前の画を返す環境があり、番号だけ進んで画が戻る。2026-12-17 報告）
    if (behind && entry.sig && behind.sig && shownSig && fcSigExact(entry.sig, behind.sig) && !fcSigExact(entry.sig, shownSig)) { fcDeleteEntry(targetIdx); return { done:false }; } }
  if (entry.kind !== 'fast' && sigFarMatchIdx(entry.sig, targetIdx, false) != null) { fcDeleteEntry(targetIdx); return { done:false }; }      // 画が2コマ以上先／後のコマのまま保存されたキャッシュも使わない（高速復号由来は提示時刻が画自体に結び付くため署名判定の対象にしない）飛ぶ。2026-12-17 報告）
  if (entry.pt != null && shownPt != null && Math.abs(entry.pt - shownPt) <= 1e-4) {
    // 提示時刻が同じ＝格子のコマ番号が実フレームに対応していない（S.fps が実fpsより大きい）。
    // 同じ提示時刻の番号を指示した向きへ飛ばし、提示時刻が変わる最初のコマを
    // 「ちょうど1コマ先」として描く。途中の番号がキャッシュに無い場合は、
    // その番号の中央へシークして提示時刻で確認する（同じ画を描いて終わらせない。
    // 以前は次の番号が無いとそのまま同じ画を描き、2回押して初めて進んだ）
    let j = targetIdx, e = entry, guard = 0;
    while (e && e.pt != null && Math.abs(e.pt - shownPt) <= 1e-4 && guard++ < 12) {
      if (!FC.map.has(j + dir)) return { done:false, seekTt: idxCenter(j + dir) };
      j += dir; e = FC.map.get(j);
    }
    if (!e || e.pt == null || Math.abs(e.pt - shownPt) <= 1e-4) return { done:false, seekTt: idxCenter(j + dir) };
    if (e.seq !== videoSeq) { fcDeleteEntry(j); return { done:false }; }      // 飛ばした先が前の動画のコマなら描かない
    if (entryIsBlack(e)) { fcDeleteEntry(j); return { done:false }; }      // 飛ばした先が黒コマなら描かず、シーク経路で取得し直す
    if (e.kind !== 'fast' && sigFarMatchIdx(e.sig, j, false) != null) { fcDeleteEntry(j); return { done:false }; }      // 高速復号由来（重複スロット含む）は署名判定の対象にしない      // 飛ばした先の画がさらに先のコマなら描かない
    if (!e.dup && Math.abs(e.pt - j / fps) > 0.9 / fps) return { done:false };
    const img = fcDecodedSync(j) || await fcDecode(j);
    if (gen !== previewGen) return { done:true, stale:true };
    if (shownIdx !== fromIdx) return { done:true, verified:false };      // 復号待ちの間に表示コマが替わっていたら、この画を描いて戻さない
    if (FC.map.get(j) !== e) return { done:false };      // 差し替え前の画をこの番号で描かない
    if (!img) return { done:false, seekTt: idxCenter(j) };
    const moved = Math.abs(e.pt - shownPt);
    if (!paintCacheOrRestore(j, e, img)) return { done:false };
    if (learnFpsFromInterval(moved, e.pt)) {      // 格子が実フレームより細かかったことが分かったので、次回から1回で隣のコマへ届くようfpsを寄せる
      fcInvalidateKeepPaint();
      previewT = previewTarget = idxCenter(shownIdx);
      try { paint(); updateTimeUI(); } catch (e2) { console.error(e2); }
    }
    return { done:true, verified:true, fromCache:true };
  }
  if (entry.pt != null && shownPt != null && Math.round((entry.pt - shownPt) * fps) !== dir) {
    // 隣のコマ番号なのに提示時刻が2格子分以上離れている場合は、格子が実フレームより
    // 細かい（カメラ録画の重複フレーム等で S.fps が実fpsの約2倍）ため、この画が
    // ちょうど1実コマ先である。ここでシーク経路へ回すと、往路と復路で辿るコマ列が
    // 食い違い、コマ落ち・重複が残る（2026-12-14 カメラ録画映像の報告）。
    // 描いたうえで fps を実間隔へ寄せ、格子を作り直して以降は1対1にする
    const moved = entry.pt - shownPt;
    if (Math.sign(moved) === dir && Math.abs(moved) * fps >= 1.4 && Math.abs(moved) * fps <= 4.6) {
      const img2 = fcDecodedSync(targetIdx) || await fcDecode(targetIdx);
      if (gen !== previewGen) return { done:true, stale:true };
      if (shownIdx !== fromIdx) return { done:true, verified:false };
      if (FC.map.get(targetIdx) !== entry) return { done:false };
      if (!img2) return { done:false };
      if (!paintCacheOrRestore(targetIdx, entry, img2)) return { done:false };
      if (learnFpsFromInterval(Math.abs(moved), entry.pt)) {
        fcInvalidateKeepPaint();
        previewT = previewTarget = idxCenter(shownIdx);
        try { paint(); updateTimeUI(); } catch (e) { console.error(e); }
      }
      return { done:true, verified:true, fromCache:true };
    }
    return { done:false };      // 提示時刻の移動量がちょうど1コマ分でないキャッシュは描かず、シークして確認する（番号と画の食い違いで大きく移動しないため）
  }
  if (entry.pt == null && shownSig && fcSameSig(entry.sig, shownSig)) return { done:false };      // 提示時刻が無く画も同じでは、重複コマか静止場面の隣コマか区別できないため、シークして提示時刻で確認する
  const dup = dupSkipIdx(fromIdx, dir, targetIdx);
  if (dup && !S.dupSuspected) { fcDeleteEntry(targetIdx); return { done:false }; }      // fps比で重複保存が疑われていない動画で、目標コマの画が表示中の画と完全一致するのは、提示遅れで前の画がその番号へ保存された疑いが強い。そのまま画が変わるコマまで飛ばすと実コマを何コマも飛ばし、診断も「コマ数→コマ数」のまま残るため、キャッシュを捨ててシーク・静止画取得で目標コマを取り直す（2026-12-17 報告）。重複の疑いはここでは自己認定しない
  if (dup) {      // 提示時刻は進んでも画が同じ重複コマは描かず、画が変わる最初のコマをちょうど1コマ先として描く
    if (dup.seek != null) return { done:false, seekTt: idxCenter(dup.seek) };
    const e = FC.map.get(dup.idx);
    if (!e || e.seq !== videoSeq || entryIsBlack(e) || (e.kind !== 'fast' && sigFarMatchIdx(e.sig, dup.idx, false) != null)) return { done:false };
    if (!e.dup && e.pt != null && Math.abs(e.pt - dup.idx / fps) > 0.9 / fps) return { done:false };
    const imgD = fcDecodedSync(dup.idx) || await fcDecode(dup.idx);
    if (gen !== previewGen) return { done:true, stale:true };
    if (shownIdx !== fromIdx) return { done:true, verified:false };
    if (FC.map.get(dup.idx) !== e) return { done:false };
    if (!imgD) return { done:false, seekTt: idxCenter(dup.idx) };
    if (!paintCacheOrRestore(dup.idx, e, imgD)) return { done:false };
    return { done:true, verified:true, fromCache:true };
  }
  // ここに来るのは、提示時刻が1コマ分進んでいるか、画が変わっているコマ。
  // 画の署名が同じでも提示時刻が進んでいれば、それがちょうど1コマ移動であり、飛ばさない
  // （署名だけで飛ばすと静止場面で何コマも移動する）
  const img = fcDecodedSync(targetIdx) || await fcDecode(targetIdx);
  if (gen !== previewGen) return { done:true, stale:true };
  if (shownIdx !== fromIdx) return { done:true, verified:false };
  if (FC.map.get(targetIdx) !== entry) return { done:false };
  if (!img) return { done:false };
  fpsLearnCand = 0; fpsLearnN = 0;      // 通常間隔で進めたらfps学習候補を捨てる（可変フレームレートの録画で、間隔の長いコマが時々あるだけで格子を作り直さない）
  const prevPt = shownPt;
  if (!paintCacheOrRestore(targetIdx, entry, img)) return { done:false };
  const verified = entry.pt != null && prevPt != null ? Math.round((entry.pt - prevPt) * fps) === dir : true;      // 提示時刻の移動量がちょうど1コマ分であることを確認済みとして扱う
  return { done:true, verified, fromCache:true };
}
async function seekStep(fromIdx, n, gen, seekTt0){      // JPEG方式では動画要素をシークせず、目標コマのJPEGフレームを直接描く
  if (srcIsMjpeg()) {
    let targetIdxM = clampIdx(fromIdx + n);
    if (targetIdxM === fromIdx) { previewT = previewTarget = idxCenter(fromIdx); return { verified:true }; }
    while (FC.map.get(targetIdxM) && FC.map.get(targetIdxM).dup) {      // 重複格子に着地したら指示方向の実コマへ寄せる
      const nx = clampIdx(targetIdxM + Math.sign(n));
      if (nx === targetIdxM) break;
      targetIdxM = nx;
    }
    const eM = FC.map.get(targetIdxM);
    if (eM && eM.seq === videoSeq) {
      const imgM = fcDecodedSync(targetIdxM) || await fcDecode(targetIdxM);
      if (gen !== previewGen) return { stale:true };
      if (imgM && paintCacheIdx(targetIdxM, eM, imgM)) return { verified:true, fromCache:true };
    }
    if (await paintExactStill(targetIdxM, gen)) return { verified:true, fromCache:true };
    return { verified:false };
  }
  // シークで目標コマへ移り、提示時刻の移動量がちょうど指示分であることを確認してから描く
  const dir = Math.sign(n), fps = fpsNow();
  const targetIdx = clampIdx(fromIdx + n);
  if (targetIdx === fromIdx) { previewT = previewTarget = idxCenter(fromIdx); return { verified:true }; }      // 先頭・末尾ではこれ以上移動できない
  const prevPt = shownPt, prevSig = shownSig;
  const behindEntry = FC.map.get(fromIdx - dir), behindSig = behindEntry ? behindEntry.sig : null;      // 1つ後ろのコマの画の署名（画が戻っていないかの確認用）
  const stalePic = sig => !!sig && !!prevSig && (fcSigExact(sig, prevSig) || (!!behindSig && fcSigExact(sig, behindSig) && !fcSigExact(sig, prevSig)));      // 提示時刻は進んでも画が直前／1つ後ろのコマのままなら、提示報告だけが先行して画が遅れている（重複コマ・静止場面の場合は正確なコマを取り直しても同じ画になるので、そのまま受け入れる）
  const farPic = (sig, idx) => sigFarMatchIdx(sig, idx, true) != null;      // 画が2コマ以上先／後のコマと完全一致するなら、提示報告は目標でも画自体がそのコマである（数字は1だけ進むのに画が何コマも飛ぶ。2026-12-17 報告）
  const jumpPic = sig => Math.abs(n) === 1 && !!sig && !!prevSig && (sigMeanDiff(sig, prevSig) || 0) > 4;      // 1コマ移動にしては画の変化が大きすぎる場合も、正確なコマを取り直して確かめる（実測ではスイング中の連続コマでも署名差は最大約2.3。取り直しが取れなければ本当に速い動きとして要素の画を受け入れる）
  let tt = seekTt0 != null ? seekTt0 : idxCenter(targetIdx);
  let advanced = seekTt0 != null;      // 同じ画の格子を飛ばして先の時刻へシークしているか
  let waitedInPlace = false, checkedTarget = false, unknownAdvanced = false, waitedLong = false;
  const critStep = inCritical(idxCenter(targetIdx));      // ダウンスイング〜インパクトのコマは、提示確認を長く待ってでも1コマも飛ばさない
  const clampTt = t => Math.min(Math.max(0, S.dur - 0.001), Math.max(0, t));
  const retryExact = async (idx, sig) => {      // 正確なコマの取り直し。別コマ判定の根拠になったキャッシュが誤っている場合は、それを捨てて再取得する（誤った署名が正しい画を拒否し続けて進まなくなるのを防ぐ）
    if (await paintExactStill(idx, gen)) return true;
    if (gen !== previewGen) return false;
    const farIdx = sig ? sigFarMatchIdx(sig, idx, true) : null;
    if (farIdx != null) { fcDeleteEntry(farIdx); return paintExactStill(idx, gen); }
    return false;
  };
  const paintVerified = async (idx, pt, sigOnly) => {
    if (gen !== previewGen) return { stale:true };      // 見捨てられた古い処理は描かない（新しい表示を古いコマへ戻さない）
    const sigNow = fcSigOf(video);
    if (stalePic(sigNow) || farPic(sigNow, idx) || jumpPic(sigNow)) {      // 数字は進むのに画が戻る／変わらない／何コマも飛ぶ場合は、要素の画を信じず目標コマちょうどの静止画で描く
      if (await retryExact(idx, sigNow)) return { verified:true, fromCache:true };
      if (gen !== previewGen) return { stale:true };
      // 取り直せなければ、別コマの画を描かず表示コマ番号も進めない。番号だけ進めると
      // 次のコマ送りで画が2コマ分動いて飛び、画を描けば戻る／飛ぶ。直前の画と番号を
      // 残せば、表示ループの再試行・次の押下で同じ目標コマを取り直せる
      shownStale = true; updateDiagArrow(); updateTimeUI(); return { verified:false };
    }
    shownIdx = idx; shownPt = sigOnly ? null : pt; shownSig = sigNow; paintSrc = null;
    previewT = previewTarget = tt;
    if (Math.abs(n) === 1 && pt != null && prevPt != null && learnFpsFromInterval(Math.abs(pt - prevPt), pt)) {
      // 格子が実フレームより細かいことが分かった（カメラ録画の重複フレーム等）。
      // fpsを寄せて格子を作り直し、往路と復路で同じコマ列を辿るようにする
      fcInvalidateKeepPaint();
      previewT = previewTarget = idxCenter(shownIdx);      // fpsを寄せた後は、新しい格子のコマ中央を指示位置にする
    }
    let painted = false;
    try { painted = paint(false, true); updateTimeUI(); } catch (e) { console.error(e); }
    if (!painted) {
      // 提示時刻は合っていても、リサイズ直後の提示凍結・黒コマ判定・初期位置合わせ
      // ガードで描画が見送られることがある。そのまま成功扱いにすると、コマ番号と
      // スライダーだけ進んで画が変わらない。目標コマちょうどの静止画で描き直す
      if (await paintExactStill(shownIdx, gen)) return { verified:true, fromCache:true };
      if (gen !== previewGen) return { stale:true };
      shownIdx = fromIdx; shownPt = prevPt; shownSig = prevSig; paintSrc = null; previewT = previewTarget = idxCenter(fromIdx);      // 描けなかったら番号も戻す。番号だけ進んだままにすると、次のコマ送りで画が2コマ分動いて飛ぶ
      shownStale = true; restoreGoodCanvas(); updateDiagArrow(); updateTimeUI();
      return { verified:false };
    }
    if (initialAlignPending) initialAlignPending = false;      // 要素の画が署名ガードを通って描けたので、初期位置合わせは完了として扱う
    // 画が直前／後ろのコマのままの場合はキャッシュへ保存しない（番号と画の不一致を固定しない）
    if (!sigOnly && !stalePic(sigNow) && !farPic(sigNow, shownIdx) && pt != null && FC.cw && !FC.map.has(shownIdx) && Math.abs(pt - shownIdx / fpsNow()) <= 1.6 / fpsNow()) {
      fcCapture(video, shownIdx, document.createElement('canvas'), null, pt);      // 確認済みのコマはキャッシュへ追加する（次に同じコマへ来たときは即時描画になる）。提示時刻は確認済みの値を渡す
    }
    fcPredecode(shownIdx);
    return { verified:true };
  };
  const paintAssumed = async () => {      // 確認できないまま上限に達した場合：目標コマの中央へシークし直して描く。キー・スライダーが止まるより、表示コマ番号を目標に合わせて次回数え直す方を優先する
    if (gen !== previewGen) return { stale:true };
    tt = idxCenter(targetIdx);
    paintSrc = null; previewT = previewTarget = tt;
    try { await seek(tt, video, 800); } catch (e) { console.error(e); }      // 見切り用のシークも短い上限で待つ（ここで数秒止まるとコマ送り全体が止まって見える）
    if (gen !== previewGen) return { stale:true };
    await framePresentedInfo(video, tt, critStep ? 1200 : 200, true);      // 重要区間では見切り描画の前にも提示を長く待つ（前の画のまま番号だけ進めるとそのコマが飛ばされるため）
    if (gen !== previewGen) return { stale:true };
    { const sigA = fcSigOf(video);
      if (stalePic(sigA) || farPic(sigA, targetIdx) || jumpPic(sigA)) { if (await retryExact(targetIdx, sigA)) return { verified:true, fromCache:true }; if (gen !== previewGen) return { stale:true };
        shownStale = true; updateDiagArrow(); updateTimeUI(); return { verified:false }; } }      // 見切り描画でも、画が直前／後ろのコマのまま・何コマも先なら正確なコマを取り直し、取り直せなければ別コマの画を描かず番号も進めない（番号だけ進めると次回に画が飛ぶ）
    shownIdx = targetIdx; shownPt = null; shownSig = fcSigOf(video);      // 提示時刻は未確認として残し、次のコマ操作の前に実際の提示コマから数え直す
    let painted = false;
    try { painted = paint(false, true); updateTimeUI(); } catch (e) { console.error(e); }
    if (painted) { const ptA = presentedOf(video); if (ptA == null || Math.abs(ptA - tt) > 0.9 / fps) { if (await paintExactStill(targetIdx, gen)) return { verified:true, fromCache:true }; if (gen !== previewGen) return { stale:true }; shownStale = true; } }      // 「描けた」だけでは目標コマ到達としない（重要区間に限らない）。提示が合わなければ正確なコマを取り直し、それも取れなければ未確認の印を残す。印が無いと次のコマ送りで syncShown が提示記録から表示コマ番号を数え直して後退させ、コマが戻って見える（2026-12-17 録画動画の報告）
    if (painted) { fcPredecode(shownIdx); return { verified:false }; }
    // 描画が見送られたまま番号・スライダーだけ進めない。まず目標コマちょうどの
    // 静止画を控えて描き、それも取れなければ要素のデコーダを起こして描き直す
    if (await paintExactStill(targetIdx, gen)) return { verified:true, fromCache:true };
    if (gen !== previewGen) return { stale:true };
    await recoverPreviewFrame(tt, () => gen !== previewGen);
    if (gen !== previewGen) return { stale:true };
    { const sigR = fcSigOf(video); if (stalePic(sigR) || farPic(sigR, targetIdx) || jumpPic(sigR)) { if (await retryExact(targetIdx, sigR)) return { verified:true, fromCache:true }; if (gen !== previewGen) return { stale:true }; shownStale = true; updateDiagArrow(); updateTimeUI(); return { verified:false }; } }      // 起こした後の画が別コマなら描かず、番号も進めない
    const pt = presentedOf(video);
    shownIdx = targetIdx; shownPt = (pt != null && Math.abs(pt - tt) <= 0.9 / fps) ? pt : null;      // 目標コマの範囲内の提示だけを確認済みにする（前のコマの提示時刻を表示コマのものにしない） shownSig = fcSigOf(video); paintSrc = null;
    previewT = previewTarget = tt;
    try { painted = paint(false, true); updateTimeUI(); } catch (e) { console.error(e); }
    if (painted) { if (initialAlignPending) initialAlignPending = false; fcPredecode(shownIdx); return { verified:shownPt != null }; }
    shownIdx = fromIdx; shownPt = prevPt; shownSig = prevSig; paintSrc = null; previewT = previewTarget = idxCenter(fromIdx);      // 描けなかったら番号も戻す（次回に画が飛ばないように）
    shownStale = true; restoreGoodCanvas(); updateDiagArrow(); updateTimeUI();
    return { verified:false };
  };
  const deadline = Date.now() + (critStep ? 6000 : 3000);      // 重要区間は試行全体の期限も延ばす（キーフレームから遠い位置のシーク提示が iPad で遅れる動画があるため）
  for (let attempt = 0; attempt < 8; attempt++) {
    previewBusyAt = Date.now();      // 長い提示待ちの間も処理中であることを示し、表示ループ見捨てで並行シークにならないようにする
    if (gen !== previewGen) return { stale:true };
    if (attempt > 0 && Date.now() > deadline) break;      // 試行全体の期限を守る。各シークの待ち上限だけでは、試行を繰り返すたびに数秒ずつ積み上がって「途中から止まって進まない」状態になる（2026-12-14 IMG_3852.MOV）
    paintSrc = null; previewT = previewTarget = tt;
    try { await seek(tt, video, 1200); } catch (e) { console.error(e); }      // コマ送りのシークは短い上限で見切る。提示確認と合わせて1試行あたり約1.5秒以内に収め、遅れた提示は次の試行・次の操作で描き直す
    if (gen !== previewGen) return { stale:true };
    // 目的コマが実際に提示されるまで待つ。待ちを長くしすぎると1回のコマ送りが引っかかるため
    // 350msで見切り、提示が遅れている場合は下の「その場で待ち直し」で補う
    let info = await framePresentedInfo(video, tt, attempt ? 250 : 350, true);
    if (gen !== previewGen) return { stale:true };
    let pt = info.pt != null ? info.pt : presentedOf(video);
    let diff = pt == null ? null : (prevPt != null ? Math.round((pt - prevPt) * fps) : Math.floor(pt * fps + 1e-4) - fromIdx);
    if (diff === n && Math.abs(Math.floor(pt * fps + 1e-4) - targetIdx) <= 1) return paintVerified(targetIdx, pt, false);
    if (advanced && Math.abs(n) === 1 && diff != null && Math.sign(diff) === dir && Math.abs(diff) >= 2 && Math.abs(diff) <= 6 &&
        Math.abs(pt - Math.floor(tt * fps) / fps) <= 0.6 / fps) {
      // 同じ画の格子を飛ばした先で提示時刻が変わった。格子が実フレームより細かい
      // （fps過大）場合はこれがちょうど1コマだが、提示が遅れていただけなら
      // 途中の実コマを飛ばしている。区別するため、元の目標コマの中央を一度だけ
      // 確認する：そこで前の画のままならfps過大、目標コマが出るならそれを描く
      if (!checkedTarget) { checkedTarget = true; advanced = false; tt = idxCenter(targetIdx); continue; }
      return paintVerified(Math.floor(pt * fps + 1e-4), pt, false);
    }
    if (pt == null || diff === 0 || (diff != null && Math.sign(diff) !== dir)) {
      // 同じ画のまま／逆向きの提示／提示記録なし。提示が遅れているだけの可能性があるため、
      // まずその場で待ち直す。ここで半コマずつ進め続けると、提示が追いついた時点で
      // 目標を大きく行き過ぎる（Vで大きく戻る一因。以前は待ち直しなしに進めていた）
      if (!waitedInPlace) {
        waitedInPlace = true;
        info = await framePresentedInfo(video, tt, 300, true);
        if (gen !== previewGen) return { stale:true };
        pt = info.pt != null ? info.pt : presentedOf(video);
        diff = pt == null ? null : (prevPt != null ? Math.round((pt - prevPt) * fps) : Math.floor(pt * fps + 1e-4) - fromIdx);
        if (diff === n && Math.abs(Math.floor(pt * fps + 1e-4) - targetIdx) <= 1) return paintVerified(targetIdx, pt, false);
        if (diff != null && Math.sign(diff) === dir && Math.abs(diff) > Math.abs(n)) {
          if (Math.abs(n) === 1 && tt === idxCenter(targetIdx) && prevPt != null && Math.abs(pt - prevPt) * fps >= 1.4 && Math.abs(pt - prevPt) * fps <= 4.6) return paintVerified(targetIdx, pt, false);      // 格子が細かい場合の1実コマ（上記と同じ）
          if (tt !== idxCenter(targetIdx)) { tt = idxCenter(targetIdx); advanced = false; checkedTarget = true; continue; }      // 行き過ぎた画は描かず、目標コマへ戻して確認する
          break;
        }
      }
      if (!info.fired && !waitedLong && Date.now() < deadline) {
        // 提示確認が発火していないのは、記録が凍っている場合だけでなく、シーク先の
        // 復号・提示がまだ終わっていない場合もある（キーフレームが先頭だけの動画の
        // 離れた位置など）。ここで半コマ進めると、提示が追いついた時点で目的コマを
        // 飛ばしてしまうため、まずその場で長く待つ
        waitedLong = true;
        info = await framePresentedInfo(video, tt, critStep ? 1500 : 700, true);
        if (gen !== previewGen) return { stale:true };
        pt = info.pt != null ? info.pt : presentedOf(video);
        diff = pt == null ? null : (prevPt != null ? Math.round((pt - prevPt) * fps) : Math.floor(pt * fps + 1e-4) - fromIdx);
        if (diff === n && Math.abs(Math.floor(pt * fps + 1e-4) - targetIdx) <= 1) return paintVerified(targetIdx, pt, false);
        if (diff != null && Math.sign(diff) === dir && Math.abs(diff) > Math.abs(n)) {
          if (tt !== idxCenter(targetIdx)) { tt = idxCenter(targetIdx); advanced = false; checkedTarget = true; continue; }
          if (!(Math.abs(n) === 1 && tt === idxCenter(targetIdx) && prevPt != null && Math.abs(pt - prevPt) * fps >= 1.4 && Math.abs(pt - prevPt) * fps <= 4.6)) break;
          return paintVerified(targetIdx, pt, false);
        }
      }
      if (!info.fired && (pt == null || (prevPt != null && Math.abs(pt - prevPt) <= 1e-4))) {
        // 提示確認自体が発火していない（提示記録が凍っている）場合は、提示時刻では
        // 確認できない。画の署名が変わっていれば移動できたものとして描き、
        // 変わっていなければ半コマだけ進めて一度だけ確かめる。それでも変わらなければ
        // 静止場面か重複コマとして、目標コマの中央へ戻して描く（進め続けない）
        const sig = fcSigOf(video);
        if (sig && shownSig && !fcSameSig(sig, shownSig)) return paintVerified(advanced ? clampIdx(targetIdx + dir) : targetIdx, pt, true);
        if (!unknownAdvanced && Math.abs(n) === 1) { unknownAdvanced = true; advanced = true; tt = clampTt(tt + dir * 0.5 / fps); continue; }
        return paintAssumed();
      }
      if (Date.now() > deadline) break;
      if (diff === 0 && Math.abs(n) === 1) {
        // 提示確認が発火して同じ画であることが分かった＝格子が実フレームより細かい。
        // 半コマずつ進めて、提示時刻が変わる最初の画をちょうど1コマ先として描く
        const nt = clampTt(tt + dir * 0.5 / fps);
        if (nt === tt) break;
        advanced = true; tt = nt; continue;
      }
      if (tt !== idxCenter(targetIdx)) { tt = idxCenter(targetIdx); advanced = false; continue; }      // 逆向きの提示は古い画の遅れとみなし、目標へ戻して確認し直す（指示方向へ進め続けない）
      if (attempt >= 2) break;
      continue;
    }
    if (diff != null && Math.sign(diff) === dir && Math.abs(diff) > Math.abs(n)) {
      // 目標コマ中央の画なのに提示時刻が2格子分以上離れている場合は、格子が
      // 実フレームより細かく、この画がちょうど1実コマ先である（カメラ録画の
      // 重複フレーム等）。行き過ぎとして捨てると往路と復路でコマ列が食い違うため、
      // 描いたうえで paintVerified 側で fps を実間隔へ寄せる
      if (Math.abs(n) === 1 && tt === idxCenter(targetIdx) && prevPt != null && Math.abs(pt - prevPt) * fps >= 1.4 && Math.abs(pt - prevPt) * fps <= 4.6) return paintVerified(targetIdx, pt, false);
      // 行き過ぎた画は描かない。目標コマの中央へシークし直して確認する
      if (tt !== idxCenter(targetIdx)) { tt = idxCenter(targetIdx); advanced = false; checkedTarget = true; continue; }
      if (!waitedInPlace) { waitedInPlace = true; continue; }
      break;
    }
    // 指示分に届いていない（±10で途中コマが提示された等）。目標へシークし直す
    if (attempt >= 2 || Date.now() > deadline) break;
  }
  if (S.badKeys) {      // キーフレーム位置表が無い動画は、再生しながら進む方式で目標コマに止め直して確認する
    await playForwardTo(idxCenter(targetIdx), () => gen !== previewGen || stepQueue.length > 0 || previewNext !== null);
    if (gen !== previewGen) return { stale:true };
    const pt = presentedOf(video);
    if (pt != null && Math.abs(pt - targetIdx / fps) <= 1.6 / fps) { tt = idxCenter(targetIdx); return paintVerified(targetIdx, pt, false); }
  }
  return paintAssumed();
}
async function showStep(n, gen){      // コマ操作1件分：表示コマ番号を基準に、ちょうど指示分だけ移動した画を確認して描く
  const fromIdx = syncShown();
  const dir = Math.sign(n), targetIdx = clampIdx(fromIdx + n);
  noteStepFitFreeze();      // 描画の前後で表示サイズを変えない
  if (targetIdx === fromIdx) { previewT = previewTarget = idxCenter(fromIdx); return { verified:true }; }
  if (srcIsMjpeg()) {      // JPEG方式：キャッシュ（登録済みJPEG）から直接表示する。±10も同じ
    if (Math.abs(n) === 1) {
      const rM = await tryCacheStep(fromIdx, dir, targetIdx, gen);
      if (rM.done) return rM;
    }
    return seekStep(fromIdx, n, gen);
  }
  if (initialAlignPending) {
    // 要素の画が初期静止画の位置に合ったと確認できるまでは、要素をシークして描く
    // 経路を使わない。提示時刻が目標コマを報告しても画自体はフィニッシュのままの
    // ことがあり、先頭から数コマ送ったところでフィニッシュが1コマ出てしまうため
    // （2026-12-15 実機報告）。提示時刻が一致するキャッシュ、次に目標コマちょうどの
    // 静止画で描き、裏で要素の位置合わせを試みる。静止画を控えられなかった場合に
    // 番号・スライダーだけ進めると画が変わらないため、通常のシーク確認へ回す。
    // その際も初期位置合わせガードは残し、要素の古い画は描かず、描けなければ
    // paintVerified／paintAssumed 側で正確なコマを取り直す
    const seq = videoSeq, tt = idxCenter(targetIdx), fps = fpsNow();
    const ce = FC.map.get(targetIdx);
    const behindCe = FC.map.get(fromIdx - dir);
    if (ce && ce.seq === seq && !entryIsBlack(ce) && ce.pt != null && (ce.dup || Math.abs(ce.pt - targetIdx / fps) <= 0.9 / fps) && (ce.kind === 'fast' || sigFarMatchIdx(ce.sig, targetIdx, false) == null) &&
        !(behindCe && ce.sig && behindCe.sig && shownSig && fcSigExact(ce.sig, behindCe.sig) && !fcSigExact(ce.sig, shownSig))) {      // 後ろ／先のコマの画が入ったキャッシュは初期位置合わせ中でも使わない
      const img = fcDecodedSync(targetIdx) || await fcDecode(targetIdx);
      if (gen !== previewGen || seq !== videoSeq) return { stale:true };
      if (img && paintCacheIdx(targetIdx, ce, img)) { initialAlignPending = false; return { verified:true, fromCache:true }; }      // 提示時刻確認済みのコマを描けた時点で位置合わせ待ちは終える。残すと以後のコマ送りが毎回静止画取得（新規要素の読み込み＋シーク＋提示待ち）になり、録画動画ではカクカクする。要素の古い画は描画ガードとシーク側の提示確認で引き続き防ぐ
    }
    const still = await captureStillAt(tt, seq, targetIdx, gen, true);
    if (gen !== previewGen || seq !== videoSeq) return { stale:true };
    if (still && still.idx === targetIdx) {
      paintSrc = { idx:still.idx, img:still.img, seq, scale:still.img.width / Math.max(1, S.vw), shift:still.shift, pt:still.pt, sig:still.sig, initial:true };
      shownIdx = still.idx; shownPt = still.pt; shownSig = still.sig; shownStale = false;
      previewT = previewTarget = tt;
      let painted = false;
      try { painted = paint(); updateTimeUI(); } catch (e) { console.error(e); }
      if (painted) { initialAlignPending = false; return { verified:true, fromCache:true }; }      // 上と同じ理由で、確認済み静止画で1コマ進めたら位置合わせ待ちは終える
    }
    return seekStep(fromIdx, n, gen);
  }
  let seekTt0 = null;
  if (Math.abs(n) === 1) {
    const r = await tryCacheStep(fromIdx, dir, targetIdx, gen);
    if (r.done) return r;
    seekTt0 = r.seekTt != null ? r.seekTt : null;
  }
  if (seekTt0 == null && typeof decodeVerifiedForFile === 'function' && decodeVerifiedForFile()) {
    // 高速復号で正確に取れる動画では、要素シーク（提示記録と画がずれ得る）より
    // 先に目標コマちょうどの画を確定する。取れなければ従来のシーク確認へ回す
    if (await paintExactStill(targetIdx, gen)) return { verified:true, fromCache:true };
    if (gen !== previewGen) return { stale:true };
  }
  const startSig = shownSig;
  let r = await seekStep(fromIdx, n, gen, seekTt0);
  // 重複コマが疑われる動画では、シークで画が変わらないまま数字だけ進んだ場合に
  // 画が変わるまで同じ向きへ進める（キャッシュ未構築時の保険。静止場面を
  // 飛ばさないよう、重複の疑いがある場合だけ行う）
  for (let g = 0; S.dupSuspected && Math.abs(n) === 1 && r && r.verified && !r.stale && g < 4 &&
       startSig && shownSig && fcSigExact(shownSig, startSig); g++) {
    r = await seekStep(shownIdx, n, gen);
  }
  return r;
}
async function showSeek(tt, gen){      // スライダー等の通常シーク：最新の指示位置を描き、表示コマ番号をそのコマに合わせる
  const fps = fpsNow(), idx = fcIdxOf(tt);
  if (srcIsMjpeg()) {      // JPEG方式：登録済みJPEGフレームから直接表示する（動画要素へ落とさない）
    const eM = FC.map.get(idx);
    if (eM && eM.seq === videoSeq) {
      const imgM = fcDecodedSync(idx) || await fcDecode(idx);
      if (gen !== previewGen) return { stale:true };
      if (imgM && paintCacheIdx(idx, eM, imgM)) { previewT = previewTarget = tt; updateTimeUI(); return { verified:true, fromCache:true, tt }; }
    }
    if (await paintExactStill(idx, gen)) { previewT = previewTarget = tt; updateTimeUI(); return { verified:true, fromCache:true, tt }; }
    if (gen !== previewGen) return { stale:true };
    shownStale = true; updateTimeUI();
    return { verified:false, fromCache:false, tt };
  }
  if (initialAlignPending) {
    const ce = FC.map.get(idx);      // 提示時刻が一致するキャッシュコマは位置合わせ未完了でも使える（静止画取得の遅さを避ける）
    if (ce && ce.seq === videoSeq && !entryIsBlack(ce) && ce.pt != null && (ce.dup || Math.abs(ce.pt - idx / fps) <= 0.9 / fps) && (ce.kind === 'fast' || sigFarMatchIdx(ce.sig, idx, false) == null)) {
      const img = fcDecodedSync(idx) || await fcDecode(idx);
      if (gen !== previewGen) return { stale:true };
      if (img && paintCacheIdx(idx, ce, img)) { initialAlignPending = false; previewT = previewTarget = tt; updateTimeUI(); return { verified:true, fromCache:true, tt }; }
    }
    // コマ送りと同じ理由で、位置合わせ未確認の間は要素の画を描かず、指示コマ
    // ちょうどの静止画を控えて描く。控えられなければ、番号・スライダーだけ進めず
    // 通常シークへ回す（描画ガードと正確なコマの取り直しは通常経路側でも効く）
    const seq = videoSeq;
    const still = await captureStillAt(idxCenter(idx), seq, idx, gen, true);
    if (gen !== previewGen || seq !== videoSeq) return { stale:true };
    if (still && still.idx === idx) {
      paintSrc = { idx:still.idx, img:still.img, seq, scale:still.img.width / Math.max(1, S.vw), shift:still.shift, pt:still.pt, sig:still.sig, initial:true };
      shownIdx = still.idx; shownPt = still.pt; shownSig = still.sig; shownStale = false;
      previewT = previewTarget = tt;
      let painted = false;
      try { painted = paint(); updateTimeUI(); } catch (e) { console.error(e); }
      if (painted) { initialAlignPending = false; return { verified:true, fromCache:true, tt }; }
    }
    // 静止画を控えられなくても初期位置合わせガードは外さない。下の通常シークへ進み、
    // 描画ガードと正確なコマの取り直しで古い画（フィニッシュ等）を出さない
    // （2026-12-16 全体再検証。showStep と同じ方針に揃える）
  }
  const entry = FC.map.get(idx);
  if (entry && entry.seq !== videoSeq) fcDeleteEntry(idx);      // 前の動画のコマはスライダー表示でも描かない
  if (entry && entryIsBlack(entry)) fcDeleteEntry(idx);      // 黒いまま保存されたコマはスライダー表示でも描かず、シークで取得し直す
  if (entry && entry.kind !== 'fast' && sigFarMatchIdx(entry.sig, idx, false) != null) fcDeleteEntry(idx);      // 高速復号由来（重複スロット含む）は捨てない      // 先／後のコマの画が入ったキャッシュはスライダー表示でも描かない
  if (entry && entry.seq === videoSeq && !entryIsBlack(entry) && (entry.kind === 'fast' || sigFarMatchIdx(entry.sig, idx, false) == null) && (entry.dup || entry.pt == null || Math.abs(entry.pt - idx / fps) <= 0.9 / fps)) {
    const img = fcDecodedSync(idx) || await fcDecode(idx);
    if (gen !== previewGen) return { stale:true };
    if (img && paintCacheIdx(idx, entry, img)) {
      previewT = previewTarget = tt;      // スライダーの位置は指示時刻のままにする（表示コマ番号は idx）
      updateTimeUI();
      return { verified: entry.pt != null, fromCache:true, tt };
    }
    if (img) fcDeleteEntry(idx);      // 描けなかったキャッシュは使わず、下のシークで取り直す
  }
  paintSrc = null; previewT = previewTarget = tt;
  try { await seek(tt, video, 1500); } catch (e) { console.error(e); }      // ドラッグ追随のためシーク待ちに上限を付ける
  if (gen !== previewGen) return { stale:true };
  // 目的の時刻のフレームが実際に表示されてから描く。次の指示が来ている場合は待ちを短くし、
  // 途中位置も描いてから次へ進む（描画を破棄すると、押し直したときに画が変わらないまま
  // 次の目標だけが描かれて大きく移動して見える）
  let info = await framePresentedInfo(video, tt, (previewNext !== null || stepQueue.length) ? 250 : 700, false);
  // 提示が確認できず、次の指示も無い場合は、目的の画が実際に提示されるまで待つ。
  // 読み込み完了直後は解析でフィニッシュ付近までシークした要素を開始位置へ戻す
  // シークになり、iPad では提示まで1秒以上かかることがある。ここで見切って描くと、
  // 要素に残ったフィニッシュの画が最初に表示される
  // （2026-12-14 参考動画A-f.MOV）。
  // ただし待つ間に同じ位置へ再シークしてはいけない：シーク進行中の currentTime
  // 代入は WebKit でシークを最初からやり直しにし、提示がいつまでも来なくなる
  // （20.06 で再シークを繰り返したため、読み込み直後が補助線だけの真っ黒な画面に
  // なった悪化報告）。再シークするのは、シークが終わっているのに位置が目的から
  // 大きく離れている場合だけにする。次の指示が来たら即座に打ち切ってそちらを
  // 処理するので、スライダー・キーの反応は落とさない。上限（約8秒）まで確認
  // できなければ見切り、描画側の古い画ガードと落ち着き確認で直す
  const seekDeadline = Date.now() + 8000, waitStart = Date.now();
  let woke = false;
  while (!info.ok && gen === previewGen && previewNext === null && !stepQueue.length && Date.now() < seekDeadline && ('requestVideoFrameCallback' in video)) {      // 提示確認が無い環境では待ち続けずシーク完了で描く（空回りで固まらない）
    previewBusyAt = Date.now();      // 提示待ちは正常な処理中として扱い、見捨て判定で別ループと競合させない
    // シークが終わっていて現在位置が目的付近にあっても、提示時刻が確認できるまでは
    // 現在の画を描かない。要素の画がまだ古い位置（フィニッシュ等）のままのことが
    // あり、「安定したら画も目的位置のはず」という推測で描くとそれを表示してしまう
    // （2026-12-14 20:21 実機報告）。読み込み直後の初期表示は提示確認済みの
    // 静止画（showInitialStill）で出すため、ここは確認が取れるまで待つだけでよい
    if (!woke && Date.now() - waitStart > 1500) {
      // 一時停止中のシークでは新しいフレームが提示されないことがある（iPad の
      // 復帰時と同じ。js/12 wake 参照）。少し先へ寄せて一度再生し、止めて
      // 目的位置へ戻すことでデコーダを起こす。キャンバスはこの間描き直さない
      // ので、再生の動きが画面に出ることはない。次の指示が来ていれば行わない
      woke = true;
      try {
        await seek(Math.min(S.dur - 0.06, tt + 0.04), video);
        if (gen !== previewGen || previewNext !== null || stepQueue.length) break;
        const pr = video.play(); if (pr) await Promise.race([pr, sleep(700)]);
        if (playing || gen !== previewGen || previewNext !== null || stepQueue.length) break;      // 待つ間に通常再生・新しい指示が始まっていたら、止めたりシークしたりしない
        video.pause();
        await seek(tt, video);
      } catch (e) {}
      if (gen !== previewGen) return { stale:true };
      info = await framePresentedInfo(video, tt, 500, false);
      continue;
    }
    if (!video.seeking && Math.abs(video.currentTime - tt) > 1.5 / fps) {
      try { await seek(tt, video); } catch (e) { console.error(e); }
      if (gen !== previewGen) return { stale:true };
    }
    info = await framePresentedInfo(video, tt, 500, false);
  }
  if (gen !== previewGen) return { stale:true };
  const pt = info.pt != null ? info.pt : presentedOf(video);
  const ptOk = pt != null && Math.abs(pt - tt) <= 1.6 / fps;
  if (sigFarMatchIdx(fcSigOf(video), idx, true) != null) {      // 提示時刻は合っていても画が何コマも先／後なら、指示コマちょうどの静止画で描く
    if (await paintExactStill(idx, gen)) { previewT = previewTarget = tt; updateTimeUI(); return { verified:true, fromCache:true, tt }; }
    if (gen !== previewGen) return { stale:true };
    shownIdx = clampIdx(idx); shownPt = null; shownStale = true; previewT = previewTarget = tt; try { paint(); } catch (e) {} updateTimeUI();
    return { verified:false, fromCache:false, tt };
  }
  shownIdx = ptOk ? clampIdx(Math.floor(pt * fps + 1e-4)) : clampIdx(idx);
  shownPt = ptOk ? pt : null;
  shownSig = fcSigOf(video);
  let painted = false;
  try { painted = paint(false, true); updateTimeUI(); } catch (e) { console.error(e); }
  if (!painted) {
    // スライダーだけ目標へ進んで画が変わらない状態を残さない。指示コマちょうどの
    // 静止画、次にデコーダを起こしての再描画で取り直す
    if (await paintExactStill(idx, gen)) { previewT = previewTarget = tt; updateTimeUI(); return { verified:true, fromCache:true, tt }; }
    if (gen !== previewGen) return { stale:true };
    await recoverPreviewFrame(tt, () => gen !== previewGen || previewNext !== null || stepQueue.length);
    if (gen !== previewGen) return { stale:true };
    const pt2 = presentedOf(video), ptOk2 = pt2 != null && Math.abs(pt2 - tt) <= 1.6 / fps;
    shownIdx = ptOk2 ? clampIdx(Math.floor(pt2 * fps + 1e-4)) : clampIdx(idx);
    shownPt = ptOk2 ? pt2 : null; shownSig = fcSigOf(video); paintSrc = null; previewT = previewTarget = tt;
    try { painted = paint(false, true); updateTimeUI(); } catch (e) { console.error(e); }
    if (!painted) { shownStale = true; restoreGoodCanvas(); updateTimeUI(); return { verified:false, fromCache:false, tt }; }
    fcPredecode(shownIdx);
    return { verified:ptOk2, fromCache:false, tt };
  }
  if (!ptOk && inCritical(tt)) { if (await paintExactStill(idx, gen)) { previewT = previewTarget = tt; updateTimeUI(); return { verified:true, fromCache:true, tt }; } if (gen !== previewGen) return { stale:true }; }      // 重要区間では提示未確認のまま描けた画を目標コマとして確定しない
  if (ptOk && FC.cw && !FC.map.has(shownIdx)) fcCapture(video, shownIdx, document.createElement('canvas'), null, pt);
  fcPredecode(shownIdx);
  return { verified: ptOk, fromCache:false, tt };
}
async function captureStillAt(t, seq, exactIdx, gen, fast){      // JPEG方式ではJPEGフレームから直接控える（下の分岐）
  // exactIdx を指定した場合は、そのコマの表示区間内の提示時刻の画だけを受け入れる（コマ送りで1コマちょうど移動したことを保証するため）。fast はコマ操作中の取得で、待ち上限を短くして通常シーク確認へ早く回す      // 専用の動画要素で目的位置のコマを1枚だけ控える。受け入れるのは rVFC の提示時刻（mediaTime）が目的コマの範囲内にあると確認できた画だけなので、解析でシークしたフィニッシュ等の画が混入することはない。プレビュー要素の提示記録が凍っていても、こちらは新規要素で提示を取り直す
  if ((!S.url && !srcIsMjpeg()) || !S.vw || !S.vh) return null;
  const fps = fpsNow(), idx = clampIdx(fcIdxOf(t)), frameStart = idx / fps;
  if (srcIsMjpeg()) {
    const fi = mjpegFrameForIdx(exactIdx != null ? exactIdx : idx);
    if (fi < 0) return null;
    const sc0 = Math.min(1, 1920 / Math.max(S.vw, S.vh));
    const cv = document.createElement('canvas');
    cv.width = Math.max(2, Math.round(S.vw * sc0)); cv.height = Math.max(2, Math.round(S.vh * sc0));
    let gotStill = null;
    const got = await decodeAt([S.src.ptsSec[fi]], async (src, k, ptActual) => {
      if (src._gsaDecodeFailed) return;
      const cctx = cv.getContext('2d'); cctx.fillStyle = '#000'; cctx.fillRect(0, 0, cv.width, cv.height);
      cctx.drawImage(src, 0, 0, cv.width, cv.height);
      const sig = fcSigOf(cv);
      let shift = [0, 0];
      if (S.stab && S.stab.enabled && S.stab.ref && S.stab.ok) { try { const v = estShift(grabSmall(cv).g); shift = clampShift(v, S.stab.mxAll || 0, S.stab.myAll || 0); } catch (e) {} }
      gotStill = { img:cv, pt:ptActual, idx:exactIdx != null ? exactIdx : mjpegIdxOfFrame(fi), sig, shift, mean:sigMean(sig), far:false, exact:true };
    }, () => seq !== videoSeq || (gen != null && gen !== previewGen), { outW:cv.width, outH:cv.height, verifyEl:null });
    if (seq !== videoSeq) return null;
    return (got >= 1 && gotStill) ? gotStill : null;
  }
  if (exactIdx != null && frameFastAvailable() && !S.rtExport &&
      typeof decodeVerifiedForFile === 'function' && decodeVerifiedForFile() &&
      !(S.file && S.file.size > 250 * 1024 * 1024)) {
    // 向き確認済みの高速復号では、復号した画自体が提示時刻を持つため、要素の
    // 提示記録と画の対応を推測する必要がない。目標コマちょうどの画として確定できる
    try {
      const sc0 = Math.min(1, 1920 / Math.max(S.vw, S.vh));
      const cv = document.createElement('canvas');
      cv.width = Math.max(2, Math.round(S.vw * sc0)); cv.height = Math.max(2, Math.round(S.vh * sc0));
      let gotStill = null;
      const got = await decodeAt([idxCenter(idx)], async (src, k, ptActual) => {
        if (ptActual == null) return;
        const cctx = cv.getContext('2d'); cctx.fillStyle = '#000'; cctx.fillRect(0, 0, cv.width, cv.height);
        cctx.drawImage(src, 0, 0, cv.width, cv.height);
        const sig = fcSigOf(cv);
        let shift = [0, 0];
        if (S.stab && S.stab.enabled && S.stab.ref && S.stab.ok) { try { const v = estShift(grabSmall(cv).g); shift = clampShift(v, S.stab.mxAll || 0, S.stab.myAll || 0); } catch (e) {} }
        gotStill = { img:cv, pt:ptActual, idx:clampIdx(Math.floor(ptActual * fps + 1e-4)), sig, shift, mean:sigMean(sig), far:false, exact:true };
      }, () => seq !== videoSeq || (gen != null && gen !== previewGen), { outW:cv.width, outH:cv.height, verifyEl:null });
      if (seq === videoSeq && got >= 1 && gotStill && gotStill.idx === exactIdx && !(gotStill.mean != null && gotStill.mean < 2)) return gotStill;
    } catch (e) {}
    if (seq !== videoSeq) return null;
  }
  const el = document.createElement('video');
  el.muted = true; el.playsInline = true; el.preload = 'auto'; el.src = S.url;
  // 画面に置いていない動画要素では提示確認（rVFC）が発火しない環境がある
  // （書き出しの連続取り込みで作業用要素を置いているのと同じ理由）。置かないと
  // 静止画を控えられず従来のシーク表示へ落ち、iPad では解析でシークした
  // フィニッシュ付近の画が最初に表示されてしまう（2026-12-14 20:38 実機報告。
  // 20.25 の静止画方式でも最終フレーム近くが表示された）。見えない大きさで置く
  el.style.cssText = 'position:fixed;left:0;bottom:0;width:160px;height:90px;opacity:0.01;pointer-events:none';
  document.body.appendChild(el);
  const sc = Math.min(1, 1920 / Math.max(S.vw, S.vh));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(2, Math.round(S.vw * sc)); canvas.height = Math.max(2, Math.round(S.vh * sc));
  const draw = pt => {
    try {
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#000'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(el, 0, 0, canvas.width, canvas.height);
    } catch (e) { return null; }
    const sig = fcSigOf(canvas);
    const farIdx = sigFarMatchIdx(sig, clampIdx(Math.floor(pt * fps + 1e-4)), true);      // 提示時刻は目的コマでも画が何コマも先／後なら、まず取り直しへ回す。判定の根拠になったキャッシュが誤っている場合に備え、そのキャッシュは捨てて次の試行で判定し直す
    if (farIdx != null) fcDeleteEntry(farIdx);
    let shift = [0, 0];
    if (S.stab && S.stab.enabled && S.stab.ref && S.stab.ok) {      // スタビライズ有効時は、この静止画自身からずらし量を測る（プレビュー要素はまだフィニッシュ付近にいることがあるため、その画で測ってはいけない）
      try { const v = estShift(grabSmall(canvas).g); shift = clampShift(v, S.stab.mxAll || 0, S.stab.myAll || 0); } catch (e) {}
    }
    return { img:canvas, pt, idx:clampIdx(Math.floor(pt * fps + 1e-4)), sig, shift, mean:sigMean(sig), far:farIdx != null };
  };
  let farFallback = null;      // 別コマ判定で見送ったが提示時刻は目的コマで確認できた画（取り直しでも取れない場合の逃げ道）
  const heartbeat = setInterval(() => { if (gen == null || gen === previewGen) previewBusyAt = Date.now(); }, 500);      // 読み込み・提示待ちの間も処理中であることを示し、表示ループ見捨てで並行シーク・並行取得にならないようにする
  try {
    await new Promise(res => { el.onloadeddata = res; el.onerror = res; setTimeout(res, fast ? 2500 : 10000); });
    if (seq !== videoSeq || el.videoWidth !== S.vw || el.videoHeight !== S.vh) return null;
    for (let attempt = 0; attempt < 3; attempt++) {
      previewBusyAt = Date.now();      // 静止画取得の待ち中も表示ループ見捨て対象にしない
      if (seq !== videoSeq) return null;
      let still = null;
      if (attempt === 0) {
        // まず一時停止のままシークして提示を確認する。提示確認の登録はシークより
        // 先に行う（シーク完了後に登録すると、一時停止中は提示が済んだ後で
        // 次の提示が来ず、確認できないまま時間切れになる環境がある）
        const infoP = framePresentedInfo(el, t, fast ? 1500 : 4000, false);
        try { await seek(t, el, fast ? 1500 : 3000); } catch (e) {}
        if (seq !== videoSeq) return null;
        const info = await infoP;
        if (info.ok && info.pt != null && (exactIdx != null ? (info.pt >= frameStart - 0.001 && info.pt < frameStart + 1 / fps) : Math.abs(info.pt - frameStart) <= 2.5 / fps)) still = draw(info.pt);
      } else {
        // 一時停止では提示確認が発火しない環境向け：目的コマの少し手前から再生し、
        // 提示時刻が目的コマに入った瞬間にその画を控えて止める。再生の動きは
        // 画面には出さない（専用要素は表示していない）
        try { await seek(Math.max(0, frameStart - 0.3), el, fast ? 1500 : 3000); } catch (e) {}
        if (seq !== videoSeq) return null;
        still = await new Promise(res => {
          let done = false;
          const fin = v => { if (!done) { done = true; try { el.pause(); } catch (e) {} res(v); } };
          const cb = (now, meta) => {
            if (done) return;
            if (seq !== videoSeq) return fin(null);
            const pt = meta && meta.mediaTime;
            if (pt != null && pt >= frameStart - 0.001) {
              if (exactIdx != null ? pt < frameStart + 1 / fps : pt - frameStart <= 2.5 / fps) return fin(draw(pt));      // 目的コマ（高fpsで間引かれた場合は直後のコマ）を控える。表示コマ番号は実際の提示時刻から数える
              return fin(null);      // 目的コマを大きく過ぎたら受け入れない（別位置の画を初期表示にしない）
            }
            try { el.requestVideoFrameCallback(cb); } catch (e) { fin(null); }
          };
          if (!('requestVideoFrameCallback' in el)) return fin(null);
          try { el.requestVideoFrameCallback(cb); } catch (e) { return fin(null); }
          el.playbackRate = Math.min(1, 30 / fps);      // 高fpsでは目的コマを飛ばさないよう低速で提示させる
          const pr = el.play(); if (pr) pr.catch(() => fin(null));
          setTimeout(() => fin(null), fast ? 2000 : 6000);
        });
      }
      if (still && still.far && !(still.mean != null && still.mean < 2)) farFallback = still;      // 別コマ判定の画はまず取り直すが、控えは残す
      else if (still && !(still.mean != null && still.mean < 2)) return still;      // 平均2未満は取得失敗の黒の可能性があるため取り直す。最後まで黒い場合は下でそのまま返す（本当に暗い場面を初期表示できない状態にしない）
      if (still && !still.far && attempt === 2) return still;
    }
    return exactIdx != null ? null : farFallback;      // コマ操作の正確なコマ取得では、別コマと判定した画を逃げ道で受け入れない（受け入れると数字は1だけ進むのに画が何コマも飛ぶ／戻る）。初期表示等の通常取得だけ、提示時刻で確認できた画を受け入れて表示を止めない
  } catch (e) { return null; }
  finally { clearInterval(heartbeat); try { el.pause(); el.removeAttribute('src'); el.load(); el.remove(); } catch (e) {} }      // 控えたら専用要素のデコーダを手放し、画面からも取り除く（プレビュー要素の提示・キャッシュ構築と競合させない）
}
function sigMeanDiff(a, b){      // 画の署名（32×18の輝度）の平均差。同じコマならごく小さい
  if (!a || !b || a.length !== b.length) return null;
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
  return sum / a.length;
}
let alignToken = 0;
async function alignInitialStill(t, stillSrc, seq){ if (srcIsMjpeg()) { initialAlignPending = false; return; }      // JPEG方式は位置合わせ不要
  // 初期表示の静止画を出している間に、プレビュー要素を開始位置へ合わせる。提示時刻で確認できてから通常描画へ切り替える。確認できない間は静止画を出し続ける（真っ黒にもフィニッシュにもならない）
  if (previewBusy || previewNext !== null || stepQueue.length) {      // コマ操作の処理中（showStep/showSeek の中）から呼ばれた場合は、ループ終了後に改めて試みる。即終了すると位置合わせ未完了が残り、以後のコマ送りが毎回静止画取得になる
    setTimeout(() => { if (seq === videoSeq && initialAlignPending && paintSrc === stillSrc) alignInitialStill(t, stillSrc, seq); }, 350);
    return;
  }
  const token = ++alignToken;      // 複数が同時に走って互いにシークし合わないよう、最新の1つだけを有効にする
  if (playing || playStarting) return;      // ユーザー操作が始まっていたら要素をシークし直さない
  try { await seek(t, video); } catch (e) { return; }
  // 提示時刻の報告だけでは切り替えない。iPad では提示時刻が目的位置を報告しても
  // 要素の画自体は解析でシークしたフィニッシュ付近のままのことがあり、そのまま
  // 通常描画へ切り替えると最終フレーム近くが表示されてしまう
  // （2026-12-14 20:38 実機報告）。要素の画が静止画とほぼ一致することを
  // 署名で確認できてから切り替え、一致しない間は静止画を出し続けて待つ
  for (let i = 0; i < 16; i++) {
    const info = await framePresentedInfo(video, t, 500, false);
    if (seq !== videoSeq || token !== alignToken) return;
    if (playing || playStarting || S.rtExport || previewBusy || previewNext !== null || stepQueue.length) return;      // ユーザーの操作が始まっていたら、その表示を上書きしない（再生開始待ち中も含む。開始位置への再シークと競合させない）
    if (paintSrc !== stillSrc || shownIdx !== stillSrc.idx || previewTarget !== t) return;      // 静止画が既に別の表示へ替わっていたら触らない
    if (info.ok && info.pt != null) {
      const sig = fcSigOf(video), diff = sigMeanDiff(sig, stillSrc.sig);
      if (diff != null && diff < 3) {
        paintSrc = null; shownPt = info.pt; shownSig = sig; shownStale = false; initialAlignPending = false;      // 要素の画が確認済み静止画と一致したので、以降は通常描画・通常コマ送りに戻す
        try { paint(); updateTimeUI(); } catch (e) { console.error(e); }
        return;
      }
    }
    await sleep(500);
    if (seq !== videoSeq || paintSrc !== stillSrc) return;
    if (i === 7 && !video.seeking) { try { await seek(t, video); } catch (e) { return; } }      // 半分待っても画が追いつかなければ、一度だけシークし直す（繰り返すと提示が来なくなるため一度だけ）
  }
  // 確認できなければ位置合わせ未完了のまま固定せず、通常経路へ戻す（以後のコマ送りが
  // 毎回静止画取得になって遅くなるのを防ぐ。描画側ガードは残る）
  if (seq === videoSeq && token === alignToken && paintSrc === stillSrc) initialAlignPending = false;
}
async function showInitialStill(t){
  const op0 = userOpSeq;      // 読み込み完了・復元直後の初期表示。解析はプレビュー要素をフィニッシュ付近までシークしており、iPad では開始位置へ戻すシークの提示が遅れたり提示記録が凍ったりするため、要素の現在の画や提示記録の推測では「フィニッシュ表示」と「真っ黒」の間を振動した（2026-12-14 20:03〜20:23 の実機報告）。初期表示は提示時刻を確認して控えた静止画で出し、表示コマ番号・スライダーは開始位置に固定する。コマ送りはこの静止画のコマ番号を基準にする（syncShown）ため、最終フレーム付近へ飛ぶこともない
  const seq = videoSeq;
  const still = await captureStillAt(t, seq);
  if (seq !== videoSeq || op0 !== userOpSeq) return { stale:true };      // 取得中にユーザーが操作していたら開始位置へ上書きしない
  if (!still) { initialAlignPending = false; return showAt(t); }      // 静止画を控えられなかった場合だけ従来のシーク表示に回す（描画側ガードで古い画は出さない）
  paintSrc = { idx:still.idx, img:still.img, seq, scale:still.img.width / Math.max(1, S.vw), shift:still.shift, pt:still.pt, sig:still.sig, initial:true, kind:srcIsMjpeg() ? 'mjpeg' : null };
  shownIdx = still.idx; shownPt = still.pt; shownSig = still.sig; shownStale = false; stalePt = null; stalePtN = -1; initialAlignPending = !srcIsMjpeg();      // JPEG方式は位置合わせ不要。MP4は要素の画が静止画と一致するまでは未確認として扱い、その間のコマ送り・シークも静止画で描く
  previewT = previewTarget = t;
  if (srcIsMjpeg()) {
    fcEnsure();
    setPhase('初回再生の準備中…', 0.98, '開始位置から先のコマを復号しています。終わり次第、表示します。');
    await fcPredecodeInitial(still.idx);      // 初期表示時点で開始位置から先読み分＋重要区間を復号済みにし、初回再生で止まらないようにする
    if (seq !== videoSeq || op0 !== userOpSeq) return { stale:true };
    fcResumeAt = 0;
    try { fitView(); paint(); updateTimeUI(); } catch (e) { console.error(e); }
    return { verified:true, fromCache:true, tt:t };
  }
  fcResumeAt = Date.now() + 3000;      // プレビュー要素の位置合わせと競合しないよう、キャッシュ構築の開始は少し遅らせる（再開はタイマーの描画で行う）
  try { fitView(); paint(); updateTimeUI(); } catch (e) { console.error(e); }
  fcPredecodeAhead(still.idx);      // 従来MP4でも、構築済み分は開始位置から先読み分＋重要区間を復号済みにして初回再生の止まりを減らす（構築順・待機方針は変えない）
  alignInitialStill(t, paintSrc, seq);      // 待たずに裏で合わせる。進捗表示は呼び出し側が消す
  return { verified:true, fromCache:true, tt:t };
}
async function previewLoop(gen){
  const seq = videoSeq;
  let last = null;
  const loopStart = Date.now();
  const heartbeat = setInterval(() => { if (gen === previewGen && Date.now() - loopStart < 20000) previewBusyAt = Date.now(); }, 500);      // 静止画取得・提示待ちが長くても、正常な処理中は見捨てて並行ループを始めない（並行シークで画が変わらず、スライダーだけ遅れて付いてくる経路を塞ぐ）。20秒を超えた異常時だけ従来の見捨てに戻す
  try {
    while (gen === previewGen && seq === videoSeq) {
      if (playing) { stepQueue.length = 0; previewNext = null; stepTargetIdx = null; break; }      // 再生が始まっていたら古い指示を処理しない
      if (S.rtExport) { stepQueue.length = 0; previewNext = null; stepTargetIdx = null; break; }      // 書き出しが始まったら未処理のコマ操作は行わない（同じ動画要素を競合させない）
      if (stepQueue.length) {
        const n = stepQueue.shift();
        previewStepDir = Math.sign(n);
        let r;
        const beforeIdx = shownIdx;
        try { r = await showStep(n, gen); } catch (e) { console.error(e); r = { verified:false }; }
        if (r && !r.stale && !r.verified && shownIdx === beforeIdx && stepTargetIdx != null && stepTargetIdx !== shownIdx && gen === previewGen) {      // 例外・復号待ちの差し替え等で表示コマが進まなかった指示は、押した回数を失わないよう1回だけ再試行する（先頭・末尾でこれ以上移動できない場合は stepTargetIdx が表示コマと一致するため再試行しない）
          try { r = await showStep(n, gen); } catch (e) { console.error(e); r = { verified:false }; }
        }
        if (r && r.stale) { if (seq === videoSeq && gen === previewAbandonedGen) { stepQueue.unshift(n); ensurePreviewLoop(); } return; }      // 見捨てられたループの分だけキューへ戻し、新しいループが処理する（押した回数を失わない）。再生開始・書き出しで取り消された指示は復活させない
        last = { kind:'step', tt: previewTarget, verified: !!(r && r.verified), fromCache: !!(r && r.fromCache) };
        // 連打の残り分を含めた最終目標コマ番号を、実際の表示コマ番号から数え直す
        // （重複格子の飛ばしやfps学習で格子が変わっても、残りの回数分だけ移動する）
        stepTargetIdx = stepQueue.length ? clampIdx(shownIdx + stepQueue.reduce((a, b) => a + b, 0)) : null;
        updateDiagArrow();      // 重複格子の飛ばし等で表示コマが最終目標と違うまま描かれた場合も、完了後は「コマ数→コマ数」を残さない
      } else if (previewNext !== null) {
        const tt = previewNext; previewNext = null; previewStepDir = 0;
        let r;
        try { r = await showSeek(tt, gen); } catch (e) { console.error(e); r = { verified:false, tt }; }
        if (r && r.stale) { if (seq === videoSeq && gen === previewAbandonedGen && previewNext === null && !stepQueue.length) { previewNext = tt; ensurePreviewLoop(); } return; }      // 見捨ての場合だけ再投入する。取り消されたシーク指示は復活させない
        last = { kind:'seek', tt, verified: !!(r && r.verified), fromCache: !!(r && r.fromCache) };
      } else break;
      previewBusyAt = Date.now();
      if (!stepQueue.length && previewNext === null && S.badKeys && last && !last.verified) {
        // キーフレーム位置表が無い動画で確認できなかった場合だけ、再生しながら進む方式で
        // 正確に止め直す。確認済みのコマでは行わない（止め直しが行き過ぎると、
        // 次のコマ操作の基準が画面の画とずれて大きく移動する一因になる）
        await playForwardTo(last.tt, () => gen !== previewGen || seq !== videoSeq || stepQueue.length > 0 || previewNext !== null);
        if (gen !== previewGen || seq !== videoSeq) return;
        if (!stepQueue.length && previewNext === null) {
          const pt = presentedOf(video), fps = fpsNow();
          if (pt != null && Math.abs(pt - last.tt) <= 1.6 / fps) { shownIdx = clampIdx(Math.floor(pt * fps + 1e-4)); shownPt = pt; shownSig = fcSigOf(video); paintSrc = null; }
          else shownPt = null;      // 止め直しでも確認できなかった場合は未確認として残し、次のコマ操作の前に実際の提示コマから数え直す
          previewT = last.tt;
          try { paint(false, true); updateTimeUI(); } catch (e) { console.error(e); }      // 止め直して提示時刻を確認した画なので、コマ操作処理中の背景描画ガードでは見送らない
          previewBusyAt = Date.now();
        }
      }
    }
    if (gen === previewGen && last && last.kind === 'seek' && !last.fromCache && previewNext === null && !stepQueue.length) {
      scheduleSettleCheck(last.tt);      // 最初のフレームだけずらし量が外れ値になることがあるため、落ち着いてから推定し直す。キャッシュ表示時・コマ操作時は動画要素を動かす必要がないため行わない
    }
  } finally {
    clearInterval(heartbeat);
    if (gen === previewGen) { previewBusy = false; previewLoopPromise = null; if (!stepQueue.length) stepTargetIdx = null; updateDiagArrow(); }
  }
}
function ensurePreviewLoop(){
  if (previewBusy && Date.now() - previewBusyAt < 4000) return previewLoopPromise;     // 処理中のループがキュー・次の指示を拾う。4秒以上たっても終わらない古い処理があれば、見捨てて新しく始める（キー・スライダーが必ず効くことを最優先する）
  if (previewBusy) previewAbandonedGen = previewGen;      // 見捨てによる世代交代であることを記録する（古い指示の再投入はこの場合だけ）
  previewGen++;
  const gen = previewGen;
  previewBusy = true; previewBusyAt = Date.now();
  previewLoopPromise = previewLoop(gen);
  return previewLoopPromise;
}
function enqueueStep(n){
  userOpSeq++; playRecoverGen++; playRecovering = false; playGen++; playStarting = false; syncPlayBtn();      // 開始待ち中のコマ操作は再生開始を取り消す（競合防止）      // ユーザーのコマ操作が来たら、コマ落ち復帰後の自動再開はしない
  if (S.rtExport) return Promise.resolve();                              // 実時間の書き出し中だけは、同じ動画要素を使っているため動かさない
  playEnded = false;      // コマ操作で位置を動かしたら「終わりまで再生した」状態ではなくなる（次の再生はその位置から）
  if (playing) { stopPlay(); if (!(paintSrc && paintSrc.idx === shownIdx)) { shownIdx = clampIdx(fcIdxOf(previewT)); shownPt = srcIsMjpeg() ? ((FC.map.get(shownIdx) || {}).pt != null ? FC.map.get(shownIdx).pt : null) : presentedOf(video); shownSig = null; } }      // キャッシュ再生からの停止では表示中コマの番号・提示時刻をそのまま基準にする（動画要素の提示記録は止まった位置のもの）
  fcResumeAt = 0; fcEnsure(); fcPauseForOperation(800);      // キャッシュ構築を始め、シーク構築だけ止める（高速復号構築は続けて、コマ送り中にキャッシュをそろえる。初期表示直後の構築開始遅延も、操作が始まったら待たない）
  if (settleTimer) { clearTimeout(settleTimer); settleTimer = null; } settleToken++;      // 前のコマの落ち着き確認を止める（その再シークと新しいシークが競合すると、古いフレームが描かれて前後して見える）
  noteStepFitFreeze();      // コマ送りの最中は表示サイズを変えない
  if (stepTargetIdx == null) {      // キュー残留時も目標番号が無ければ現在位置から数え直す（null のまま加算して先頭付近へ寄らない）
    if (previewNext !== null || (previewBusy && previewStepDir === 0)) {
      stepTargetIdx = clampIdx(fcIdxOf(previewTarget));      // スライダー等の指示が処理中・待機中なら、その指示位置のコマを基準にする（処理が終わってからコマ操作が続く）
    } else {
      syncShown();
      stepTargetIdx = shownIdx;
    }
  }
  stepTargetIdx = clampIdx(stepTargetIdx + n);
  { const b = playBounds(); stepTargetIdx = Math.min(Math.max(stepTargetIdx, fcIdxOf(b[0])), fcIdxOf(b[1])); }      // ワンスイングでは区間外へコマ送り・コマ戻ししない（スライダー範囲と画を食い違わせない）
  previewTarget = idxCenter(stepTargetIdx);
  previewStepDir = Math.sign(n);
  stepQueue.push(n);
  updateTimeUI();      // 処理完了を待たず、スライダーを最終目標コマへ即座に合わせる
  updateDiagArrow();      // 診断行にも目標コマ（→目標）を即座に表示する。ただし画面全体は描き直さない：指示時点では動画要素に前の位置・シーク先の画が残っており、提示時刻の報告が表示コマに合っていても画自体が何コマも先／後のことがあるため、再描画すると「コマ数→コマ数」の表示と同時に画だけ飛ぶ／戻る（2026-12-17 報告）。画は確認できた目標コマだけを処理側で描く
  return ensurePreviewLoop();
}
async function showAt(t, stepDir, opts){
  const internal = !!(opts && opts.recoverToken != null && opts.recoverToken === playRecoverGen && playRecovering);      // 内部指示は引数で渡す。グローバル真偽値だと、復帰中に来たユーザーのスライダー操作まで内部指示と誤認して自動再開が復活する
  if (!internal) { userOpSeq++; cancelPlayAsync(); syncPlayBtn(); }      // 開始待ち中のシーク指示は再生開始を取り消す      // ユーザーのシーク指示が来たら、コマ落ち復帰後の自動再開はしない（復帰自身の表示は playRecoverInternal で除く。以前は復帰中かどうかで判定していたため、復帰中のスライダー操作でも自動再開が残った）
  if (S.rtExport) return;                              // 実時間の書き出し中だけは、同じ動画要素を使っているため動かさない
  if (stepDir) return enqueueStep(stepDir);
  playEnded = false;      // スライダー等で位置を動かしたら「終わりまで再生した」状態ではなくなる（次の再生はその位置から）
  if (playing) stopPlay();
  fcResumeAt = 0; fcEnsure(); fcPauseForOperation(800);      // キャッシュ構築を始め、シーク構築だけ止める（高速復号構築は続ける）
  if (settleTimer) { clearTimeout(settleTimer); settleTimer = null; } settleToken++;      // 前のコマの落ち着き確認を止める
  t = clampTimeToRangeMode(t);      // ワンスイングでは区間外の位置を表示しない（スライダー範囲と画を食い違わせない）
  stepQueue.length = 0; stepTargetIdx = null; previewStepDir = 0;      // スライダー等の新しい指示が来たら、未処理のコマ操作は取り消す（古いコマ操作が後から表示を動かさない）
  previewNext = t; previewTarget = t;                    // 最後に指示された位置（スライダーの連続入力は最新の位置だけ処理する）
  updateTimeUI();      // 処理完了を待たず、スライダーを指示位置へ即座に合わせる
  return ensurePreviewLoop();
}
function stepFrames(n){
  if (!S.analyzed) return;
  enqueueStep(n);
}
let playRecovered = new Set();      // 再生中に飛ばされて戻して表示した重要区間のコマ（同じコマで何度も止まらないため）
function finishPlayback(endT){ playEnded = true; previewT = previewTarget = endT; stopPlay(); paint(); updateTimeUI(); }      // 区間の終わりに達したときの後始末は経路によらずこれだけ（次にBを押したら先頭から）
function missedCritical(lastIdx, idxNow){      // lastIdx の次から idxNow の手前までに飛んだ重要区間のコマ（復帰済みは除く）。キャッシュ／動画どちらの経路でも判定はこれだけ
  const list = [];
  for (let mi = lastIdx + 1; mi < idxNow; mi++) {
    if (!inCritical(idxCenter(mi)) || playRecovered.has(mi)) continue;
    // 重複スロット（実コマが無い格子番号）は飛んだコマではない。格子59.94fps・
    // 実コマ約37.6fpsの録画では提示のたびに番号が1〜2進むため、重複スロットを
    // 復帰対象にするとダウンスイング〜インパクトで400msの停止を繰り返し、
    // 書き出しは滑らかなのにアプリ内再生だけギクシャクする
    // （画面収録 2026-12-17 10.16.10.mov：飛4・復4・間隔最大467ms）
    const e = FC.map.get(mi);
    if (e && e.seq === videoSeq && e.dup) continue;
    if (e && e.pt != null) {
      const a = FC.map.get(lastIdx), b = FC.map.get(idxNow);
      if ((a && a.pt != null && Math.abs(e.pt - a.pt) <= 1e-4) || (b && b.pt != null && Math.abs(e.pt - b.pt) <= 1e-4)) continue;      // 前後の表示コマと同じ実コマなら、見せ直す画は無い
    }
    list.push(mi);
  }
  return list;
}
function playStartAlive(gen0){      // 開始処理の世代が現行か。取り消されていたら開始待ち表示だけ戻して偽を返す（新しい再生の状態には触れない）
  if (gen0 === playGen && !playing) return true;
  if (gen0 === playGen) { playStarting = false; syncPlayBtn(); }
  return false;
}
async function playVideoElement(isCurrent){      // 動画要素の再生開始と、開始待ち中に止められた場合の後始末（通常開始・復帰再開で共通）
  // play() の約束が戻ってこない環境でも再生処理全体を止めない。約束を待ち続けると
  // 描画ループ（tick）が始まらず、再生中の表示のまま画が凍る。上限で見切って先へ進み、
  // 実際に再生できているかは tick 側の停止判定（開始直後の猶予付き）で見る
  for (let attempt = 0; attempt < 2; attempt++) {
    try { await Promise.race([video.play(), sleep(1200)]); break; }
    catch (e) {
      if (!isCurrent() || !playing) return false;      // 停止操作で中断された場合は再試行しない
      if (attempt === 1) { playing = false; syncPlayBtn(); return false; }
      await sleep(300);      // シーク直後の一時的な失敗は、少し待って一度だけ試し直す（失敗したまま終わると、最後の画のまま再生ボタンが効かないように見える）
      if (!isCurrent() || !playing) return false;
    }
  }
  if (!isCurrent() || !playing) { if (!playing) { try { video.pause(); } catch (e) {} } return false; }      // 停止→再開で始まった新しい再生の要素は止めない
  return true;
}
/* ---- 通常速度の再生（セットアップ〜フィニッシュの範囲） ---- */

/* ---- フレームキャッシュ再生 ----
   スライダーをつまんで動かす表示（フレームキャッシュの画）は実機で滑らかなのに、
   動画要素の通常再生だけカクカクする報告が続いた（2026-12-16 参考動画D-b-SW.mp4／
   参考動画D-f-SW.mp4／参考動画B-f.MOV。描画軽量化でも直らなかった）。
   そこで、キャッシュが区間をほぼ覆っている場合は、再生もキャッシュのコマを順に
   表示する経路を主にする。動画要素のデコード・提示間隔に左右されず、重要区間
   （ダウンスイング〜インパクト）は全コマを順に表示し、復号が間に合わない場合は
   コマを飛ばさず時計をずらして待つ（わずかに遅くなるだけでコマ落ちしない）。
   キャッシュが不足する区間・60fps超・全区間モードでは従来の動画要素再生を使う */
function cacheEntryUsable(idx, fps){
  const e = FC.map.get(idx);
  if (e && e.kind === 'mjpeg') return e.seq === videoSeq;      // JPEGフレームはpts基準で登録済み（格子との差で使えない扱いにしない）
  return !!(e && e.seq === videoSeq && !entryIsBlack(e) && (e.dup || e.pt == null || Math.abs(e.pt - idx / fps) <= 0.9 / fps));      // 重複スロット（高速復号で確認済み）は提示時刻がスロット開始から離れていても、その時刻に表示される画として使える。数えないとキャッシュがそろわずキャッシュ再生に入れない
}
function cachePlayPossible(fps){ return (srcIsMjpeg() || fps <= 120) && !!FC.cw && !!FC.map.size; }      // JPEG方式はfps・区間モードによらず常にキャッシュ再生      // キャッシュ再生の前提（120fps超・キャッシュ未構築では動画要素経路）。120fps録画を動画要素経路に落とすと、提示コマが表示リフレッシュより速くて重要区間の飛び判定と復帰停止（1コマ400ms表示）を繰り返し、書き出し（等間隔に並べ直して外部プレーヤーが再生）は滑らかなのにアプリ内だけギクシャクする（2026-12-17 報告）。重要区間は下の表示間隔で50fps相当へ落として全コマ表示する
function cachePlayReady(bounds, fps){
  if (!cachePlayPossible(fps)) return false;
  const i0 = fcIdxOf(bounds[0]), i1 = fcIdxOf(bounds[1]);
  if (i1 - i0 < 2) return false;
  let present = 0;
  for (let i = i0; i <= i1; i++) if (cacheEntryUsable(i, fps)) present++;
  if (present / (i1 - i0 + 1) < 0.9) return false;
  const cr = criticalRange();
  if (cr) for (let i = Math.max(i0, fcIdxOf(cr[0])); i <= Math.min(i1, fcIdxOf(cr[1])); i++) if (!cacheEntryUsable(i, fps)) return false;      // 重要区間は1コマでも欠けたらキャッシュ再生にしない（欠けたコマは動画要素＋復帰で守る）
  return true;
}
function cachePlayStartReady(bounds, fps, t){      // 全区間の完成を待たずにキャッシュ再生を始められるか。開始位置から連続して約0.7秒分そろい、かつ開始位置以降の重要区間（ダウンスイング〜インパクト）が全コマそろっている場合だけ始める。重要区間が未構築のまま始めると、録画直後の最初の再生で構築が追いつかず重要区間で待ち上限に達して途中で止まり、2回目の再生（構築済み）では止まらない（2026-12-20 報告）。重要区間がそろうまでは動画要素経路＋コマ落ち復帰で再生し、そろった時点で切り替える。全区間がそろっている場合は従来どおり
  if (cachePlayReady(bounds, fps)) return true;
  if (!cachePlayPossible(fps)) return false;
  const iStart = clampIdx(fcIdxOf(t)), iEnd = fcIdxOf(bounds[1]);
  if (iEnd - iStart < 2) return false;
  const need = Math.min(iEnd - iStart + 1, Math.max(12, Math.round(fps * 0.7)));
  for (let i = iStart; i < iStart + need; i++) if (!cacheEntryUsable(i, fps)) return false;
  const cr = criticalRange();
  if (cr) for (let i = Math.max(iStart, fcIdxOf(cr[0])); i <= Math.min(iEnd, fcIdxOf(cr[1])); i++) if (!cacheEntryUsable(i, fps)) return false;
  return true;
}
function switchToVideoPlay(idx){
  if (srcIsMjpeg()) {      // JPEG方式では動画要素へ切り替えない。復号できないコマで止め、理由を出す
    playing = false; playFromCache = false; previewT = previewTarget = idxCenter(idx); shownIdx = idx;
    syncPlayBtn(); try { paint(); updateTimeUI(); } catch (e) {}
    showError('JPEGフレームを復号できないため再生を止めました。「録画後の表示」を「MP4変換後表示」にして録画し直すか、別の動画を取り込んでください。', true);
    return;
  }
  playing = false; playFromCache = false; previewT = previewTarget = idxCenter(idx); shownIdx = idx; startPlay(true);
}      // キャッシュで進めなくなったときは、そのコマから動画要素経路＋コマ落ち復帰へ切り替える唯一の入口
async function startCachePlay(gen0, t, bounds, fps){
  playFromCache = true; playStats.route = 'キャッシュ';
  fcResumeAt = 0; if (!FC.builtRange) FC.retryAt = 0;
  if (FC.key === fcVideoKey()) fcEnsure();      // まだそろっていない先のコマは、再生しながら構築を続けて間に合わせる（キャッシュ再生中はプレビュー要素が止まっているため構築と競合しない）
  initialAlignPending = false;      // キャッシュのコマは提示時刻確認済みのため、初期位置合わせのガードは不要
  const iStart = clampIdx(fcIdxOf(t)), iEnd = fcIdxOf(bounds[1]);
  const frameBytes = Math.max(1, FC.cw * FC.ch * 4);
  FC.decCapBytes = Math.max(FC.decCapBytes, frameBytes * 32);      // 先読み復号の分だけ復号済み保持を広げる（古い順の追い出しで次に表示するコマを閉じないため）
  const ahead = fps > 60 ? 24 : 16;      // 先読みする実コマ数。高fpsでは同じ時間分を先読みする（120fpsで12コマは0.1秒分しかなく、復号の揺れで待ちに入りやすい）
  const decodeStarted = new Map();      // 先読み復号を始めた時刻（コマ番号 -> performance.now()）。停滞した復号が同時実行枠を占有し続けないよう、古いものは枠の数に入れない
  const decodeAhead = (from, drawnPt) => {      // drawnPt は最後に描いた実コマの提示時刻（その繰り返しスロットを復号しないため）
    // 先読みは格子スロット数ではなく実コマ数で数える。格子59.94fps・実コマ約37.6fpsの
    // 録画では、重複印（dup）が付くのは繰り返しスロットの一部だけで、大半は提示時刻が
    // 直前の実コマと同じスロットである。従来は印のない繰り返しスロットまで復号していた
    // ため、同時実行3件と先読み12スロットの多くを描かない画が占め、実コマの復号が
    // 間に合わず復号待ち86回・間隔最大334msになった（画面収録 2026-12-17 10.37.52.mov：
    // fc=753/753・経路キャッシュ・飛41）。繰り返しスロットは復号も先読み数にも入れない
    const nowMs = performance.now();
    let fresh = 0, flying = 0;
    for (const [k, t0] of decodeStarted) {
      if (!FC.decoding.has(k) || FC.decoded.has(k)) decodeStarted.delete(k);
      else { flying++; if (nowMs - t0 < 300) fresh++; }      // 300msを超えて戻らない復号は停滞とみなし、新しい実コマの復号を止めない（総数には上限を付け、復号を量産しない）
    }
    const seenPt = new Set();      // 走査中に見た提示時刻。同じ提示時刻のスロットは同じ画なので復号しない
    if (drawnPt != null) seenPt.add(drawnPt);      // 描いた実コマの繰り返しスロットも復号しない。直前スロットの提示時刻で代用すると、まだ描いていない実コマまで復号しなくなる経路があるため使わない
    let real = 0, forced = false;
    for (let i = from; i <= iEnd && real < ahead && i <= from + ahead * 4 + 64; i++) {
      const de = FC.map.get(i);
      if (!de) continue;      // まだ構築できていないスロットは数えず、その先の実コマを先読みする（構築が届いた時点で改めて呼ばれる）
      if (de.pt != null && seenPt.has(de.pt)) continue;      // 繰り返しスロット（重複印の有無によらない）
      if (de.pt != null) seenPt.add(de.pt);
      if (de.dup || entryIsBlack(de) || de.decodeFailed) continue;      // 重複スロット・黒コマ・復号失敗コマは描かないため復号しない（同じ画・失敗するJPEGの復号で実コマと競合させない。失敗コマは再生側で飛ばす）
      real++;
      if (FC.decoded.has(i)) { fcDecodedSync(i); continue; }      // 復号済みの先読みコマは使ったものとして順序を新しくし、追い出しの対象にしない
      if (FC.decoding.has(i)) { if (!decodeStarted.has(i)) { decodeStarted.set(i, nowMs); fresh++; flying++; } continue; }
      // 保存済みだが提示時刻がずれたコマも再生ではそのスロットの画として描くため、
      // 使えるコマ（cacheEntryUsable）だけに絞らず復号しておく（絞るとそのコマで
      // 復号待ちになり、待ち上限で飛ばされる）
      if (!forced || (fresh < 3 && flying < 6)) {      // 先読み復号は同時に3件まで。多くを一度に始めるとiPadで描画と競合して一瞬止まる。ただし次に表示する実コマだけは上限によらず必ず復号を始める（先のコマの復号が停滞していると、次コマの復号が始まらないまま待ち続けて再生が止まるため）
        if (de.decodeNgUntil > Date.now()) de.decodeNgUntil = 0;      // 復号時間切れの印で先読みが止まらないよう消してから始める（実処理は fcDecodeInner 側で単一化されている）
        decodeStarted.set(i, nowMs); fresh++; flying++;
        fcDecode(i);
      }
      forced = true;
    }
  };
  decodeAhead(iStart);
  let iFirst = iStart;      // 最初に描く実コマ（開始位置が重複スロットなら次の実コマ）。重複スロットの復号完了を待つと、開始のたびに上限まで待たされる
  while (iFirst <= iEnd) { const fe = FC.map.get(iFirst); if (!fe || !fe.dup) break; iFirst++; }
  const waitUntil = performance.now() + 350;      // 最初のコマが復号できるまで少しだけ待つ（開始直後のつまずき防止。長く待つとBを押してから再生が始まるまでが遅く感じるため、残りは再生側の待ちで吸収する）
  while (performance.now() < waitUntil && gen0 === playGen && iFirst <= iEnd && !fcDecodedSync(iFirst) && FC.map.has(iFirst) && !entryIsBlack(FC.map.get(iFirst))) await sleep(16);
  if (gen0 !== playGen) return;      // 古い開始処理は新しい再生の状態に触れない（停止→即再開で playFromCache を消すと画が凍る）
  playing = true; playStarting = false; syncPlayBtn();
  // 表示時計は「次のコマの期限」を積み上げる。書き出しはコマを等間隔（1/fps秒）に
  // 並べ直して外部プレーヤーがその間隔で再生するため滑らかだが、従来のキャッシュ再生は
  // 処理が遅れるたびに時計全体をずらして速度が揺れ、遅れを取り戻す動きと重なって
  // ギクシャクした（2026-12-17「書き出した動画は滑らかに再生されます」）。
  // 期限方式では、実コマを間引かず順に全部表示し、遅れた分は期限を現在へ寄せて
  // 吸収する（わずかに遅れるだけで、コマ落ちも跳びもしない）
  const gridMs = 1000 / fps;      // 格子1スロット分の時間
  const frameInterval = i => (fps > 60 && (inCritical(idxCenter(i)) || inCritical(idxCenter(i + 1)))) ? 20 : gridMs;      // 表示リフレッシュより速いfpsでは、重要区間だけ50fps相当の間隔で全コマ表示する（動画要素経路の playRateFor と同じ考え方）
  // 次の実コマまでの表示間隔は、格子スロット数ではなく実コマの提示時刻（entry.pt）の
  // 差で決める。格子59.94fps・実コマ約37.6fpsでは実コマの提示間隔は約26.6msだが、
  // スロット単位（16.7ms）で期限を積むと実コマの表示時間が16.7msと33.4msに交互に
  // 揺れてギクシャクする（画面収録 2026-12-17 10.37.52.mov。書き出した動画は
  // 提示時刻どおりに再生されるため滑らか）。提示時刻が無い・逆行する場合は格子の
  // スロット間隔で逃げ、異常に大きい差は上限で切って長時間止まらないようにする
  // （誤った提示時刻でも次の間隔で累積が戻るため、揺れは1コマ分で収まる）
  const intervalBetween = (aIdx, aPt, bIdx, bPt) => {
    const cap = Math.max(120, gridMs * 8);
    let ms = (aPt != null && bPt != null && bPt > aPt) ? Math.min((bPt - aPt) * 1000, cap)
      : Math.min(Math.max(1, bIdx - aIdx) * gridMs, cap);
    if (fps > 60 && (inCritical(idxCenter(aIdx)) || inCritical(idxCenter(bIdx)))) ms = Math.max(ms, 20);      // 高fpsの重要区間は提示間隔より落として全コマ表示する（frameInterval と同じ下限）
    return ms;
  };
  const nextRealAfter = (fromIdx, fromPt) => {      // fromIdx の次に描く実コマの番号（重複・繰り返しスロットを除く）。途中に未構築スロットがあれば提示時刻が分からないため null（格子間隔で逃げる）
    for (let j = fromIdx + 1; j <= Math.min(iEnd, fromIdx + 96); j++) {
      const e = FC.map.get(j);
      if (!e) return null;
      if (e.dup || (e.pt != null && e.pt === fromPt)) continue;
      return j;
    }
    return null;
  };
  let idx = iStart - 1, nextDue = null, lastDrawAt = 0, waitingSince = null, lastDrawnPt = null;      // lastDrawnPt は最後に描いた実コマの提示時刻。提示時刻が同じスロットは同じ画なので描き直さない      // 期限は最初のtickで決める（開始処理から最初のrAFまでの時間で最初のコマを間引かない）
  const tickC = () => {
    if (!playing || gen0 !== playGen) return;
    try {
      const now = performance.now();
      if (nextDue == null) nextDue = now;
      if (now >= nextDue - 1) {
        let next = idx + 1, holdMs = 0;
        // 重複スロット（実コマが無い格子番号。画は直前の実コマと同じ）は描かない。
        // 期限は描いた実コマの提示時刻差で既に決まっている（intervalBetween）ため、
        // ここでは期限を進めない。スロット単位で期限を進めると、実コマの表示時間が
        // 格子間隔（16.7ms）とその2倍（33.4ms）に交互に揺れてギクシャクする
        // （画面収録 2026-12-17 10.37.52.mov）。重要区間でも実コマは1コマも落とさない
        while (next <= iEnd) {
          const de = FC.map.get(next);
          if (de && (de.dup || (de.pt != null && de.pt === lastDrawnPt))) { idx = next; next++; continue; }      // 重複印が付くのは提示時刻のずれが大きいスロットだけであり、同じ実コマの繰り返しスロットの大半には印が無い（268スロット・実コマ168・重複印32）。提示時刻が直前と同じスロットも同じ画として描かない
          if (!inCritical(idxCenter(next)) && !FC.building && (!de || entryIsBlack(de))) {
            // 構築が終わっても無い重要区間外のコマだけ飛ばす。構築中はまだ来る見込みが
            // あるため飛ばさず下の待ちに入る（先頭付近だけそろった状態で再生を始める
            // ため）。保存済みだが提示時刻がずれたコマは、そのスロットの画として描く
            // （飛ばすと画が跳ぶ）。飛ばした分の時間は少しだけ期限を延ばし、次の実コマを
            // 提示時刻に近い時刻に出す（即座に跳ぶと画が跳び、延ばしすぎると止まって
            // 見えるため上限を付ける）
            if (de) fcDeleteEntry(next);      // 黒コマは捨てて、補完構築・シーク表示に回す
            playStats.skipped++; idx = next; next++;
            if (holdMs < 50) { nextDue += gridMs; holdMs += gridMs; }
            continue;
          }
          break;
        }
        if (next > iEnd) { finishPlayback(bounds[1]); return; }
        if (now < nextDue - 1) { requestAnimationFrame(tickC); return; }      // 飛ばしたコマの分だけ次の実コマの期限が先へ延びた場合は、その期限まで待つ
        // 期限より遅れても実コマは間引かない。従来は半コマ分（約8ms）遅れただけで
        // 重要区間外のコマを間引いて等速へ戻していたため、rAF・復号の揺れで
        // 区間の半分近くが飛び（飛115/268コマ）、画が跳んでギクシャクした。
        // 遅れた分は期限を現在へ寄せて吸収し、実コマは順に全部表示する
        // （わずかに遅くなるだけで、コマ落ちも跳びもしない）
        if (now - nextDue > frameInterval(next) * 4) nextDue = now;
        const img = fcDecodedSync(next);
        if (!img) {
          const eWait = FC.map.get(next);
          if (srcIsMjpeg() && eWait && eWait.decodeFailed && !FC.decoding.has(next)) {
            // 復号できないコマはそのコマだけ飛ばして再生を続ける（1コマの失敗で再生全体を
            // エラー停止にしない。2026-12-24 実機報告）
            playStats.skipped++; idx = next; waitingSince = null;
            nextDue = now + frameInterval(idx);
            decodeAhead(idx + 1, lastDrawnPt);
            requestAnimationFrame(tickC); return;
          }
          // 復号が間に合わない場合はコマを飛ばさず、時計をずらして待つ。
          // ただし復号が失敗・停滞し続ける場合に無期限に固まらないよう上限を付け、
          // 超えたらその位置から動画要素経路＋コマ落ち復帰へ切り替える
          if (waitingSince == null) { waitingSince = now; playStats.waits++; }
          if (!FC.building && FC.key === fcVideoKey()) fcEnsure();      // 構築が止まっていたら不足分の構築を再開する（再試行間隔は fcEnsure 側で守る）
          // 重要区間外で、まだ構築できていないコマは短く待って飛ばす（構築が
          // 再生に追いつくのを長く待つと、途中で一瞬止まって見えるため。
          // 重要区間のコマと、構築済みで復号待ちのコマは従来どおり待つ）
          const waitLimit = srcIsMjpeg() ? 10000 : ((inCritical(idxCenter(next)) || cacheEntryUsable(next, fps)) ? 2000 : 600);      // JPEG方式は動画要素へ切り替えられないため、復号が遅いだけでは止めず長く待つ（失敗が確定したコマは上で飛ばす）      // 構築・復号が追いつかない場合も、180msで飛ばすと画が跳んでギクシャクするため、重要区間外でも待って順に表示する。ただし構築しても来ない・復号できない重要区間外のコマを2秒待つと画面が止まるため、その場合だけ上限を短くする（上限を超えた場合だけ下で飛ばす／切り替える）
          if (now - waitingSince > waitLimit) {
            if (!inCritical(idxCenter(next)) && !cacheEntryUsable(next, fps)) {      // 重要区間外で構築しても来ないコマは、無期限に止まらず飛ばしてキャッシュ再生を続ける
              playStats.skipped++; idx = next; waitingSince = null;
              nextDue = now + frameInterval(idx);
              requestAnimationFrame(tickC); return;
            }
            switchToVideoPlay(next); return;
          }
          const e = FC.map.get(next);
          if (e && entryIsBlack(e)) { fcDeleteEntry(next); if (!FC.building && FC.key === fcVideoKey()) fcEnsure(); }      // 黒コマは復号しても描けないため捨て、作り直しを促して待つ（待ったまま復号を繰り返さない）
          else decodeAhead(next, lastDrawnPt);      // 次コマの復号（時間切れの印の解除含む）と、その先の実コマの先読みをまとめて進める
          nextDue = now;      // 復号・構築待ちの間は期限を進めない（待った分だけ速度が落ちるのではなく、表示再開後は等間隔に戻る）
          requestAnimationFrame(tickC); return;
        }
        if (waitingSince != null) { playStats.waitMs += now - waitingSince; waitingSince = null; }
        idx = next;
        const entry = FC.map.get(idx);
        const a = performance.now(); const drawn = commitDisplay(idx, img, { shift:entry && entry.shift, pt:entry && entry.pt, sig:entry && entry.sig, kind:entry && entry.kind }); const ms = performance.now() - a;
        if (!drawn) {      // 描けなかったコマは表示済みにしない（commitDisplay が番号も戻している）。重要区間は待って描き直し、区間外も次tickで同じコマから進める。lastDrawnPt も進めない（進めると描き直し対象が繰り返しスロットと誤認されて飛ばされる）
          if (waitingSince == null) { waitingSince = now; playStats.waits++; }
          if (now - waitingSince > (srcIsMjpeg() ? 10000 : 2000)) { switchToVideoPlay(idx); return; }
          idx--; nextDue = now;
          requestAnimationFrame(tickC); return;
        }
        if (entry && entry.pt != null) lastDrawnPt = entry.pt;
        const nr = nextRealAfter(idx, lastDrawnPt);      // 次の実コマまでの間隔は提示時刻差で決める（格子スロット数で積むと表示時間が16.7msと33.4msに揺れる）
        const iv = nr != null ? intervalBetween(idx, lastDrawnPt, nr, (FC.map.get(nr) || {}).pt) : frameInterval(idx);
        nextDue += iv;
        if (nextDue < now - iv) nextDue = now + iv;      // 大きく遅れた場合は期限を現在へ寄せ、間引きの連鎖で一気に飛ばないようにする（重要区間は全コマ表示のまま、わずかに遅れて等間隔へ戻る）
        playStats.n++; playStats.ms += ms; if (ms > playStats.max) playStats.max = ms;      // スライダーは commitDisplay 内で更新済み（二重のDOM書き込みをしない）
        if (lastDrawAt && now - lastDrawAt > playStats.maxGap) playStats.maxGap = now - lastDrawAt;
        lastDrawAt = now;
        decodeAhead(idx + 1, lastDrawnPt);
      }
    } catch (e) { console.error(e); }
    requestAnimationFrame(tickC);
  };
  requestAnimationFrame(tickC);
}
async function startPlay(fromRecovery){
  if (!S.analyzed || playing || playStarting || S.rtExport || S.busy) return;
  playStarting = true; const gen0 = ++playGen; alignToken++; syncPlayBtn();      // 開始待ちの間に停止が押されたら、この開始を取り消す。ボタンは開始待ち中も⏸にする。初期位置合わせの裏処理も取り消し、再生開始のシークと競合させない
  if (settleTimer) { clearTimeout(settleTimer); settleTimer = null; } settleToken++;      // 落ち着き確認の再シークと再生開始のシークを競合させない
  stepQueue.length = 0; stepTargetIdx = null; previewNext = null; previewGen++; previewBusy = false; previewLoopPromise = null;      // 未処理のコマ操作・シークは取り消す
  // 終わりまで再生した後は先頭から再生し直す。判定は「終わりに達して止まった」印と
  // 表示位置を正とする。動画要素の終了状態・現在位置は、キャッシュ表示で位置を戻しても
  // 要素が終わりに残るため使わない（戻した位置から再生できなくなる）
  const fps = Math.max(1, S.fps || 30), bounds = playBounds();
  const atEnd = playEnded || previewT >= bounds[1] - 2.5 / fps || shownIdx >= fcIdxOf(bounds[1]) - 1;      // 終わり直前で止まった場合（提示の飛び・構築待ちで最後のコマまで届かなかった等）も、次は先頭から再生し直す。終わり付近から再生し直すと直ちに終わりに達して止まり、「最後で止まったまま」に見えるため
  let t = previewT; if (atEnd || t < bounds[0] - 0.001 || t > bounds[1]) t = bounds[0];
  if (!fromRecovery) { playSlowCritical = false; const si = fcIdxOf(t); for (const mi of [...playRecovered]) if (mi >= si) playRecovered.delete(mi); playStats = newPlayStats(); }      // トップ等から見直す場合も、開始位置以降のコマ落ち復帰を改めて有効にする（復帰自身の再開だけ除外）
  playEnded = false; playStartT = t;
  previewT = previewTarget = t; shownIdx = clampIdx(fcIdxOf(t)); shownPt = null; if (!initialAlignPending) shownSig = null;
  updateTimeUI();
  /* 開始位置付近のコマがまだそろっていない場合だけ、構築がそこまで進むのを
     短く待ってからキャッシュ再生に入る。全区間の完成までは待たない（再生しながら
     先のコマを構築して間に合わせる）。読み込み直後にキャッシュ未構築のまま動画
     要素経路に入ると、提示コマが飛んでコマ落ち復帰の停止を繰り返すため
     （2026-12-16 実機診断: fc=0/0(構築中) 飛6 復6 経路動画 間隔最大67ms）。
     一方、全区間の構築完了を上限5秒待つ方式では、Bを押してもすぐ再生せず
     「しばらく放置しておくと再生が始まる」状態になった（同日報告）。構築側が
     playStarting を見て中断していたため、待ちの間は構築自体が進まず、ほぼ上限
     まで待たされていた。待つのは高速復号で短時間にそろう見込みがある場合だけとし、
     上限も短くする。待ちの間に停止が押されたら開始を取り消す（ボタンは⏸表示） */
  // 向き確認が済んでいないファイルでは高速復号構築が使えず、シーク構築になる。
  // その場合も待ちの対象にする。以前は向き確認済みの場合だけ待っていたため、
  // iPadで提示確認が取れず向き未確認のままの動画（参考動画A-f.MOV）
  // では、読み込み直後の再生がキャッシュ未構築のまま動画要素経路へ落ち、初期位置合わせ
  // 未確認の要素の画が凍ったまま再生が進んでいた（2026-12-16 iPadのみの報告）。
  // 構築済みの印が残っていても開始位置付近が追い出されていれば、不足分を作り直す
  /* 再生開始をキャッシュ構築待ちで止めない（2026-12-16「まだ止まります」）。
     開始位置付近がそろっていればキャッシュ再生、そろっていなければ動画要素で
     即再生し、高速復号構築は再生中も続けて、そろった時点でキャッシュ再生へ
     切り替える（tick 内の切替）。構築完了を待つ方式では、向き確認の提示待ちや
     ファイル読み直しで構築が進まない場合に、画が凍ったまま上限まで待たされた
     （診断「キャッシュ構築中 fc=216/386」「fc=342/386」で一時停止表示のまま）。
     ダウンスイング〜インパクトは、動画要素経路ではコマ落ち復帰、キャッシュ経路では
     全コマ順表示で守る */
  if (!fromRecovery && !srcIsMjpeg() && !cachePlayStartReady(bounds, fps, t) && fps <= 120 && S.rangeMode !== 'all' && !FC.unsupported) {
    fcResumeAt = 0; FC.retryAt = 0; fcBuildForPlay = true;
    FC.priorityIdx = fcIdxOf(t);      // 新しく始める構築は開始位置から先を先にそろえる。進行中の構築は作り直さない（作り直すと高速復号がファイル読み直しから始まり、かえって遅れる）
    fcEnsure();
  }
  const useCachePlay = srcIsMjpeg() ? cachePlayPossible(fps) : (!fromRecovery && S.rangeMode !== 'all' && cachePlayStartReady(bounds, fps, t));      // JPEG方式は全区間でもキャッシュ経路（全フレーム登録済み）。MP4全区間モードではキャッシュ区間外が無言で飛ぶため動画要素経路にする
  if (srcIsMjpeg() && !useCachePlay) { playStarting = false; syncPlayBtn(); showError('JPEGフレームを表示できませんでした。「録画後の表示」を「MP4変換後表示」にしてお試しください。', true); return; }
  if (!useCachePlay && !fcBuildForPlay) fcPauseForPlay();      // 動画要素で再生し構築もしない場合は構築用要素のデコーダを手放す。構築を続ける場合は高速復号だけが進み、シーク構築は再生中は自ら止まる（構築用要素は再生しない）
  if (!(paintSrc && paintSrc.idx === shownIdx)) paintSrc = null;      // 開始コマの確定画は捨てない（開始直後の背景再描画で要素の古い画へ戻さない）。キャッシュ再生では開始コマで置き換わる
  if (useCachePlay) return startCachePlay(gen0, t, bounds, fps);      // 開始位置付近がそろっていれば、スライダー表示と同じ画で再生する（動画要素の提示間隔に左右されない）
  playStats.route = '動画';
  releaseWork();      // 作業用動画要素のデコーダも手放してから再生する（同時デコード競合の余地を減らす。解析・書き出しでは ensureWork が作り直す）
  try { await seek(t, video); } catch (e) { console.error(e); }
  if (!playStartAlive(gen0)) return;
  // 読み込み直後は、現在位置が開始位置を指していても要素に解析でシークした
  // フィニッシュの画が提示されたままのことがある。その状態で再生を始めると、
  // 提示コールバックが古いフィニッシュ画の提示時刻を届け、終了・コマ落ち復帰と
  // 誤認して最終フレームへ飛んで止まる（2026-12-16「読み込み後にBを押すと
  // いきなり最終フレームに飛んで止まります」。診断はコマ=671 目標=22.397
  // 提示=22.367 fc=101/258(構築中)で、再生描画の統計が出る前に止まっていた）。
  // 提示記録が開始位置から離れている場合だけ、コマ中央へシークし直して
  // 開始コマの提示を確認してから再生する（確認できない環境でも上限で先へ進み、
  // 下の tick 側の古い提示ガードで最終フレームへは飛ばない）
  { const pt0 = presentedOf(video);
    if ((pt0 != null && Math.abs(pt0 - t) > 2.5 / fps) || Math.abs(video.currentTime - t) > 2.5 / fps) {
      try { await seek(idxCenter(fcIdxOf(t)), video); } catch (e) { console.error(e); }
      if (!playStartAlive(gen0)) return;
      await framePresentedInfo(video, t, 800);
      if (!playStartAlive(gen0)) return;
    } }
  paint(); updateTimeUI();      // 開始位置のコマを描いてから再生する
  playing = true; playStarting = false; syncPlayBtn();
  video.playbackRate = playRateFor(t);
  if (!await playVideoElement(() => gen0 === playGen)) return;
  // 描画は新しいコマが提示されたときだけ行い、表示位置・スライダーは提示時刻に合わせる。
  // 開始時点の提示記録を基準にし、古い提示記録を新規提示と誤認しない
  let lastPt = presentedOf(video), lastPtAt = performance.now(), lastPaintAt = 0, lastPaintedIdx = fcIdxOf(t), lastPresentedN = video._presentedN || 0, lastPresentedAt = 0, tickArmAt = performance.now(), lastSwitchCheckAt = 0, pausedRetryN = 0, pausedRetryAt = 0;      // tickArmAt は再生開始・復帰再開の時刻。開始直後は要素がまだ一時停止表示のことがあるため、下の停止判定に猶予を付ける
  const recoverMissed = (missedList, resumePt, resumeIdx) => {
    // ダウンスイング〜インパクトで飛んだコマを表示せずに進まない。一度止めて
    // 飛ばされたコマを全部表示し、そこから再生を再開する
    playSlowCritical = true;      // 復帰済みへの登録は各コマを表示できた後に行う（表示前に登録すると、取得失敗でも二度と復帰しない）      // 以降の重要区間は速度を落とし、提示コマが飛んで復帰が連鎖するのを防ぐ（実機診断: 描画9/18msでも飛8・復8）
    playStats.skipped += missedList.length; playStats.recoveries++;
    const token = ++playRecoverGen, seq0 = videoSeq;
    playRecovering = true;
    stopPlay(); syncPlayBtn();      // 自動再開が控えている間は⏸（この間に押されたら止めたままにする）
    (async () => {
      let fromCacheAll = true, allShown = true;
      try {
        let remaining = missedList.slice();
        for (let attempt = 0; attempt < 3 && remaining.length; attempt++) {      // 録画直後の最初の再生では、キャッシュ構築・デコーダ競合で重要コマを一度で表示できないことがある。表示できなかったコマだけ構築を促して取り直し、途中で止まったままにしない（2回目の再生では表示できていた。2026-12-20 報告）
          const nextRemaining = [];
          for (const mi of remaining) {
            if (token !== playRecoverGen || seq0 !== videoSeq) return;
            const entry = FC.map.get(mi);
            const usable = cacheEntryUsable(mi, fps);      // 使えるキャッシュコマの判定は経路によらずこれだけ
            const img = usable ? await fcDecode(mi) : null;
            if (token !== playRecoverGen || seq0 !== videoSeq) return;
            let shown = false;
            if (img && paintCacheIdx(mi, entry, img)) shown = true;      // 描けた場合だけキャッシュで見せたものとする
            else { fromCacheAll = false; await showAt(idxCenter(mi), 0, { recoverToken: token }); shown = (shownIdx === mi && !shownStale); }      // キャッシュ画像があっても描画が見送られたら、シーク・静止画取得でそのコマを取り直す
            if (shown) { playRecovered.add(mi); await sleep(400); }      // 飛ばされたコマを目で確認できる時間だけ出す
            else nextRemaining.push(mi);      // 表示できなかったコマは復帰済みにせず、再試行する
          }
          remaining = nextRemaining;
          if (remaining.length && attempt < 2) { fcResumeAt = 0; FC.retryAt = 0; fcEnsure(); await sleep(700); }
        }
        allShown = remaining.length === 0;
      } catch (e) { console.error(e); allShown = false; }
      if (!allShown && token === playRecoverGen && seq0 === videoSeq) { playRecovering = false; stopPlay(true); try { paint(); updateTimeUI(); } catch (e) {} syncPlayBtn(); return; }      // 表示できなかった重要コマがあるまま無言で再生再開しない（止まった状態でユーザーが確認できるようにする）
      if (token !== playRecoverGen || seq0 !== videoSeq || playing || S.rtExport || S.busy) { if (token === playRecoverGen) { playRecovering = false; syncPlayBtn(); } return; }
      playRecovering = false;
      if (fromCacheAll) {
        // キャッシュで見せた場合は動画要素の位置が動いていないため、シークせずその場から再開する
        // （キーフレームが先頭だけの動画では戻るシークが復号し直しになり、再開直後にまた飛ぶ）
        paintSrc = null; previewT = previewTarget = resumePt; lastPaintedIdx = resumeIdx; lastPt = resumePt; lastPresentedN = video._presentedN || 0; lastPtAt = performance.now(); tickArmAt = performance.now();
        playing = true; syncPlayBtn(); video.playbackRate = playRateFor(resumePt);
        paint(); updateTimeUI();
        if (!await playVideoElement(() => token === playRecoverGen)) return;
        armRvfc(); requestAnimationFrame(tick);
      } else {
        previewT = previewTarget = idxCenter(missedList[0]); startPlay(true);      // シークで見せたコマから再生し直して以降を全コマ見せる
      }
    })();
  };
  const timedPaint = () => { const a = performance.now(); const ok = paint(false, true); const ms = performance.now() - a; playStats.n++; playStats.ms += ms; if (ms > playStats.max) playStats.max = ms; return ok; };
  const tick = ptOverride => {
    if (!playing || gen0 !== playGen) return;
    try {
      const ct = video.currentTime, pt = ptOverride != null ? ptOverride : presentedOf(video), now = performance.now(), pn = video._presentedN || 0;
      // 現在位置より大きく先の提示時刻は、解析でシークしたフィニッシュ等の古い画の
      // 提示であり、再生で到達したコマではない。終了判定・コマ落ち復帰・表示位置の
      // 基準にしない（2026-12-16「読み込み後にBを押すといきなり最終フレームに
      // 飛んで止まります」）。通常再生では提示時刻が現在位置を大きく先行することはない
      const staleAhead = pt != null && pt - ct > Math.max(0.3, 6 / fps);
      const newPresented = !staleAhead && (ptOverride != null || pn !== lastPresentedN);
      if (newPresented) { if (lastPresentedAt && now - lastPresentedAt > playStats.maxGap) playStats.maxGap = now - lastPresentedAt; lastPresentedAt = now; lastPresentedN = pn; lastPt = pt; lastPtAt = now; pausedRetryN = 0; }      // 提示間隔の最大を記録する（描画が速くても提示自体が不規則なら、ここに現れる）。提示が進んだら自動再開の回数を数え直す
      const ptAlive = pt != null && !staleAhead && now - lastPtAt < 700;
      const boundsNow = playBounds();
      // 描く時刻の出所は、提示確認が生きていれば提示時刻、途切れていれば現在時刻。
      // それ以外の判定（終了・重要区間の飛び・描けなかった重要コマ・減速）は出所によらず同じ
      const srcT = ptAlive ? pt : ct;
      // キャッシュがそろったら再生を止めずにキャッシュ再生へ切り替える（開始待ちで凍らせない代わりに、そろうまでは動画要素＋コマ落ち復帰で守る）
      if (!fromRecovery && fcBuildForPlay && now - lastSwitchCheckAt > 200 && srcT < boundsNow[1] - 0.5 / fps && cachePlayStartReady(boundsNow, fps, srcT)) {
        lastSwitchCheckAt = now;
        fcBuildForPlay = false; FC.priorityIdx = null;
        playing = false; playStarting = true; const g = ++playGen; syncPlayBtn();
        try { video.pause(); } catch (e) {}
        const switchT = Math.max(srcT, idxCenter(lastPaintedIdx));      // 切替で表示済みコマより手前の画へ戻さない
        previewT = previewTarget = switchT; shownIdx = clampIdx(fcIdxOf(switchT));
        startCachePlay(g, switchT, boundsNow, fps);
        return;
      }
      if (now - lastSwitchCheckAt > 200) lastSwitchCheckAt = now;
      const due = ptAlive ? (newPresented && pt !== previewT && fcIdxOf(pt) >= lastPaintedIdx) : (now - lastPaintAt >= 1000 / fps);
      if (due) {
        const idxNow = fcIdxOf(srcT);
        if (ptAlive && idxNow > fcIdxOf(boundsNow[1])) { finishPlayback(boundsNow[1]); return; }      // 終了位置より先のコマは描かずに止める
        const missedList = missedCritical(lastPaintedIdx, idxNow);
        if (missedList.length) {
          // 飛んだ重要コマのキャッシュがそろっていれば、止めて1コマずつ400ms見せる
          // 復帰ではなく、飛んだコマからキャッシュ再生へ切り替えて全コマを順に
          // 表示する（止まる・進むを繰り返すのがギクシャクの主因の一つ。書き出しは
          // この停止を挟まず等間隔で並ぶため滑らか。2026-12-17 報告）
          if (!fromRecovery && S.rangeMode !== 'all' && cachePlayStartReady(boundsNow, fps, idxCenter(missedList[0]))) {
            fcBuildForPlay = false; FC.priorityIdx = null;
            playing = false; playStarting = true; const g = ++playGen; syncPlayBtn();
            try { video.pause(); } catch (e) {}
            previewT = previewTarget = idxCenter(missedList[0]); shownIdx = missedList[0];
            startCachePlay(g, idxCenter(missedList[0]), boundsNow, fps);
            return;
          }
          recoverMissed(missedList, srcT, idxNow); return;
        }
        if (idxNow < lastPaintedIdx) { if (ptOverride == null) requestAnimationFrame(tick); return; }      // 後退する提示・時刻の出所切替では描かない（画が戻ってから跳ぶ経路を断つ）
        previewT = previewTarget = Math.max(srcT, previewT); shownIdx = fcIdxOf(previewT); shownPt = ptAlive ? pt : shownPt; if (!initialAlignPending) shownSig = null; lastPaintAt = now;
        const drawn = timedPaint(); updateTimeUI();
        if (!drawn && inCritical(srcT) && !playRecovered.has(idxNow)) { recoverMissed([idxNow], srcT, idxNow); return; }      // 黒コマ等で描けなかった重要コマも表示済みにしない
        if (ptAlive) lastPaintedIdx = idxNow;      // 提示確認が途切れた代替経路では、凍った画のまま表示済みコマを進めない（重要区間の飛び判定を次回も効かせる）
        const rate = playRateFor(srcT); if (Math.abs(video.playbackRate - rate) > 0.01) video.playbackRate = rate;      // 高fpsでは重要区間だけ落とし、過ぎたら等速へ戻す。提示確認が途切れた代替経路でも効かせる
      }
    } catch (e) { console.error(e); }
    if (video.currentTime >= playBounds()[1] || video.ended) { finishPlayback(Math.min(previewT, playBounds()[1])); return; }
    if (video.paused && performance.now() - tickArmAt > 700) {
      if (video.currentTime >= playBounds()[1] - 2.5 / fps) { playEnded = true; stopPlay(); paint(); return; }      // 終わり直前で止まった場合は終わりまで再生した扱いにし、次は先頭から再生し直す
      // 録画直後の最初の再生では、構築・デコーダ競合で要素が一時停止のままになることがある。
      // そのまま止めず、自動で再生を試し直す（もう一度再生ボタンを押すと再生できていた。
      // 2026-12-20 報告）。提示が進めば回数は数え直すため、途中で止まるたびに試せる
      if (pausedRetryN < 5 && now - pausedRetryAt > 700) {
        pausedRetryN++; pausedRetryAt = now; tickArmAt = now;
        video.playbackRate = playRateFor(Math.max(boundsNow[0], Math.min(video.currentTime, boundsNow[1])));
        playVideoElement(() => gen0 === playGen).then(ok => { if (ok && playing && gen0 === playGen) { armRvfc(); requestAnimationFrame(tick); } });
        if (ptOverride == null) requestAnimationFrame(tick);
        return;
      }
      if (pausedRetryN < 5) { if (ptOverride == null) requestAnimationFrame(tick); return; }
      stopPlay(); paint(); return;      // 自動再開を繰り返しても再生できない場合だけ、表示を合わせて止める。開始・再開直後は要素の一時停止表示が残ることがあるため猶予を付ける（play() の約束を見切って先へ進む場合も含む）
    }
    if (ptOverride == null) requestAnimationFrame(tick);      // 提示コールバックから呼ばれた場合は、rAFの定期確認は別に回っているので増やさない
  };
  // 提示されたコマは、その提示コールバックの中で直接描く。rAF（PCでは60回/秒）で
  // 提示記録を拾う方式では、描画が次のrAFまで最大16.7ms遅れ、その間に次のコマが
  // 提示されて表示コマが飛ぶことがある（PCで描画9/18msでも飛8・復8だった実機診断。
  // iPadはrAFが最大120回/秒で遅れが小さく、正常に再生できていた）
  let rvfcArmed = false;
  const armRvfc = () => {
    if (rvfcArmed || !('requestVideoFrameCallback' in video)) return;
    rvfcArmed = true;
    try { video.requestVideoFrameCallback((now, meta) => { rvfcArmed = false; if (gen0 !== playGen) return; if (playing && meta && typeof meta.mediaTime === 'number') tick(meta.mediaTime); if (playing || playRecovering) armRvfc(); }); } catch (e) { rvfcArmed = false; }
  };
  armRvfc();
  requestAnimationFrame(tick);
}
function stopPlay(force){
  fcBuildForPlay = false; FC.priorityIdx = null;
  if (!playing && !force) return;
  const wasCache = playFromCache; playFromCache = false;
  playing = false;
  const pt = srcIsMjpeg() ? null : presentedOf(video), fps = Math.max(1, S.fps || 30);
  if (paintSrc && paintSrc.seq === videoSeq && paintSrc.idx === shownIdx) { shownPt = paintSrc.pt; }      // 確定画で表示中なら、停止時に番号・画を再導出しない（画面の画と番号の対を保つ）      // キャッシュ再生の停止位置は表示中のキャッシュコマが正（動画要素は止まったままの位置にいる）。paintSrc は残し、停止直後の描画・コマ送りの基準にする
  else if (pt != null && Math.abs(pt - previewTarget) <= 1.6 / fps) { paintSrc = null; previewT = previewTarget = pt; shownIdx = clampIdx(fcIdxOf(pt)); shownPt = pt; }      // 提示済みの最新コマに番号・位置を揃える（次のコマ送りでそのコマを飛ばさない）
  else if (srcIsMjpeg()) { const e = FC.map.get(shownIdx); shownPt = e ? e.pt : null; }      // JPEG方式は表示コマと画の対を保つ（paintSrcが無い場合も番号は動かさない）
  else { paintSrc = null; shownIdx = clampIdx(fcIdxOf(previewTarget)); shownPt = null; }      // 提示記録が離れている場合は確認済みにしない
  if (!initialAlignPending) shownSig = null;
  try { video.pause(); } catch (e) {}
  if (!wasCache && !srcIsMjpeg() && shownIdx != null && !(paintSrc && paintSrc.idx === shownIdx)) snapshotShownFrame(lastAppliedShift);      // 停止した画を確定画として控え、以後の再描画・コマ送り基準を画面の画と一致させる
  syncPlayBtn(); updateTimeUI();      // 停止位置へ合わせたスライダーを即座に反映する（停止直後にずれたまま残さない）
  fcResumeAt = srcIsMjpeg() ? 0 : Date.now() + 400;      // 終了後は不足分のキャッシュ構築を早めに再開する（長く待つと、すぐ再生し直したときにキャッシュ未構築のまま動画要素経路に入ってカクカクする）
  setTimeout(() => { if (!playActive() && S.analyzed && !previewBusy && previewNext === null && !stepQueue.length && paintSrc && paintSrc.idx === shownIdx) { try { paint(); } catch (e) {} } }, 500);
}
function stopPlayAll(){ cancelPlayAsync(); stopPlay(true); syncPlayBtn(); }      // 外部要因（書き出し・画面復帰・読み込み）の停止は、復帰中・開始待ち中も含めて止める
function togglePlay(){ userOpSeq++; const wasActive = playActive() && !playEnded; cancelPlayAsync(); if (wasActive) { stopPlay(true); paint(); } else { if (playing) stopPlay(true); startPlay(); } syncPlayBtn(); }      // 復帰中・開始待ち中も「止める」として扱う。ただし終わりまで再生した状態では、古い開始待ち・復帰の印が残っていても先頭から再生し直す（最後で再生ボタンを押しても先頭に戻らない報告、PC・iPad共通）

/* ---- 表示情報・スライダー ---- */
function refreshInfo(){
  $('#kView').textContent = (S.view === 'front' ? '正面' : '後方（横から）') + (S.view === S.viewAuto ? '（自動判定）' : '（手動指定）');
  $('#kRange').textContent = `${fmt(S.start)} 〜 ${fmt(S.end)}（${(S.end - S.start).toFixed(1)} 秒）`;
  $('#kFps').textContent = S.fps + ' fps / ' + S.vw + '×' + S.vh + (srcIsMjpeg() ? '（JPEGフレーム ' + S.src.frames.length + ' コマ' + (S.src.discard && S.src.discard.discardCount > 0 ? '。メモリ上限のため古い' + S.src.discard.discardCount.toLocaleString('ja-JP') + 'コマを破棄し、直近約' + Math.round(S.src.discard.keepSec) + '秒だけ保持' : '') + '）' : '') + (S.repaired ? '（キーフレーム情報を修復して読み込み）' : S.badKeys ? '（キーフレーム情報なし：精密コマ送りモード）' : '');
  $('#kO').textContent = S.view === 'front' ? '（正面では使用しません）' : (S.O ? (S.Onote || '手動指定') : '-');
  const tm = S.tm; const f1 = x => (x == null ? '-' : x.toFixed(1));
  $('#kTime').textContent = tm && tm.total != null ? `合計 ${f1(tm.total)} 秒（読み込み ${f1(tm.load)}／準備 ${f1(tm.prep)}／スイング探索 ${f1(tm.pass1)}（${tm.n1 || '-'}コマ）／詳細解析 ${f1(tm.pass2)}（${tm.n2 || '-'}コマ）／補助線 ${f1(tm.lines)}／表示範囲 ${f1(tm.crop)}／初期表示 ${f1(tm.disp)}）` + (tm.scan1 ? `　探索の内訳：${scanStatText(tm.scan1, tm.pass1, 1)}` : '') + (tm.scan2 ? `　詳細解析の内訳：${scanStatText(tm.scan2, tm.pass2, 1)}` : '') : '-';      // 動画上の処理時間ログ（js/09 showTimeLog）と同じ内訳。ログが消えた後もここで確認できる
  $('#tStart').value = S.start.toFixed(2); $('#tEnd').value = S.end.toFixed(2);
  const st = S.stab;
  $('#chkStab').checked = !!(st && st.judged && st.enabled); $('#chkStab').dataset.gsaPrev = $('#chkStab').checked ? '1' : '0';      // 未判定（動画取得前）はOFF表示
  $('#stabInfo').textContent = (st && st.judged) ? `背景の揺れ：標準偏差 横${st.sd[0].toFixed(1)}px・縦${st.sd[1].toFixed(1)}px・背景ブロック${st.ref ? st.ref.blocks.length : 0}個${st.retried ? '・再測定済み' : ''}${st.autoReason === 'failed' ? '（判定に失敗したためONですが、補正は効いていません）' : st.enabled ? (st.autoReason === 'unproven' ? '（揺れが小さいと確認できないためON）' : st.auto ? '（揺れが大きいため自動でON）' : st.lowBg ? '（背景が少なく推定は不確かですがON）' : '（ON）') : st.auto ? '（揺れは大きいですが手動でOFF）' : '（揺れが小さいためOFF）'}` : '';
  updateRangeBar();
}
function updateRangeBar(){
  const hi = $('#rangeHi'); if (!hi || !S.dur) return;
  const a = S.vStart == null ? 0 : S.vStart, b = S.vEnd == null ? S.dur : S.vEnd, span = Math.max(1e-6, b - a);
  const l = Math.min(1, Math.max(0, (S.start - a) / span)), r = Math.min(1, Math.max(0, (S.end - a) / span));
  hi.style.left = `calc(var(--th) / 2 + (100% - var(--th)) * ${l})`;               // 書き出し範囲を、スライダーの範囲の中で色付きで示す（つまみの中心が動く範囲に合わせる）
  hi.style.width = `calc((100% - var(--th)) * ${Math.max(0, r - l)})`;
}
function selEnd(){ return (S.selPt && S.selPt.id === S.sel) ? S.selPt.pt : null; }     // 選択中の端点（'p1'/'p2'）。線全体を選んでいるときは null
function updateSelUI(){
  const sel = (S.segs || []).find(s => s.id === S.sel);
  $('#selName').textContent = sel ? `${sel.label}${(sel.edited && !sel.custom) ? '（調整済み）' : ''}` : '';
  $('#btnSelReset').disabled = !(undoStack.length || (sel && !sel.custom && sel.edited));   // undo履歴があるか、選択中の自動線が調整済み（自動位置へ戻せる）のとき有効
  $('#btnSelHide').disabled = !sel;
  $('#btnAddLine').classList.toggle('active', !!S.addMode);
  if (view && S.addMode) view.style.cursor = 'crosshair';
  layoutSideTools();      // 線名の表示で補助線ボタンの下に必要な場所が変わるため、右端ボタン群の配置を合わせ直す（js/10）
}

