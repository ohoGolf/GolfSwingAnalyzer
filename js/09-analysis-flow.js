/* ================= 全体の流れ ================= */
const PANELS = ['#view', '#tools', '#zoomTools', '#scrubRow', '#btnExportTop'];      // 解析完了で出すもの。「設定」ボタンは起動直後から常時表示するので含めない（取り込み・録画モードなど、動画が無くても意味を持つ設定があるため）
S.importSrc = Store.get('gsa.importSrc', v => v === 'rec' || v === 'file', 'file');      // 取り込み方法の選択は端末に保存して再起動後も保持する（作業スナップショットとは別）
S.zoomToolsOn = Store.get('gsa.zoomTools', v => v === '0' || v === '1', '1') === '1';      // 右端の拡大・縮小・パンボタンの表示ON/OFFも端末に保存して再起動後も保持する
// 処理時間・診断文字はアプリ起動時はOFF（2026-12-22 ユーザー依頼）。前回ONにしていても引き継がず、必要なときに設定一番下でONにする
S.timeLogOn = false;
S.diagOn = false;
S.loadMode = Store.get('gsa.loadMode', v => v === 'normal' || v === 'keep', S.loadMode);      // 読み込み・録画モードも端末設定として保存する（動画が無い状態で変えて再起動しても失われない。旧作業スナップショットだけにある値は復元時に一度だけ移行する）
S.recMode = Store.get('gsa.recMode', v => v === 'normal' || v === 'keep', S.recMode);
S.expW = +Store.get('gsa.expW', v => v === '0' || (isFinite(+v) && +v >= 160 && +v <= 7680), '0');      // 書き出し横幅も端末設定として保存する（0＝自動＝表示部分の解像度そのままが既定。不正な保存値は自動に戻す）
{      // 補助線ON/OFF・線の太さも端末設定として保持する（不正な保存値は既定値のまま）
  const chk = $('#chkLines'); if (chk) chk.checked = Store.get('gsa.chkLines', v => v === '0' || v === '1', '1') === '1';
  const thick = $('#thick'), tv = Store.get('gsa.thick', v => isFinite(+v) && +v >= 0.5 && +v <= 3, null);
  if (thick && tv != null) thick.value = tv;
}
window.addEventListener('storage', e => {      // Stage Managerの2窓で端末設定が食い違わないよう、他窓の変更へ追随する（録画系は録画中の競合を避けるため対象外。再書き込みしないので往復しない）
  if (!e.key) return;
  if (e.key === 'gsa.importSrc' && (e.newValue === 'file' || e.newValue === 'rec')) { S.importSrc = e.newValue; importUI(); }
  else if (e.key === 'gsa.zoomTools' && (e.newValue === '0' || e.newValue === '1')) { S.zoomToolsOn = e.newValue === '1'; zoomToolsUI(); }
  else if (e.key === 'gsa.loadMode' && (e.newValue === 'normal' || e.newValue === 'keep')) { S.loadMode = e.newValue; modeUI(); }
  else if (e.key === 'gsa.recMode' && (e.newValue === 'normal' || e.newValue === 'keep')) { S.recMode = e.newValue; modeUI(); }
  else if (e.key === 'gsa.chkLines' && (e.newValue === '0' || e.newValue === '1')) { const c = $('#chkLines'); if (c) c.checked = e.newValue === '1'; if (S.analyzed) paint(); }
  else if (e.key === 'gsa.thick' && isFinite(+e.newValue) && +e.newValue >= 0.5 && +e.newValue <= 3) { const c = $('#thick'); if (c) c.value = e.newValue; if (S.analyzed) paint(); }
  else if (e.key === 'gsa.expW' && (e.newValue === '0' || (isFinite(+e.newValue) && +e.newValue >= 160 && +e.newValue <= 7680))) { S.expW = +e.newValue; expWUI(); }
});
function zoomToolsUI(){      // 右端の「拡大」「縮小」・パン用矢印ボタンの表示を設定（S.zoomToolsOn）に合わせる。動画が表示されている間だけ出し、設定内のチェックも同期する
  const chk = $('#chkZoomTools'); if (chk) chk.checked = !!S.zoomToolsOn;
  const zt = $('#zoomTools'); if (zt) zt.classList.toggle('hidden', !(S.analyzed && S.zoomToolsOn));
  if (typeof layoutSideTools === 'function') layoutSideTools();      // OFFのときは補助線ボタン（＋線・削除・元に戻す）を中央の既定配置に戻し、ONのときは重ならない配置に合わせ直す
}
const EXP_W_PRESETS = [3840, 2560, 1920, 1280, 960, 640];      // 設定「書き出し横幅」の候補（これ以外の保存値は「数値指定」として扱う）
function expWUI(){      // 設定「書き出し横幅」の選択・数値入力を S.expW に合わせる（0＝自動＝表示部分の解像度そのまま）
  const sel = $('#selExpW'), num = $('#numExpW'), unit = $('#expWUnit');
  if (!sel || !num) return;
  const custom = S.expW > 0 && !EXP_W_PRESETS.includes(S.expW);
  sel.value = S.expW > 0 ? (custom ? 'custom' : String(S.expW)) : 'auto';
  if (S.expW > 0) num.value = S.expW;
  num.classList.toggle('hidden', !custom);
  if (unit) unit.classList.toggle('hidden', !custom);
}
/* 読み込み処理時間のログ（2026-12-15 依頼）：動画を読み込んで補助線まで表示される各処理の
   実測秒数を、動画の右上の角に項目ごとに表示する。診断表示は動画を動かしても見えるよう、
   従来どおり動画左上に常時表示する。操作の邪魔にならないようタップは通し
   （CSS pointer-events:none）、時間では消さず、再生・コマ送り・スライダー・
   動画タップ等の操作開始まで保持する。消えた後も設定「検出結果」の処理時間で確認できる */
let timeLogDismissed = true;      // 操作開始で消えた処理時間は、設定をONに戻しても再表示しない（次の読み込みで改めて出す）。設定OFFで消えただけの場合は、操作前ならONで戻せる
function hideTimeLog(){ timeLogDismissed = true; const el = $('#timeLog'); if (el) el.classList.add('hidden'); }
function overlayTextUI(){      // 設定一番下の2つのチェックと、動画上の処理時間・診断文字の表示を設定（S.timeLogOn / S.diagOn）に合わせる
  const ct = $('#chkTimeLog'); if (ct) ct.checked = !!S.timeLogOn;
  const cd = $('#chkDiag'); if (cd) cd.checked = !!S.diagOn;
  const dbg = $('#dbgInfo'); if (dbg) dbg.style.display = S.diagOn ? '' : 'none';      // 診断文字は描画側で更新し続け、表示だけ切り替える（ONに戻したときに古い表示のままにならない）
  if (!S.timeLogOn) { const el = $('#timeLog'); if (el) el.classList.add('hidden'); }
  else if (!timeLogDismissed) showTimeLog();      // 操作開始前なら、OFF→ONで読み込み直後の処理時間を戻す
}
let timeLogPosKey = '';
function positionTimeLog(){      // 処理時間ログを動画の右上の角に置く。右端の拡大・パンボタンや補助線ボタンと重なる場合は、その左隣へ寄せる
  const el = $('#timeLog');
  if (!el || el.classList.contains('hidden')) { timeLogPosKey = ''; return; }
  const key = [view.offsetLeft, view.offsetTop, view.offsetWidth, el.offsetWidth, el.offsetHeight,
    ...['#zoomTools', '#tools'].map(id => { const b = $(id); return b && !b.classList.contains('hidden') ? b.offsetLeft + ',' + b.offsetTop + ',' + b.offsetHeight : '-'; })].join('/');
  if (key === timeLogPosKey) return;      // 描画のたびに呼ばれるため、配置が変わっていないときは何もしない
  timeLogPosKey = key;
  const top = view.offsetTop + 6;
  let right = view.offsetLeft + view.offsetWidth - 8;      // 動画の右端から8px内側をログの右端にする
  for (const id of ['#zoomTools', '#tools']) {
    const b = $(id);
    if (!b || b.classList.contains('hidden')) continue;
    const bTop = b.offsetTop, bBottom = bTop + b.offsetHeight;
    if (b.offsetLeft < right && bTop < top + el.offsetHeight && bBottom > top) right = Math.min(right, b.offsetLeft - 8);      // 縦に掛かるボタン群があるときは、その左隣まで下がる
  }
  el.style.top = top + 'px';
  const leftMin = view.offsetLeft + 8;
  el.style.maxWidth = Math.max(40, right - leftMin) + 'px';      // 使える幅で折り返す。最大幅をステージ基準のままにすると、内訳行が長いときに左端へ寄せても右端が動画の右側の余白へはみ出していた（2026-12-15 スクショで確認）
  el.style.left = Math.max(leftMin, right - el.offsetWidth) + 'px';      // 狭い動画でも左端・右端からはみ出さない
}
function showTimeLog(){
  const el = $('#timeLog'), tm = S.tm;
  if (!el || !tm || tm.total == null) return;
  timeLogDismissed = false;      // 読み込み直後の表示期間に入った（設定OFFでも、操作前にONへ戻せば出せる）
  if (!S.timeLogOn) { el.classList.add('hidden'); return; }
  const f = x => (x == null ? '-' : x.toFixed(2)) + ' 秒';
  const rows = [
    ['動画の読み込み', tm.load],
    ['fps判定・姿勢推定の準備', tm.prep],
    ['スイング探索' + (tm.n1 ? '（' + tm.n1 + 'コマ）' : ''), tm.pass1],
    ['詳細解析' + (tm.n2 ? '（' + tm.n2 + 'コマ）' : ''), tm.pass2],
    [tm.keep ? '補助線（継続）' : '補助線の計算', tm.lines],
    ['背景の揺れ・表示範囲', tm.crop],
    ['初期表示', tm.disp],
  ].filter(r => r[1] != null);
  // スイング探索・詳細解析は、シーク待ち／提示確認／姿勢推定／描画・その他の内訳も出す
  // （1コマあたりの待ちの支配要因を実機で特定するため。内訳の合計は各処理時間と一致する）
  const lines = [];
  for (const r of rows) {
    lines.push(r[0] + '　' + f(r[1]));
    const stat = r[0].startsWith('スイング探索') ? tm.scan1 : r[0].startsWith('詳細解析') ? tm.scan2 : null;
    if (stat) lines.push('　内訳　' + scanStatText(stat, r[1]));
  }
  const body = $('#timeLogBody'); if (body) body.textContent = '［処理時間］\n' + lines.join('\n') + '\n合計　' + f(tm.total);
  el.classList.remove('hidden');      // 幅を測って右上の角に置くため、先に表示する
  positionTimeLog();      // 時間では消さず、操作開始（js/10）まで保持する
}
function importUI(){      // 取り込み方法（ファイルから読み込み／録画）の選択表示と、「動画取り込み」ボタンの見た目を S.importSrc に合わせる
  const rec = S.importSrc === 'rec';
  // 設定内と「動画取り込み」ボタンのポップアップ内の両方を同期する（どちらで変えても両方に反映される）
  // 選択状態はボタンの色（.modebtn.on）で示し、文字の先頭に四角は付けない（2026-12-17 ユーザー依頼）
  for (const [bf, br, fileLabel] of [[$('#btnSrcFile'), $('#btnSrcRec'), 'ファイル'], [$('#btnPopSrcFile'), $('#btnPopSrcRec'), 'ファイルから読み込み']]) {
    if (!bf || !br) continue;
    bf.classList.toggle('on', !rec); br.classList.toggle('on', rec);
    bf.textContent = fileLabel;      // 設定メニューでは「ファイル」、取り込み方法の選択では「ファイルから読み込み」（2026-12-22 ユーザー依頼）
    br.textContent = '録画';
  }
  const note = $('#importNote');
  if (note) {
    // 動画読み込み後は「動画取り込み」に関する説明を表示しない（起動直後の案内としては残す）。
    // 解析完了（analyzed）だけでなく、ファイルが選ばれた時点（file あり）でも消す。
    // 実機で消えていない報告があったため、クラスと inline style の両方で確実に消す
    const hideNote = !!(S.analyzed || S.file);
    note.classList.toggle('hidden', hideNote);
    note.style.display = hideNote ? 'none' : '';
  }
  const bi = $('#btnImport');
  if (bi) {
    bi.classList.toggle('recbtn', rec);      // 録画を選んでいるときは赤くして、トップ行でも分かるようにする
    // title属性（ブラウザ標準ツールチップ）は付けない。iPadのDocumentsビューアでは
    // 長押し等で出た説明ツールチップが、動画を読み込んだ後も画面中央に残って消せなかった
    // （2026-12-14 実機報告）。表示中のネイティブツールチップをページ側から確実に消す
    // 手段がないため、属性自体を持たせない。説明は初期画面のドロップ案内と、
    // 設定内の説明（読み込み前に表示）・取り込みポップアップで伝える
    bi.removeAttribute('title');
  }
}
function modeUI(){      // 設定先頭の読み込み・録画モード切替ボタンの選択状態を S.loadMode / S.recMode に合わせる
  const ln = $('#btnModeLoadN'), lk = $('#btnModeLoadK'), rn = $('#btnModeRecN'), rk = $('#btnModeRecK');
  if (!ln || !lk || !rn || !rk) return;
  ln.classList.toggle('on', S.loadMode !== 'keep');
  lk.classList.toggle('on', S.loadMode === 'keep');
  rn.classList.toggle('on', S.recMode !== 'keep');
  rk.classList.toggle('on', S.recMode === 'keep');
  importUI();
  zoomToolsUI();      // 設定を開くたびに、拡大・縮小・パンボタンの表示ON/OFFのチェックも現在の設定に合わせ直す
  overlayTextUI();    // 処理時間・診断文字の表示ON/OFFのチェックも現在の設定に合わせ直す
  expWUI();           // 書き出し横幅の選択も現在の設定に合わせ直す
}
async function measureShiftAt(t){      // 指定時刻のカメラずれ量を測る。高速復号が使えれば対象時刻のコマそのもので測り、シーク方式では提示が確認できない場合は null を返す（古い画で測ったずれを全ランドマーク・補助線へ適用しないため。2026-12-16 全体検証）
  if (!S.stab || !S.stab.ref) return null;
  const seq0 = videoSeq, url0 = S.url;
  const clamp = v => [Math.max(-S.stab.mx, Math.min(S.stab.mx, v[0])), Math.max(-S.stab.my, Math.min(S.stab.my, v[1]))];
  if (typeof decodeAt === 'function' && S.url && ('VideoDecoder' in window) && !(S.file && S.file.size > 600 * 1024 * 1024)) {
    let v = null;
    try { const got = await decodeAt([t], src => { v = estShift(grabSmall(src).g); }); if (seq0 !== videoSeq || url0 !== S.url) return null; if (got >= 1 && v) return clamp(v); } catch (e) { /* シーク方式へ */ }
  }
  await seek(t, video);
  let ok = await framePresented(video, t);
  if (!ok) { await seek(t, video); ok = await framePresented(video, t, 1000); }
  if (!ok || seq0 !== videoSeq || url0 !== S.url) return null;
  return clamp(estShift(grabSmall(video).g));
}
let intakeBusy = false;      // 読み込み・解析の排他。2本同時に解析すると動画要素・姿勢推定・状態を取り合い、古い解析が新しい動画を上書きする
async function handleFile(file, opts){
  if (!file) return;
  if (S.busy || S.rtExport) { showError('書き出し中は動画を取り込めません。書き出しが終わってからお試しください。', true); return; }      // 書き出しと読み込みが同じ動画要素・状態を取り合わないようにする
  if (intakeBusy || S.restoring) { showError('動画の読み込み・復元中です。終わってからお試しください。', true); return; }
  if (typeof recStopPending !== 'undefined' && recStopPending) return;      // 録画終了直後の解析準備中（画面は既に録画画面を離れている）に別の動画を割り込ませない。録画した動画自身は finishRec／relayDoLoad が印を外してから渡す。エラー表示で解析準備の表示を上書きしない
  if ((typeof recMR !== 'undefined' && recMR) || !$('#recModal').classList.contains('hidden') || !$('#relayModal').classList.contains('hidden') || (typeof relayKnownRecording !== 'undefined' && relayKnownRecording === true)) { showError('録画画面を開いている間は動画を取り込めません。録画を終えるか画面を閉じてからお試しください。', true); return; }      // 中継録画の完了取り込みも画面を閉じた後に呼ばれる（relayDoLoad）      // 録画完了時の取り込みは画面を閉じた後に呼ばれる。開いたまま取り込むと、録画完了がその動画を上書きして録れた分を失う
  intakeBusy = true;
  try { return await handleFileInner(file, opts); } finally { intakeBusy = false; }
}
async function handleFileInner(file, opts){
  opts = opts || {};
  stopPlayAll();      // 復帰中・開始待ち中の自動再開も含めて止める
  if (typeof fitLock !== 'undefined') fitLock = null;      // 新しい動画では表示サイズの固定をやり直す（fit-lock variant）
  // 継続読込：いま表示している補助線（手で直したものも）を控えておき、次の動画にそのまま使う
  let keep = null;
  if (opts.keep && S.analyzed && S.segs && S.segs.length) {
    keep = {
      vw:S.vw, vh:S.vh, view:S.view, layoutMode:S.layoutMode, selView:$('#selView').value, O:S.O && S.O.slice(), Oauto:S.Oauto, shaftUp:S.shaftUp, silM:S.silM && Object.assign({}, S.silM), headAnchorDx:S.headAnchorDx || 0, customN:S.customN,
      segs:S.segs.map(g => Object.assign({}, g, { p1:g.p1.slice(), p2:g.p2.slice(), auto:g.auto && [g.auto[0].slice(), g.auto[1].slice()] }))
    };
  }
  if (await codecOfFile(file) === 'mp4v') {      // MPEG-4 Part 2（mp4v）はどのブラウザでも再生できない（2022-09-22-102733.mp4）。状態を消す前に判定し、前の動画の表示を残したまま理由と対処を伝える
    $('#phase').textContent = '読み込めませんでした'; $('#status').textContent = ''; $('#fill').style.width = '0%';
    showError(mp4vMessage(file.name), true);
    return;
  }
  const loadSeq = invalidatePreviewForNewVideo();            // 動画が切り替わる時点で、前の動画（カメラ録画等）のフレームキャッシュ・表示画像・構築中処理・提示記録を無効化する。解析が終わるまで fcEnsure は動かないため、ここで止めないと解析中も前の動画の構築が進み続け、新しい動画の表示に前のコマが混入する経路になる（2026-12-14 報告）。mp4v で読み込めない場合は上の判定で戻り、前の動画の表示を残す
  S.keepInfo = null; Persist.reset(); clearUndo();            // 動画が変わったら補助線編集のundo履歴は引き継がない
  Object.assign(S, { file, analyzed:false, badKeys:false, repaired:false, customs:[], customN:0, addMode:false, sel:null, layoutMode:'auto', motionBox:null, stab:null, winCrop:null, segs:[], O:null, silM:null, vStart:null, vEnd:null, Odbg:null, anchorD:null, Onote:null, silSamples:null, OrepT:null, anchorRaw:null });      // 診断（th/tf・補正値）も前の動画のものを残さない（継続読み込みで前動画の値が出続けるのを防ぐ）
  importUI();      // ファイルが選ばれた時点で、設定内の「動画取り込み」に関する説明を隠す
  hideTimeLog();      // 前の動画の処理時間ログを残さない
  $('#err').textContent = '';
  document.body.classList.remove('has-video');
  stage.classList.remove('empty'); $('#dropHint').classList.add('hidden');
  for (const id of PANELS) $(id).classList.add('hidden');
  closeMenu(); closeImportPop(); $('#resultModal').classList.add('hidden');
  try {
    const tm = S.tm = {}; let tl = performance.now(), t00 = tl;
    const lap = k => { const n = performance.now(); tm[k] = (n - tl) / 1000; tl = n; };
    // 画像認識（解析）に入るまでの各段階で、いま何を行っているかを表示する（2026-12-21 ユーザー依頼。内部カメラ・外部USBカメラ・ファイル読み込みとも同じ処理・同じ表示）
    setPhase(opts.fromRecording ? '録画した動画を読み込み中…' : '動画を読み込み中…', 0.02, file.name + '（約' + Math.max(1, Math.round(file.size / 1048576)) + ' MB）— 動画を開いて、先頭のコマを表示できるか確認しています');
    await loadVideo(file);          // まず元ファイルで読み込み、1フレーム目を先に表示する（ファイル選択画面や前の画面が長く残らないように。修復や解析はその後）
    if (loadSeq !== videoSeq) return;          // 待っている間に別の動画の読み込みが始まっていたら、この読み込みはここで止める（古い読み込みが新しい動画の表示・状態を上書きしない）
    await showFirstFrame(keep);          // 先頭フレームの提示を確認してから描く（確認前に描くと前の動画のフィニッシュ等が出ることがある）。画面自体は黒に即切り替わる
    if (loadSeq !== videoSeq) return;
    let playFile = file;
    setPhase('動画の形式を確認しています…', 0.025, 'コマ送りに必要なキーフレーム情報（各コマの位置）があるか調べています');
    S.badKeys = await detectBadKeys(file);
    if (loadSeq !== videoSeq) return;
    if (S.badKeys && file.size > 600 * 1024 * 1024) { /* 修復はファイル全体を2重にメモリへ読むため、大容量では修復せず精密コマ送り方式（badKeysのまま）で読む */ }
    else if (S.badKeys) {          // キーフレーム位置表が無い動画は、アプリ内で修復してから読み込む（修復できれば通常の動画とまったく同じに扱える）
      setPhase('キーフレーム情報を修復しています…', 0.028, '各コマの位置表を作り直しています。終わり次第、フレームレートの判定へ進みます');
      const fixed = await repairBadKeys(file);
      if (fixed) { if (loadSeq !== videoSeq) return; playFile = fixed; S.badKeys = false; S.repaired = true; await loadVideo(playFile); if (loadSeq !== videoSeq) return; await showFirstFrame(keep); if (loadSeq !== videoSeq) return; }      // 修復した動画に差し替えたら、1フレーム目も描き直す（提示確認込み）
    }
    lap('load');          // 動画の読み込み（先頭フレーム表示・キーフレーム修復を含む）
    setPhase('フレームレートを判定しています…', 0.03, '動画のコマ数と長さから、1秒あたりのコマ数（fps）を調べています');
    S.fps = await estimateFps(playFile, opts.knownFps);      // 録画直後は録画時の実測fpsも渡す（コンテナから読めない形式の保険）
    if (loadSeq !== videoSeq) return;
    setPhase('姿勢推定（画像認識）の準備をしています…', 0.04, '体の位置を読み取る準備をしています。終わり次第、スイングを探します');
    await initPose();
    lap('prep');          // fps判定と姿勢推定エンジンの準備
    await analyze();                         // 内部で S.tm.pass1 / S.tm.pass2 を記録する
    if (loadSeq !== videoSeq) return;          // 解析中に別の読み込みが始まっていたら、補助線・表示へ進まない
    tl = performance.now();
    if (keep) {
      // 継続読込：アングル・打球位置・補助線は前の動画のものをそのまま使う（動画の大きさが違うときは、位置を拡大・縮小して合わせる）
      const sx = S.vw / keep.vw, sy = S.vh / keep.vh, asp = Math.abs((S.vw / S.vh) / (keep.vw / keep.vh) - 1);
      S.view = keep.view; $('#selView').value = keep.selView || 'auto'; S.layoutMode = keep.layoutMode; S.shaftUp = keep.shaftUp; S.Oauto = keep.Oauto;
      S.O = keep.O ? [keep.O[0] * sx, keep.O[1] * sy] : null;
      S.silM = keep.silM ? Object.assign({}, keep.silM, { headTop:keep.silM.headTop == null ? null : keep.silM.headTop * sy, headCrown:keep.silM.headCrown == null ? null : keep.silM.headCrown * sy, rear:keep.silM.rear == null ? null : keep.silM.rear * sx, headL:keep.silM.headL == null ? null : keep.silM.headL * sx, headR:keep.silM.headR == null ? null : keep.silM.headR * sx, ankOutL:keep.silM.ankOutL == null ? null : keep.silM.ankOutL * sx, ankOutR:keep.silM.ankOutR == null ? null : keep.silM.ankOutR * sx, hipOutL:keep.silM.hipOutL == null ? null : keep.silM.hipOutL * sx, hipOutR:keep.silM.hipOutR == null ? null : keep.silM.hipOutR * sx }) : null;
      S.headAnchorDx = (keep.headAnchorDx || 0) * sx;
      S.keepInfo = asp > 0.02 ? '継続読込（前の動画の補助線。縦横比が違うため、位置は目安です）' : '継続読込（前の動画の補助線をそのまま使用）';
      S.Onote = S.keepInfo;
      S.segs = keep.segs.map(g => Object.assign({}, g, { p1:[g.p1[0] * sx, g.p1[1] * sy], p2:[g.p2[0] * sx, g.p2[1] * sy], auto:g.auto && [[g.auto[0][0] * sx, g.auto[0][1] * sy], [g.auto[1][0] * sx, g.auto[1][1] * sy]] }));
      S.customs = S.segs.filter(g => g.custom); S.customN = keep.customN || 0;
    } else {
      setPhase('補助線の位置を計算中…', 0.92, '');
      $('#selView').value = 'auto';
      S.silM = await computeSilMeasures();      // 先に測る（地面位置の実測を付け根検出の事前位置に使うため）
      if (loadSeq !== videoSeq) return;
      S.O = await detectOrigin();
      if (loadSeq !== videoSeq) return;
    }
    tm.keep = !!keep;     // 処理時間ログの項目名を「補助線（継続読み込み）」にするため
    lap('lines');
    setPhase('背景の揺れを調べています…', 0.95, '');
    await prepareStabilization();
    if (loadSeq !== videoSeq) return;
    if (!keep && S.anchorRaw) {
      // 線の基準位置を表示開始フレームの体に合わせる（03で測った生の差を使う）。手ブレ補正が効いている動画では、開始フレームのカメラ移動は表示時に取り除かれるので、その分を差し引いて「体の移動分だけ」にする（二重に効かせると、線がカメラ移動の分だけずれる）
      let d = S.anchorRaw;
      if (S.stab && S.stab.enabled && S.stab.ok) { const shS = await measureShiftAt(S.start); if (!shS) d = null; else d = [d[0] - shS[0], d[1] - shS[1]]; }      // ずれ量が確認できないときはアンカー補正自体を行わない（誤った補正を全ランドマークへ掛けない）
      if (d && Math.hypot(d[0], d[1]) > 0.02 * S.T && Math.hypot(d[0], d[1]) < 0.6 * S.T) {
        for (const p of S.setup) { p[0] += d[0]; p[1] += d[1]; }
        S.anchorD = d;
        // silM は複数フレーム計測の統合で開始フレームの体の位置に寄せてあるため、ここではずらさない
      }
    }
    if (!keep && S.stab && S.stab.enabled && S.stab.ok) {
      // 付け根と構え姿勢はアドレス付近のフレームで検出しているが、線は基準フレーム（t0）の座標で描かれ、
      // 表示時にカメラ移動が取り除かれる。検出から基準までの間にカメラが動いていると、線全体がその分だけ
      // ずれる（参考動画C：1.85秒で検出→基準2.45秒の間に約(2,-6)pxのドリフトがあり、シャフトラインが
      // シャフトの上に浮いた）。検出時刻のずらし量を引いて基準フレーム座標に直す。
      // 正面の構え姿勢は上記アンカー補正が同じ変換を含んでいるので、そちらでは姿勢を変換しない
      try {
        // 変換に必要なずれ量を先に全部測り、揃ってから一括で適用する。途中で失敗して
        // 変換済みと未変換が混ざる状態を残さない。ずれ量が確認できない場合は変換自体を行わない
        const needO = (S.view !== 'front' && S.O && S.OrepT != null);
        const needSetup = (!S.anchorRaw && S.setup);
        const needSil = !!(S.silSamples && S.silSamples.length);
        const dO = needO ? await measureShiftAt(S.OrepT) : null;
        const dSetup = needSetup ? await measureShiftAt(S.setupT != null ? S.setupT : addrTime(0)) : null;
        const shSil = needSil ? await measureShiftAt(S.start) : null;
        if ((needO && !dO) || (needSetup && !dSetup) || (needSil && !shSil)) throw new Error('ずれ量を確認できないため座標変換を行いません');
        if (needO) S.O = [S.O[0] - dO[0], S.O[1] - dO[1]];
        if (needSetup) for (const p of S.setup) { p[0] -= dSetup[0]; p[1] -= dSetup[1]; }
        if (needSil) {
          // シルエット計測は開始フレームの体の位置に寄せて統合してあるので、基準座標へは開始時刻の
          // カメラずれを引くだけでよい（計測時刻ごとのずれで変換する旧方式は、計測時刻と変換時刻が
          // ずれる動画で線が浮いた。VID_20261013_211721034 の頭の線）
          const shS = shSil;
          // 開始位置はシルエット計測の開始サンプル自身の値を使う（計測時に構え姿勢との整合を
          // 検証済み。ここで別途 F2 の単一サンプルを引き直すと、暴れたサンプルで統合がずれる）
          const s0 = S.silSamples[0];
          const hmStart = s0.hm, eyeYStart = s0.eyeY;
          const combined = combineSilSamples(S.silSamples, hmStart, eyeYStart, S.T, shS);
          if (combined) S.silM = combined;
        }
      } catch (e) { /* 変換できなければ従来通り（検出フレームの座標のまま描く） */ }
    }
    if (!keep) regenerate(true);          // 初期表示範囲の計算より先に補助線を作る（補助線が全て入る初期表示にするため）
    setPhase('初期表示範囲を計算中…', 0.97, '');
    await computeAutoCrop();
    if (loadSeq !== videoSeq) return;
    clipSegsToWindow();                   // 端点を表示範囲の中に収める（窓は補正の余白ぶん画像より内側になるため）
    lap('crop');
    dmx = null;      // 高速復号のために読み出したファイル全体のメモリをここで解放する（補助線・安定化・初期表示範囲の計測が終わった後。初期表示・フレームキャッシュ構築と同時に保持してメモリ不足にならないため。書き出し時は読み直す）
    if (loadSeq !== videoSeq) return;          // 表示を有効にする直前にも確認する（別の動画の読み込み中に、この動画の表示へ切り替えない）
    S.analyzed = true;
    importUI();      // 読み込み後は設定内の「動画取り込み」に関する説明を隠す
    previewT = previewTarget = S.start; S.vStart = S.start; S.vEnd = S.end; setScrubRange();       // スライダーの範囲は、スイングの開始〜終了
    document.body.classList.add('has-video');
    for (const id of PANELS) $(id).classList.remove('hidden');
    zoomToolsUI();      // 拡大・縮小・パンボタンは設定がOFFなら出さない（PANELSで一律に出した直後に設定へ合わせる）
    stage.classList.remove('empty'); $('#dropHint').classList.add('hidden');      // 読み込み完了時点でドロップ案内の説明テロップを確実に消す（操作するまで残らないように。2026-12-12 報告）
    refreshInfo(); fitView();
    fcResumeAt = Date.now() + 3000;      // 初期表示が終わるまではフレームキャッシュ構築（構築用要素のデコーダ）を始めない。解析でフィニッシュ付近までシークした要素を開始位置へ戻す提示が、構築用デコーダとの競合で遅れると、フィニッシュの画が最初に表示される（2026-12-14 参考動画A-f.MOV、iPadのみ）。構築は再開時刻のタイマーで始まる
    await showInitialStill(S.start);      // 初期表示は提示時刻を確認して控えた開始位置の静止画で出す（js/07 showInitialStill）。待っている間は進捗表示を残し、解析中のシーク先（フィニッシュ等）の画を見せない
    hideOverlay();
    if (loadSeq !== videoSeq) return;
    lap('disp');          // 初期表示（開始位置の静止画を控えて出すまで）
    tm.total = (performance.now() - t00) / 1000;      // 合計は補助線まで表示された時点まで
    fcResumeAt = 0;      // 初期表示が終わったので、フレームキャッシュ構築をすぐ始める（3秒待つと、その間に再生が押された場合にキャッシュ未構築のまま動画要素経路に入り、提示コマが飛んでカクカクする。2026-12-16 実機診断 fc=0/0(構築中) 飛6 復6）
    fitView(); paint();
    refreshInfo();        // 設定「検出結果」の処理時間も、初期表示を含む合計に合わせ直す
    showTimeLog();        // 各処理にかかった時間を動画の右上の角にログ表示する（操作開始まで保持）
    if (isTouchDevice()) disposePose();                 // iPad・Android：姿勢推定エンジンのメモリを手放す（次の動画のときに作り直す）
    Persist.save();                                     // 作業を保存（ページが読み込み直されても復元できるように）
  } catch (e) {
    if (loadSeq !== videoSeq) return;          // 別の読み込みに取って代わられた後の失敗では、新しい動画の画面を消したりエラーを出したりしない
    dmx = null;      // 失敗時も高速復号のメモリを残さない
    console.error(e);
    clearView();      // 失敗したときは前の描画を残さない
    showError((e.message || String(e)) + '　別の動画をドロップするか、「動画取り込み」を押してください。');
    $('#phase').textContent = '解析できませんでした';
  }
}

