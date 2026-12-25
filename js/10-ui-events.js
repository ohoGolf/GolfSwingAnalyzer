/* ================= 設定 ================= */
function openMenu(){ modeUI(); if (typeof syncStabCheckbox === 'function') syncStabCheckbox(); $('#menu').classList.remove('hidden'); $('#menuScrim').classList.remove('hidden'); if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); }      // 開くたびに表示状態（取り込み方法の選択・説明文の表示/非表示）を再評価する。フォーカスは外す（スクリムの下に隠れたボタンへ iPad がスクロールしようとして画面がずれるのを防ぐ。2026-12-12 設定ボタンでファイル名バーが出て画面が下がる報告への対策）
function closeMenu(){ $('#menu').classList.add('hidden'); $('#menuScrim').classList.add('hidden'); if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); }
if ('showSaveFilePicker' in window && !isTouchDevice()) $('#rowPick').classList.remove('hidden');      // 保存先を選べるのは、PCのChrome・Edge
$('#btnMenu').addEventListener('click', () => {      // 2026-12-24 ユーザー依頼：録画を止めた後の解析中（読み込み解析中も）に「設定」を押したら、解析を中断して設定に入る。Sキーもこのボタンを押す経路なので同じになる。録画中は録画画面が覆い、どのキーでも停止＆解析が優先する。書き出し中は中断せず従来どおり設定を開くだけにする
  if ($('#menu').classList.contains('hidden')) { if (typeof cancelAnalysisForSettings === 'function') cancelAnalysisForSettings(); openMenu(); }
  else closeMenu();
});
$('#btnMenuClose').addEventListener('click', closeMenu);
$('#menuScrim').addEventListener('click', closeMenu);
// 設定のスクリムとパネル本体も、ボタン・動画エリアと同じくタップを消費する。
// ここが素のタップのままだと iPad ビューアのファイル名バーが出入りして画面全体が下がり、
// 「閉じる」ボタンが押せなくなる（2026-12-12 報告）。スクリムはタップで閉じる（取り込みポップアップのスクリムと同じ扱い）。
// パネル内は縦スクロールを残すため、移動の小さい「きれいなタップ」だけを touchend で消費し、
// ボタン・入力欄・ラベル等の操作要素へのタップには触らない（ボタンは全ボタン共通の消費処理が担当）
$('#menuScrim').addEventListener('touchstart', e => { e.preventDefault(); }, { passive:false });
$('#menuScrim').addEventListener('touchend', e => { e.preventDefault(); closeMenu(); }, { passive:false });
{
  let mX = 0, mY = 0, mOn = false;
  $('#menu').addEventListener('touchstart', e => { const t = e.changedTouches[0]; mX = t.clientX; mY = t.clientY; mOn = true; }, { passive:true });
  $('#menu').addEventListener('touchend', e => {
    if (!mOn) return; mOn = false;
    const t = e.changedTouches[0];
    if (Math.hypot(t.clientX - mX, t.clientY - mY) >= 12) return;      // スクロール等のドラッグはそのまま
    const mb = e.target.closest && e.target.closest('button'); if (e.target.closest && e.target.closest('button,input,select,textarea,label,a') && !(mb && mb.disabled)) return;      // 操作要素は各自の処理に任せる（無効化ボタンだけは素タップ化を防ぐため消費する）
    e.preventDefault();      // 説明文など素の部分へのタップを消費する
  }, { passive:false });
  $('#menu').addEventListener('click', e => { e.stopPropagation(); });
}
// 設定内のチェックボックス付きラベル（補助線を描く／背景の揺れを補正する等）も素のタップにしない。
// タッチを消費し、きれいなタップのときだけチェックボックスへ click を1回合成する（二重に切り替わらないよう、ラベル経由の click は発生させない）
for (const lb of document.querySelectorAll('#menu label')) {
  const inp = lb.querySelector('input[type=checkbox]'); if (!inp) continue;
  let lX = 0, lY = 0, lOn = false;
  lb.addEventListener('touchstart', e => { const t = e.changedTouches[0]; lX = t.clientX; lY = t.clientY; lOn = true; e.preventDefault(); }, { passive:false });
  lb.addEventListener('touchend', e => { if (!lOn) return; lOn = false; const t = e.changedTouches[0]; e.preventDefault(); if (Math.hypot(t.clientX - lX, t.clientY - lY) < 12) inp.click(); }, { passive:false });
  lb.addEventListener('touchcancel', () => { lOn = false; });
}
for (const id of ['#btnResultClose', '#btnResultCloseTop']) $(id).addEventListener('click', () => { $('#resultModal').classList.add('hidden'); releaseResultVideo(); });      // 結果のプレビュー動画は閉じたときに解放する。閉じるボタンは上部と下部（常時表示）の2か所
// 題名の横の小さいタイムスタンプ（yyyy.mm.dd.hh.mm）は、build.py がビルド時刻（JST）をテンプレートに焼き込む。起動時刻ではないので、ここでは何もしない（バージョン管理用）
modeUI();      // 読み込み・録画モード切替ボタンの初期表示
$('#btnRangeMode').addEventListener('click', () => {      // スライダーと再生の範囲切替：ワンスイング区間 ⇔ 全区間（既定はワンスイング）
  stopPlayAll();      // 再生・開始待ち中に範囲を変えると経路で止まる位置が食い違うため、一度止める
  previewGen++; stepQueue.length = 0; stepTargetIdx = null; previewNext = null;      // 旧範囲向けのコマ操作を残すと、範囲外へスライダーだけ進む
  S.rangeMode = (S.rangeMode === 'all') ? 'one' : 'all';
  $('#btnRangeMode').textContent = (S.rangeMode === 'all') ? '全区間' : 'ワンスイング';
  playEnded = false;
  setScrubRange();
  const t = clampTimeToRangeMode(previewTarget);
  if (t !== previewTarget) showAt(t);      // ワンスイングへ戻したとき現在位置が区間外なら、範囲を広げず近い側の端の画へ移す
  else updateTimeUI();
});

/* ================= ファイル選択・ドロップ ================= */
$('#file').addEventListener('change', e => { const f = e.target.files[0]; if (f) { noteImportUsed('file'); handleFile(f); } e.target.value = ''; });      // 実際にファイルから読み込んだら、次回の「動画取り込み」は選択を出さず直接ファイル読み込みにする（空ステージのタップ等、どの経路で開いた場合も含む。2026-12-12 ユーザー依頼）
function startImport(src){      // 選んだ取り込み方法でそのまま取り込みを始める（読み込み／録画とも通常・継続モードを尊重する）
  if (src === 'rec') startTopRecording();
  else if (S.loadMode === 'keep' && S.analyzed) $('#fileKeep').click();      // 読み込みモードが「継続」のときは補助線を維持する読み込みにする
  else $('#file').click();
}
const setImportSrc = v => { S.importSrc = v; Store.set('gsa.importSrc', v); importUI(); };      // 取り込み方法の選択は端末に保存し、切り替えるまで保持する（再起動後も同じ）
// 起動後の最初の「動画取り込み」タップでだけファイル／録画の選択ポップアップを出し、
// 一度選んだら以降は前回の選択で直接取り込みを開始する（変更は設定内の選択で）。
// このフラグはセッション内だけのもの（永続化しない）で、起動のたびに最初の1回だけ選択が出る
let importChosen = false;
let importUsed = false;      // このセッションで実際に取り込み（ファイル読み込み／録画）が行われたか
let importPendingPick = false;      // ポップアップで選んだ直後で、まだ取り込みが完了していない状態か
// 実際に使った取り込み方法を保存済み選択に反映し、「選択済み」扱いにする。
// ファイルから読み込んだ後は次回タップで直接ファイル読み込み、録画を行った後は直接録画になる
// （2026-12-12 ユーザー依頼）。呼び出し経路：ファイル選択（#file／#fileKeep）、ドロップ、
// アプリ内録画の完了、カメラアプリ撮影（#fileCam）。設定内の表示も importUI で同期する
function noteImportUsed(src){ setImportSrc(src); importChosen = true; importUsed = true; importPendingPick = false; }
// ポップアップで選んだ後にファイル選択／撮影をキャンセルした場合は「選択済み」にせず、
// 次回タップで選択ポップアップを再表示する（設定で切り替えた場合や、既に取り込み済みの場合はそのまま）
function noteImportCancel(){ if (importPendingPick && !importUsed) importChosen = false; importPendingPick = false; }
for (const id of ['#file', '#fileKeep', '#fileCam']) $(id).addEventListener('cancel', noteImportCancel);
$('#btnSrcFile').addEventListener('click', () => { setImportSrc('file'); importChosen = true; });      // 設定で切り替えた場合も「選択済み」として、次回タップから直接開始する
$('#btnSrcRec').addEventListener('click', () => { setImportSrc('rec'); importChosen = true; });
// 「動画取り込み」ボタンのポップアップ：取り込み方法のチェックボックスを
// ボタンから直接開けるようにする（設定内にも同じ選択がある）。チェックをタップしたら選択を保存して、そのまま
// その方法で取り込みを開始する（確認の余分なタップは増やさない）。
// ポップアップをキャンセル（キャンセル／外タップ／Esc／ボタン再タップ）した場合は
// importChosen を立てないので、次回タップでもポップアップが出る
function openImportPop(){
  const pop = $('#importPop'), btn = $('#btnImport');
  importUI();      // 開くたびに現在の選択をチェック状態に反映する
  $('#importScrim').classList.remove('hidden');
  pop.classList.remove('hidden');
  const r = btn.getBoundingClientRect(), pw = pop.offsetWidth, ph = pop.offsetHeight;
  let x = Math.max(8, Math.min(r.left, window.innerWidth - pw - 8));
  let y = r.bottom + 6;
  if (y + ph > window.innerHeight - 8) y = Math.max(8, r.top - ph - 6);      // 下に入らなければボタンの上に出す
  pop.style.left = x + 'px'; pop.style.top = y + 'px';
}
function closeImportPop(){ $('#importPop').classList.add('hidden'); $('#importScrim').classList.add('hidden'); }
$('#btnImport').addEventListener('click', () => {
  if (importChosen) { startImport(S.importSrc); return; }      // 選択済みならポップアップを出さず、前回の選択で直接開始する
  if ($('#importPop').classList.contains('hidden')) openImportPop(); else closeImportPop();
});
const pickImportSrc = v => { setImportSrc(v); importChosen = true; importPendingPick = true; closeImportPop(); startImport(v); };      // 選んだ直後にキャンセルされたら選択を再表示できるよう、完了待ちの印を付ける
$('#btnPopSrcFile').addEventListener('click', () => pickImportSrc('file'));
$('#btnPopSrcRec').addEventListener('click', () => pickImportSrc('rec'));
$('#btnPopCancel').addEventListener('click', closeImportPop);
// ポップアップ外タップで閉じる。スクリムはボタンではないので、iPadでファイル名バーが
// 出入りしないようタッチ自体も消費して閉じる（ボタン類と同じ扱い）
$('#importScrim').addEventListener('click', closeImportPop);
$('#importScrim').addEventListener('touchstart', e => { e.preventDefault(); }, { passive:false });
$('#importScrim').addEventListener('touchend', e => { e.preventDefault(); closeImportPop(); }, { passive:false });
window.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#importPop').classList.contains('hidden')) { e.stopImmediatePropagation(); closeImportPop(); } });      // 取り込み選択表示中のESCはポップアップを閉じるだけにする（後段の通常キー処理へ渡すと、閉じた直後と判定されてアプリ終了まで進んでしまうため）
$('#fileKeep').addEventListener('change', e => { const f = e.target.files[0]; if (f) { noteImportUsed('file'); handleFile(f, { keep:true }); } e.target.value = ''; });
$('#btnModeLoadN').addEventListener('click', () => { S.loadMode = 'normal'; Store.set('gsa.loadMode', S.loadMode); modeUI(); Persist.saveSoon(); });
$('#btnModeLoadK').addEventListener('click', () => { S.loadMode = 'keep'; Store.set('gsa.loadMode', S.loadMode); modeUI(); Persist.saveSoon(); });
$('#btnModeRecN').addEventListener('click', () => { S.recMode = 'normal'; Store.set('gsa.recMode', S.recMode); modeUI(); Persist.saveSoon(); });
$('#btnModeRecK').addEventListener('click', () => { S.recMode = 'keep'; Store.set('gsa.recMode', S.recMode); modeUI(); Persist.saveSoon(); });
stage.addEventListener('click', () => { if (stage.classList.contains('empty')) $('#file').click(); });
$('#btnErrClose').addEventListener('click', () => {
  if (errKeepPrev && S.analyzed) { errKeepPrev = false; hideOverlay(); paint(); return; }      // 読み込み前チェックで弾いた場合は、前の動画の表示をそのまま残す
  errKeepPrev = false; hideOverlay(); stage.classList.add('empty'); $('#dropHint').classList.remove('hidden'); clearView();
});
['dragenter','dragover'].forEach(ev => stage.addEventListener(ev, e => { e.preventDefault(); stage.classList.add('over'); }));
['dragleave','drop'].forEach(ev => stage.addEventListener(ev, e => { e.preventDefault(); stage.classList.remove('over'); }));
// ドロップでファイルから動画を読み込んだら、「動画取り込み」の選択もファイルからの読み込みに
// 切り替える（2026-12-12 ユーザー依頼）。保存済み選択の更新と「選択済み」扱いを含め、
// 次回の「動画取り込み」タップで直接ファイル読み込みになる。設定内の表示も importUI で同期する
const dropFile = f => { if (!f) return; noteImportUsed('file'); handleFile(f); };
stage.addEventListener('drop', e => { dropFile(e.dataTransfer.files[0]); });
window.addEventListener('dragover', e => e.preventDefault());
window.addEventListener('drop', e => { e.preventDefault(); if (!stage.contains(e.target)) dropFile(e.dataTransfer.files[0]); });

/* ================= 再生・コマ送り・書き出し範囲 ================= */
$('#btnPlay').addEventListener('click', togglePlay);
$('#btnPrev').addEventListener('click', () => stepFrames(-1));
$('#btnNext').addEventListener('click', () => stepFrames(1));
$('#btnPrev10').addEventListener('click', () => stepFrames(-10));
$('#btnNext10').addEventListener('click', () => stepFrames(10));
$('#scrub').addEventListener('input', e => showAt(parseFloat(e.target.value)));
// スライダー（シークバーと設定内の各スライダー）のタッチも、ボタン・動画エリアと同じく
// ページ側で消費する。つまみではなくバーをタップすると、素のタップとして iPad ビューアの
// ファイル名バーが出入りし、画像が小さくなったり元の大きさに戻ったりしていた（2026-12-12 報告）。
// ブラウザ標準のタッチ処理を止める代わりに、指の位置から値を決めて input イベントを発火する
// 自前処理で、バータップでのシーク・つまみドラッグ・設定スライダーの操作を従来どおり保つ。
// キーボードの矢印キー操作はフォーカスがあれば従来どおり効く
for (const rg of document.querySelectorAll('input[type=range]')) {
  let rgOn = false, rgPid = null, rgOff = 0;
  const rgValAt = clientX => {
    const r = rg.getBoundingClientRect(); if (r.width < 1) return null;
    const th = parseFloat(getComputedStyle(rg).getPropertyValue('--th')) || 22;
    const inset = Math.min(th / 2, r.width / 2);
    const ratio = Math.max(0, Math.min(1, (clientX - r.left - inset) / Math.max(1, r.width - inset * 2)));
    const min = parseFloat(rg.min) || 0, max = parseFloat(rg.max);
    return min + ratio * ((isFinite(max) ? max : 100) - min);
  };
  const rgSet = clientX => {
    const r = rg.getBoundingClientRect(); if (r.width < 1) return;
    const th = parseFloat(getComputedStyle(rg).getPropertyValue('--th')) || 22;      // つまみの中心が動く範囲（両端はつまみ半径ぶん内側）に合わせる
    const inset = Math.min(th / 2, r.width / 2);
    const ratio = Math.max(0, Math.min(1, (clientX - r.left - inset) / Math.max(1, r.width - inset * 2)));
    const min = parseFloat(rg.min) || 0, max = parseFloat(rg.max);
    const step = parseFloat(rg.step) || 1;
    let v = min + ratio * ((isFinite(max) ? max : 100) - min) + rgOff;      // つまみの端を掴んだときの掴み位置のずれを保つ
    v = Math.round(v / step) * step;
    v = Math.max(min, Math.min(isFinite(max) ? max : 100, v));
    if (parseFloat(rg.value) !== v) { rg.value = v; rg.dispatchEvent(new Event('input', { bubbles:true })); }
  };
  rg.addEventListener('pointerdown', e => {
    e.preventDefault(); e.stopPropagation();
    if (rgOn) return;      // 複数指では最初の指だけを追う
    try { rg.focus({ preventScroll:true }); } catch (err) {}
    rgOn = true; rgPid = e.pointerId;
    { const v0 = rgValAt(e.clientX), cur = parseFloat(rg.value), r = rg.getBoundingClientRect();
      const th = parseFloat(getComputedStyle(rg).getPropertyValue('--th')) || 22;
      const span = (parseFloat(rg.max) - (parseFloat(rg.min) || 0)) || 1;
      rgOff = (v0 != null && Math.abs(cur - v0) <= span * (th / Math.max(1, r.width))) ? cur - v0 : 0; }      // つまみ付近を掴んだときだけずれを保ち、バー部分タップはその位置へ移る
    if (rg.id === 'scrub') { scrubDragging = true; if (playActive()) stopPlayAll(); }      // ドラッグ中は表示処理側がつまみ位置を書き戻さない。つまんだ時点で再生・開始待ちを止める（値が変わらない掴み方でも止まる）
    try { rg.setPointerCapture(e.pointerId); } catch (err) {}
    rgSet(e.clientX);
  });
  rg.addEventListener('pointermove', e => { if (rgOn && e.pointerId === rgPid) { e.preventDefault(); rgSet(e.clientX); } });
  const rgEnd = e => {
    if (!rgOn || e.pointerId !== rgPid) return; rgOn = false; rgPid = null; rgOff = 0; e.preventDefault();
    if (rg.id === 'scrub') { scrubDragging = false; updateTimeUI(); }      // 指を離したら、表示位置（最後に指示された位置）へつまみを合わせる
    rg.dispatchEvent(new Event('change', { bubbles:true }));
  };
  rg.addEventListener('pointerup', rgEnd);
  rg.addEventListener('pointercancel', rgEnd);
  rg.addEventListener('lostpointercapture', () => { rgOn = false; rgPid = null; rgOff = 0; if (rg.id === 'scrub' && scrubDragging) { scrubDragging = false; updateTimeUI(); } });      // 終了通知を取りこぼしても、ドラッグ状態とつまみ位置の書き戻し禁止が残り続けないようにする
  rg.addEventListener('touchstart', e => { e.preventDefault(); }, { passive:false });
  rg.addEventListener('touchend', e => { e.preventDefault(); }, { passive:false });
  rg.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); });
}
$('#tStart').addEventListener('change', e => { if (!S.analyzed) return; const v = parseFloat(e.target.value); if (!isFinite(v)) { refreshInfo(); return; } stopPlayAll(); S.start = Math.min(Math.max(0, v), S.end - 0.2); playEnded = false; resetScrubRange(); refreshInfo(); paint(); });      // 空欄では無言で変えず元に戻す。区間変更後は新しい範囲のキャッシュ構築も始める
$('#tEnd').addEventListener('change', e => { if (!S.analyzed) return; const v = parseFloat(e.target.value); if (!isFinite(v)) { refreshInfo(); return; } stopPlayAll(); S.end = Math.max(Math.min(S.dur, v), S.start + 0.2); playEnded = false; resetScrubRange(); refreshInfo(); paint(); });      // 終了を延ばしたら続きから再生できるよう、終わりの印を消す
$('#btnSetStart').addEventListener('click', () => { if (!S.analyzed) return; stopPlayAll(); S.start = Math.min(previewT, S.end - 0.2); playEnded = false; resetScrubRange(); refreshInfo(); paint(); });
$('#btnSetEnd').addEventListener('click', () => { if (!S.analyzed) return; stopPlayAll(); S.end = Math.max(previewT, S.start + 0.2); playEnded = false; resetScrubRange(); refreshInfo(); paint(); });
$('#btnGoStart').addEventListener('click', () => { if (S.analyzed) showAt(S.start); });
$('#btnGoEnd').addEventListener('click', () => { if (S.analyzed) showAt(S.end); });
$('#btnExport').addEventListener('click', () => { closeMenu(); exportVideo(); });
$('#btnExportTop').addEventListener('click', exportVideo);

/* ================= アングル・スタビライズ ================= */
let viewChangeBusy = false;      // アングル・安定化の非同期切替の排他。連打・動画切替・書き出しと重なると、古い切替が新しい動画へ補助線・表示窓を適用する
function viewChangeBlocked(){ return viewChangeBusy || S.busy || S.rtExport || (typeof intakeBusy !== 'undefined' && intakeBusy) || S.restoring || (typeof recMR !== 'undefined' && recMR); }
$('#selView').addEventListener('change', async e => {
  const v = e.target.value; e.target.blur();
  if (!S.analyzed) return;      // 設定は動画なしでも開けるので、動画依存の操作はここで止める
  if (viewChangeBlocked()) { e.target.value = e.target.dataset.gsaPrev || 'auto'; showError('処理中はアングルを切り替えられません。終わってからお試しください。', true); return; }
  viewChangeBusy = true; const seq0 = videoSeq;
  try {
    stopPlayAll();      // 切替中に再生・復帰が画を描き替えないようにする
    S.view = v === 'auto' ? S.viewAuto : v;
    // 自動判定と違うアングルを手動で選んだ＝自動では正しく見つけられなかった：補助線は画面中央付近に置き、手で合わせられるようにする
    S.layoutMode = (v !== 'auto' && S.view !== S.viewAuto) ? 'center' : 'auto';
    S.O = null; S.Oauto = false; S.Onote = '';
    if (S.layoutMode === 'auto' && S.view === 'back') { await ensureWork(); if (seq0 !== videoSeq) return; const O = await detectOrigin(); if (seq0 !== videoSeq) return; S.O = O; }      // 解析用の動画要素で行い、再生位置の操作と干渉しない
    await computeAutoCrop();                              // アングルに合わせて初期の表示範囲を切り替える
    if (seq0 !== videoSeq) return;
    e.target.dataset.gsaPrev = v;
    fitView(); regenerate(true); refreshInfo(); paint();
  } finally { viewChangeBusy = false; }
});
$('#chkStab').addEventListener('change', async e => {
  if (!S.analyzed || !S.stab || !S.stab.judged) { syncStabCheckbox(); return; }      // 動画を取得して自動判定するまではONにできない（初期値OFFへ戻す。説明文で自動判定であることは示してある）
  if (viewChangeBlocked()) { syncStabCheckbox(); showError('処理中は手ブレ補正を切り替えられません。終わってからお試しください。', true); return; }
  viewChangeBusy = true; const seq0 = videoSeq;
  try {
    stopPlayAll();
    setStabilize(e.target.checked, e.target.checked); S.motionBox = null;      // 手動切替として記録し、復元時に自動判定で上書きしない
    FC.gen++; FC.builtRange = ''; FC.map.clear(); FC.bytes = 0; FC.building = false;      // キャッシュ保存時のずらし量は切替前の条件で測られているため、世代を進めて作り直し、構築中の旧条件コマも混入させない
    await computeAutoCrop();
    if (seq0 !== videoSeq) return;
    e.target.dataset.gsaPrev = e.target.checked ? '1' : '0';
    fitView(); regenerate(false); refreshInfo(); paint();
  } finally { viewChangeBusy = false; }
});
syncStabCheckbox();      // 起動直後は動画未取得＝OFF・判定理由空（ブラウザのフォーム復元でチェックが戻っていても消す）
/* 画面右端の拡大・縮小・パンボタン（2026-12-14 依頼。PCでピンチが使えないため）。
   ピンチと同じ表示窓（ws.zoom・ws.cx・ws.cy）を動かす。
   押し続けると繰り返す（PCのマウス・iPadの長押しの両方）。タップ消費は全ボタン共通処理に任せる */
function zoomStep(dir){      // dir=+1 拡大、-1 縮小。1回で約1.25倍
  if (!S.analyzed) return;
  const ws = activeWS();
  ws.zoom = dir > 0 ? Math.max(ws.zoom, 0.2) * 1.25 : ws.zoom / 1.25;
  if (ws.zoom < 0.05) ws.zoom = 0;      // 全体表示まで縮小したら0に寄せる（スライダー左端と同じ状態）
  noteZoomStage(ws); clampWS(ws); fitView(); paint();
}
function panStep(dx, dy){      // 画像が矢印の向きへ動くよう、表示窓を反対向きへ窓の大きさの10%ずつ動かす（2026-12-14 ユーザー依頼で当初の移動方向と反対にした。↑なら画像が上へ、←なら画像が左へ動く）
  if (!S.analyzed) return;
  const ws = activeWS(), d = winDims(ws);
  ws.cx -= dx * d.w * 0.1; ws.cy -= dy * d.h * 0.1;
  clampWS(ws); paint();
}
for (const [id, fn] of [['#btnZoomIn', () => zoomStep(1)], ['#btnZoomOut', () => zoomStep(-1)],
    ['#btnPanUp', () => panStep(0, -1)], ['#btnPanDown', () => panStep(0, 1)],
    ['#btnPanLeft', () => panStep(-1, 0)], ['#btnPanRight', () => panStep(1, 0)]]) {
  const b = $(id); if (!b) continue;
  let holdT = null, repT = null, repeated = false;
  const stop = () => { if (holdT) { clearTimeout(holdT); holdT = null; } if (repT) { clearInterval(repT); repT = null; } };
  b.addEventListener('click', () => { if (repeated) { repeated = false; return; } fn(); });      // 長押しで繰り返した直後のクリックで余分に1回動かさない
  b.addEventListener('pointerdown', () => { stop(); repeated = false; holdT = setTimeout(() => { repeated = true; fn(); repT = setInterval(fn, 90); }, 380); });
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, stop);
}
/* 右端の2つのボタン群（拡大・パン＝右上、＋線・削除・元に戻す＝中央）が重ならないよう、
   ステージの実寸を見て配置を調整する（2026-12-14 実機報告：PCの窓の高さによって
   「縮小」と「＋線」が重なる）。通常はCSSの既定配置のまま。中央配置の補助線ボタンが
   拡大・パンボタンの下端に掛かる場合は、補助線ボタンをその下へずらす。それでも
   ステージ内に収まらない低さでは、拡大・パンボタンを1列左（補助線ボタンの左隣）へ
   寄せて横に並べる。極端に低いときは両群とも compact 表示に縮めてから判定し直す。
   選択中の線名（#selName）は補助線ボタンの下に絶対配置されるので、その分も場所を空ける */
function layoutSideTools(){
  const tools = $('#tools'), zoom = $('#zoomTools');
  if (!tools || !zoom || !stage) return;
  tools.classList.remove('compact'); zoom.classList.remove('compact');
  tools.style.top = ''; tools.style.transform = ''; zoom.style.right = ''; zoom.style.top = '';
  if (tools.classList.contains('hidden') || zoom.classList.contains('hidden')) return;
  const H = stage.clientHeight; if (H < 20) return;
  const sel = $('#selName');
  const selH = (sel && sel.textContent) ? sel.offsetHeight + 8 : 0;
  let zh = zoom.offsetHeight, th = tools.offsetHeight;
  if (zh + 16 > H || th + selH + 16 > H) {      // どちらか一方でも縦に収まらない低さなら、まず両群を縮める
    tools.classList.add('compact'); zoom.classList.add('compact');
    zh = zoom.offsetHeight; th = tools.offsetHeight;
  }
  const margin = 8, gap = 8;
  const zoomBottom = margin + zh;
  const centerTop = (H - th) / 2;
  if (centerTop >= zoomBottom + gap && centerTop + th + selH <= H - margin) return;      // 既定配置（右上＋中央）で重ならず収まる
  const belowTop = zoomBottom + gap;
  if (belowTop + th + selH <= H - margin) {      // 補助線ボタンを拡大・パンボタンの下へずらせば収まる
    tools.style.top = belowTop + 'px'; tools.style.transform = 'none';
    return;
  }
  // 縦に並べきれない低さ：拡大・パンボタンを補助線ボタンの左隣の列へ寄せる
  zoom.style.right = (margin + tools.offsetWidth + gap) + 'px';
  zoom.style.top = Math.max(margin, Math.min(margin, H - margin - zh)) + 'px';
  const toolsTop = Math.max(margin, Math.min(centerTop, H - margin - th - selH));
  tools.style.top = toolsTop + 'px'; tools.style.transform = 'none';
}
window.addEventListener('resize', layoutSideTools);
if (window.ResizeObserver) new ResizeObserver(layoutSideTools).observe(stage);      // 窓の大きさ変更だけでなく、スライダー行の表示等でステージだけ変わる場合も追随する
$('#thick').addEventListener('input', e => { Store.set('gsa.thick', e.target.value); repaint(); });
$('#chkLines').addEventListener('change', e => { Store.set('gsa.chkLines', e.target.checked ? '1' : '0'); repaint(); });
$('#chkZoomTools').addEventListener('change', e => {      // 右端の「拡大」「縮小」・パン用矢印ボタンの表示ON/OFF。端末に保存して次回起動時も保持する
  S.zoomToolsOn = !!e.target.checked;
  Store.set('gsa.zoomTools', S.zoomToolsOn ? '1' : '0');
  zoomToolsUI();      // 表示を切り替え、補助線ボタンの配置も重ならないよう合わせ直す
});
$('#chkTimeLog').addEventListener('change', e => {      // 読み込み直後の処理時間表示ON/OFF（アプリ起動時はOFF。保存せず、次回起動時もOFFに戻る）
  S.timeLogOn = !!e.target.checked;
  overlayTextUI();
});
$('#chkDiag').addEventListener('change', e => {      // 動画表示中の診断文字ON/OFF（アプリ起動時はOFF。保存せず、次回起動時もOFFに戻る）
  S.diagOn = !!e.target.checked;
  overlayTextUI();
});
{      // 書き出し横幅：自動（表示部分の解像度そのまま、既定）／候補値／数値指定。端末に保存して次回起動時も保持する
  const sel = $('#selExpW'), num = $('#numExpW');
  const applyExpW = v => { S.expW = v; Store.set('gsa.expW', v); expWUI(); };
  if (sel && num) {
    sel.addEventListener('change', () => {
      if (sel.value === 'auto') applyExpW(0);
      else if (sel.value === 'custom') {      // 数値指定へ切り替えたら入力欄を出すだけにし、数値の確定（change）で採用する（候補値と同じ数値だと expWUI が候補表示へ戻して入力欄が消えてしまうため、ここでは同期しない。確定せず閉じた場合は次回開いたときに現在の設定へ戻る）
        num.value = S.expW > 0 ? S.expW : 1280;
        num.classList.remove('hidden');
        const unit = $('#expWUnit'); if (unit) unit.classList.remove('hidden');
        num.focus(); num.select();
      } else applyExpW(+sel.value);
    });
    num.addEventListener('change', () => {      // 入力確定時に範囲へ丸めて保存する（入力途中の値では書き出し寸法を変えない）
      const v = Math.min(7680, Math.max(160, Math.round(+num.value) || 1280));
      applyExpW(v);
    });
  }
}
// 処理時間ログは、再生・コマ送り・スライダー・動画タップ等の操作を始めたら消す（動画の邪魔をしない）
for (const id of ['#btnPlay', '#btnPrev', '#btnNext', '#btnPrev10', '#btnNext10']) $(id).addEventListener('click', hideTimeLog);
$('#scrub').addEventListener('input', hideTimeLog);
stage.addEventListener('pointerdown', hideTimeLog);

/* ================= 線の追加・選択・編集、ピンチ／パン ================= */
let drag = null;
const ptrs = new Map(); let gesture = null, gestureHold = false;
const toVideo = e => { const r = view.getBoundingClientRect(), w = curWin(); return [ w.x + (e.clientX - r.left) / r.width * w.w, w.y + (e.clientY - r.top) / r.height * w.h ]; };
const vidPerCss = () => curWin().w / view.getBoundingClientRect().width;
function distSeg(p, a, b){
  const dx = b[0]-a[0], dy = b[1]-a[1], L2 = dx*dx + dy*dy;
  let u = L2 ? ((p[0]-a[0])*dx + (p[1]-a[1])*dy) / L2 : 0; u = Math.max(0, Math.min(1, u));
  return Math.hypot(p[0] - (a[0] + u*dx), p[1] - (a[1] + u*dy));
}
const removeSeg = seg => { S.customs = S.customs.filter(s => s !== seg); S.segs = S.segs.filter(s => s !== seg); if (S.sel === seg.id) S.sel = null; };
function hitTest(p, coarse){
  const vc = vidPerCss(), tolH = (coarse ? 22 : 14) * vc, tolL = (coarse ? 16 : 10) * vc;
  const sel = (S.segs || []).find(s => s.id === S.sel && s.visible);
  if (sel) {
    const d1 = dist(p, sel.p1), d2 = dist(p, sel.p2);
    if (Math.min(d1, d2) <= tolH) return { kind: d1 <= d2 ? 'p1' : 'p2', seg: sel };
  }
  if (S.view === 'back' && S.O && dist(p, S.O) <= tolH) return { kind:'O' };
  let best = null, bd = Infinity;
  for (const s of (S.segs || [])) { if (!s.visible) continue; const d = distSeg(p, s.p1, s.p2); if (d < bd) { bd = d; best = s; } }
  if (best && bd <= tolL) return { kind:'move', seg: best };
  return null;
}
function startGesture(){
  if (drag) { if (drag.adding) { removeSeg(drag.seg); discardUndo(); S.addMode = false; updateSelUI(); } drag = null; }
  const [a, b] = [...ptrs.values()];
  const ws = activeWS(), r = view.getBoundingClientRect(), c = { x:(a.x + b.x)/2, y:(a.y + b.y)/2 };
  const win = winRect(ws), w = win.w, h = win.h;
  gesture = { d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, zoom0: ws.zoom, P0: [ win.x + (c.x - r.left)/r.width * w, win.y + (c.y - r.top)/r.height * h ] };
  gestureHold = true;
}
function updateGesture(){
  const [a, b] = [...ptrs.values()], ws = activeWS();
  const d = Math.hypot(a.x - b.x, a.y - b.y) || 1, c = { x:(a.x + b.x)/2, y:(a.y + b.y)/2 };
  ws.zoom = Math.min(ZMAX, Math.max(0, gesture.zoom0 * d / gesture.d0));
  noteZoomStage(ws);
  clampWS(ws); fitView();
  const r = view.getBoundingClientRect(), dd = winDims(ws), w = dd.w, h = dd.h;
  const fx = (c.x - r.left) / r.width, fy = (c.y - r.top) / r.height;
  ws.cx = gesture.P0[0] - (fx - 0.5) * w; ws.cy = gesture.P0[1] - (fy - 0.5) * h;    // ピンチの中心にある動画上の点が、指の下に残るように
  clampWS(ws); paint();
}
view.addEventListener('touchstart', e => { e.preventDefault(); }, { passive:false });      // 動画エリアのタップを「操作として消費したタップ」にする（下の pointerdown と同じ狙い）
view.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); });      // クリックを外へ伝えない（ビューア側が素のタップとして扱わないように）
// 動画の余白（ステージの黒い部分・タイトル行・スライダー行の素の部分）へのタップも消費する。
// ここが素のタップのままだと iPad ビューアのファイル名バーが出入りして画面全体が上下する
// （2026-12-12 報告。IMG_3892/IMG_3893 でバー有無によりステージ高さが約86pt変わることを確認）。
// 操作要素（ボタン・入力欄・キャンバス・補助線ボタン等）へのタップには触らない。
// 空の状態でステージをタップしたときのファイル選択は、きれいなタップのときだけ手動で発火する
for (const el of [stage, document.querySelector('.top'), $('#scrubRow'), document.querySelector('main')]) {
  if (!el) continue;
  let aX = 0, aY = 0, aOn = false;
  const isControl = e => {
    if (!e.target.closest) return false;
    const b = e.target.closest('button');
    if (b && b.disabled) return false;      // 無効化ボタンの上でも素タップにしない
    return e.target.closest('button,input,select,textarea,label,a,#view,#tools,#zoomTools,#overlay .card,#menu,#importPop');
  };
  el.addEventListener('touchstart', e => {
    if (isControl(e)) { aOn = false; return; }
    const t = e.changedTouches[0]; aX = t.clientX; aY = t.clientY; aOn = true;
    e.preventDefault();
  }, { passive:false });
  el.addEventListener('touchend', e => {
    if (!aOn) return; aOn = false;
    e.preventDefault();
    const t = e.changedTouches[0];
    if (el === stage && stage.classList.contains('empty') && Math.hypot(t.clientX - aX, t.clientY - aY) < 12) $('#file').click();
  }, { passive:false });
  el.addEventListener('touchcancel', () => { aOn = false; });
  el.addEventListener('click', e => { if (!isControl(e)) { e.preventDefault(); e.stopPropagation(); } });
}
/* モーダル・ポップアップ・ボタン群の隙間など、素の部分へのタップも共通処理で消費する。
   個別に付け忘れる面が出ないよう、未カバーだった面をここで一括して塞ぐ。
   操作要素（ボタン・入力欄・選択欄・ラベル・リンク・結果動画のコントロール）には触らない。
   スクロールが必要な面では touchstart を止めず、移動の小さいタップだけ touchend で消費する。
   上部帯だけは従来どおり意図的に消費しない（ビューア側へ届いてバーが消えるため） */
function consumePlainTap(el, opts){
  if (!el) return;
  opts = opts || {};
  let cX = 0, cY = 0, cOn = false;
  const excluded = e => {
    const t = e.target;
    if (!t || !t.closest) return false;
    const b = t.closest('button');
    if (b && b.disabled) return false;      // 無効化ボタンはタッチイベントを発火しない環境があり、素タップ化するため親側で消費する
    return !!t.closest(opts.exclude || 'button,input,select,textarea,label,a,video');
  };
  el.addEventListener('touchstart', e => {
    if (excluded(e)) { cOn = false; return; }
    const t = e.changedTouches[0]; cX = t.clientX; cY = t.clientY; cOn = true;
    if (opts.preventStart !== false) e.preventDefault();
  }, { passive:false });
  el.addEventListener('touchend', e => {
    if (!cOn) return; cOn = false;
    const t = e.changedTouches[0];
    if (Math.hypot(t.clientX - cX, t.clientY - cY) >= 12) return;
    e.preventDefault();
    if (opts.onTap) opts.onTap(e);
  }, { passive:false });
  el.addEventListener('touchcancel', () => { cOn = false; });
  el.addEventListener('click', e => { if (!excluded(e)) { e.preventDefault(); e.stopPropagation(); } });
}
consumePlainTap($('#importPop'));
consumePlainTap($('#resultModal'), { preventStart:false });      // 結果カード内のスクロールは残す。背景タップでは閉じない従来挙動も維持する
consumePlainTap($('#recModal'));
consumePlainTap($('#relayModal'));      // 中継録画画面も直接録画画面と同じくタップを消費する（ファイル名バーの出入り防止）
consumePlainTap(document.querySelector('#overlay .card'));
consumePlainTap($('#tools'));
consumePlainTap($('#zoomTools'));
for (const b of document.querySelectorAll('button')) {      // アプリ内の全ボタン（設定の中やダイアログの中も含む）を動画エリアと同じ扱いにそろえる。フォーカス＋クリック非伝播だけではビューアのファイル名バーがまだ出入りしたため（2026-12-10 報告）、タッチ自体も動画エリアと同じく消費する。ただしボタンはクリックで動作するので、タッチを消費した場合は「きれいなタップ（移動12px未満）」のときだけ touchend で click を合成して動作を保つ（ドラッグ＝スクロール等では発火しない）
  b.addEventListener('pointerdown', () => { try { b.focus({ preventScroll:true }); } catch (err) {} });
  b.addEventListener('click', e => { e.stopPropagation(); });
  let tX = 0, tY = 0, tOn = false;
  b.addEventListener('touchstart', e => { const t = e.changedTouches[0]; tX = t.clientX; tY = t.clientY; tOn = true; e.preventDefault(); }, { passive:false });
  b.addEventListener('touchend', e => { if (!tOn) return; tOn = false; const t = e.changedTouches[0]; e.preventDefault(); if (Math.hypot(t.clientX - tX, t.clientY - tY) < 12) b.click(); }, { passive:false });
  b.addEventListener('touchcancel', () => { tOn = false; });
}
view.addEventListener('pointerdown', e => {
  if (!S.analyzed) return;
  try { view.focus({ preventScroll:true }); } catch (err) {}      // ボタンやスライダーと同じく、タップでフォーカスが移る要素として振る舞う
  e.preventDefault();      // どの経路でもタップを消費する：再生ボタンやスライダーではファイル名バーが出入りしないのに対し、補助線タップでは出入りしていたため、同じ扱いにそろえる
  ptrs.set(e.pointerId, { x:e.clientX, y:e.clientY });
  if (ptrs.size === 2) { startGesture(); return; }          // 2本指：ズーム・パン
  if (ptrs.size > 2 || gestureHold) return;
  if (S.addMode) {                                           // 線の追加：ドラッグした範囲に新しい線を引く
    e.preventDefault(); view.setPointerCapture(e.pointerId);
    pushUndo();                                              // 「元に戻す」で追加を取り消せるように、追加前の状態を控える
    const q = toVideo(e);
    S.customN = (S.customN || 0) + 1;
    const seg = { id:'c' + S.customN, label:'追加した線 ' + S.customN, p1:[q[0], q[1]], p2:[q[0], q[1]], auto:null, edited:true, visible:true, custom:true };
    S.customs.push(seg); S.segs.push(seg); S.sel = seg.id; S.selPt = null;
    drag = { kind:'p2', seg, start:q, o1:seg.p1.slice(), o2:seg.p2.slice(), moved:false, adding:true };
    updateSelUI(); repaint(); return;
  }
  const p = toVideo(e), h = hitTest(p, e.pointerType !== 'mouse');
  if (!h) { if (S.sel) { S.sel = null; updateSelUI(); repaint(); } return; }
  e.preventDefault();
  view.setPointerCapture(e.pointerId);
  if (h.seg && S.sel !== h.seg.id) { S.sel = h.seg.id; updateSelUI(); }
  S.selPt = (h.seg && (h.kind === 'p1' || h.kind === 'p2')) ? { id:h.seg.id, pt:h.kind } : null;      // 円（端点）を押したらその端点を、線を押したら線全体を選ぶ
  drag = { kind:h.kind, seg:h.seg, start:p, o1:h.seg ? h.seg.p1.slice() : null, o2:h.seg ? h.seg.p2.slice() : null, moved:false };
  repaint();
});
view.addEventListener('pointermove', e => {
  if (!S.analyzed) return;
  if (ptrs.has(e.pointerId)) ptrs.set(e.pointerId, { x:e.clientX, y:e.clientY });
  if (gesture && ptrs.size >= 2) { updateGesture(); return; }
  if (gestureHold) return;
  const p = toVideo(e);
  if (!drag) {
    const h = S.addMode ? null : hitTest(p, e.pointerType !== 'mouse');
    view.style.cursor = S.addMode ? 'crosshair' : (!h ? 'default' : (h.kind === 'move' ? 'move' : 'pointer'));
    return;
  }
  const dx = p[0] - drag.start[0], dy = p[1] - drag.start[1];
  if (!drag.moved && Math.hypot(dx, dy) < 2 * vidPerCss()) return;
  if (!drag.moved && !drag.adding) pushUndo();               // ドラッグで実際に動かし始めた時点で、編集前の状態を控える（タップ選択だけでは積まない）
  drag.moved = true;
  const snapTo = (pt, anchor) => {                          // Shift：水平・垂直・45°に固定
    if (!e.shiftKey) return pt;
    const ddx = pt[0] - anchor[0], ddy = pt[1] - anchor[1], L = Math.hypot(ddx, ddy);
    const a = Math.round(Math.atan2(ddy, ddx) / (Math.PI/4)) * (Math.PI/4);
    return [anchor[0] + L*Math.cos(a), anchor[1] + L*Math.sin(a)];
  };
  if (drag.kind === 'O') { S.O = [p[0], p[1]]; S.Oauto = false; S.Onote = '手動指定'; regenerate(false); refreshInfo(); }
  else if (drag.kind === 'p1') { drag.seg.p1 = snapTo([p[0], p[1]], drag.seg.p2); drag.seg.edited = true; }
  else if (drag.kind === 'p2') { drag.seg.p2 = snapTo([p[0], p[1]], drag.seg.p1); drag.seg.edited = true; }
  else if (drag.kind === 'move') { drag.seg.p1 = [drag.o1[0] + dx, drag.o1[1] + dy]; drag.seg.p2 = [drag.o2[0] + dx, drag.o2[1] + dy]; drag.seg.edited = true; }
  if (drag.seg) keepSegInside(drag.seg, drag.kind === 'move' ? 'move' : null);      // 端点は必ず画像の中に保つ
  updateSelUI(); repaint();
});
const endDrag = e => {
  ptrs.delete(e.pointerId);
  if (ptrs.size < 2) gesture = null;
  if (ptrs.size === 0) gestureHold = false;
  if (!drag) return;
  try { view.releasePointerCapture(e.pointerId); } catch (_) {}
  if (drag.adding) {
    if (dist(drag.seg.p1, drag.seg.p2) < 8 * vidPerCss()) { removeSeg(drag.seg); discardUndo(); }    // 短すぎる（タップだけ）場合は作らない。控えた履歴も取り下げる
    S.addMode = false; view.style.cursor = 'default'; updateSelUI(); repaint();
  }
  drag = null;
};
view.addEventListener('pointerup', endDrag);
view.addEventListener('pointercancel', endDrag);
view.addEventListener('wheel', e => {                         // パソコン：ホイールでズーム
  if (!S.analyzed) return;
  e.preventDefault();
  const ws = activeWS(), P0 = toVideo(e);
  ws.zoom = Math.min(ZMAX, Math.max(0, Math.max(0.02, ws.zoom) * Math.exp(-e.deltaY * 0.0015)));
  noteZoomStage(ws);
  clampWS(ws); fitView();
  const r = view.getBoundingClientRect(), dd = winDims(ws), w = dd.w, h = dd.h;
  ws.cx = P0[0] - ((e.clientX - r.left) / r.width - 0.5) * w; ws.cy = P0[1] - ((e.clientY - r.top) / r.height - 0.5) * h;
  clampWS(ws); paint();
}, { passive:false });

$('#btnAddLine').addEventListener('click', () => { if (!S.analyzed) return; S.addMode = !S.addMode; if (S.addMode) S.sel = null; updateSelUI(); repaint(); });
$('#btnSelReset').addEventListener('click', () => {            // 元に戻す：補助線編集を1手戻す。履歴が無い場合（復元直後など）は選択中の自動線を自動位置へ戻す
  if (doUndo()) return;
  const sel = (S.segs || []).find(s => s.id === S.sel); if (!sel || !sel.auto) return;
  sel.p1 = [sel.auto[0][0], sel.auto[0][1]]; sel.p2 = [sel.auto[1][0], sel.auto[1][1]]; sel.edited = false; updateSelUI(); repaint();
});
$('#btnSelHide').addEventListener('click', () => {            // 選択した線を削除（自動の線は非表示。「元に戻す」で復活）
  const sel = (S.segs || []).find(s => s.id === S.sel); if (!sel) return;
  pushUndo();
  if (sel.custom) removeSeg(sel); else { sel.visible = false; S.sel = null; }
  updateSelUI(); repaint();
});

/* ================= キーボード ================= */
let lastNudge = { id:null, t:0 };                              // 矢印キーの連続押しは1手としてまとめる（undo履歴を細切れにしない）
window.addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;      // Ctrl+R 等のブラウザ操作では R/W/S/ESC を発動させない（Shift・CapsLock は大文字小文字を問わず効く）
  const el = document.activeElement, tag = el && el.tagName;
  const textual = tag === 'TEXTAREA' || tag === 'SELECT' || (tag === 'INPUT' && el.type === 'number');
  const k = e.key;
  if (e.isComposing || e.keyCode === 229 || k === 'Process') return;      // IME変換中はどのキー操作も発動させない（変換の取り消し等を邪魔しない）
  // 文字入力欄（中継アドレス等）・選択欄にフォーカスがある間は R/W/S を発動させない。
  // スライダー・チェックボックス等へのフォーカスでは発動する
  const textInput = textual || (el && el.isContentEditable) || (tag === 'INPUT' && ['text', 'search', 'url', 'email', 'tel', 'password'].includes(el.type));
  const menuOpen = !$('#menu').classList.contains('hidden');
  const recModalOpen = !$('#recModal').classList.contains('hidden');
  const relayModalOpen = !$('#relayModal').classList.contains('hidden');
  const recOpen = recModalOpen || relayModalOpen;
  const resultOpen = !$('#resultModal').classList.contains('hidden');
  // 2026-12-24 ユーザー依頼：録画設定画面では R＝録画開始、ESC＝アプリ終了（直接・中継とも）。
  // カメラ・解像度・fpsの選択欄にフォーカスが残っていても効かせる（変更直後に押すため）。
  // 線選択・線追加・設定等が残っていても、録画設定画面ではESCはアプリ終了を優先する。
  // 録画中・中継開始依頼中はキャプチャ段階のキー処理（js/13）が先に受けて
  // 停止＆解析になるため、ここへは来ない
  if (recOpen && !e.repeat) {
    if (k === 'Escape') { e.preventDefault(); if (typeof exitAll === 'function') exitAll(); return; }
    if (k.length === 1 && k.toLowerCase() === 'r') {
      const b = recModalOpen ? $('#btnRecStart') : $('#btnRelayStart');
      if (b && !b.disabled && !b.classList.contains('hidden')) { e.preventDefault(); b.click(); }
      return;      // 開始ボタンが隠れている・無効な間（自動開始待ち・カメラアプリ撮影・通信中）は何もしない
    }
  }
  if (k === 'Escape') {
    if (e.repeat) return;      // 長押しで閉じる→終了と連鎖させない
    if (resultOpen) { $('#resultModal').classList.add('hidden'); if (typeof releaseResultVideo === 'function') releaseResultVideo(); }      // 閉じるボタンと同じく結果動画・Blobを解放する
    else if (menuOpen) closeMenu();      // 設定が開いている間は、従来どおり設定を閉じる（もう一度押すとアプリ終了）
    else if (!$('#importPop').classList.contains('hidden')) closeImportPop();
    else if (S.addMode) { S.addMode = false; view.style.cursor = 'default'; updateSelUI(); }
    else if (S.sel) { S.sel = null; updateSelUI(); repaint(); }
    else if (!textInput && typeof exitAll === 'function') exitAll();      // 2026-12-24 ユーザー依頼：動画表示中（・録画前プレビュー中）の ESC は「アプリ終了」ボタンと同じ経路（確認ダイアログなしで即終了し、中継プログラムの終了も同じ）。録画中はキャプチャ段階のキー処理が先に受けて停止＆解析になるため、ここへは来ない
    return;
  }
  // 2026-12-24 ユーザー依頼：R＝動画取り込み、W＝書き出し、S＝設定。
  // いずれも対応するボタンを押したときとまったく同じ経路を通す（初回選択
  // ポップアップ・書き出しボタンの表示条件・設定の開閉トグルをそのまま使う）。
  // 録画中はキャプチャ段階のキー処理（js/13）が先に受けて停止＆解析になるため、
  // ここへは来ない。録画前プレビュー・結果画面では発動させず、設定が開いて
  // いる間は S（閉じる）だけ効かせる。
  const lk0 = k.length === 1 ? k.toLowerCase() : k;
  if ((lk0 === 'r' || lk0 === 'w' || lk0 === 's') && !e.repeat && !textInput && !resultOpen) {
    if (lk0 === 's') {
      if (!recOpen) { e.preventDefault(); closeImportPop(); $('#btnMenu').click(); return; }      // 設定ボタンと同じ開閉トグル
    } else if (!menuOpen && !recOpen) {
      if (lk0 === 'r') {
        const b = $('#btnImport');
        if (b && !b.disabled) { e.preventDefault(); b.click(); return; }      // 選択ポップアップ表示中はボタンと同じく閉じる
      } else {
        const b = $('#btnExportTop');
        if (S.analyzed && b && !b.disabled && !b.classList.contains('hidden') && !S.busy && !S.rtExport) { e.preventDefault(); closeImportPop(); b.click(); return; }      // 動画未読み込み・書き出し中は発動させない
      }
    }
  }
  if (!S.analyzed || textual) return;
  if (!$('#recModal').classList.contains('hidden') || !$('#relayModal').classList.contains('hidden') || !$('#resultModal').classList.contains('hidden')) return;      // 録画（直接・中継）・結果画面の表示中は再生系キーを効かせない
  const lk = k.length === 1 ? k.toLowerCase() : k;
  if ((lk === 'b' || k === ' ') && !(el && (el.type === 'checkbox' || el.type === 'radio'))) { e.preventDefault(); if (!e.repeat) { hideTimeLog(); togglePlay(); } }      // B・スペース：再生／停止（長押しリピートで反転し続けない。フォーカス先で意味が変わらないようスペースも固定する）
  else if (lk === 'v') { e.preventDefault(); hideTimeLog(); if (!e.repeat || stepQueue.length < 30) stepFrames(-1); }          // V：コマ戻り（長押しリピートの滞留に上限を付ける）
  else if (lk === 'n') { e.preventDefault(); hideTimeLog(); if (!e.repeat || stepQueue.length < 30) stepFrames(1); }           // N：コマ送り
  else if (lk === 'c') { e.preventDefault(); hideTimeLog(); if (!e.repeat || stepQueue.length < 30) stepFrames(-10); }         // C：10コマ戻り
  else if (lk === 'm') { e.preventDefault(); hideTimeLog(); if (!e.repeat || stepQueue.length < 30) stepFrames(10); }          // M：10コマ送り
  else if ((k === 'Delete' || k === 'Backspace') && S.sel && !textual) { e.preventDefault(); $('#btnSelHide').click(); }
  else if (k.startsWith('Arrow') && S.sel && el.id !== 'scrub' && !(tag === 'INPUT' && el.closest && el.closest('#menu'))) { // 矢印キー：選択した線を少しずつ動かす（スライダーにフォーカスがあるときはスライダー操作に使う）
    const sel = (S.segs || []).find(s => s.id === S.sel && s.visible); if (!sel) return;
    e.preventDefault();
    const now = performance.now();
    if (lastNudge.id !== sel.id || now - lastNudge.t > 800) pushUndo();
    lastNudge = { id: sel.id, t: now };
    const step = Math.max(0.2, vidPerCss()) * (e.shiftKey ? 10 : 1);       // 画面上の1px分（Shiftで10倍）。拡大表示中はそのぶん細かく動く
    const dx = k === 'ArrowLeft' ? -step : k === 'ArrowRight' ? step : 0, dy = k === 'ArrowUp' ? -step : k === 'ArrowDown' ? step : 0;
    const se = selEnd();
    if (se !== 'p2') sel.p1 = [sel.p1[0] + dx, sel.p1[1] + dy];
    if (se !== 'p1') sel.p2 = [sel.p2[0] + dx, sel.p2[1] + dy];
    keepSegInside(sel, se ? null : 'move');
    sel.edited = true; updateSelUI(); repaint();
  }
});
// コマ送り・コマ戻しの最中（表示サイズ凍結中）は、ステージの大きさが揺れても
// 合わせ直しも描き直しもしない。合わせ直しは凍結が解けてから1回だけ行う
// （2026-12-14「Nで進める最中に画像が拡大されたり元に戻ったりする」）
let resizePaintTimer = null;
function onStageResize(){
  if (!S.analyzed) return;
  Persist.saveSoon();      // サイズ変更でWebViewが作り直されても復元できるよう、現在のコマ・画角を保存しておく（保存自体はデバウンスされる）
  Persist.noteResize();      // リサイズ直後の作り直しと新規立ち上げを区別するための記録（新規立ち上げでは前回の動画を出さない）
  if (S.busy || S.rtExport || (typeof intakeBusy !== 'undefined' && intakeBusy) || S.restoring || (typeof recMR !== 'undefined' && recMR)) { fitView(); return; }      // 書き出し・読み込み・録画中は共有要素の現在位置（書き出し先等）をプレビューへ描かない。大きさだけ合わせ、終わった後の復帰描画に任せる
  if (!playing) fcPauseForOperation(800);      // リサイズ直後の再描画・その後のコマ送りを優先し、キャッシュ構築用デコーダを止める（競合すると提示が凍り、スライダーだけ遅れて進んで画が変わらないことがある）
  if (fitFrozen()) { scheduleFitAfterFreeze(true); return; }
  fitView(); paint();
  if (shownStale && !playing && !playStarting && !playRecovering && !previewBusy && previewNext === null && !stepQueue.length) scheduleSettleCheck(previewTarget);      // 再描画が見送られたら、落ち着き確認で提示を取り直し、必要なら正確なコマの静止画で直す
  // リサイズ直後はデコーダが一時的に黒い画・古い画しか返さず、再描画が見送られて
  // 画が消えたままになることがある。落ち着いた頃にもう一度描き直す
  // （再生中は再生ループが描くので不要。コマ操作中はその処理に任せる）
  if (resizePaintTimer) clearTimeout(resizePaintTimer);
  resizePaintTimer = setTimeout(() => {
    resizePaintTimer = null;
    if (!S.analyzed || playing || playStarting || playRecovering || previewBusy || previewNext !== null || stepQueue.length || S.busy || S.rtExport || (typeof intakeBusy !== 'undefined' && intakeBusy) || S.restoring) return;
    try { fitView(); paint(); if (shownStale) scheduleSettleCheck(previewTarget); } catch (e) { console.error(e); }
  }, 450);
}
window.addEventListener('resize', onStageResize);
new ResizeObserver(onStageResize).observe(stage);
window.__GSA = { S, exportVideo, seek, handleFile, stepFrames, togglePlay, startPlay, stopPlay, activeWS, winRect, curWin, fitView, paint, estShift, grabSmall, getShownIdx: () => shownIdx, getStepTargetIdx: () => stepTargetIdx };

