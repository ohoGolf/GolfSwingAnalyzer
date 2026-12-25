/* ================= 書き出し ================= */
function avcLevelHex(w, h, fps){
  const rate = Math.ceil(w/16) * Math.ceil(h/16) * fps;
  const lv = rate <= 245760 ? 0x28 : rate <= 522240 ? 0x2A : rate <= 589824 ? 0x32 : rate <= 983040 ? 0x33 : 0x34;
  return lv.toString(16).toUpperCase().padStart(2, '0');
}
async function pickEncoder(w, h, fps){
  // 互換性の高い H.264 を最優先（必要なら縮小してでも）。VP9 は最後の手段。
  const sizes = [[w, h]];
  for (const lim of [1920, 1280]) if (Math.max(w, h) > lim) { const k = lim/Math.max(w, h); sizes.push([Math.round(w*k)&~1, Math.round(h*k)&~1]); }
  const kinds = [
    (W, H) => ({ mux:'avc', cfg:{ codec:'avc1.6400' + avcLevelHex(W, H, fps), avc:{ format:'avc' } } }),
    (W, H) => ({ mux:'vp9', cfg:{ codec:'vp09.00.51.08' } })
  ];
  for (const kind of kinds) for (const [W, H] of sizes) {
    const c = kind(W, H), bitrate = Math.round(Math.min(40e6, Math.max(3e6, W*H*fps*0.08)));
    const cfg = { ...c.cfg, width:W, height:H, bitrate, framerate:fps, latencyMode:'quality' };
    try { const r = await VideoEncoder.isConfigSupported(cfg); if (r.supported) return { W, H, mux:c.mux, cfg:r.config || cfg }; } catch (e) {}
  }
  return null;
}
function expProgress(frac, txt){      // 書き出し中の進捗は画面中央の表示だけに出す。設定内には進捗欄・完了表示を置かない（2026-12-16「設定での動画を書き出し後の完了表示は不要です」）。トップ行の「書き出し」からでも同じ扱いにする
  if (txt != null) setPhase('動画を書き出し中…', frac, txt);
}
let expSampleCv = null, expSampleCtx = null;
function exportFrameMean(cv){      // 書き出しキャンバスの平均輝度（16×16へ縮小して測る）。フレーム取得に失敗すると黒塗りのままになるため、その検出に使う。黒コマは平均約0.5・正常コマは約86（実測）と差が大きいので16×16で十分で、毎コマの読み戻しを軽くする
  try {
    if (!expSampleCv) { expSampleCv = document.createElement('canvas'); expSampleCv.width = 16; expSampleCv.height = 16; expSampleCtx = expSampleCv.getContext('2d', { willReadFrequently:true }); }
    expSampleCtx.drawImage(cv, 0, 0, 16, 16);
    const d = expSampleCtx.getImageData(0, 0, 16, 16).data;
    let s = 0;
    for (let i = 0; i < d.length; i += 4) {
      s += (d[i] + d[i + 1] + d[i + 2]) / 3;
      if (s > 25 * 256) return 26;      // 平均が25を超えることが確定したら打ち切る（判定に使うのは「10未満か」「25超か」だけ）
    }
    return s / 256;
  } catch (e) { return null; }
}
function isBlackExportFrame(mean, lastGoodMean){      // 平均がほぼ黒で、直前の正常コマは明るかった（またはまだ無い）場合だけ取得失敗とみなす。もともと暗い動画を誤判定しないため
  return mean != null && mean < 10 && (lastGoodMean == null || lastGoodMean > 25);
}
const isTouchDevice = () => /iPad|iPhone|iPod|Android/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1);      // iPad・iPhone・Android（iPadOS は Mac を名乗る）。タッチ画面のWindows PCは「パソコン」として扱う
function releaseResultVideo(){ const v = $('#resultBody video'); if (v) { try { v.pause(); v.removeAttribute('src'); v.load(); } catch (e) {} v.remove(); } }
function setSaveInfo(html){ $('#saveInfo').innerHTML = html; }
function exportName(ext){                                            // 書き出し名：yyyy-mm-dd-b/f-元の動画の名前-trs（b＝後方、f＝正面。日付は書き出した日）
  const d = new Date(), p = n => String(n).padStart(2, '0');
  const ds = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  const base = (S.file && S.file.name || 'swing').replace(/\.[^.]+$/, '');
  return `${ds}-${S.view === 'front' ? 'f' : 'b'}-${base}-trs.${ext}`;
}
async function deliver(blob, ext, handle, note){      // note は縮小・コマ代用など、結果に影響した異常だけを渡す（通常の完了表示は出さない）
  const name = exportName(ext);
  const mb = (blob.size / 1048576).toFixed(1);
  releaseResultVideo(); if (S.lastExport && S.lastExport.url) { try { URL.revokeObjectURL(S.lastExport.url); } catch (e) {} }      // 前回の書き出し結果を片付ける（メモリを空ける）
  const url = URL.createObjectURL(blob);
  const file = new File([blob], name, { type:blob.type || ('video/' + ext) });
  S.lastExport = { blob, name, url, file };
  const box = $('#resultBody'); box.innerHTML = '';
  const v = document.createElement('video'); v.src = url; v.controls = true; v.muted = true; v.playsInline = true; box.append(v);
  const a = document.createElement('a'); a.href = url; a.download = name; a.textContent = `ダウンロード：${name}（${mb} MB）`; box.append(a);
  let canShare = false;
  try { canShare = !!(navigator.canShare && navigator.canShare({ files:[file] })); } catch (e) {}
  const sb = $('#btnShare');
  sb.classList.toggle('hidden', !canShare);
  const touch = isTouchDevice();
  const info = html => setSaveInfo(html + (note ? `<div>${note}</div>` : ''));      // 保存案内に、縮小・コマ代用があった場合だけその注意を添える
  sb.onclick = async () => {                                           // iPadの共有シートから「ビデオを保存」で写真ライブラリに保存できる
    try {
      await navigator.share({ files:[file], title:name });
      info('<b>共有シートでの操作が完了しました。</b>保存先は共有シートで選んだ場所です（「ビデオを保存」なら写真アプリ）。');
    } catch (e) { if (!e || e.name !== 'AbortError') alert('共有できませんでした：' + ((e && e.message) || e)); }
  };
  hideOverlay();
  $('#resultTitle').textContent = '書き出した動画';      // 結果画面は保存のための画面で、完了表示ではない（見出しも完了文にしない）
  $('#resultModal').classList.remove('hidden');
  if (handle) {                                                        // 保存先を選んで保存（File System Access API）
    try {
      const w = await handle.createWritable(); await w.write(blob); await w.close();
      info(`<b>保存しました。</b>保存先：保存ダイアログで選んだ場所の「${handle.name}」`);
      return;
    } catch (e) { info(`<b>選んだ場所への保存に失敗しました（${(e && e.message) || e}）。</b>下の「ダウンロード」から保存してください。`); return; }
  }
  if (!touch) {
    a.click();                                                         // パソコンでは自動でダウンロード
    info('<b>ダウンロードを開始しました。</b>保存先はブラウザのダウンロードフォルダです。');
  } else {
    info('<b>まだ保存されていません。</b>写真へは「写真に保存／共有」→「ビデオを保存」、ファイルへは上の「ダウンロード」を押してください。');
    a.addEventListener('click', () => info('<b>ダウンロードを開始しました。</b>保存先はファイルアプリの「ダウンロード」フォルダです。'));
  }
}
/* 書き出し高速化：動画要素を1コマずつシークする代わりに、MP4/MOVのコマを直接読み出して
   VideoDecoderで連続復号する。失敗・不一致・黒コマの場合は処理済みコマ数だけを返し、
   残りは呼び出し側の従来方式（シーク＋提示確認＋黒コマ再取得）で処理する */
let dmx = null, decNote = '';
let dmxNgUrl = '';      // 形式非対応などで高速復号が使えないと分かったURL。計測経路が1枚ごとに試すようになったため、同じURLではファイル全体の読み直しを繰り返さない
let dmxVerifiedKey = '', dmxVerifiedRot = 0;      // 向きの一致確認が済んだファイルと、その回転方向。dmx（ファイル全体のメモリ）は解析後に解放されるが、確認結果だけは残す。残さないと、フレームキャッシュ構築（js/07）が高速復号を使うたびに、向き確認のためにプレビュー要素をシークして表示位置を動かしてしまう
function dmxFileKey(){ const f = S.file; return f ? videoSeq + '|' + (f.name || '') + ':' + (f.size || 0) + ':' + (f.lastModified || 0) + '|' + S.vw + 'x' + S.vh : ''; }      // 読み込み回数を含め、同名・同サイズでも別ファイルへ向き確認済みを引き継がない
function decodeVerifiedForFile(){ if (srcIsMjpeg()) return true;      // JPEGフレーム列は向き・寸法が確定しているので、動画要素との一致確認は要らない
  return !!((dmx && dmx.url === S.url && dmx.verified) || (dmxVerifiedKey && dmxVerifiedKey === dmxFileKey())); }      // このファイルは向き確認済みで、プレビュー要素をシークせずに高速復号できるか
async function demux(){      // MP4/MOVを直接読み、コマの位置・時刻・向きを取り出す（書き出し高速化。参考モジュール GolfSwingAnalyzer-Claude-fast4-2026.12.14.13.55 から移植）
  if (srcIsMjpeg()) throw new Error('JPEGフレーム列はMP4として読まない');
  if (dmx && dmx.url === S.url) return dmx;
  if (dmxNgUrl && dmxNgUrl === S.url) throw new Error('この形式は高速復号を使わない');
  if (typeof MP4Box === 'undefined' || typeof DataStream === 'undefined') throw new Error('MP4解析部品が無い');
  const url0 = S.url, seq0 = videoSeq;
  /* 索引構築は mdat 本体を読まない（2026-12-24：従来はファイル全体を
     メモリへ読み出しており、録画が長いほど解析開始までが比例して
     遅くなっていた。後ろから探索しても全体読みが支配的だった）。
     トップレベルボックスのうち mdat はヘッダだけ、他（ftyp/moov/moof等）は
     本体を、元の位置（fileStart）で MP4Box へ渡すと、サンプルの位置・
     時刻・キーフレーム情報は全体読みと同じに得られる（実測確認）。
     コマの実データは decodeAt が必要な区間だけ範囲読みする
     （dmxEnsureData）。範囲読みできない形式だけ、従来の全体読みへ
     落とす（600MB超では全体読み自体をしない） */
  const srcFile = (S.srcFile && typeof S.srcFile.slice === 'function') ? S.srcFile : null;
  let mf = null, info = null, buf = null, bufStart = 0;
  const tops = srcFile ? await readTopBoxes(srcFile) : null;
  if (seq0 !== videoSeq || url0 !== S.url) throw new Error('動画が切り替わった');
  if (tops && tops.some(b => b.t === 'moov')) {
    mf = MP4Box.createFile(); mf.onReady = x => info = x;
    for (const b of tops) {
      const len = b.t === 'mdat' ? b.hdr : b.sz;      // mdat はヘッダだけ渡し、本体は読まない
      const part = await srcFile.slice(b.o, b.o + len).arrayBuffer();
      if (seq0 !== videoSeq || url0 !== S.url) throw new Error('動画が切り替わった');
      part.fileStart = b.o;
      mf.appendBuffer(part);
    }
    mf.flush();
    if (!info || !info.videoTracks.length) { mf = null; info = null; }      // 範囲読みで索引が作れなければ全体読みへ
  }
  if (!info) {
    if (srcFile && srcFile.size > 600 * 1024 * 1024) throw new Error('ファイルが大きいため高速復号を使わない');
    buf = await (await fetch(url0)).arrayBuffer();
    if (seq0 !== videoSeq || url0 !== S.url) throw new Error('動画が切り替わった');      // 読み込み中に切り替わった旧ファイルのサンプルを現動画として保持しない
    mf = MP4Box.createFile(); info = null;
    mf.onReady = x => info = x; buf.fileStart = 0; mf.appendBuffer(buf); mf.flush();
  }
  if (!info || !info.videoTracks.length) throw new Error('MP4/MOVとして読めない');
  const tr = info.videoTracks[0], trak = mf.getTrackById(tr.id), samples = trak.samples;
  const entry = trak.mdia.minf.stbl.stsd.entries[0], box = entry.avcC || entry.hvcC;
  const cfg = { codec: tr.codec, codedWidth: tr.video.width, codedHeight: tr.video.height };
  if (box) { const ds = new DataStream(undefined, 0, DataStream.BIG_ENDIAN); box.write(ds); cfg.description = new Uint8Array(ds.buffer, 8); }
  if (!(await VideoDecoder.isConfigSupported(cfg)).supported) throw new Error('復号できない形式 ' + tr.codec);
  const edit = (trak.edts && trak.edts.elst && trak.edts.elst.entries) || [];
  const first = edit.find(e => e.media_time >= 0);
  const empty = edit[0] && edit[0].media_time < 0 ? edit[0].segment_duration / info.timescale : 0;
  const base = first ? first.media_time : samples.reduce((m, s) => Math.min(m, s.cts), Infinity);
  const ts = samples.map(s => Math.round(((s.cts - base) / s.timescale + empty) * 1e6));
  const order = samples.map((_, i) => i).sort((a, b) => ts[a] - ts[b]);
  const rank = new Map(order.map((d, p) => [ts[d], p]));
  const m = trak.tkhd.matrix, rot = Math.round(Math.atan2(m[1], m[0]) * 2 / Math.PI) * 90;
  const vKey = dmxFileKey();
  if (seq0 !== videoSeq || url0 !== S.url) throw new Error('動画が切り替わった');
  if (vKey && vKey === dmxVerifiedKey) return dmx = { url: url0, buf, bufStart, srcFile, samples, ts, order, rank, cfg, rot: dmxVerifiedRot, verified: true };      // 同じファイルで向き確認済みなら、確認結果と回転方向を引き継ぐ（プレビュー要素をシークし直さない）
  return dmx = { url: url0, buf, bufStart, srcFile, samples, ts, order, rank, cfg, rot };
}
async function dmxEnsureData(d, from, to){      // コマ実データの範囲 [from,to) を保持バッファに用意する。全体読み済みなら何もしない。範囲が重なる場合は和集合を読み直して保持し、解析の各区間（探索・詳細・補助線・書き出し）で読み直しを繰り返さない。和集合が大きくなり過ぎる場合は新しい範囲だけに置き換える（保持量を区間分に抑える）
  if (d.buf && d.bufStart <= from && to <= d.bufStart + d.buf.byteLength) return;
  if (!d.srcFile) throw new Error('MP4の範囲読みができません');
  let start = from, end = to;
  if (d.buf && from < d.bufStart + d.buf.byteLength && d.bufStart < to) {
    const uStart = Math.min(from, d.bufStart), uEnd = Math.max(to, d.bufStart + d.buf.byteLength);
    if (uEnd - uStart <= 256 * 1024 * 1024) { start = uStart; end = uEnd; }
  }
  const buf = await d.srcFile.slice(start, end).arrayBuffer();
  if (buf.byteLength < end - start) throw new Error('MP4の範囲読みが途中で終わりました');
  d.buf = buf; d.bufStart = start;
}
async function diffAsVideo(src, t, el){      // 向き・色の取り違えがないか、最初のコマを動画要素と比べ、平均差を返す。動画要素の提示が確認できなければ null（比べられない）。比べる要素を指定できる（フレームキャッシュ構築では構築用要素を使い、プレビュー表示位置を動かさない）
  el = el || wv;
  await seek(t, el);
  const info = await framePresentedInfo(el, t, 2000, false);
  if (!info.ok) return null;      // iPad では開始位置へ戻すシークの提示が遅れ、要素にフィニッシュ付近の画が残ることがある。その画と比べて「不一致」と判定すると、高速復号自体は正常でも止めてしまう（2026-12-14「書き出しは速くなりましたが、『高速復号』は表示されていません」）。確認できない場合は比べずに高速復号を続ける（向きは回転情報から決めており、黒コマ判定も別途効いている）
  const c = document.createElement('canvas'); c.width = c.height = 32;
  const x = c.getContext('2d', { willReadFrequently: true });
  const px = e => { x.drawImage(e, 0, 0, 32, 32); return x.getImageData(0, 0, 32, 32).data; };
  const a = px(src), b = px(el); let s = 0;
  for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]);
  return s / a.length;
}

/* MJPEGで処理方式のフレーム供給：保持しているJPEGフレーム列を
   decodeAt と同じ約束（canvas＋実提示時刻pt、opts.outW/outH対応、
   canvas.currentTime=pt）で渡す。回転は描画時に適用し、S.vw/vh は
   回転後の寸法。時刻→フレーム番号はpts基準（格子ずれ対策）。
   復号に失敗したフレームは黒塗り＋_gsaDecodeFailed 印で渡し、呼び出し側が
   黒コマ保護・直前コマ代用で扱う（動画要素へは落とさない） */
async function decodeMjpegBlob(blob){
  if (typeof createImageBitmap === 'function') {
    try { return await createImageBitmap(blob); } catch (e) {}
  }
  return await new Promise((res, rej) => {
    const url = URL.createObjectURL(blob), img = new Image();
    img.onload = () => { try { URL.revokeObjectURL(url); } catch (e) {} res(img); };
    img.onerror = () => { try { URL.revokeObjectURL(url); } catch (e) {} rej(new Error('JPEGを復号できません')); };
    img.src = url;
  });
}
async function decodeMjpegAt(times, onFrame, shouldAbort, opts){
  const src = S.src, frames = src.frames, pts = src.ptsSec;
  const outW = (opts && opts.outW) || S.vw, outH = (opts && opts.outH) || S.vh;
  const rot = ((src.rotation || 0) % 360 + 360) % 360, side = rot % 180 !== 0;
  const dw = (side ? S.vh : S.vw) * outW / S.vw, dh = (side ? S.vw : S.vh) * outH / S.vh;
  const cv = document.createElement('canvas'); cv.width = cv.videoWidth = outW; cv.height = cv.videoHeight = outH;
  const cx = cv.getContext('2d');
  let got = 0, lastFi = -1, lastImg = null, lastFailed = false;
  try {
    for (let k = 0; k < times.length; k++) {
      if ((shouldAbort && shouldAbort()) || intakeCancelPending()) { decNote = '中断のため停止'; break; }
      const fi = mjpegFrameIndexAt(times[k]);
      if (fi < 0) { decNote = 'JPEGフレームがありません'; break; }
      if (fi !== lastFi) {
        if (lastImg && lastImg.close) { try { lastImg.close(); } catch (e) {} }
        lastImg = null; lastFailed = false; lastFi = fi;
        try { lastImg = await decodeMjpegBlob(frames[fi]); }
        catch (e) { lastFailed = true; console.warn('JPEGフレームを復号できませんでした', fi, e); }
        if ((shouldAbort && shouldAbort()) || intakeCancelPending()) { decNote = '中断のため停止'; break; }
      }
      cx.setTransform(1, 0, 0, 1, 0, 0); cx.fillStyle = '#000'; cx.fillRect(0, 0, outW, outH);
      if (lastImg && !lastFailed) {
        cx.translate(outW / 2, outH / 2); cx.rotate(rot * Math.PI / 180);
        cx.drawImage(lastImg, -dw / 2, -dh / 2, dw, dh);
        cv._gsaDecodeFailed = false;
      } else cv._gsaDecodeFailed = true;
      cv.currentTime = pts[fi];
      await onFrame(cv, k, pts[fi]);
      got++;
    }
    if (got >= times.length) decNote = '';
    else if (!decNote) decNote = 'JPEGフレーム供給が途中で終了（' + got + ' / ' + times.length + ' コマ）';
  } catch (e) { console.warn(e); decNote = e.message || String(e); }
  finally { if (lastImg && lastImg.close) { try { lastImg.close(); } catch (e) {} } }
  return got;
}
// times（昇順）の各時刻のコマを順に onFrame へ渡す。処理できた数を返し、残りは呼び出し側が従来方式で行う。
// shouldAbort が真を返したら途中で打ち切る（解析スキャンで復号が極端に遅い環境向け。書き出しでは渡さない）
async function decodeAt(times, onFrame, shouldAbort, opts){      // JPEG方式では冒頭でJPEGフレーム供給へ分岐する（下流は同じcanvas約束）
  if (srcIsMjpeg()) return decodeMjpegAt(times, onFrame, shouldAbort, opts);
  // opts.outW/outH: 復号画をその大きさのキャンバスへ直接描く（フレームキャッシュ構築用。原寸キャンバスへ描いてから縮小する二重の大きな描画を避け、構築を再生速度に追いつかせる）。opts.verifyEl: 向き確認に使う動画要素
  let got = 0, dec = null; const q = [];
  try {
    if (!('VideoDecoder' in window)) throw new Error('VideoDecoder非対応');
    const d = await demux(), { samples, ts, order, rank } = d, N = samples.length;
    const idx = []; let p = 0;
    for (const t of times) { while (p + 1 < N && ts[order[p + 1]] <= t * 1e6 + 100) p++; idx.push(p); }
    let i = order[idx[0]]; while (i > 0 && !(samples[i].is_sync && ts[i] <= ts[order[idx[0]]])) i--;
    // 復号に必要なのは、対象区間の提示コマ（idx[0]〜idx[末尾]）を出すための
    // 復号順サンプルだけ。従来はキューが空く限り区間の後ろまで先読み復号して
    // 捨てていたため、範囲読みの範囲も定まらなかった。必要な最後のサンプルで
    // 止め、その実データ範囲だけを読み出す（ダウンスイング〜インパクトの
    // 実コマは区間内なので全て復号される。区間外を捨てるだけ）
    let feedEnd = i;
    for (let pos = idx[0]; pos <= idx[idx.length - 1]; pos++) if (order[pos] > feedEnd) feedEnd = order[pos];
    let dataFrom = Infinity, dataTo = 0;
    for (let k = i; k <= feedEnd; k++) { const s = samples[k]; if (s.offset < dataFrom) dataFrom = s.offset; if (s.offset + s.size > dataTo) dataTo = s.offset + s.size; }
    await dmxEnsureData(d, dataFrom, dataTo);
    const outW = (opts && opts.outW) || S.vw, outH = (opts && opts.outH) || S.vh;
    const src = document.createElement('canvas'); src.width = src.videoWidth = outW; src.height = src.videoHeight = outH;
    const sx = src.getContext('2d'), side = d.rot % 180 !== 0, dw = (side ? S.vh : S.vw) * outW / S.vw, dh = (side ? S.vw : S.vh) * outH / S.vh;
    let rotUsed = d.rot;      // 最初のコマの一致確認で回転方向が逆と分かった場合は反転して使う
    const drawDecoded = f => { sx.setTransform(1, 0, 0, 1, 0, 0); sx.fillStyle = '#000'; sx.fillRect(0, 0, outW, outH); sx.translate(outW / 2, outH / 2); sx.rotate(rotUsed * Math.PI / 180); sx.drawImage(f, -dw / 2, -dh / 2, dw, dh); };
    let err = null, wake = null, flushed = false, done = false, last = performance.now();
    const kick = () => { if (wake) wake(); };
    dec = new VideoDecoder({ output: f => { q.push(f); kick(); }, error: e => { err = e; kick(); } });
    dec.configure(d.cfg);
    while (got < times.length) {
      if (err) throw err;
      if ((shouldAbort && shouldAbort()) || intakeCancelPending()) throw new Error('復号が遅いため従来方式へ');      // 最初のコマ取得前でも中断判定する（操作・書き出し開始後に構築用復号が動き続けない）。解析中断（「設定」）でも打ち切る。呼び出し側は世代を見て従来方式へ落とさない
      for (; i <= feedEnd && dec.decodeQueueSize < 8 && q.length < 6; i++) { const s = samples[i]; dec.decode(new EncodedVideoChunk({ type: s.is_sync ? 'key' : 'delta', timestamp: ts[i], data: new Uint8Array(d.buf, s.offset - d.bufStart, s.size) })); }
      if (i > feedEnd && !flushed) { flushed = true; dec.flush().then(() => { done = true; kick(); }, e => { err = e; kick(); }); }
      const f = q.shift();
      if (!f) {
        if (done) break;
        if (performance.now() - last > 4000) throw new Error('復号が停止');
        await new Promise(r => { wake = r; setTimeout(r, 10); }); wake = null; continue;
      }
      const pos = rank.get(f.timestamp);
      if (pos !== undefined && pos >= idx[got]) {
        drawDecoded(f);
        if (got === 0 && !d.verified) {      // 同じファイルで一度確認できていれば繰り返さない（解析スキャンでは区間ごとに呼ばれるため）
          const diff = await diffAsVideo(src, times[0], opts && opts.verifyEl);
          if (diff != null && diff >= 10 && side) {      // 回転方向が逆の可能性があるため、反対向きで描き直して比べ直す
            rotUsed = -d.rot; drawDecoded(f);
            const diff2 = await diffAsVideo(src, times[0], opts && opts.verifyEl);
            if (diff2 != null && diff2 >= 10) { f.close(); throw new Error('映像が一致しない（差 ' + Math.round(Math.min(diff, diff2)) + '）'); }
            if (diff2 == null) rotUsed = d.rot, drawDecoded(f);      // 比べ直せなければ元の向きに戻す
            else { d.rot = rotUsed; d.verified = true; dmxVerifiedKey = dmxFileKey(); dmxVerifiedRot = rotUsed; }      // 反転が正しいと比べられた場合は、次回以降もその向きで描く。dmx 解放後も確認結果を残す
          } else if (diff != null && diff >= 10) { f.close(); throw new Error('映像が一致しない（差 ' + Math.round(diff) + '）'); }
          else if (diff != null) { d.rot = rotUsed; d.verified = true; dmxVerifiedKey = dmxFileKey(); dmxVerifiedRot = rotUsed; }
          // diff が null（動画要素の提示が確認できず比べられなかった）場合は確認済みにしない。
          // 今回は回転情報から決めた向きで進むが、次回の復号で改めて比べる
          // （比べていないのに確認済みにすると、向き・色の取り違えがその読み込みでは二度と検出されない）
        }
        f.close();
        if (idx[got] < pos) { decNote = '要求したコマが復号結果に無いため従来方式へ'; break; }      // 欠けたコマを次のコマで埋めて成功扱いにしない。呼び出し側が残りをシーク方式で取り直す
        while (got < times.length && idx[got] === pos) { src.currentTime = ts[order[pos]] / 1e6; await onFrame(src, got, ts[order[pos]] / 1e6); got++; }      // 第3引数は実際に復号したコマの提示時刻。フレームキャッシュ構築では、番号と画の対応・重複コマ判定に使う。src.currentTime も要求時刻ではなく実コマ時刻にする
      } else f.close();
      last = performance.now();
    }
    decNote = got < times.length ? '復号が途中で終了（' + got + ' / ' + times.length + ' コマ）' : '';
  } catch (e) { console.warn(e); decNote = e.message || String(e);
    if (!dmx && /MP4\/MOVとして読めない|復号できない形式|MP4解析部品が無い|ファイルが大きい|VideoDecoder非対応/.test(decNote)) dmxNgUrl = S.url;      // 形式の都合で使えない場合は、同じ動画では再試行しない（一時的な復号停止等では印を付けない）
  }
  finally { q.forEach(f => f.close()); if (dec && dec.state !== 'closed') dec.close(); }
  return got;
}
function exportSize(win){      // 書き出し解像度：既定（S.expW=0）はズーム・パンで表示に使っている部分（表示窓）の元動画ピクセルそのまま。設定で横幅が指定されていればその横幅にし、高さは縦横比を保つ。どちらも偶数に丸める（コーデックの制約）。全書き出し経路（高速復号・連続取り込み・シーク方式・実時間録画）はこの1か所で決めた寸法を使う
  const req = (S.expW > 0 && isFinite(S.expW)) ? S.expW : win.w;
  const ow = Math.max(2, Math.round(req) & ~1);
  const oh = Math.max(2, Math.round(win.h * ow / win.w) & ~1);
  return { ow, oh };
}
async function exportVideo(){
  if (S.busy || !S.analyzed || (typeof intakeBusy !== 'undefined' && intakeBusy) || S.restoring) return;
  if (typeof recStopPending !== 'undefined' && recStopPending) return;      // 録画終了直後の解析準備中に書き出しを割り込ませない（中継の変換待ちで書き出しが始まると、変換後の自動読み込みが書き出し中ガードで失われる）
  if ((typeof recMR !== 'undefined' && recMR) || !$('#recModal').classList.contains('hidden') || !$('#relayModal').classList.contains('hidden') || ((typeof relayKnownRecording !== 'undefined' && relayKnownRecording === true) && !(typeof relayStopCancelled === 'function' && relayStopCancelled()))) { showError('録画画面を開いている間は書き出せません。録画を終えるか画面を閉じてからお試しください。', true); return; }      // 変換中に解析だけ中断した場合は、前の動画の書き出しを妨げない（変換完了しても自動読み込みしない）      // 録画完了の取り込みと書き出しが同じ状態を取り合い、録れた分を失わないようにする
  S.busy = true; $('#btnExport').disabled = true; $('#btnExportTop').disabled = true;      // 保存先選択の待ち時間も含めて予約する（選択中に2回目の書き出し・取り込み・録画が割り込まない）
  stopPlayAll();      // 復帰中・開始待ち中の自動再開も含めて止める
  previewGen++; stepQueue.length = 0; stepTargetIdx = null; previewNext = null; previewBusy = false; previewLoopPromise = null;      // 進行中のコマ操作・シークを取り消し、書き出しのシークと競合させない（取り消された指示は再投入されない）
  const expSeq = videoSeq;
  S.expSnapshot = { segs: (S.segs || []).map(g => Object.assign({}, g, { p1:g.p1.slice(), p2:g.p2.slice() })), linesOn: !!($('#chkLines') && $('#chkLines').checked), thick: parseFloat($('#thick').value), name: exportName('mp4') };      // 書き出し条件を開始時点で固定する
  let handle = null;
  if ($('#chkPick') && $('#chkPick').checked && window.showSaveFilePicker) {        // クリックの直後でないと開けないので、最初に保存先を選んでもらう
    try {
      handle = await window.showSaveFilePicker({ suggestedName:S.expSnapshot.name, types:[{ description:'MP4 動画', accept:{ 'video/mp4':['.mp4'] } }] });
    } catch (e) {
      if (e && e.name === 'AbortError') { S.expSnapshot = null; S.busy = false; $('#btnExport').disabled = false; $('#btnExportTop').disabled = false; paint(); updateTimeUI(); return; }      // キャンセルなら書き出さず、表示とスライダーを現在位置へ戻す
      handle = null;
    }      // それ以外のエラーは通常のダウンロードにする
  }
  if (expSeq !== videoSeq) { S.expSnapshot = null; S.busy = false; $('#btnExport').disabled = false; $('#btnExportTop').disabled = false; return; }
  const shared = isTouchDevice();
  expProgress(0, '書き出し準備中…');      // 準備段階でも進捗表示を出し、止まって見えないようにする
  try {
    fcReleaseForExport();      // フレームキャッシュ構築と構築用デコーダを止める（同時デコード競合で書き出しのシークがコマごとに上限まで待つ状態を防ぐ。2026-12-14 報告）
    for (let w = 0; (previewBusy || previewNext !== null) && w < 20; w++) await sleep(50);      // 進行中のコマ操作が同じ動画要素をシークし終わるのを少し待つ（競合すると互いのシークが無効化され、提示確認が毎コマ上限まで待つ）。待っても終わらなければ書き出しを優先して先へ進む
    if (shared) S.rtExport = true; else await ensureWork();         // iPad・Android：メモリと同時デコード数の制限があるため、動画要素は1つだけ使い、書き出し中はプレビューを動かさない。PC：作業用の要素で書き出し、プレビューは自由に動かせる
    const fps = S.fps, t0 = S.start, t1 = S.end, n = Math.max(1, Math.floor((t1 - t0) * fps));
    const win = winRect(ensureWS());                                   // 書き出すのは、現在のズームとパンによる画角（表示窓）。補助線も同じ画角で描き、画角外は含めない
    const { ow, oh } = exportSize(win);      // 解像度は既定で表示部分の元動画解像度そのまま（横幅1280px固定上限は2026-12-16に廃止）。設定「書き出し横幅」で変更できる
    S.pickHandle = handle;
    if (!('VideoEncoder' in window && 'VideoFrame' in window)) { await exportRealtime(ow, oh, win); return; }
    const pick = await pickEncoder(ow, oh, fps);
    if (!pick) { await exportRealtime(ow, oh, win); return; }      // エンコーダ設定が1つも通らない場合も、即失敗せず実時間録画へ落とす
    // キャンバスは2枚を交互に使う：直前の正常コマを控えとして残したまま次を描けるので、
    // 黒コマ代用のために毎コマ全面コピーする必要が無くなる（代用するときだけコピーする）
    const cvs = [0, 1].map(() => { const c = document.createElement('canvas'); c.width = pick.W; c.height = pick.H; return c; });
    const cvCtxs = cvs.map(c => c.getContext('2d'));
    const target = new Mp4Muxer.ArrayBufferTarget();
    const muxer = new Mp4Muxer.Muxer({ target, video:{ codec:pick.mux, width:pick.W, height:pick.H }, fastStart:'in-memory' });
    let encErr = null;
    const enc = new VideoEncoder({ output:(chunk, meta) => muxer.addVideoChunk(chunk, meta), error:e => { encErr = e; } });
    enc.configure(pick.cfg);
    const tStart = performance.now(), kf = Math.max(1, Math.round(fps * 2));
    clearShift();
    const prog = (k, note) => {      // 進捗は毎コマ更新し、待ちが長い場面でも経過秒が進む表示にする（止まったままに見えないように）
      const el = (performance.now() - tStart) / 1000, eta = k > 0 ? el / k * (n - k) : 0;
      expProgress(Math.min(1, k / n), `書き出し中… ${k} / ${n} フレーム（経過 ${Math.floor(el)} 秒${k > 0 && k < n ? `、残り約 ${Math.ceil(eta)} 秒` : ''}${note ? '、' + note : ''}）`);
    };
    const waitProg = async (p, k, note) => {      // 長い待ち（シーク・エンコード）の間も進捗表示を更新し続ける。待ちが終わったら即座に戻る（以前は500msのタイマーが切れるまで戻らず、1コマごとに最低500msかかっていた。350コマで約175秒＝2026-12-14「書き出しに3分近く」の主因）
      let done = false, val, err = null;
      p.then(v => { done = true; val = v; }, e => { done = true; err = e; });
      while (!done) { await Promise.race([p.catch(() => {}), sleep(500)]); if (!done) prog(k, note); }
      if (err) throw err;
      return val;
    };
    let goodCv = null;      // 直前の正常コマが描かれているキャンバス（取得失敗時に黒コマを焼き込まないための控え。補助線も描かれた状態）
    let lastGoodMean = null, blackFallbacks = 0, staleFallbacks = 0;
    const emit = (cv, k) => { const vf = new VideoFrame(cv, { timestamp: Math.round(k * 1e6 / fps), duration: Math.round(1e6 / fps) }); enc.encode(vf, { keyFrame: k % kf === 0 }); vf.close(); };
    // 高速復号が使えない場合の次善策：1コマずつシークせず、ゆっくり再生しながら連続で取り込む。
    // コマ抜け・停滞・黒コマが出たら止め、そのコマは従来のシーク方式で取る（黒コマは焼き込まない）
    let fast = !srcIsMjpeg() && 'requestVideoFrameCallback' in HTMLVideoElement.prototype, rate = Math.min(1, 40 / fps), shortRuns = 0, fastCount = 0;
    if (fast && wv !== video) { wv.style.cssText = 'position:fixed;left:0;bottom:0;width:160px;height:90px;opacity:0.01;pointer-events:none'; document.body.appendChild(wv); }      // 作業用要素は画面に出ていないと提示確認が発火しない環境があるため、見えない大きさで置く
    const playPass = from => new Promise(res => {
      let k = from, done = false, id = 0, timer = 0;
      const stop = () => { if (done) return; done = true; clearTimeout(timer); try { wv.cancelVideoFrameCallback(id); } catch (e) {} wv.pause(); res(k); };
      const watch = () => { clearTimeout(timer); timer = setTimeout(stop, 700); };      // 提示が止まったら従来方式へ戻す
      const cb = (now, meta) => {
        if (done) return;
        try {
          const i = Math.ceil((meta.mediaTime - t0) * fps - 0.501);      // この画が受け持つコマ番号
          if (i > k) return stop();      // コマ抜けが起きたら、そのコマから従来方式で取り直す
          if (i === k) {
            const j = cvs[0] !== goodCv ? 0 : 1, cv = cvs[j], ctx = cvCtxs[j];
            renderFrame(ctx, pick.W, pick.H, win, currentShift(wv, true));
            const mean = exportFrameMean(cv);
            if (isBlackExportFrame(mean, lastGoodMean)) return stop();      // 黒コマは焼き込まず、従来方式の再取得に任せる
            if ((!S.expSnapshot || S.expSnapshot.linesOn)) drawLinesWin(ctx, win, pick.W, true);
            if (mean != null) { lastGoodMean = mean; goodCv = cv; }
            emit(cv, k); k++; fastCount++; watch(); prog(k);
            if (k >= n || encErr || enc.encodeQueueSize > 20) return stop();
          }
          id = wv.requestVideoFrameCallback(cb);
        } catch (e) { stop(); }
      };
      id = wv.requestVideoFrameCallback(cb); watch();
      wv.muted = true; wv.playbackRate = rate;
      const p = wv.play(); if (p) p.catch(stop);
    });
    prog(0);
    let pend = null;
    let presTimeouts = 0;      // 提示確認が連続で上限まで待った回数
    const tm = { enc: 0 };      // エンコード待ちの合計（完了表示で内訳を示す）
    // まず高速復号で全コマを試みる。黒コマが出たらそのコマは焼き込まずに止め、残りを従来方式で処理する
    const kDec = await decodeAt(Array.from({ length:n }, (_, k) => t0 + (k + 0.5) / fps), async (src, k) => {
      if (encErr) throw encErr;
      const cv = cvs[0] !== goodCv ? cvs[0] : cvs[1], ctx = cvCtxs[cvs.indexOf(cv)];      // 控えのキャンバスは上書きしない
      renderFrame(ctx, pick.W, pick.H, win, currentShift(src, true), src);
      const mean = exportFrameMean(cv);
      if (isBlackExportFrame(mean, lastGoodMean)) throw new Error('黒コマのため従来方式へ');      // 黒コマ保護は高速復号でも維持する
      if ((!S.expSnapshot || S.expSnapshot.linesOn)) drawLinesWin(ctx, win, pick.W, true);
      if (mean != null) { lastGoodMean = mean; goodCv = cv; }
      emit(cv, k);
      const a = performance.now(); while (enc.encodeQueueSize > 8 && !encErr) await sleep(2); tm.enc += performance.now() - a;
      if (k % 10 === 9 || k === n - 1) prog(k + 1);
    });
    if (srcIsMjpeg() && kDec < n) {      // JPEG方式の不足分：シーク・連続取り込みへ落とさず、直前の正常コマで代用して注意表示する
      for (let k = kDec; k < n; k++) {
        if (encErr) throw encErr;
        const cv = cvs[0] !== goodCv ? cvs[0] : cvs[1], ctx = cvCtxs[cvs.indexOf(cv)];
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        if (goodCv) ctx.drawImage(goodCv, 0, 0);
        else { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, pick.W, pick.H); if ((!S.expSnapshot || S.expSnapshot.linesOn)) drawLinesWin(ctx, win, pick.W, true); }
        blackFallbacks++;
        emit(cv, k); prog(k + 1);
        while (enc.encodeQueueSize > 8 && !encErr) await sleep(2);
      }
    }
    for (let k = srcIsMjpeg() ? n : kDec; k < n; ) {
      if (encErr) throw encErr;
      const target = t0 + (k + 0.5) / fps;
      const cv = cvs[0] !== goodCv ? cvs[0] : cvs[1];      // 控えのキャンバスは上書きしない
      const ctx = cvCtxs[cvs.indexOf(cv)];
      await waitProg(pend || seek(target), k, 'フレーム取得中'); pend = null;
      // シーク完了（seeked）直後は、動画要素がまだシーク前のフレームを表示していることがある。そのまま描くと別タイミングの画が混入する（書き出し先頭の1コマがフィニッシュ等になる不具合）ため、目標フレームが実際に提示されるまで待つ。
      // ただし提示確認が毎コマ上限（350ms）まで待つ環境では、その積み重ねだけで数百コマで数分止まって見える（2026-12-14 報告）。
      // 2回連続で確認できなければ提示通知自体が当てにならない環境とみなし、待ちを表示1回分（20ms）まで短くして
      // シーク完了を信じて進める（確認できるようになれば元の待ちに戻る）。提示済みなら待たずに戻るので、
      // 通知が働く環境ではこの短縮は効かない。350コマ全て上限まで待つ場合の合計は約123秒→約8秒になる
      // 提示確認の結果を分ける：「提示は発火したが時刻が遠い」＝古い画が残っているので
      // 再取得し、それでも遠ければ直前の正常コマで代用して古い画を焼き込まない。
      // 「提示自体が発火しない」環境だけ、従来どおり待ちを短くしてシーク完了を信じる
      let presInfo = await framePresentedInfo(wv, target, (!goodCv && k === kDec) ? 2000 : (presTimeouts >= 2 ? 20 : 350), false);      // 代用できる直前コマが無い先頭は厳格に待つ（フィニッシュ画を先頭に焼かないため）
      for (let retry = 0; !presInfo.ok && presInfo.fired && presInfo.pt != null && Math.abs(presInfo.pt - target) > 2.5 / fps && retry < 2; retry++) {
        prog(k, `フレーム再取得中 ${retry + 1}回目`);
        await waitProg(seek(Math.max(0, target - 0.4 / fps)), k, 'フレーム再取得中');      // 同じ位置への再シークは近道で再提示を促さないことがあるため、コマ開始付近へ戻す
        presInfo = await framePresentedInfo(wv, target, 700, false);
      }
      const staleFrame = !presInfo.ok && presInfo.fired && presInfo.pt != null && Math.abs(presInfo.pt - target) > 2.5 / fps;
      if (presInfo.ok) presTimeouts = 0;
      else if (!presInfo.fired) presTimeouts++;
      let mean;
      if (staleFrame && goodCv) {
        ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(goodCv, 0, 0);
        mean = lastGoodMean; staleFallbacks++;
      } else {
        renderFrame(ctx, pick.W, pick.H, win, currentShift());
        mean = exportFrameMean(cv);
      }
      // フレーム取得に失敗したコマは黒塗りのままになる（2026-12-14 2026-12-14-b-2026-12-13-b-IMG_0004-trs.mp4 の74〜97コマ目が黒）。
      // 黒のまま進めず、要素を読み直して同じコマを再取得する。それでも駄目なら直前の正常コマで代用し、黒コマを焼き込まない
      for (let attempt = 1; isBlackExportFrame(mean, lastGoodMean) && attempt <= 3; attempt++) {
        prog(k, `フレーム再取得中 ${attempt}回目`);
        await sleep(attempt * 400);
        if (wv.readyState < 2 || wv.error) await waitProg(reviveVideo(wv), k, '動画を読み直し中');
        await waitProg(seek(target), k, 'フレーム再取得中');
        const retryInfo = await framePresentedInfo(wv, target, 1000, false);
        if (!retryInfo.ok && retryInfo.fired && retryInfo.pt != null && Math.abs(retryInfo.pt - target) > 2.5 / fps && goodCv) {
          ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(goodCv, 0, 0);
          mean = lastGoodMean; staleFallbacks++; break;
        }
        renderFrame(ctx, pick.W, pick.H, win, currentShift());
        mean = exportFrameMean(cv);
      }
      let linesDrawn = !!(staleFrame && goodCv);      // 古い画の代用コマには補助線も描かれているので描き直さない
      if (isBlackExportFrame(mean, lastGoodMean)) {
        if (goodCv) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(goodCv, 0, 0); blackFallbacks++; linesDrawn = true; }      // 再取得できなければ直前の正常コマで代用する（黒よりは時刻のずれの方がましで、少なくとも黒画面にはならない）。控えには補助線も描かれているので描き直さない
      } else if (mean != null) {
        lastGoodMean = mean;      // このキャンバスが次回の控えになる（下で補助線を描いた後もそのまま残す）
      }
      if (!fast && k + 1 < n) pend = seek(t0 + (k + 1.5) / fps);          // このコマの画は取得済みなので、補助線描画・エンコードと並行して次のフレームのデコードを始める（連続取り込みを使う場合は再生位置を邪魔しないよう先読みしない）
      if (!linesDrawn && (!S.expSnapshot || S.expSnapshot.linesOn)) drawLinesWin(ctx, win, pick.W, true);
      if (!isBlackExportFrame(mean, lastGoodMean) && mean != null) goodCv = cv;
      emit(cv, k);
      if (enc.encodeQueueSize > 6) await waitProg((async () => { while (enc.encodeQueueSize > 6 && !encErr) await sleep(10); })(), k + 1, 'エンコード待ち');
      prog(++k);
      if (fast && k < n) {      // 次のコマから連続取り込みを試み、進まない環境では速度を落として最後は従来方式だけにする
        const from = k; k = await playPass(k);
        if (k < n && k - from < 10) { rate = Math.max(0.0625, rate * 0.6); if (++shortRuns >= 4) fast = false; }
      }
    }
    await waitProg(enc.flush(), n, '仕上げ中');
    if (encErr) throw encErr;
    muxer.finalize();
    // 通常の完了表示（解像度・所要時間・経路内訳）は出さない（2026-12-16 ユーザー依頼）。
    // 結果に影響した異常（環境制限による縮小、取得できなかったコマの代用）だけは、
    // 保存用の結果画面に注意として添える。失敗は従来どおり結果画面で知らせる
    const notes = [];
    if (pick.W !== ow || pick.H !== oh) notes.push(`この環境の制限で ${pick.W}×${pick.H} に縮小しました。`);
    if (blackFallbacks) notes.push(`取得できなかった ${blackFallbacks} フレームは直前のコマで代用しました。`);
    if (staleFallbacks) notes.push(`提示が遅れた ${staleFallbacks} フレームは直前のコマで代用しました。`);
    await deliver(new Blob([target.buffer], { type:'video/mp4' }), 'mp4', handle, notes.join(''));
  } catch (e) {
    console.error(e);
    hideOverlay();                                                     // 動画の表示を隠したままにしない（エラーはこの画面で知らせる）
    releaseResultVideo(); $('#resultTitle').textContent = '書き出しに失敗しました'; $('#resultBody').textContent = '書き出しに失敗しました：' + (e.message || e);
    setSaveInfo('もう一度お試しください。うまくいかないときは、書き出し範囲（開始・終了）を短くするか、表示を縮小して画角を小さくしてください。');
    $('#btnShare').classList.add('hidden'); $('#resultModal').classList.remove('hidden');
  } finally {
    dmx = null;      // 高速復号のために読み出したファイルのメモリを解放する
    try { wv.pause(); wv.playbackRate = 1; if (wv !== video) wv.remove(); } catch (e) {}      // 連続取り込みで置いた作業用要素を片付ける
    if (shared) S.rtExport = false; else releaseWork();                // PC：作業用の動画要素を解放して、メモリを空ける
    try { if (srcIsMjpeg()) { await showAt(previewT); } else { await seek(previewT, video); paint(); } updateTimeUI(); } catch (e) {}       // プレビューを元の位置に戻して描き直す（JPEG方式はフレーム表示で戻す）
    S.expSnapshot = null;
    S.busy = false; $('#btnExport').disabled = false; $('#btnExportTop').disabled = false;      // 復帰シークが終わるまで busy を維持し、その間に始まったコマ送り・再書き出し・取り込みと競合しない
  }
}
async function exportRealtime(ow, oh, win){
  S.rtExport = true;
  try { await exportRealtimeInner(ow, oh, win); } finally { S.rtExport = false; }
}
async function exportRealtimeInner(ow, oh, win){
  if (!('MediaRecorder' in window)) throw new Error('このブラウザは動画の書き出しに対応していません（Chrome / Edge / Safari の最新版をお使いください）');
  const cv = document.createElement('canvas'); cv.width = ow; cv.height = oh;
  const ctx = cv.getContext('2d'), stream = cv.captureStream(S.fps);
  const mime = ['video/mp4;codecs=avc1.640033', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find(m => MediaRecorder.isTypeSupported(m));
  if (!mime) throw new Error('対応する録画形式がありません');
  const rec = new MediaRecorder(stream, { mimeType:mime, videoBitsPerSecond:Math.round(Math.min(30e6, ow*oh*S.fps*0.08)) });
  const chunks = []; rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
  let recErr = null; rec.onerror = e => { recErr = e; try { video.pause(); } catch (err) {} };      // エラーで止まった録画を成功として保存しない
  const stopped = new Promise(res => { rec.onstop = res; });
  if (srcIsMjpeg()) {      // JPEG方式：動画要素を再生せず、JPEGフレームを実時間ペースで描いて録画する。取得できないコマは直前コマで代用する
    const fps = S.fps || 30, t0 = S.start, n = Math.max(1, Math.floor((S.end - S.start) * fps));
    const goodCv2 = document.createElement('canvas'); goodCv2.width = ow; goodCv2.height = oh;
    const goodCtx2 = goodCv2.getContext('2d');
    let lastGoodMean2 = null, fallbacks2 = 0;
    clearShift();
    rec.start(250);
    const startedAt = performance.now();
    const gotRt = await decodeAt(Array.from({ length:n }, (_, k) => t0 + (k + 0.5) / fps), async (srcCv, k) => {
      renderFrame(ctx, ow, oh, win, currentShift(srcCv, true), srcCv);
      const mean = exportFrameMean(cv);
      if (isBlackExportFrame(mean, lastGoodMean2)) {
        fallbacks2++;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        if (lastGoodMean2 != null) ctx.drawImage(goodCv2, 0, 0);
        else { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, ow, oh); }
      } else if (mean != null) {
        lastGoodMean2 = mean;
        goodCtx2.setTransform(1, 0, 0, 1, 0, 0); goodCtx2.drawImage(cv, 0, 0);
      }
      if ((!S.expSnapshot || S.expSnapshot.linesOn)) drawLinesWin(ctx, win, ow, true);
      expProgress((k + 1) / n, `録画中（実時間で処理します）… ${k + 1} / ${n} フレーム`);
      const waitMs = startedAt + (k + 1) * 1000 / fps - performance.now();
      if (waitMs > 0) await sleep(waitMs);
    });
    if (gotRt < n) {      // 供給が止まった分も直前コマで埋めて、長さを保つ
      for (let k = gotRt; k < n; k++) {
        fallbacks2++;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        if (lastGoodMean2 != null) ctx.drawImage(goodCv2, 0, 0);
        else { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, ow, oh); }
        const waitMs = startedAt + (k + 1) * 1000 / fps - performance.now();
        if (waitMs > 0) await sleep(waitMs);
      }
    }
    if (rec.state !== 'inactive') rec.stop(); await stopped;
    if (recErr) throw new Error('録画中にエラーが発生しました：' + ((recErr.error && recErr.error.message) || recErr.message || recErr));
    if (!chunks.length) throw new Error('書き出した動画データが空でした');
    const ext2 = mime.startsWith('video/mp4') ? 'mp4' : 'webm';
    await deliver(new Blob(chunks, { type:mime.split(';')[0] }), ext2, ext2 === 'mp4' ? S.pickHandle : null,
      fallbacks2 ? `取得できなかった ${fallbacks2} フレームは直前のコマで代用しました。` : '');
    return;
  }
  await seek(S.start, video);
  let startInfo = await framePresentedInfo(video, S.start + 0.5 / (S.fps || 30), 700, false);      // 開始フレームが実際に提示されてから録画を始める（シーク前の表示フレームが先頭に混入しないように）
  if (!startInfo.ok && startInfo.fired) { await seek(S.start, video); startInfo = await framePresentedInfo(video, S.start + 0.5 / (S.fps || 30), 1000, false); }
  rec.start(250); video.playbackRate = 1; await video.play();
  const goodCv = document.createElement('canvas'); goodCv.width = ow; goodCv.height = oh;      // 直前の正常コマ（取得失敗時に黒コマを焼き込まないための控え）
  const goodCtx = goodCv.getContext('2d');
  let lastGoodMean = null, lastCopyT = -1, lastRtPt = null;
  await new Promise(res => {
    const tick = () => {
      const pt = presentedOf(video);
      const stale = pt != null && (Math.abs(pt - video.currentTime) > 2.5 / Math.max(1, S.fps || 30) || (lastRtPt != null && pt <= lastRtPt));
      if (video.readyState >= 2 && !stale) {      // フレームが取得できない・提示が遅れている間は描き直さず、直前の画を残す（黒塗りや古い画で上書きしない）
        if (pt != null) lastRtPt = pt;
        renderFrame(ctx, ow, oh, win, currentShift(video), video);
        const mean = exportFrameMean(cv);
        if (isBlackExportFrame(mean, lastGoodMean)) {
          if (lastGoodMean != null) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(goodCv, 0, 0); }
        } else if (mean != null && video.currentTime - lastCopyT >= 1 / Math.max(1, S.fps || 30)) {
          goodCtx.setTransform(1, 0, 0, 1, 0, 0); goodCtx.drawImage(cv, 0, 0); lastGoodMean = mean; lastCopyT = video.currentTime;
        }
        if ((!S.expSnapshot || S.expSnapshot.linesOn)) drawLinesWin(ctx, win, ow, true);
      }
      expProgress((video.currentTime - S.start) / (S.end - S.start), `録画中（実時間で処理します）… ${fmt(video.currentTime)}`);
      if (video.currentTime >= S.end || video.ended) res(); else requestAnimationFrame(tick);
    };
    tick();
  });
  video.pause(); if (rec.state !== 'inactive') rec.stop(); await stopped;
  if (recErr) throw new Error('録画中にエラーが発生しました：' + ((recErr.error && recErr.error.message) || recErr.message || recErr));
  if (!chunks.length) throw new Error('書き出した動画データが空でした');
  const ext = mime.startsWith('video/mp4') ? 'mp4' : 'webm';
  await deliver(new Blob(chunks, { type:mime.split(';')[0] }), ext, ext === 'mp4' ? S.pickHandle : null);
}

