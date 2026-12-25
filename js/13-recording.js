/* ================= カメラ録画（Android・PC でも録画して読み込む／継続録画） =================
   外部USBカメラ対応（2026-12-13、USB-Cam.html の取り込み方式を移植）：
   - カメラ選択（自動＝外部USB優先／内蔵／個別指定）、解像度・フレームレートの希望値を
     getUserMedia の制約としてカメラへ受け渡す。許可ダイアログを繰り返さないため、
     カメラを開く操作では getUserMedia を1回だけ実行する（exact で失敗したら ideal で
     再実行するような段階フォールバックはしない）。希望値は ideal で渡し、開いた後に
     必要な場合だけ applyConstraints の exact で合わせる。ELP-USBFHD08S-MFV の実モードは
     1920×1080@60fps／1280×720@120fps／640×360@260fps。
     実際に得られたカメラ名・解像度・fps は録画画面に表示する。
   - 録画はカメラストリームを直接 MediaRecorder で録る（高速fpsの全コマを残すため）。
     回転が必要な場合だけ、従来どおりキャンバスに描いて captureStream で録る
     （この場合は画面再描画周期に縛られ、高速fpsの全コマは入らない可能性がある）。
   - 向き（ローテーション）は、映像内の地面・床（床面の均一さと色、床境界の長い
     水平エッジ、上下の明暗）を探索して自動で合わせる（2026-12-14 ユーザー依頼。人物の
     向きに反応するとスイングのたびにパタパタ切り替わるため）。判定にはヒステリシスを
     入れ、差のある同じ判定が続いたときだけ切り替える。判定状態（判定中・候補・採用・
     判定できていない）は情報行に常に出す。地面で判定できない場合は、開始直後だけ
     姿勢推定の人物の上下を補助に使い、それも無ければ端末の向きで判定する。
     手動回転ボタンで録画開始前はいつでも上書きできる。録画開始後は回転を固定し、
     手動回転ボタンも効かない。
   - 解像度・fps の初期値は、カメラごとに「フレームレートが最高速になる解像度」を
     探索して決める（2026-12-13 ユーザー依頼）。候補解像度ごとに制約を適用して
     実際に得られた fps を測り、最高速（同速なら解像度が高い方）を初期値にする。
     探索結果はカメラごとに保存して再利用し、手動で解像度・fps を変更した場合は
     ユーザーの選択を優先して探索結果で上書きしない。
   - iPadのDocumentsビューア等では、getUserMedia を実行するたびにカメラ使用許可を
     求められる場合がある。そのため、解像度・fpsの手動変更と最高fps探索・適用は、
     既に開いているトラックへの applyConstraints のみで行い、カメラは開き直さない。
     保存済み探索結果は最初の getUserMedia の制約として渡す。カメラ切替・再検出など
     getUserMedia が避けられない操作では、許可を求められる可能性を画面に表示する。
   - 一度開いたカメラは、録画画面を閉じてもストリームを保持する（2026-12-15 ユーザー依頼。
     録画のたびに使用許可を求められるため）。閉じている間はトラックを無効化して映像の
     取得を止め（電池・発熱と、見ていない間の撮影を避ける）、次に録画画面を開くときは
     getUserMedia を実行せずに有効化して再開するので、許可は求められない。保持中は
     カメラ使用中の表示が残る場合があり、他アプリがカメラを使えない場合もあるため、
     「カメラ終了」ボタン・カメラアプリ撮影・ページ終了では完全に解放する。OS側で
     接続が切れた場合（トラック終了）は保持を捨て、次回は通常どおり開き直す
     （その場合は許可を求められることがある）。
   録画を止めると、録画した動画を通常の読み込み処理（handleFile）に渡す。
   継続録画は { keep:true } で渡し、補助線を作り直さない（そのぶん速い）。
   - この起動で一回録画を開始したら、次に立ち上げるまでは「動画取り込み」から
     録画開始ボタンを押す画面を挟まず、そのまま録画を開始する（2026-12-17 ユーザー依頼）。
     カメラ・解像度・fps・回転などを変える場合は、設定の「録画設定」ボタンから
     録画設定画面を開く（こちらは自動で録画を開始しない）。
   - 立ち上がった後の最初のカメラ設定では、最高fps探索と向き判定のやり直しを
     自動で行い、実行中は各ボタンを点滅させてボタン名も変更する
     （2026-12-17 ユーザー依頼）。2回目以降のカメラ設定では自動実行しない。 */
S.recRot = 0;                                   // 手動回転（0/90/180/270）。自動判定が外れたときの切り替え用
S.recFpsReq = 60;                               // 録画フレームレートの希望（30/60/120/240/260）。カメラが対応する範囲で実際の値が決まる
S.recResReq = '1920x1080';                      // 解像度の希望（'auto' または '幅x高さ'）
S.recCamMode = 'auto';                          // カメラ選択：'auto'（外部USB優先）/'internal'（内蔵）/'manual'（個別指定）
S.recCamId = ''; S.recCamLabel = '';            // 個別指定したカメラの deviceId と名前
S.recResFpsUserSet = false;                     // 解像度・fps を手動で変更したか（手動選択は探索結果で上書きしない）
S.recLastCamId = ''; S.recLastCamLabel = '';    // 前回開いたカメラ（次回、許可前に名前が取れなくても最初から同じカメラを開くため）
S.recProbeLabel = '';                           // 最高fps探索結果を最後に使ったカメラ名（保存済み結果を最初の開始制約に使うため）
try {                                           // カメラ・解像度・fps の希望は端末に保存して次回も使う。壊れた値は項目ごとに既定値へ落とす（不正な解像度・fpsを制約へ流さない）
  const savedRecCam = Store.getJSON('gsa.recCam', v => v && typeof v === 'object' && !Array.isArray(v), null);
  if (savedRecCam) {
    if (['auto','internal','manual'].includes(savedRecCam.mode)) S.recCamMode = savedRecCam.mode;
    if (typeof savedRecCam.deviceId === 'string') S.recCamId = savedRecCam.deviceId;
    if (typeof savedRecCam.label === 'string') S.recCamLabel = savedRecCam.label;
    if (savedRecCam.res === 'auto' || /^\d{2,5}x\d{2,5}$/.test(savedRecCam.res || '')) S.recResReq = savedRecCam.res;
    if (isFinite(+savedRecCam.fps)) S.recFpsReq = Math.max(15, Math.min(260, +savedRecCam.fps));
    S.recResFpsUserSet = !!savedRecCam.userSet;
    if (typeof savedRecCam.lastDeviceId === 'string') S.recLastCamId = savedRecCam.lastDeviceId;
    if (typeof savedRecCam.lastLabel === 'string') S.recLastCamLabel = savedRecCam.lastLabel;
    if (typeof savedRecCam.probeLabel === 'string') S.recProbeLabel = savedRecCam.probeLabel;
  }
} catch (e) {}
function saveRecCam(){ Store.setJSON('gsa.recCam', { mode:S.recCamMode, deviceId:S.recCamId, label:S.recCamLabel, res:S.recResReq, fps:S.recFpsReq, userSet:S.recResFpsUserSet, lastDeviceId:S.recLastCamId, lastLabel:S.recLastCamLabel, probeLabel:S.recProbeLabel }); }

let recStream = null, recMR = null, recChunks = [], recKeep = false, recRAF = 0, recFps = 0, recFpsCount = 0, recFpsAt = 0, recTimer = 0, recStartAt = 0;
let exitAllRequested = false;                   // 「アプリ終了」実行中か（録画終了後に読み込み・解析へ進まず、保存リンクだけ出す）
let recStopPending = false;                     // 録画終了を押して録画画面を離れ、録画データの確定・変換・読み込みを待っている間か（直接・中継共通。2026-12-21 ユーザー依頼：停止したらすぐ録画画面から離れ、画像認識（解析）に入ることが分かる画面にする。この間は別の取り込み・録画・書き出しを割り込ませない。js/08・js/09 の入口ガードも参照する）
let recWaitTimer = 0, recWaitAt = 0, recWaitStep = '';
let recStopGen = 0;                             // 録画停止後の準備〜解析の世代（js/01）。「設定」で中断すると世代が進み、遅れて終わった確定・変換・取得は読み込みへ進まない
let relayStopGen = 0, relayLoadGen = 0, relayLoadCtl = null;      // 中継の停止（変換）／最新録画取得の世代と、取得だけを止めるための AbortController（変換自体は止めない）      // 解析準備中の表示更新（いま何をしているか＋経過秒数。表示が止まって見えないようにする）
function recShowAnalysisWait(status){           // 録画画面を離れた直後から、通常の読み込み処理（handleFile）の進捗表示へつなぐまでの表示。変換・確定が終わる前から「解析中」とは言わず、いま行っている処理（録画データの確定／中継のMP4変換／動画の取得）と、終わり次第そのまま画像認識（解析）へ進むことを示す（2026-12-21 ユーザー依頼）
  recStopGen = beginIntakeGen();                // 停止後の準備から解析完了まで同じ世代で扱う（「設定」での中断判定用）
  setAnalysisCancelNote('', null);              // 前回の中断案内は新しい録画で置き換える
  recStopPending = true;
  recWaitStep = status; recWaitAt = Date.now();
  closeMenu(); closeImportPop();
  const err = $('#err'); if (err) err.textContent = '';
  setPhase('画像認識（解析）の準備中…', 0.01, status);
  if (recWaitTimer) clearInterval(recWaitTimer);
  recWaitTimer = setInterval(() => {
    if (!recStopPending) { clearInterval(recWaitTimer); recWaitTimer = 0; return; }
    const sec = Math.floor((Date.now() - recWaitAt) / 1000);
    setPhase('画像認識（解析）の準備中…', 0.01, recWaitStep + '（' + sec + '秒経過）');
  }, 500);
}
function recUpdateAnalysisWait(status){         // 解析準備中の段階が進んだら、いま行っている処理の表示を切り替える（経過秒数は停止を押した時点から数え続ける）
  if (!recStopPending) return;
  recWaitStep = status;
  setPhase('画像認識（解析）の準備中…', 0.01, status);
}
function recEndAnalysisWait(){ recStopPending = false; if (recWaitTimer) { clearInterval(recWaitTimer); recWaitTimer = 0; } }      // handleFile へ渡す直前・失敗して録画画面へ戻す直前に呼ぶ（渡した後は通常の読み込み進捗表示がそのまま続く）
function recFailAnalysisWait(msg){              // 停止・変換・読み込みに失敗したら、解析準備中の表示のままにせず、理由と次の操作を出す（前の動画があれば閉じたときにその表示へ戻す）
  recEndAnalysisWait(); endIntakeGen(recStopGen);
  const ph = $('#phase'); if (ph) ph.textContent = '録画の終了・読み込みに失敗しました';
  const fl = $('#fill'); if (fl) fl.style.width = '0%';
  const st = $('#status'); if (st) st.textContent = '';
  showError(msg, !!S.analyzed);
}
function relayStopCancelled(){ return relayBusyKind === 'stop' && !!relayStopGen && intakeIsCancelled(relayStopGen); }      // 中継の変換中に解析だけ中断した状態か（変換・保存は裏で続く）
function analysisInProgress(){ return recStopPending || (typeof intakeBusy !== 'undefined' && intakeBusy) || relayBusyKind === 'stop' || relayBusyKind === 'load'; }
function cancelAnalysisForSettings(){           // 「設定」（Sキー含む）：解析中なら世代を進めて中断し、設定を開ける状態にする（2026-12-24 ユーザー依頼）。直接録画の確定・中継の変換と保存は止めない。書き出し中・録画中は対象外（呼び出し側／録画画面で従来どおり）
  if (exitAllRequested || !analysisInProgress()) return false;
  const wasRecWait = recStopPending, kind = relayBusyKind;
  if (!intakeActiveGen) beginIntakeGen();
  intakeGen++;                                  // 進行中の準備・読み込み・解析を無効化する。遅れて完了しても画面・設定を上書きしない
  if (wasRecWait) recEndAnalysisWait();
  hideOverlay(); closeImportPop();
  if (kind === 'stop') {
    setAnalysisCancelNote('解析を中断しました。中継プログラムの変換・保存は裏で続けます。終わったら設定の「PC中継録画」欄の「最新の録画を読み込む」で読み込めます。変換中でも動画取り込みや設定変更はできます（再録画は変換が終わってから始まります）。');
    relaySetStatus('解析を中断しました。変換・保存は裏で続けます。終わったら「最新の録画を読み込む」で読み込めます。');
    if (relayLoadCtl) { try { relayLoadCtl.abort(); } catch (e) {} }      // 取得段階なら取得だけ止める（録画ファイルは中継側に残る）。変換の /stop 自体は止めない
  } else if (kind === 'load') {
    setAnalysisCancelNote('解析を中断しました。録画は中継プログラム側に残っています。設定の「PC中継録画」欄の「最新の録画を読み込む」で読み込み直せます。');
    relaySetStatus('解析を中断しました。「最新の録画を読み込む」で読み込み直せます。');
    if (relayLoadCtl) { try { relayLoadCtl.abort(); } catch (e) {} }
  } else if (wasRecWait) {
    setAnalysisCancelNote('解析を中断しました。録画データの確定は裏で続けます。終わったらこの欄の「中断した録画を読み込む／保存」が使えます。');
  } else {
    setAnalysisCancelNote('解析を中断しました。動画取り込み・録画・設定変更をそのまま続けられます。');
  }
  return true;
}
let recDevices = [];                            // 認識しているカメラ（videoinput）の一覧
let recCurLabel = '', recCurId = '';            // 現在開いているカメラの名前と deviceId
let recOpening = false;                         // カメラを開いている途中か（多重起動防止）
let recPoseRot = null, recPoseRotCount = 0;     // 自動回転（未判定は null）と、同じ判定が続いた回数
let recRotSrc = '';                             // 自動回転の判定根拠（'地面'／'人物'）。情報行の表示用
let recGroundCand = null, recGroundCandN = 0, recGroundTickN = 0;      // 地面判定の候補と連続回数（ヒステリシス用）
let recPoseCand = null, recPoseCandN = 0;       // 人物補助判定の候補と連続回数（地面判定の候補とは混ぜない）
let recRotState = '';                           // 向き判定の状態文（判定中・候補・採用済み・判定できていない）。情報行に常に出す
let recPoseTimer = 0, recPoseBusy = false, recPoseTickN = 0, recPoseNg = false;      // 向き判定の定期実行
let recFrozenRot = null;                        // 録画中は回転を固定する（録画開始時の合計回転）
let recDirect = false;                          // 今回の録画がカメラストリーム直接録画か
let recProbing = false, recProbeCancel = false; // 最高fps探索の実行中か／中断要求
let recEntryCond = null;                        // カメラ設定に入った時点でfpsを出していた条件（解像度・fps）。探索でこれを超えた場合だけ最高fpsの記憶を更新する
let recRotRedoing = false;                      // 向き判定をやり直し中か（ボタンを点滅させ、二重実行を防ぐ）
let recRotRedoWatch = 0, recRotRedoWaitMs = 0;  // やり直しの見張り（映像が取れない・人物判定が戻らない場合も時間切れで操作へ戻す）
let recLastDrawAt = 0;                          // プレビュー描画ループが最後に回った時刻（止まっていたら回し直すため）
let recFpsGen = 0;                              // fps計数チェーンの世代（カメラを開き直すたびに古いチェーンを止める）
let recProbeMsg = '';                           // 探索の進行・結果の表示文（情報行に付ける）
let recColorInfo = '';                          // ホワイトバランス等の色設定の状態（情報行に付ける。能力報告がある環境だけ）
let recRecheckTicks = 0;                        // 向き判定を緩めて再確認する残り回数（保持再開時・やり直し時）
const REC_MAX_BYTES = 500 * 1024 * 1024;        // 録画容量の上限。下流の600MB閾値（高速復号・作業保存）より下に置き、最終チャンクの上振れ分を残す
let recBytes = 0, recAutoStopped = false, recFinishing = false, recLastAutoStopNote = '';
/* 録画画面のメモリ表示（2026-12-24 ユーザー依頼：「使用メモリ量」/「システム限界」）。
   ブラウザが正確な使用量・限界を返す仕組みは無いため推定表示にする。
   使用量＝JSヒープ（performance.memory がある環境）＋保持中のJPEGフレーム列・
   フレームキャッシュ・復号済み画像＋録画中データ（直接は保持中チャンク、
   中継は停止後に本体へ渡る分として原本サイズ。MP4変換後表示では変換後が
   小さくなるため概算で1/4に換算）。限界＝jsHeapSizeLimit があればそれ、
   無ければ端末メモリ量（navigator.deviceMemory）の半分、それも無ければ
   機種からの保守的な推定（iPad/iPhone 1.5GB、Android 2GB、その他 4GB）。
   MJPEGで処理で長時間録画するとき、限界に近づく前に止める判断材料にする。
   推定使用量が推定限界の85%に達したら、録画を自動停止して解析へ進む
   （2026-12-24 ユーザー依頼。表示にも併記する）。解析・復号分の余裕を残すため
   100%までは待たない。
   ただし中継・MJPEGで処理では、フレーム列全体を本体へ渡さず、推定使用量が
   限界の約40%を超える分は古いフレームから破棄して末尾だけを保持する
   （2026-12-24 ユーザー依頼「メモリの40%ぐらいになったら古いフレームは破棄して
   良いです」。2台同時でも各画面約40%・合計約80%に収めるため）。
   録画中は中継がディスクへ保存しており本体はフレーム列を持たないので、
   録画中の表示・判定では「停止後に保持する分」だけを数え、40%を超えても
   録画は止めない（破棄で収まるため）。停止後の取得でも、索引（各コマの
   サイズ・pts）から保持範囲を先に決めて末尾だけを取得するので、取得の
   途中で上限を超えることはない。破棄するときは使用量が約35%まで下がる
   範囲まで捨てる（ヒステリシス。解析・復号分の余裕も兼ねる）。直近30秒は
   40%上限の範囲内で優先して残す（最後のワンスイング全体を残すため。
   上限と衝突する場合はメモリ上限を優先する）。それでも推定使用量が
   85%に達する場合（ヒープ自体が大きい等）は安全のため従来どおり自動停止する。
   直接録画・MP4変換後表示は破棄の対象外で、85%自動停止を維持する。
   破棄した分は中継側でも保持しない（2026-12-24 ユーザー依頼
   「録画を破棄した分は中継側でも保持する必要はない」「中継側で破棄
   しなければメモリは解放できません」）：解析後に本体が保持しなかった
   古い分を中継へ通知し、原本MKVを保持範囲だけに切り詰めて索引
   キャッシュも解放する（relayDiscardMjpeg／中継 /frames/discard）。
   読み込み直し（「最新の録画を読み込む」）でも同じ末尾先行取得と
   破棄を適用する（破棄済みの分は戻らない）。
   取得自体も末尾先行にする：まず最後の約20秒だけを取得して解析し、
   スイングが収まらなければ窓を倍に広げる（relayDoLoadMjpeg）。
   録画中の中継プロセスはフレーム列をメモリに溜めない（ffmpegが
   ディスクへ書き、中継が持つのは最新プレビュー1コマだけ）ため、
   録画中のメモリは録画長で増えない。増えるのはディスク上の原本で、
   それも解析後の破棄で保持範囲だけになる。
   右下の白文字のメモリ表示は「MJPEGで処理」のときだけ出す
   （2026-12-24 19:32 ユーザー依頼）。直接録画・MP4変換後表示では表示しないが、
   85%自動停止の判定自体は安全のため従来どおり働かせる。左上の
   左上「🔴REC 経過時間」の横の容量数字は、右下のメモリ使用量推定に
   録画データ分として含まれる同じ量の二重表示になるため出さない
   （経過時間と「どのキーでも停止＆解析」だけを残す） */
const MEM_AUTO_STOP_PCT = 85;
const MEM_MJPEG_KEEP_PCT = 40;        // MJPEG保持分を含む推定使用量の上限（限界推定に対する%）
const MEM_MJPEG_KEEP_TARGET_PCT = 35; // 破棄するときに下げる目標（ヒステリシス＋解析分の余裕）
const MJPEG_KEEP_MIN_SEC = 30;        // 直近この秒数は40%上限の範囲内で優先して残す（最後のワンスイング用）
const MJPEG_KEEP_MAX_FRAMES = 200000; // 保持コマ数の上限（従来は総数でエラーにしていた。破棄後は末尾だけ数える）
let memAutoStopKey = '';
function fmtMemBytes(n){
  if (!(n > 0)) return '0MB';
  if (n >= 1073741824) return (Math.round(n / 1073741824 * 100) / 100) + 'GB';
  return Math.round(n / 1048576) + 'MB';
}
function memLimitBytes(){
  try {
    const pm = performance && performance.memory;
    if (pm && pm.jsHeapSizeLimit > 0) return pm.jsHeapSizeLimit;
  } catch (e) {}
  try {
    if (navigator.deviceMemory > 0) return navigator.deviceMemory * 1073741824 * 0.5;
  } catch (e) {}
  const ua = (typeof navigator !== 'undefined' && navigator.userAgent) || '';
  if (/iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1)) return 1.5 * 1073741824;
  if (/Android/.test(ua)) return 2 * 1073741824;
  return 4 * 1073741824;
}
function memUsedBytes(extraBytes){
  let used = Math.max(0, +extraBytes || 0);
  try {
    const pm = performance && performance.memory;
    if (pm && pm.usedJSHeapSize > 0) used += pm.usedJSHeapSize;
  } catch (e) {}
  try {
    if (typeof srcIsMjpeg === 'function' && srcIsMjpeg()) used += Math.max(0, +S.src.totalBytes || 0);
    if (typeof FC !== 'undefined' && FC) {
      // MJPEG方式ではフレームキャッシュは原本JPEGへの参照登録なので二重に数えない
      if (!(typeof srcIsMjpeg === 'function' && srcIsMjpeg())) used += Math.max(0, +FC.bytes || 0);
      used += Math.max(0, +FC.decBytes || 0);
    }
  } catch (e) {}
  return used;
}
function memOtherBytes(){      // 新しく保持するフレーム列以外の推定使用量（ヒープ・復号済み・表示中の前回分）。取得中は前回表示分と新しい末尾が同時に存在するため、前回分も数えてピークを上限内に収める（録画停止後の取得では前回分は録画開始時に解放済み）
  return Math.max(0, memUsedBytes(0));
}
function mjpegKeepBudgetBytes(limit, otherBytes, pct){      // 推定使用量が限界のpct%に収まるフレーム列の予算。ヒープ推定が大きくても最後のスイング分は残せるよう、限界の10%を下限にする
  const lim = limit > 0 ? limit : memLimitBytes();
  return Math.max(Math.floor(lim * 0.10), Math.floor(lim * pct / 100) - Math.max(0, +otherBytes || 0));
}
function mjpegKeepPlan(meta, opts){      // 保持範囲（末尾の何コマ目から残すか）を、フレーム取得前に索引だけで決める。meta: {frameCount,totalBytes,sizes,ptsMs,fps,actualFps}
  opts = opts || {};
  const total = Math.max(0, Math.floor(+meta.frameCount) || 0);
  const limit = opts.limitBytes > 0 ? opts.limitBytes : memLimitBytes();
  const other = opts.otherBytes != null ? Math.max(0, +opts.otherBytes || 0) : memOtherBytes();
  const capBytes = mjpegKeepBudgetBytes(limit, other, MEM_MJPEG_KEEP_PCT);
  const targetBytes = Math.min(capBytes, mjpegKeepBudgetBytes(limit, other, MEM_MJPEG_KEEP_TARGET_PCT));
  const sizes = (Array.isArray(meta.sizes) && meta.sizes.length === total && meta.sizes.every(v => +v > 0)) ? meta.sizes : null;
  const totalBytes = meta.totalBytes > 0 ? +meta.totalBytes : (sizes ? sizes.reduce((a, b) => a + (+b || 0), 0) : 0);
  const fps = meta.actualFps > 0 ? +meta.actualFps : (meta.fps > 0 ? +meta.fps : 30);
  const ptsMs = (Array.isArray(meta.ptsMs) && meta.ptsMs.length === total) ? meta.ptsMs : null;
  const secOf = i => ptsMs && isFinite(+ptsMs[i]) ? +ptsMs[i] / 1000 : i / fps;
  let start = 0, keepBytes = totalBytes;
  if (total > 0 && (totalBytes > capBytes || total > MJPEG_KEEP_MAX_FRAMES)) {
    // 末尾から積み上げ、目標（約35%）に収まる範囲までを保持する。
    // 直近MJPEG_KEEP_MIN_SEC秒に届かない場合は、40%上限の範囲内で延ばす
    const avg = total > 0 && totalBytes > 0 ? totalBytes / total : 0;
    let acc = 0; start = total;
    for (let i = total - 1; i >= 0; i--) {
      const sz = sizes ? +sizes[i] : avg;
      const keepSecIf = secOf(total - 1) - secOf(i);
      const budget = keepSecIf <= MJPEG_KEEP_MIN_SEC ? capBytes : targetBytes;
      if (acc + sz > budget && start < total) break;
      acc += sz; start = i;
      if (total - start >= MJPEG_KEEP_MAX_FRAMES) break;
    }
    if (start >= total) { start = total - 1; acc = sizes ? +sizes[start] : avg; }      // 最後の1コマは必ず残す
    keepBytes = Math.round(acc);
  }
  const keepCount = total - start;
  const keepSec = keepCount > 0 ? Math.max(0, secOf(total - 1) - secOf(start)) : 0;
  return {
    startIndex: start, keepCount, keepBytes,
    discardCount: start, discardBytes: Math.max(0, totalBytes - keepBytes),
    keepSec, discardSec: start > 0 ? Math.max(0, secOf(start) - secOf(0)) : 0,
    totalCount: total, totalBytes, capBytes, targetBytes, limitBytes: limit, otherBytes: other,
    estimatedSizes: !sizes, belowMinSec: start > 0 && keepSec < MJPEG_KEEP_MIN_SEC
  };
}
function mjpegDiscardNote(plan){      // 破棄したことが分かる最小限の表示文（破棄なしなら空）
  if (!plan || !(plan.discardCount > 0)) return '';
  return 'メモリ上限（推定の約' + MEM_MJPEG_KEEP_PCT + '%）のため、古い' + plan.discardCount.toLocaleString('ja-JP') + 'コマ（録画開始から約' + Math.round(plan.discardSec) + '秒分）を破棄し、直近約' + Math.round(plan.keepSec) + '秒（' + plan.keepCount.toLocaleString('ja-JP') + 'コマ）だけを保持しています' + (plan.belowMinSec ? '（直近' + MJPEG_KEEP_MIN_SEC + '秒に届きませんが、メモリ上限を優先しています）' : '') + '。';
}
function memDisplayText(extraBytes, note){
  const used = memUsedBytes(extraBytes), limit = memLimitBytes();
  const pct = limit > 0 ? Math.round(used / limit * 100) : 0;
  return { text: 'メモリ ' + fmtMemBytes(used) + ' / ' + fmtMemBytes(limit) + '（推定・' + pct + '%）\n' + (note || ('システム限界近く（' + MEM_AUTO_STOP_PCT + '%）で録画を停止します')), used, limit, pct };
}
function updateRecMem(){
  try {
    const recModal = $('#recModal'), relayModal = $('#relayModal');
    const directEl = $('#recMem'), relayEl = $('#relayRecMem');
    if (directEl && recModal && !recModal.classList.contains('hidden')) {
      const m = memDisplayText(recMR ? recBytes : 0);
      directEl.textContent = '';      // 右下のメモリ表示はMJPEGで処理のときだけ（直接録画では出さない。85%自動停止の判定は下で従来どおり行う）
      directEl.style.display = 'none';
      if (recMR && recMR.state === 'recording' && m.pct >= MEM_AUTO_STOP_PCT) {
        const key = 'direct:' + recStartAt;
        if (memAutoStopKey !== key) {
          memAutoStopKey = key;
          recLastAutoStopNote = 'システム限界（推定）に近づいたため録画を自動停止し、録れた分を読み込みました（メモリ ' + fmtMemBytes(m.used) + ' / ' + fmtMemBytes(m.limit) + '）。';
          stopRec();      // 手動停止と同じ経路で解析へ進む
        }
      }
    }
    if (relayEl && relayModal && !relayModal.classList.contains('hidden')) {
      let extra = 0, note = '';
      const mjpegMode = typeof relayEffectiveOutputMode === 'function' && relayEffectiveOutputMode() === 'mjpeg';
      if (typeof relayLastStatus !== 'undefined' && relayLastStatus && relayKnownRecording === true) {
        extra = Math.max(0, +relayLastStatus.bytes || 0);
        if (mjpegMode) {
          // MJPEG方式：録画中は本体がフレーム列を持たず、停止後に末尾だけを保持する。
          // 表示・判定は保持する分（推定使用量が限界の約40%まで）だけを数え、
          // それを超えた古い分は破棄するので、長く録画しても85%で止めない
          const cap = mjpegKeepBudgetBytes(memLimitBytes(), memOtherBytes(), MEM_MJPEG_KEEP_PCT);
          if (extra > cap) { extra = cap; note = 'メモリ上限（推定の約' + MEM_MJPEG_KEEP_PCT + '%）を超えた古いフレームは破棄し、直近分だけを保持します（録画は続きます）'; }
          else note = 'メモリ上限（推定の約' + MEM_MJPEG_KEEP_PCT + '%）を超えたら古いフレームを破棄し、直近分だけを保持します';
        } else extra = Math.round(extra / 4);      // MP4変換後表示：変換後サイズの概算で数え、85%自動停止を維持する
      } else if (mjpegMode) note = 'メモリ上限（推定の約' + MEM_MJPEG_KEEP_PCT + '%）を超えたら古いフレームを破棄し、直近分だけを保持します';
      const m = memDisplayText(extra, note);
      if (mjpegMode) {      // 右下の白文字のメモリ表示はMJPEGで処理のときだけ（MP4変換後表示では出さない。85%自動停止の判定は下で従来どおり行う）
        relayEl.textContent = m.text;
        relayEl.style.display = '';
        relayEl.style.color = m.pct >= 80 ? '#ff5252' : (m.pct >= 60 ? '#ffb300' : '#fff');
      } else {
        relayEl.textContent = '';
        relayEl.style.display = 'none';
      }
      if (relayKnownRecording === true && m.pct >= MEM_AUTO_STOP_PCT) {
        const key = 'relay:' + relayRecStartAt;
        if (memAutoStopKey !== key) {
          memAutoStopKey = key;
          relaySetStatus('システム限界（推定）に近づいたため録画を自動停止します（メモリ ' + fmtMemBytes(m.used) + ' / ' + fmtMemBytes(m.limit) + '）。録れた分を読み込みます。');
          relayStop();      // 手動停止と同じ経路で解析へ進む
        }
      }
    }
  } catch (e) {}
}
setInterval(updateRecMem, 500);      // 500msごとに判定する（右下の表示はMJPEGで処理のときだけ。プレビュー中・録画中とも）

/* 2回目以降の録画でメモリ表示が前回の値から始まる問題（2026-12-24報告）：
   前回表示していた動画（MJPEGで処理ではJPEGフレーム列全体、MP4では
   フレームキャッシュ・復号済み画像・動画ファイル）は、録画画面を開いた
   だけでは解放されず、録画画面の裏で表示用に保持されていた。そのため
   使用量推定に前回分がそのまま入り、限界までの余裕も前回分だけ減っていた。
   録画画面を開いて閉じるだけなら前の表示へ戻れるよう保持するが、録画開始が
   確定した時点で前回分を解放する（新しい録画が表示を置き換えるため）。
   継続録画で必要な補助線など軽い情報だけを控えて、読み込み時に使う */
let recKeepSnapshot = null;
function captureRecKeepSnapshot(){
  if (!S.analyzed || !S.segs || !S.segs.length) return null;
  let selView = 'auto';
  try { selView = $('#selView').value; } catch (e) {}
  return {
    vw:S.vw, vh:S.vh, view:S.view, layoutMode:S.layoutMode, selView,
    O:S.O && S.O.slice(), Oauto:S.Oauto, shaftUp:S.shaftUp,
    silM:S.silM && Object.assign({}, S.silM), headAnchorDx:S.headAnchorDx || 0,
    customN:S.customN,
    segs:S.segs.map(g => Object.assign({}, g, { p1:g.p1.slice(), p2:g.p2.slice(), auto:g.auto && [g.auto[0].slice(), g.auto[1].slice()] }))
  };
}
function releasePreviousForRecording(){
  const hadMjpeg = (typeof srcIsMjpeg === 'function' && srcIsMjpeg());
  const hadCache = (typeof FC !== 'undefined' && FC && (FC.map.size || FC.bytes || FC.decBytes));
  if (!S.analyzed && !hadMjpeg && !S.file && !S.url && !hadCache) { recKeepSnapshot = null; return false; }
  recKeepSnapshot = captureRecKeepSnapshot();      // 継続録画の補助線だけ控える（フレーム列は控えない）
  try { if (typeof stopPlayAll === 'function') stopPlayAll(); } catch (e) {}
  try { if (typeof invalidatePreviewForNewVideo === 'function') invalidatePreviewForNewVideo(); } catch (e) {}      // フレームキャッシュ・復号済み画像・表示画・構築中処理を解放
  const oldUrl = S.url;
  S.file = null; S.src = { kind:'mp4' }; S.url = null; S.analyzed = false;
  S.segs = []; S.O = null; S.silM = null; S.setup = null; S.frames = null;
  S.customs = []; S.customN = 0; S.sel = null; S.addMode = false;
  S.stab = null; S.winCrop = null; S.motionBox = null; S.keepInfo = null;
  if (typeof syncStabCheckbox === 'function') syncStabCheckbox();      // 録画開始で前回表示を解放したら、次に取得・判定するまではOFF・判定理由空
  if (typeof dmx !== 'undefined') dmx = null;      // 高速復号で読み出したファイル全体も残さない
  if (S.lastExport && S.lastExport.url) { try { URL.revokeObjectURL(S.lastExport.url); } catch (e) {} }
  S.lastExport = null;
  if (oldUrl) { try { URL.revokeObjectURL(oldUrl); } catch (e) {} }
  try { if (typeof releaseWork === 'function') releaseWork(); } catch (e) {}
  try { video.pause(); video.removeAttribute('src'); video.load(); } catch (e) {}
  try { if (typeof clearUndo === 'function') clearUndo(); } catch (e) {}
  try { if (typeof Persist !== 'undefined' && Persist.reset) Persist.reset(); } catch (e) {}      // 解放した前回表示を作業復元で戻さない
  try {
    document.body.classList.remove('has-video');
    if (typeof PANELS !== 'undefined') for (const id of PANELS) $(id).classList.add('hidden');
    stage.classList.add('empty'); $('#dropHint').classList.remove('hidden');
    if (typeof importUI === 'function') importUI();
  } catch (e) {}
  updateRecMem();      // 解放直後の値へすぐ更新する（500ms待ちにしない）
  return true;
}

let recDoneOnce = false;                        // この起動で一回録画を開始したか（永続化しない。次回起動時は録画画面から始める）
let recOpenedFromSettings = false;              // 設定の「録画設定」から開いたか（閉じたら設定へ戻る）
let recFirstSettingsAutoDone = false;           // この起動の最初のカメラ設定で最高fps探索・向き判定を自動実行したか（永続化しない）
let recSettingsAutoPending = false;             // 最高fps探索・向き判定の自動実行待ちか（最初の録画設定・カメラ再検出後。開く処理の途中で依頼されても捨てない）
let recSettingsAutoFromSettings = false;        // 自動実行待ちがカメラ設定への入口（設定の「録画設定」／「動画取り込み」から録画）からの依頼か（再検出の自動実行で最初のカメラ設定の初回を消費しないため）

/* ---------- カメラ判定（USB-Cam.html から移植） ---------- */
const REC_INTERNAL_RE = /front|back|facetime|truedepth|ultra wide|telephoto|built-?in|前面|背面|内蔵/i;
const REC_EXTERNAL_RE = /usb|uvc|webcam|capture|cam link|external|外部/i;
function recIsInternalLabel(label){ return !!label && REC_INTERNAL_RE.test(label); }
function recIsExternalLabel(label){ return !!label && !recIsInternalLabel(label); }      // 内蔵らしくない名前は製品名だけでも外部候補
/* 2台同時使用で直接録画する場合のカメラ競合回避（2026-12-24）。
   開いている（保持中を含む）カメラを localStorage に記録し、もう一方の
   画面が自動選択で同じカメラを選ばないようにする。記録は5秒ごとに
   更新し、15秒以上更新が無ければ無効とみなす（画面を閉じた場合等） */
const CAM_LEASE_KEY = 'gsa.camLease.v1';
const camLeaseOwner = 'gsa-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
let camLeaseTimer = 0;
function camLeaseMap(){
  try {
    const v = JSON.parse(localStorage.getItem(CAM_LEASE_KEY) || '{}');
    if (!v || typeof v !== 'object') return {};
    const now = Date.now();
    for (const k of Object.keys(v)) if (!v[k] || now - (v[k].at || 0) > 15000) delete v[k];
    return v;
  } catch (e) { return {}; }
}
function camLeaseOtherIds(){
  const m = camLeaseMap(), out = new Set();
  for (const k of Object.keys(m)) if (m[k].owner !== camLeaseOwner) out.add(k);
  return out;
}
function camLeaseClaim(){
  if (!recCurId) return;
  try {
    const m = camLeaseMap();
    for (const k of Object.keys(m)) if (m[k].owner === camLeaseOwner && k !== recCurId) delete m[k];
    m[recCurId] = { owner:camLeaseOwner, inst:GSA_INSTANCE.num, at:Date.now(), label:recCurLabel };
    localStorage.setItem(CAM_LEASE_KEY, JSON.stringify(m));
  } catch (e) {}
  if (!camLeaseTimer) camLeaseTimer = setInterval(() => { if (recStream && recCurId) camLeaseClaim(); }, 5000);
}
function camLeaseRelease(){
  try {
    const m = camLeaseMap();
    for (const k of Object.keys(m)) if (m[k].owner === camLeaseOwner) delete m[k];
    localStorage.setItem(CAM_LEASE_KEY, JSON.stringify(m));
  } catch (e) {}
}
function recOtherSavedCamIds(){      // 他の台に保存されたカメラ指定（自動選択で避ける）
  const out = new Set();
  try {
    for (let n = 1; n <= 10; n++) {
      if (n === GSA_INSTANCE.num) continue;
      const o = JSON.parse(localStorage.getItem('gsa.recCam' + (n > 1 ? '.' + n : '')) || 'null');
      if (o) { if (o.deviceId) out.add(o.deviceId); if (o.lastDeviceId) out.add(o.lastDeviceId); }
    }
  } catch (e) {}
  return out;
}
function recPickExternal(devices){
  const busy = camLeaseOtherIds(), otherSaved = recOtherSavedCamIds();
  const pickFrom = list => {
    if (!list.length) return null;
    const free = list.filter(d => !(d.deviceId && busy.has(d.deviceId)));
    const pool = free.length ? free : list;
    const notOther = pool.filter(d => !(d.deviceId && otherSaved.has(d.deviceId)));
    const pool2 = notOther.length ? notOther : pool;
    return pool2.find(d => d.label === S.recCamLabel && !(d.deviceId && busy.has(d.deviceId))) || pool2[0];
  };
  const explicit = devices.filter(d => recIsExternalLabel(d.label) && REC_EXTERNAL_RE.test(d.label));
  if (explicit.length) return pickFrom(explicit);
  const cand = devices.filter(d => recIsExternalLabel(d.label));
  if (cand.length) return pickFrom(cand);
  return null;
}
async function recRefreshDevices(){
  if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return recDevices;
  try {
    const list = await Promise.race([navigator.mediaDevices.enumerateDevices(), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 1500))]);      // 一覧取得が応答しない環境でも、カメラ設定に入った時点の自動実行を止めない
    recDevices = list.filter(d => d.kind === 'videoinput');
  } catch (e) {}
  recBuildCamOptions();
  return recDevices;
}
function recFindSavedDevice(list){              // 保存したカメラを一覧から探す。deviceId を名前より優先する（同名カメラが2台あると、名前先行では先頭の別カメラを選んでしまう）
  if (S.recCamId) { const d = list.find(x => x.deviceId === S.recCamId); if (d) return d; }
  if (S.recCamLabel) return list.find(x => x.label === S.recCamLabel) || null;
  return null;
}
function recBuildCamOptions(){
  const sel = $('#recCamSel'); if (!sel) return;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  let html = '<option value="auto">自動（外部USB優先）</option><option value="internal">内蔵カメラ</option>';
  const busyIds = camLeaseOtherIds();
  const labelCount = {};
  for (const d of recDevices) if (d.label) labelCount[d.label] = (labelCount[d.label] || 0) + 1;
  const labelSeen = {};
  recDevices.forEach((d, i) => {
    const name = d.label || `カメラ ${i + 1}（名前は開始後に表示）`;
    const kind = recIsExternalLabel(d.label) ? '（外部候補）' : (recIsInternalLabel(d.label) ? '（内蔵候補）' : '');
    // 同じ型のカメラが2台あると名前が同じになるため、通し番号で区別する（正面・後方用）
    let dup = '';
    if (d.label && labelCount[d.label] > 1) { labelSeen[d.label] = (labelSeen[d.label] || 0) + 1; dup = `（同名 ${labelSeen[d.label]}/${labelCount[d.label]}）`; }
    const busy = !!(d.deviceId && busyIds.has(d.deviceId) && d.deviceId !== recCurId);
    // deviceId が取れていない項目は個別指定できない（選んでも実在する
    // カメラを指せないため、存在しないカメラを選べてしまう）。開始後に
    // 一覧を取り直すと deviceId が付くので、それまでは選べなくする。
    // もう一方の画面で使用中のカメラも選べなくする
    const dis = (d.deviceId && !busy) ? '' : ' disabled';
    html += `<option value="dev:${i}"${dis}>${esc(name)}${kind}${dup}${busy ? '（もう一方で使用中）' : ''}${d.deviceId ? '' : '（開始後に選択できます）'}</option>`;
  });
  sel.innerHTML = html;
  if (S.recCamMode === 'manual') {
    const savedDev = recFindSavedDevice(recDevices);
    const i = savedDev ? recDevices.indexOf(savedDev) : -1;
    sel.value = i >= 0 ? `dev:${i}` : 'auto';
    if (i < 0) S.recCamMode = 'auto';           // 指定カメラが一覧に無い間は自動として扱う（保存済みの指定自体は残す）
  } else sel.value = S.recCamMode === 'internal' ? 'internal' : 'auto';
}

/* ---------- getUserMedia（1回の開始につき1回だけ実行する） ----------
   exact 制約で失敗するたびに ideal 等で getUserMedia を再実行すると、許可が保持されない
   環境ではそのたびに使用許可を求められる。そのため開始時は希望値を ideal で渡して
   1回だけ開き、正確な解像度・fps が必要な場合は開いたトラックへの
   applyConstraints（exact）で合わせる。deviceId も ideal にし、前回のIDが
   使えなくなっていても開始自体は失敗させない。 */
function recVideoConstraint(deviceId, exact){
  const v = {};
  // ユーザーが明示的に選んだカメラは exact で指定する。ideal だと
  // 希望値として扱われ、別の（もう一方と同じ）カメラが黙って
  // 開くことがある（2026-12-25 Windows実機報告：別のカメラを
  // 選択しても同じ映像）。自動選択・保存値からの復元は従来どおり
  // ideal にし、開始自体を失敗させない。
  if (deviceId) v.deviceId = exact ? { exact:deviceId } : { ideal:deviceId };
  else v.facingMode = 'environment';
  if (S.recResReq && S.recResReq !== 'auto') {
    const p = S.recResReq.split('x');
    v.width = { ideal:+p[0] };
    v.height = { ideal:+p[1] };
  }
  if (S.recFpsReq) v.frameRate = { ideal:S.recFpsReq };
  return v;
}
async function recOpenCamera(deviceId, exact){
  // 応答が返らないまま開く処理が終わらず、「カメラ再検出」も効かない
  // 状態にしない。時間切れにしたら理由を出して再検出へ戻れるようにする
  // （遅れて開けたカメラは、世代が進んでいれば呼び出し側で止める）。
  const gum = navigator.mediaDevices.getUserMedia({ video:recVideoConstraint(deviceId, exact), audio:false });
  gum.catch(() => {});
  let timer = 0;
  const timeout = new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('カメラの開始が時間切れになりました。接続を確認して「カメラ再検出」を押してください。')), 45000); });
  try { return await Promise.race([gum, timeout]); }
  finally { clearTimeout(timer); }
}
function recStopStream(){                       // カメラを完全に解放する（保持をやめる場合だけ使う）
  if (recStream) { for (const tr of recStream.getTracks()) try { tr.stop(); } catch (e) {} recStream = null; }
  recCurLabel = ''; recCurId = '';
  camLeaseRelease();      // もう一方の画面がこのカメラを選べるようにする
  const v = $('#recSrc'); if (v) v.srcObject = null;
}
function recLiveTrack(){                        // 保持中のカメラがまだ使えるか（OS側で切断されていたら保持を捨てる）
  const track = recStream && recStream.getVideoTracks()[0];
  if (track && track.readyState === 'live') return track;
  if (recStream) recStopStream();
  return null;
}
function recStartFpsTick(){                     // fps計数チェーンを開始する（保持から再開したときもここから始める）
  recFps = 0; recFpsCount = 0; recFpsAt = 0; recFpsLastMt = null;
  const gen = ++recFpsGen;                      // 前のチェーンは世代違いで止める（重複計数を防ぐ）
  const v = $('#recSrc');
  if (v && 'requestVideoFrameCallback' in v) v.requestVideoFrameCallback(() => recFpsTick(gen));
}
async function recEnsureAutoColor(track){      // 色設定を自動へ戻す（2026-12-23「青が抜ける／紫がかる」報告への同種対策）
  // 中立色が色づく症状は色空間の誤解釈では起きず、カメラ側のホワイト
  // バランス等のゲインがずれた状態（手動設定の残留・開閉の繰り返し後の
  // 未収束など）が候補になる。直接録画では、能力報告に自動
  // （continuous）がある項目だけを自動へ戻す。能力が無い環境では
  // 何もしない（制約で失敗させない）。開いているトラックへの
  // applyConstraints のみで、カメラは開き直さない。
  if (!track || !track.applyConstraints || !track.getCapabilities) return;
  let caps = {};
  try { caps = track.getCapabilities() || {}; } catch (e) { return; }
  const want = {};
  const labels = [];
  if (Array.isArray(caps.whiteBalanceMode) && caps.whiteBalanceMode.includes('continuous')) {
    want.whiteBalanceMode = 'continuous'; labels.push('ホワイトバランス自動');
  }
  if (Array.isArray(caps.exposureMode) && caps.exposureMode.includes('continuous')) {
    want.exposureMode = 'continuous'; labels.push('露出自動');
  }
  if (!labels.length) { recColorInfo = ''; return; }
  const ts0 = track.getSettings ? track.getSettings() : {};
  const already = (!want.whiteBalanceMode || ts0.whiteBalanceMode === 'continuous')
    && (!want.exposureMode || ts0.exposureMode === 'continuous');
  if (!already) {
    try { await recApplyConstraints(track, want); }
    catch (e) {
      recColorInfo = '色設定：自動へ戻せませんでした（' + labels.join('・') + '）';
      recUpdateInfo();
      return;
    }
  }
  const ts = track.getSettings ? track.getSettings() : {};
  const modes = [];
  if (want.whiteBalanceMode) modes.push('ホワイトバランス' + (ts.whiteBalanceMode === 'continuous' ? '自動' : (ts.whiteBalanceMode || '不明')));
  if (want.exposureMode) modes.push('露出' + (ts.exposureMode === 'continuous' ? '自動' : (ts.exposureMode || '不明')));
  recColorInfo = '色設定：' + modes.join('・');
  recUpdateInfo();
}
function recAttachStream(stream){
  recStream = stream;
  const track = stream.getVideoTracks()[0];
  recCurLabel = track ? (track.label || '') : '';
  const ts = track && track.getSettings ? track.getSettings() : {};
  recCurId = ts.deviceId || '';
  if (track) track.addEventListener('ended', () => {      // 外部カメラが抜けた等で接続が切れたら保持を捨てる。自動では開き直さない（許可ダイアログを繰り返さないため）
    if (recStream === stream && !recMR) {
      const wasOpen = !$('#recModal').classList.contains('hidden');
      recStopStream();
      if (wasOpen) $('#recNote').textContent = 'カメラとの接続が切れました。接続を確認して「カメラ再検出」を押してください。その際、カメラの使用許可を求められる場合があります。';
    }
  });
  const v = $('#recSrc'); v.srcObject = stream;
  v.play().catch(() => {});
  camLeaseClaim();      // 2台同時使用で、もう一方が同じカメラを自動選択しないようにする
  recColorInfo = '';
  if (track) recEnsureAutoColor(track);      // 開くたびに色設定を自動へ戻す（待たずに進める）
  recStartFpsTick();
  recUpdateInfo();
}
function recUpdateInfo(){
  const el = $('#recCamInfo'); if (!el) return;
  const v = $('#recSrc');
  const track = recStream && recStream.getVideoTracks()[0];
  const ts = track && track.getSettings ? track.getSettings() : {};
  const w = (v && v.videoWidth) || ts.width || 0, h = (v && v.videoHeight) || ts.height || 0;
  let tx = (GSA_INSTANCE.num > 1 ? GSA_INSTANCE.label + '　' : '') + 'カメラ：' + (recCurLabel || '（名前不明）');
  if (recIsExternalLabel(recCurLabel)) tx += '（外部）';
  if (w && h) tx += `　${w}×${h}`;
  if (ts.frameRate) tx += `　カメラ報告 ${Math.round(ts.frameRate)} fps`;
  tx += `　希望 ${S.recResReq === 'auto' ? '自動' : S.recResReq.replace('x', '×')} / ${S.recFpsReq} fps`;
  // 向き判定は、採用されたときだけでなく判定中・判定できていない状態も常に出す
  // （何も出ないと、判定が走っていないのか採用条件に届いていないのか分からない。2026-12-14 実機報告）
  if (recRotState) tx += `　${recRotState}`;
  else if (recPoseRot != null) tx += `　向き自動判定：${recPoseRot}°（${recRotSrc || '地面'}から）`;
  if (recStream) tx += `　現在の回転：合計${recTotalRot()}°${recFrozenRot != null ? '（録画中は固定）' : ''}`;
  if (recColorInfo) tx += `　${recColorInfo}`;
  if (recProbeMsg) tx += `　${recProbeMsg}`;
  el.textContent = tx;
}

/* ---------- 最高fps探索（フレームレートが最高速になる解像度を初期値にする） ----------
   候補解像度ごとに exact 制約＋fps希望最大を適用し、実際に得られた解像度と
   カメラ報告fps（取れない場合は実測fps）を測る。最高速を選び、同速なら
   解像度が高い方を選ぶ。結果はカメラごとに保存して再利用する。 */
function recProbeCacheLoad(){ return Store.getJSON('gsa.recProbe', v => v && typeof v === 'object' && !Array.isArray(v), {}); }
function recProbeCacheSave(cache){      // カメラ名ごとに無制限に増やさない。新しい順に8件だけ残す
  const entries = Object.entries(cache || {}).filter(([, v]) => v && typeof v === 'object');
  entries.sort((a, b) => (+b[1].at || 0) - (+a[1].at || 0));
  Store.setJSON('gsa.recProbe', Object.fromEntries(entries.slice(0, 8)));
}
function recProbeKey(){ return recCurLabel || recCurId || 'camera'; }      // カメラごとの保存キー（名前優先。deviceId は環境で変わり得るため）
function recSetBusyBlink(id, on){      // 実行中であることはログではなくボタンの点滅とボタン名で示す（2026-12-17 ユーザー依頼）。実行中は押せなくして二重実行を防ぐ
  const b = $(id); if (!b) return;
  const labels = { '#btnRecProbe':['最高fpsを探索', '最高fps探索中'], '#btnRecRotRedo':['向き判定をやり直す', '向き判定やり直し中'], '#btnRelayProbe':['最高fpsを探索', '最高fps探索中'], '#btnRelayRotRedo':['向き判定をやり直す', '向き判定やり直し中'] };
  if (labels[id]) b.textContent = labels[id][on ? 1 : 0];      // 終わったら元のボタン名に戻す
  b.classList.toggle('recBusyBlink', !!on);
  b.disabled = !!on || (id === '#btnRecRotRedo' && (!!recMR || recFrozenRot != null)) || (id === '#btnRelayRotRedo' && relayKnownRecording === true);
  if (on) b.setAttribute('aria-busy', 'true'); else b.removeAttribute('aria-busy');
}
function recEntryCacheLoad(){ return Store.getJSON('gsa.recEntryCond', v => v && typeof v === 'object' && !Array.isArray(v), {}); }
function recEntryCacheSave(cache){      // 入口条件の記憶もカメラ名ごとに新しい順8件だけ残す
  const entries = Object.entries(cache || {}).filter(([, v]) => v && typeof v === 'object');
  entries.sort((a, b) => (+b[1].at || 0) - (+a[1].at || 0));
  Store.setJSON('gsa.recEntryCond', Object.fromEntries(entries.slice(0, 8)));
}
function recCondFromStored(stored){      // 保存済みの条件（解像度・fps）を検証して使う。壊れた値は使わない
  if (!stored || !/^\d{2,5}x\d{2,5}$/.test(stored.res || '') || !(+stored.fps > 0)) return null;
  const p = stored.res.split('x');
  return { res:stored.res, w:+p[0], h:+p[1], fps:Math.round(+stored.fps), measured:+stored.measured || 0, detail:stored.detail || '' };
}
function recBetterCond(a, b){      // fpsが高い方を最高fpsの条件とする。同速なら解像度が高い方
  if (!a) return b || null;
  if (!b) return a;
  if (b.fps !== a.fps) return b.fps > a.fps ? b : a;
  return b.w * b.h > a.w * a.h ? b : a;
}
function recRememberedCond(key, cache){      // 記憶しておいた最高fpsの条件（設定に入った時点の条件と探索済み結果の高い方）
  let best = null;
  const entry = recEntryCacheLoad()[key];
  best = recBetterCond(best, recCondFromStored(entry));
  if (recEntryCond && recEntryCond.key === key) best = recBetterCond(best, recEntryCond);
  const hit = (cache || recProbeCacheLoad())[key];
  if (hit && hit.v === 2) best = recBetterCond(best, recCondFromStored(hit));
  return best;
}
function recCaptureEntryCondition(){      // カメラ設定に入った時点で実際にfpsを出している条件を記憶する（2026-12-17 ユーザー依頼）
  const track = recStream && recStream.getVideoTracks()[0];
  if (!track) return null;
  const ts = track.getSettings ? track.getSettings() : {};
  const v = $('#recSrc');
  const w = ts.width || (v && v.videoWidth) || 0, h = ts.height || (v && v.videoHeight) || 0;
  // 実際に得られているfpsを条件とする。報告が無い環境では、希望解像度と実解像度が
  // 合っている場合だけ希望fpsで代用する（出ていないfpsを記憶しないため）
  let fps = Math.round(recProbeEffectiveFps(ts.frameRate || 0, 0) || 0);
  if (!fps && S.recResReq === `${w}x${h}`) fps = Math.round(S.recFpsReq || 0);
  if (!w || !h || !fps) return null;
  const key = recProbeKey();
  const cond = { key, res:`${w}x${h}`, w, h, fps };
  const stored = recEntryCacheLoad();
  const remembered = recBetterCond(recCondFromStored(stored[key]), cond);      // 前回までの記憶より低ければ、高い方の記憶を維持する
  recEntryCond = { key, res:remembered.res, w:remembered.w, h:remembered.h, fps:remembered.fps };
  if (!stored[key] || remembered.fps !== Math.round(+stored[key].fps || 0) || remembered.res !== stored[key].res) {
    stored[key] = { res:remembered.res, fps:remembered.fps, at:Date.now() };
    recEntryCacheSave(stored);      // 次回起動・次回録画でも使えるよう端末に保存する
  }
  if (S.recProbeLabel !== key) { S.recProbeLabel = key; saveRecCam(); }
  return recEntryCond;
}
function recProbeCandidates(maxW, maxH){
  const even = n => Math.max(2, Math.round(n / 2) * 2);
  let list = [[3840,2160],[2560,1440],[1920,1080],[1600,900],[1280,720],[1024,576],[960,540],[800,600],[640,480],[640,360],[320,240]];
  if (maxW && maxH) {
    list.push([maxW, maxH]);
    for (const f of [2/3, 1/2, 1/3]) list.push([even(maxW * f), even(maxH * f)]);      // 最大解像度から縦横比を保って落とした候補も試す
    list = list.filter(([w, h]) => w <= maxW && h <= maxH);
  }
  const seen = {}, out = [];
  for (const [w, h] of list) { const k = w + 'x' + h; if (!seen[k]) { seen[k] = true; out.push([w, h]); } }
  out.sort((a, b) => b[0] * b[1] - a[0] * a[1]);
  return out.length > 12 ? out.slice(0, 11).concat([out[out.length - 1]]) : out;      // 多すぎる場合は間引く（最小解像度は必ず残す）
}
function recPickFastest(results){               // 最高速を選ぶ。同速なら解像度が高い方
  let best = null;
  for (const r of results) {
    if (!r || !(r.fps > 0)) continue;
    if (!best || Math.round(r.fps) > Math.round(best.fps) ||
        (Math.round(r.fps) === Math.round(best.fps) && r.w * r.h > best.w * best.h)) best = r;
  }
  return best;
}
function recProbeFpsAttempts(reported, capsMax){      // ideal指定で頭打ちになった場合に exact で試すfps（降順）
  // frameRate:{ideal:1000} は、ブラウザが能力上限で丸めたり、解像度優先で低fpsモードを
  // 選んだりすると高fpsモードに入れないことがある。報告fpsより上を exact で直接要求し、
  // 入れるかどうかを候補ごとに確かめる。能力上限が60fpsと報告されていても、それ自体が
  // OS・ブラウザ側の制限かを確認するため、上限より上も一度は試す（失敗しても許可は求められない）。
  const base = [260, 240, 120, 90, 60];
  const out = [];
  if (capsMax > 0 && !base.includes(Math.round(capsMax))) base.push(Math.round(capsMax));
  for (const f of base.sort((a, b) => b - a)) if (f > Math.round(reported || 0) + 2) out.push(f);
  return out;
}
function recProbeEffectiveFps(reported, measured){      // 候補のfps判定（カメラ報告と実測のどちらを信じるか）
  // 実機確認（2026-12-14、ELP-USBFHD08S-MFV）では 640×480・640×360・320×240 で
  // カメラ報告120fpsなのに実測は29.9fpsしかなく、報告を信じて640×480/120fpsを
  // 選んだ結果、実際は約30fpsの設定になっていた。一方 1280×720 は報告60/実測59.7fps
  // だった。報告が実測の2.2倍超で、実測が45fps未満（画面更新周期の頭打ちでは
  // 説明できない低さ）の場合は、報告どおりのフレームが届いていないとみなして
  // 実測で判定する。本当に120fps届いて画面側で60fpsに間引かれる場合は
  // 実測が約60fpsになるため、この条件には当たらず報告120fpsのまま判定される。
  const rep = reported || 0, mea = measured || 0;
  if (mea > 0 && mea < 45 && rep > mea * 2.2) return mea;
  return Math.min(300, Math.max(rep, mea));
}
function recProbeErrorText(e){      // 制約適用の失敗を、ユーザーに分かる文言にする（生のエラー名は出さない）
  // OverconstrainedError は「指定した解像度・fpsの組み合わせをカメラ／ブラウザが
  // 受け付けなかった」という意味で、故障ではない。別の組み合わせで続行できる。
  if (e && e.name === 'OverconstrainedError') return 'カメラが受け付けません';
  if (e && e.message === 'timeout') return '応答がありませんでした';
  return '失敗';
}
function recProbeDetailText(caps, rows){      // 探索の内訳（実機で切り分けるための表示）
  const fr = caps && caps.frameRate ? caps.frameRate : {};
  const wd = caps && caps.width ? caps.width : {}, ht = caps && caps.height ? caps.height : {};
  let tx = '探索内訳：能力報告';
  tx += (wd.max || ht.max) ? ` 最大${wd.max || '?'}×${ht.max || '?'}` : ' 解像度不明';
  tx += fr.max ? ` fps上限${Math.round(fr.max)}` : ' fps上限不明';
  if (rows && rows.length) tx += '／' + rows.join('、');
  return tx;
}
function recEnsureOption(sel, value, label){    // 探索結果が選択肢に無い解像度・fps でも表示できるよう、選択肢を足す
  if (!sel) return;
  for (const o of sel.options) if (o.value === String(value)) return;
  const o = document.createElement('option'); o.value = String(value); o.textContent = label; sel.appendChild(o);
}
function recSyncResFpsUI(){
  recEnsureOption($('#recResSel'), S.recResReq, S.recResReq.replace('x', '×'));
  recEnsureOption($('#recFpsSel'), S.recFpsReq, `${S.recFpsReq} fps`);
  const rsel = $('#recResSel'); if (rsel) rsel.value = S.recResReq;
  const fsel = $('#recFpsSel'); if (fsel) fsel.value = String(S.recFpsReq);
}
const recSleep = ms => new Promise(r => setTimeout(r, ms));
async function recApplyConstraints(track, constraints){      // 制約適用（応答が無い環境で固まらないよう時間制限付き）
  const p = track.applyConstraints(constraints);
  try {
    await Promise.race([p, recSleep(3000).then(() => { throw new Error('timeout'); })]);
  } catch (e) {
    // 時間切れでも元の適用処理は裏で続くことがあり、遅れて完了すると後から設定した解像度を
    // 上書きしてしまう（探索結果の解像度にならない原因）。次の適用へ進む前に、元の処理が
    // 終わるのを待ってから失敗として扱う。
    if (e && e.message === 'timeout') await Promise.race([Promise.resolve(p).catch(() => {}), recSleep(4000)]);
    throw e;
  }
}
async function recWaitSettings(track, w, h, timeoutMs){      // 制約適用後、実際にその解像度になるまで待つ（モード切替は遅れて反映されることがある）
  const t0 = Date.now();
  for (;;) {
    const ts = track && track.getSettings ? track.getSettings() : {};
    if (ts.width === w && ts.height === h) return ts;
    if (Date.now() - t0 >= timeoutMs) return ts;
    await recSleep(80);
  }
}
function recSettingsOk(ts, w, h, fps){      // 実設定が希望の解像度・fps になっているか（fps報告が無い環境では解像度だけで判定する）
  if (!ts || ts.width !== w || ts.height !== h) return false;
  if (!fps || !ts.frameRate) return true;
  return Math.abs(Math.round(ts.frameRate) - fps) <= 2;
}
function recIsPermissionError(e){ return !!(e && (e.name === 'NotAllowedError' || e.name === 'SecurityError')); }
async function recApplyProbeResult(w, h, fps){      // 探索結果を、開いているトラックへの制約適用だけで反映する
  // applyConstraints が遅れたり効かなかったりする環境（iPadのWebKit等）では、表示だけ探索結果で
  // 実物は別の解像度のままになることがあるため、適用後に必ず実設定を検証する。
  // ただし合わなくても getUserMedia で開き直さない。Documentsビューア等では開き直すたびに
  // カメラ使用許可を求められて先に進めない場合があるためで、その場合は実際の値を表示し、
  // 保存した希望値を次回カメラを開く最初の制約として渡す。
  const track = recStream && recStream.getVideoTracks()[0];
  if (!track) return {};
  let ts = track.getSettings ? track.getSettings() : {};
  if (recSettingsOk(ts, w, h, fps)) return ts;      // 既にその解像度・fps なら何もしない
  if (!track.applyConstraints) return ts;
  try { await recApplyConstraints(track, { width:{ exact:w }, height:{ exact:h }, frameRate:{ exact:fps } }); }
  catch (e) {
    if (recIsPermissionError(e)) throw e;      // 許可で止まった場合は、別の制約で繰り返し求めない
    try { await recApplyConstraints(track, { width:{ exact:w }, height:{ exact:h }, frameRate:{ ideal:fps } }); }
    catch (e2) { if (recIsPermissionError(e2)) throw e2; }
  }
  ts = await recWaitSettings(track, w, h, 1500);
  return ts;
}
function recMeasureFps(ms){                     // 実測fpsを測る（提示フレーム数／時間。画面更新周期で頭打ちになる場合がある）
  return new Promise(resolve => {
    const v = $('#recSrc');
    if (!v || !('requestVideoFrameCallback' in v)) { resolve(0); return; }
    let first = null, last = null, done = false, distinct = 0, lastMt = null;
    const finish = () => {
      if (done) return; done = true;
      if (!first || !last || last === first) { resolve(0); return; }
      // presentedFrames は同じフレームの再提示でも増えることがあり、表示リフレッシュが
      // カメラより速い環境では実fpsの約2倍に測れてしまう。メディア時刻が変わった
      // フレームだけを数え、その間隔からfpsを求める
      const dMedia = last.mediaTime - first.mediaTime;
      const dWall = (last.now - first.now) / 1000;
      resolve(distinct > 1 && dMedia > 0 ? (distinct - 1) / dMedia : (distinct > 1 && dWall > 0 ? (distinct - 1) / dWall : 0));
    };
    const tick = (now, meta) => {
      const cur = { mediaTime: meta.mediaTime, now };
      if (!first) first = cur;
      if (meta.mediaTime !== lastMt) { distinct++; lastMt = meta.mediaTime; last = cur; }
      if (!done && recStream) { try { v.requestVideoFrameCallback(tick); } catch (e) { finish(); } }
    };
    try { v.requestVideoFrameCallback(tick); } catch (e) { resolve(0); return; }      // 実測できなくても探索結果の保存・表示は止めない
    setTimeout(finish, ms);
  });
}
async function recProbeFastest(force){      // 実行中はボタンを点滅させ、二重実行を防ぐ（ログ表示では示さない）
  if (recProbing || recMR || !recStream) return;
  recProbing = true; recProbeCancel = false;
  recSetBusyBlink('#btnRecProbe', true);
  try { await recProbeFastestBody(force); }
  finally {
    recProbing = false; recSetBusyBlink('#btnRecProbe', false); recEnsurePreview();
    const track = recStream && recStream.getVideoTracks()[0];
    if (track && !recMR) recEnsureAutoColor(track);      // 探索のモード切替後も色設定を自動へ戻す
  }      // 探索が終わった後も録画前プレビューを表示し続ける（解像度切替で映像が止まっていたら回し直す）
}
async function recProbeFastestBody(force){
  if (recMR || !recStream) return;
  const track = recStream.getVideoTracks()[0];
  if (!track) return;
  const key = recProbeKey();
  const cache = recProbeCacheLoad();
  const remembered = recRememberedCond(key, cache);      // 設定に入った時点の条件と探索済み結果のうち、fpsが高い方を記憶として維持する
  if (!force && cache[key] && cache[key].v === 2 && cache[key].res && cache[key].fps) {      // 探索済みカメラは保存結果を初期値として使う（毎回探索しない）。v2未満は報告fpsを信じ過ぎた旧判定のため再探索する
    const cached = recCondFromStored(cache[key]);
    const hit = remembered && cached && remembered.fps > cached.fps ? remembered : cached;
    if (hit !== cached) { cache[key] = { v:2, res:hit.res, fps:hit.fps, measured:hit.measured || 0, detail:'設定に入った時点の条件', at:Date.now() }; recProbeCacheSave(cache); }
    S.recResReq = hit.res; S.recFpsReq = hit.fps; S.recProbeLabel = key; saveRecCam(); recSyncResFpsUI();
    // 保存結果は通常、最初の getUserMedia の制約として渡済み。カメラを開くときの
    // フォールバックで実物が別の解像度になっている場合だけ、開いているトラックへ
    // 制約を適用し直す（許可を繰り返し求めないため、カメラ自体は開き直さない）。
    const p = hit.res.split('x');
    let ts = {};
    let permissionNg = false;
    try { ts = await recApplyProbeResult(+p[0], +p[1], hit.fps); } catch (e) { permissionNg = recIsPermissionError(e); }
    recSyncResFpsUI();
    recProbeMsg = `最高fps：${hit.res.replace('x', '×')} / ${hit.fps} fps（${hit.detail === '設定に入った時点の条件' ? '設定に入った時点の条件' : '探索済み'}）`;
    if (hit.detail && hit.detail !== '設定に入った時点の条件') recProbeMsg += `　${hit.detail}`;
    if (permissionNg) recProbeMsg += '。解像度の切り替えで使用許可を求められたため、今回は実際の解像度のまま使います';
    else if (ts.width && (ts.width !== +p[0] || ts.height !== +p[1])) recProbeMsg += `、実際は ${ts.width}×${ts.height}（次回開くときは希望値で開始します）`;
    recUpdateInfo();
    return;
  }
  if (!track.applyConstraints) { recProbeMsg = '最高fps探索はこの環境では使えません'; recUpdateInfo(); return; }
  recProbeMsg = ''; recUpdateInfo();      // 実行中であることはボタンの点滅で示し、ログには出さない
  try {
    const caps = track.getCapabilities ? track.getCapabilities() : {};
    const capsFpsMax = caps.frameRate && caps.frameRate.max ? caps.frameRate.max : 0;
    const cands = recProbeCandidates(caps.width && caps.width.max, caps.height && caps.height.max);
    const results = [], rows = [];
    const exactOverCapsFailed = new Set();      // 能力上限より上のexactが失敗した解像度。高fpsモードは低解像度側でこそ開くことがあるため、失敗は解像度ごとに記録し、別の解像度では試す（最初の1回の失敗で全候補を捨てない）
    for (let i = 0; i < cands.length; i++) {
      if (recProbeCancel || !recStream || recMR) return;
      const [w, h] = cands[i];
      try {
        await recApplyConstraints(track, { width:{ exact:w }, height:{ exact:h }, frameRate:{ ideal:1000 } });      // fps希望を最大にして、その解像度での最高速を引き出す
        // モード切替の反映は遅れることがあるため、実際にその解像度になるまで待ってから測る
        // （待たずに測ると、前の解像度のfpsをその候補のものと誤認したり、候補を落としたりする）。
        let ts = await recWaitSettings(track, w, h, 1200);
        if (ts.width !== w || ts.height !== h) { rows.push(`${w}×${h}:解像度不一致${ts.width ? `(${ts.width}×${ts.height})` : ''}`); continue; }
        await recSleep(300);
        ts = track.getSettings ? track.getSettings() : ts;
        if (ts.width !== w || ts.height !== h) { rows.push(`${w}×${h}:解像度不一致`); continue; }
        let reported = ts.frameRate || 0;
        let exactNote = '';
        // ideal指定で低fpsに頭打ちになる環境では、報告fpsより上を exact で直接要求する。
        // 高fpsモードに入れるならここで報告fpsが上がり、入れなければ失敗として内訳に残る。
        // 失敗は開いているトラックへの制約適用の範囲で、カメラは開き直さない。
        for (const want of recProbeFpsAttempts(reported, capsFpsMax)) {
          if (recProbeCancel || !recStream || recMR) return;
          if (exactOverCapsFailed.has(w + 'x' + h) && capsFpsMax && want > capsFpsMax) continue;
          try {
            await recApplyConstraints(track, { width:{ exact:w }, height:{ exact:h }, frameRate:{ exact:want } });
            ts = await recWaitSettings(track, w, h, 1200);
            await recSleep(200);
            ts = track.getSettings ? track.getSettings() : ts;
            if (ts.width === w && ts.height === h && ts.frameRate > reported) {
              reported = ts.frameRate;
              exactNote = `exact${want}成功`;
              break;
            }
            exactNote = `exact${want}でも報告${Math.round(ts.frameRate || 0)}`;
          } catch (e) {
            if (recIsPermissionError(e)) throw e;
            exactNote = `${want}fpsは${recProbeErrorText(e)}`;
            if (capsFpsMax && want > capsFpsMax) exactOverCapsFailed.add(w + 'x' + h);
            ts = track.getSettings ? track.getSettings() : ts;
            if (ts.width === w && ts.height === h && ts.frameRate > reported) reported = ts.frameRate;
          }
        }
        // カメラ報告が上限で丸められていても、実際に提示されるフレームが速ければ実測に現れる
        // （ただし画面更新周期で頭打ちになる）。逆に報告120fpsでも実測29.9fpsしかない
        // 候補は報告どおり届いていないため、recProbeEffectiveFps で判定する。
        const measured = await recMeasureFps(reported ? 350 : 500);
        const fps = recProbeEffectiveFps(reported, measured);
        const judgeNote = (fps > 0 && Math.round(fps) !== Math.round(Math.max(reported || 0, measured || 0))) ? `/判定${Math.round(fps * 10) / 10}` : '';
        rows.push(`${w}×${h}:報告${Math.round(reported || 0)}/実測${measured ? Math.round(measured * 10) / 10 : '-'}${judgeNote}${exactNote ? `/${exactNote}` : ''}`);
        if (fps > 0) results.push({ w, h, fps });
      } catch (e) {
        if (recIsPermissionError(e)) {      // 制約適用でも許可を求める環境では、候補ごとに繰り返し求めない
          recProbeMsg = '解像度の切り替えでカメラの使用許可を求められたため、最高fps探索を中止しました。現在の解像度のまま録画できます';
          recUpdateInfo();
          return;
        }
        rows.push(`${w}×${h}:${recProbeErrorText(e)}`);
        /* その解像度に対応していないカメラは候補から外れる */
      }
    }
    const detail = recProbeDetailText(caps, rows);
    const best = recPickFastest(results);
    const bestFps = best ? Math.round(best.fps) : 0;
    if (!best || (remembered && bestFps <= remembered.fps)) {
      // 記憶しておいたfpsを超える条件が無ければ、最高fpsの記憶はそのまま維持し、
      // 開いているトラックもその条件へ戻す（探索で下げた解像度のままにしない）
      if (!remembered) { recProbeMsg = `最高fps探索で候補が見つかりませんでした　${detail}`; recUpdateInfo(); return; }
      S.recResReq = remembered.res; S.recFpsReq = remembered.fps; S.recResFpsUserSet = false; S.recProbeLabel = key;
      saveRecCam(); recSyncResFpsUI();
      let ts2 = {}; let permissionNg2 = false;
      try { ts2 = await recApplyProbeResult(remembered.w, remembered.h, remembered.fps); } catch (e) { permissionNg2 = recIsPermissionError(e); }
      recSyncResFpsUI();
      cache[key] = { v:2, res:remembered.res, fps:remembered.fps, measured:remembered.measured || 0, detail:remembered.detail || '設定に入った時点の条件', at:Date.now() };
      recProbeCacheSave(cache);
      recProbeMsg = `最高fps：${remembered.w}×${remembered.h} / ${remembered.fps} fps（記憶しておいたfpsを超える条件がなかったため、その条件を維持しました）　${detail}`;
      if (permissionNg2) recProbeMsg += '。解像度の切り替えで使用許可を求められたため、今回は実際の解像度のまま使います';
      else if (ts2.width && (ts2.width !== remembered.w || ts2.height !== remembered.h)) recProbeMsg += `、実際は ${ts2.width}×${ts2.height}（次回開くときは希望値で開始します）`;
      recUpdateInfo();
      return;
    }
    // 先に希望値・選択UIへ反映してから、開いているトラックへ制約を適用する。
    // 実設定が合わなくても許可ダイアログを繰り返さないためカメラは開き直さず、
    // 実際の値を併記する。保存した希望値は次回開く最初の制約として渡す。
    S.recResReq = `${best.w}x${best.h}`; S.recFpsReq = bestFps; S.recResFpsUserSet = false; S.recProbeLabel = key;
    saveRecCam(); recSyncResFpsUI();
    let ts = {};
    let permissionNg = false;
    try { ts = await recApplyProbeResult(best.w, best.h, bestFps); } catch (e) { permissionNg = recIsPermissionError(e); }
    recSyncResFpsUI();
    await recSleep(200);
    const measured = await recMeasureFps(800);
    cache[key] = { v:2, res:S.recResReq, fps:bestFps, measured:Math.round(measured * 10) / 10, detail, at:Date.now() };
    recProbeCacheSave(cache);
    recProbeMsg = `最高fps：${best.w}×${best.h} / ${bestFps} fps（探索結果を初期値にしました${measured > 0 ? `、実測 ${Math.round(measured * 10) / 10} fps` : ''}）　${detail}`;
    if (capsFpsMax && bestFps <= Math.round(capsFpsMax) + 2 && capsFpsMax <= 62) {
      recProbeMsg += '。カメラの能力報告自体が約60fps上限のため、OS・ブラウザ側で制限されている可能性があります';
    }
    if (permissionNg) recProbeMsg += '。解像度の切り替えで使用許可を求められたため、今回は実際の解像度のまま使います';
    else if (ts.width && (ts.width !== best.w || ts.height !== best.h)) recProbeMsg += `、実際は ${ts.width}×${ts.height}（次回開くときは希望値で開始します）`;
    recUpdateInfo();
  } finally { /* 実行中表示（点滅）と recProbing の解除は recProbeFastest 側で行う */ }
}

function recUseSavedProbeBeforeOpen(){      // 保存済み探索結果を、最初の getUserMedia の希望値として使う
  if (S.recResFpsUserSet) return;           // 手動選択が優先
  const cache = recProbeCacheLoad();
  const entryCache = recEntryCacheLoad();
  const hasCond = k => !!(cache[k] || entryCache[k]);
  const labels = recDevices.map(d => d.label).filter(Boolean);
  let key = '';
  if (S.recCamMode === 'manual' && S.recCamLabel && hasCond(S.recCamLabel)) key = S.recCamLabel;
  else if (S.recCamMode === 'auto') {
    const d = recPickExternal(recDevices);
    if (d && d.label && hasCond(d.label)) key = d.label;
  }
  // 許可前でカメラ名が取れない場合は、前回探索したカメラの結果を使う。
  // 名前が取れていて、そのカメラが一覧に無い場合は別カメラの結果を流用しない。
  if (!key && S.recProbeLabel && hasCond(S.recProbeLabel) && (!labels.length || labels.includes(S.recProbeLabel))) key = S.recProbeLabel;
  if (!key) return;
  const hit = recRememberedCond(key, cache);      // 探索済み結果と、設定に入った時点の条件のうちfpsが高い方を最初の制約として渡す
  if (!hit) return;
  S.recResReq = hit.res; S.recFpsReq = hit.fps; S.recProbeLabel = key;
  saveRecCam(); recSyncResFpsUI();
}
let recApplyingSetting = false;
async function recApplyManualSetting(){      // 解像度・fpsの手動変更は、開いているトラックへの制約適用だけで反映する
  saveRecCam(); recSyncResFpsUI();
  if (!recStream || recMR) return;          // まだ開いていない場合は、次に開く最初の制約として渡る
  if (recProbing) { $('#recNote').textContent = '最高fps探索中です。終わってから解像度・フレームレートを変更してください。'; return; }
  if (recApplyingSetting) return;           // 連続変更時は、終わった時点の最新希望値でもう一度適用する
  recApplyingSetting = true;
  try {
    for (;;) {
      const wantRes = S.recResReq, wantFps = S.recFpsReq;
      const track = recStream && recStream.getVideoTracks()[0];
      if (!track || recMR) return;
      recProbeMsg = '解像度・fpsは手動選択中です（「最高fpsを探索」で最高速の初期値に戻せます）';
      if (!track.applyConstraints) {
        $('#recNote').textContent = 'この環境では開いたまま解像度を切り替えられません。希望値は保存したので、次回カメラを開くときにその設定で開始します。';
        recUpdateInfo();
        return;
      }
      const p = wantRes && wantRes !== 'auto' ? wantRes.split('x') : null;
      const w = p ? +p[0] : 0, h = p ? +p[1] : 0;
      let ts = track.getSettings ? track.getSettings() : {};
      try {
        if (p && !recSettingsOk(ts, w, h, wantFps)) {
          try { await recApplyConstraints(track, { width:{ exact:w }, height:{ exact:h }, frameRate:{ exact:wantFps } }); }
          catch (e) {
            if (recIsPermissionError(e)) throw e;
            await recApplyConstraints(track, { width:{ exact:w }, height:{ exact:h }, frameRate:{ ideal:wantFps } });
          }
          ts = await recWaitSettings(track, w, h, 1500);
        } else if (!p) {
          await recApplyConstraints(track, { frameRate:{ ideal:wantFps } });
          ts = track.getSettings ? track.getSettings() : ts;
        }
      } catch (e) {
        ts = track.getSettings ? track.getSettings() : ts;
        $('#recNote').textContent = recIsPermissionError(e)
          ? '解像度の切り替えでカメラの使用許可を求められたため、今回は現在の解像度のまま使います。希望値は保存したので、次回カメラを開くときにその設定で開始します。'
          : '希望の解像度・フレームレートに切り替えられませんでした。実際の値のまま録画できます。希望値は保存したので、次回カメラを開くときにその設定で開始します。';
      }
      recUpdateInfo();
      if (p && ts.width && (ts.width !== w || ts.height !== h)) {
        $('#recNote').textContent = `希望は ${w}×${h} ですが、実際は ${ts.width}×${ts.height} です。許可を繰り返し求めないためカメラは開き直しません。次回開くときは希望値で開始します。`;
      }
      if (wantRes === S.recResReq && wantFps === S.recFpsReq) return;
    }
  } finally { recApplyingSetting = false; recEnsurePreview(); }      // 解像度・fps変更の後も録画前プレビューを表示し続ける
}

/* ---------- 向き（ローテーション）の自動判定 ---------- */
function recDeviceRot(){                        // 端末の向きによる判定：画面と映像の縦横が食い違うときだけ、端末の回転ぶんを戻す
  const v = $('#recSrc'); if (!v || !v.videoWidth) return 0;
  const ang = (screen.orientation && screen.orientation.angle) || 0;
  if (!ang) return 0;
  const scrLand = window.innerWidth >= window.innerHeight, vidLand = v.videoWidth >= v.videoHeight;
  return (scrLand !== vidLand) ? (360 - ang) % 360 : 0;
}
function recAutoRot(){ return recPoseRot != null ? recPoseRot : recDeviceRot(); }
function recTotalRot(){ return recFrozenRot != null ? recFrozenRot : (recAutoRot() + S.recRot) % 360; }
async function recPoseScore(rot, src){               // 映像を rot 度回した状態で人物が「頭が上・足が下」になっている度合いを測る（中継プレビュー画像でも同じ判定を使う）
  const v = src || $('#recSrc');
  const vw0 = v.videoWidth || v.naturalWidth || 0, vh0 = v.videoHeight || v.naturalHeight || 0;
  if (!vw0 || !vh0) return -1;
  const swap = (rot % 180 !== 0);
  const sc = 480 / Math.max(vw0, vh0);
  const W = Math.max(2, Math.round((swap ? vh0 : vw0) * sc));
  const H = Math.max(2, Math.round((swap ? vw0 : vh0) * sc));
  an.width = W; an.height = H; aw = W; ah = H;
  actx.save();
  actx.translate(W / 2, H / 2); actx.rotate(rot * Math.PI / 180);
  const dw = swap ? H : W, dh = swap ? W : H;
  try { actx.drawImage(v, -dw / 2, -dh / 2, dw, dh); } catch (e) {}
  actx.restore();
  const savedVw = S.vw, savedVh = S.vh;        // runPose は座標を S.vw/S.vh 倍して返すため、一時的に判定用サイズに合わせる
  S.vw = W; S.vh = H;
  let lm = null;
  try { lm = await runPose(); } finally { S.vw = savedVw; S.vh = savedVh; }
  if (!lm) return -1;
  const P = i => lm[i], mid = (a, b) => [(P(a)[0] + P(b)[0]) / 2, (P(a)[1] + P(b)[1]) / 2, Math.min(P(a)[2], P(b)[2])];
  const nose = P(0), sh = mid(11, 12), hip = mid(23, 24), ank = mid(27, 28);
  const vis = (nose[2] + sh[2] + hip[2] + ank[2]) / 4;
  if (vis < 0.35) return -1;                    // 人物がはっきり写っていないときは判定しない
  let score = vis * 2;
  if (hip[1] > sh[1]) score += 1;               // 腰が肩より下
  if (nose[1] < sh[1]) score += 0.6;            // 頭が肩より上
  if (ank[1] > hip[1]) score += 0.8;            // 足が腰より下（地面側）
  score -= Math.min(1, Math.abs(hip[0] - sh[0]) / Math.max(1, Math.abs(hip[1] - sh[1])));   // 体幹が縦に近いほど良い
  return score;
}
function recGroundScores(src){                     // 地面・床の探索：映像を各向きに回したとき「地面が下」らしい度合いを測る。人物の姿勢では変わらない特徴だけを使う（中継プレビュー画像でも同じ判定を使う）
  // 特徴と重みは、室内で横倒しになった場面（2026-12-14 実機スクリーンショット：左が木の床、
  // 壁に縦長の窓。正解は270°回転）と、参考動画69本の正立場面（正解は0°）で検証して決めた。
  // 旧スコアはこの室内場面で正解が最良でも2位との差が0.14しかなく、採用条件（差0.8以上）に
  // 届かず永久に採用されなかった。原因は、(1)「縦構造（最大の垂直エッジ）」が、横倒し向きでは
  // 床境界・地平線のような長い水平線が垂直エッジとして数えられ、正しい向きを系統的に不利に
  // していたこと、(2)床境界の探索範囲が下端近く（92%）まであり、横倒し向きで壁と床の境界が
  // 下端付近の水平エッジとして高得点になったこと、(3)木の床は緑寄りでないため「下が緑寄り」が
  // 室内では逆向きに働いたこと。新スコアでは縦構造をやめ、床境界は上限付き（長く続く境界を
  // 評価し、強いエッジが一部にあるだけでは高得点にしない）で85%までに限る。床の色は緑寄り
  // （芝・マット）と暖色寄り（木の床）の強い方を取り、床面の均一さと組み合わせる。
  // 検証結果：室内場面は差0.54で270°が最良。参考動画の正立場面では66本中61本・69本中64本で
  // 0°が最良、採用条件（差0.35以上）で誤採用は1〜2本程度だった。
  const v = src || $('#recSrc');
  const vw0 = v && (v.videoWidth || v.naturalWidth), vh0 = v && (v.videoHeight || v.naturalHeight);
  if (!vw0 || !vh0) return null;
  const W = 160, H = Math.max(40, Math.round(160 * vh0 / vw0));
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  try { cx.drawImage(v, 0, 0, W, H); } catch (e) { return null; }
  let img; try { img = cx.getImageData(0, 0, W, H).data; } catch (e) { return null; }
  const cap = (x, lim) => Math.max(-lim, Math.min(lim, x));
  // 回転候補ごとに、回した後の座標で特徴を集計する（画素を4向き分に振り分ける）
  const out = {};
  for (const rot of [0, 90, 180, 270]) {
    const swap = (rot % 180 !== 0), w2 = swap ? H : W, h2 = swap ? W : H;
    const lum = new Float32Array(w2 * h2), grn = new Float32Array(w2 * h2), wrm = new Float32Array(w2 * h2);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4, r = img[i], g = img[i + 1], b = img[i + 2];
      let x2, y2;                               // 元画素が rot 度回転後に来る位置
      if (rot === 0) { x2 = x; y2 = y; }
      else if (rot === 90) { x2 = H - 1 - y; y2 = x; }
      else if (rot === 180) { x2 = W - 1 - x; y2 = H - 1 - y; }
      else { x2 = y; y2 = W - 1 - x; }
      lum[y2 * w2 + x2] = 0.299 * r + 0.587 * g + 0.114 * b;
      grn[y2 * w2 + x2] = g - (r + b) / 2;     // 緑寄り度（芝・マット）
      wrm[y2 * w2 + x2] = r - b;               // 暖色寄り度（木の床）
    }
    const bandMean = (arr, y0, y1) => { let s = 0, n = 0; for (let y = y0; y < y1; y++) for (let x = 0; x < w2; x++) { s += arr[y * w2 + x]; n++; } return n ? s / n : 0; };
    const q = Math.max(1, Math.floor(h2 / 4));
    const bright = cap((bandMean(lum, 0, q) - bandMean(lum, h2 - q, h2)) / 80, 0.6);      // 上（空・壁・窓側）が下（床側）より明るい。横方向の明暗差で暴れないよう上限を付ける
    const green = cap((bandMean(grn, h2 - q, h2) - bandMean(grn, 0, q)) / 40, 0.6);        // 下（地面・芝・マット）が緑寄り
    const warm = cap((bandMean(wrm, h2 - q, h2) - bandMean(wrm, 0, q)) / 40, 0.6);         // 下（木の床など）が暖色寄り
    const floorColor = Math.max(green, warm);   // 床の色は緑寄りと暖色寄りの強い方（室内の木の床で緑判定が逆向きに働くのを避ける）
    // 下部領域の均一さ（床面は比較的均一）
    const m = bandMean(lum, h2 - q, h2); let sd = 0, n = 0;
    for (let y = h2 - q; y < h2; y++) for (let x = 0; x < w2; x++) { const d = lum[y * w2 + x] - m; sd += d * d; n++; }
    const uni = Math.max(0, (45 - Math.sqrt(sd / Math.max(1, n))) / 45);
    const floorSurf = uni * (0.5 + Math.max(green, warm, 0));      // 均一で床らしい色の下部＝床面そのもの
    // 行ごとの水平エッジ（上限付き平均。長く続く境界ほど大きく、一部の強いエッジだけでは大きくならない）
    const rowEdge = new Float32Array(h2 - 1);
    for (let y = 0; y < h2 - 1; y++) {
      let s = 0; for (let x = 0; x < w2; x++) s += Math.min(Math.abs(lum[(y + 1) * w2 + x] - lum[y * w2 + x]), 12);
      rowEdge[y] = s / w2 / 6;
    }
    // 床境界：下半分（40〜85%）にある、横に長く続く水平エッジ。
    // 下端近くまで探すと、横倒し向きで壁と床の境界が下端付近に来て高得点になるため85%で止める
    let cfloor = 0;
    for (let y = Math.floor(h2 * 0.4); y < Math.floor(h2 * 0.85); y++) cfloor = Math.max(cfloor, rowEdge[y]);
    // 床境界の総合：水平エッジがあり、その上が明るく（壁・空）、下が均一（床面）な位置を探す
    const rowMean = new Float32Array(h2), rowSq = new Float32Array(h2);
    for (let y = 0; y < h2; y++) { let s = 0, sq = 0; for (let x = 0; x < w2; x++) { const val = lum[y * w2 + x]; s += val; sq += val * val; } rowMean[y] = s / w2; rowSq[y] = sq; }
    const band = Math.max(2, Math.floor(h2 * 0.12));
    let boundary = -9;
    for (let y = Math.floor(h2 * 0.35); y < Math.floor(h2 * 0.85); y++) {
      let above = 0, na = 0; for (let yy = Math.max(0, y - band); yy < y; yy++) { above += rowMean[yy]; na++; }
      let below = 0, nb = 0; for (let yy = y + 1; yy < Math.min(h2, y + 1 + band); yy++) { below += rowMean[yy]; nb++; }
      let sBelow = 0, sqBelow = 0, nBelow = 0;
      for (let yy = y + 1; yy < h2; yy++) { sBelow += rowMean[yy] * w2; sqBelow += rowSq[yy]; nBelow += w2; }
      const meanBelow = nBelow ? sBelow / nBelow : 0;
      const sdBelow = Math.sqrt(Math.max(0, (nBelow ? sqBelow / nBelow : 0) - meanBelow * meanBelow));
      const uniBelow = Math.max(0, (45 - sdBelow) / 45);
      const score = rowEdge[y] * 1.2 + cap(((na ? above / na : 0) - (nb ? below / nb : 0)) / 80, 0.6) + 0.5 * uniBelow;
      if (score > boundary) boundary = score;
    }
    out[rot] = 1.0 * bright + 0.6 * green + 0.8 * floorColor + 0.7 * uni + 0.9 * floorSurf + 0.9 * cfloor + 0.5 * boundary;
  }
  return out;
}
function recAdoptRot(best, src, count){      // 自動判定を採用する。手動回転で合わせていた場合は合計回転が変わらないよう手動値を補正する（合わせたプレビューを勝手に回さない）
  const old = recPoseRot;
  if (old != null && old !== best && S.recRot !== 0) {
    S.recRot = (S.recRot + old - best + 360) % 360;
    recRotLabel();
  }
  recPoseRot = best; recPoseRotCount = count; recRotSrc = src;
  recEnsurePreview();                           // 回転を採用した直後から、その向きでプレビューを描き直す（描画ループが止まっていても消えたままにしない）
}
async function recPoseRotTick(){
  try { await recPoseRotTickBody(); }
  finally {
    // 再確認の回数が尽きたら向き判定のやり直しは終了として点滅を止める。
    // カメラ切断・画面を閉じた場合・録画開始後も、実行中でないのに点滅を残さない
    if (recRotRedoing && (!recStream || recMR || $('#recModal').classList.contains('hidden') || (recRecheckTicks <= 0 && !recPoseBusy))) recFinishRotRedo();
    recEnsurePreview();                         // 判定中・判定終了後・探索中も、録画画面が開いている間はプレビューを表示し続ける
  }
}
async function recPoseRotTickBody(){
  if (recMR || recProbing || !recStream || $('#recModal').classList.contains('hidden')) return;      // 探索中は解像度が変わるため向き判定を止める。録画中は回転固定のため判定しない
  const v = $('#recSrc');
  if (!v || !v.videoWidth) { if (recRecheckTicks > 0) recRecheckTicks--; return; }      // 映像がまだ取れなくても再確認の残り回数は減らす（減らさないと「やり直し中」のまま終わらない）
  recGroundTickN++;
  // まず地面・床で判定する。2位との差が0.35以上ある同じ向きが3回続いて初めて採用する。
  // 採用後の変更は反証の強さで段階化する（差0.9以上は3回、0.55以上は5回、0.35以上は8回）。
  // 以前は差0.9未満では何回続いても切り替わらず、室内場面の正解マージン0.54程度では
  // 誤採用から永久に戻れなかった。録画中は判定自体が止まるため、変わるのは録画前の
  // プレビュー向きだけで、スイング中にパタパタ切り替わることはない
  const recheck = recRecheckTicks > 0;
  if (recheck) recRecheckTicks--;
  const gs = recGroundScores();
  if (gs) {
    let best = null, bestScore = -1e9, second = -1e9;
    for (const rot of [0, 90, 180, 270]) {
      const s = gs[rot];
      if (s > bestScore) { second = bestScore; bestScore = s; best = rot; }
      else if (s > second) second = s;
    }
    const margin = bestScore - second;
    if (best != null && margin >= 0.35) {
      if (recGroundCand === best) recGroundCandN++; else { recGroundCand = best; recGroundCandN = 1; }
      const need = (recPoseRot == null || recPoseRot === best || recheck) ? 3 : (margin >= 0.9 ? 3 : (margin >= 0.55 ? 5 : 8));
      if (recGroundCandN >= need && recPoseRot !== best) recAdoptRot(best, '地面', recGroundCandN);
      else if (recPoseRot === best) { recPoseRotCount = recGroundCandN; recRotSrc = '地面'; }
      // 判定状態を情報行に出す（採用済み／候補が何回続いているか／変更候補）
      if (recPoseRot != null && recPoseRot === best) recRotState = `向き自動判定：${recPoseRot}°（地面から）`;
      else if (recPoseRot != null) recRotState = `向き自動判定：${recPoseRot}°（${recRotSrc || '地面'}から）・変更候補${best}°（差${margin.toFixed(2)}・${Math.min(recGroundCandN, need)}/${need}回）`;
      else recRotState = `向き判定中：候補${best}°（地面・差${margin.toFixed(2)}・${Math.min(recGroundCandN, 3)}/3回）`;
      recUpdateInfo();
      return;                                   // 地面で判定できている間は人物判定を使わない
    }
    recGroundCandN = Math.max(0, recGroundCandN - 1); if (!recGroundCandN) recGroundCand = null;      // 差が足りない回は即リセットせず1減らす（断続的な反証でも積み上がるように）
    if (recPoseRot != null && !recheck) { recRotState = `向き自動判定：${recPoseRot}°（${recRotSrc || '地面'}から）`; recUpdateInfo(); return; }
    recRotState = recGroundTickN <= 6
      ? `向き判定中：地面・床を探しています（候補${best}°・差${margin.toFixed(2)}）`
      : `向き自動判定：判定できていません（候補${best}°・差${margin.toFixed(2)}。回転ボタンで合わせてください）`;
    recUpdateInfo();
  }
  // 地面で判定できない場合のフォールバック：開始直後（未判定の間）だけ姿勢推定の
  // 人物の上下を補助に使う。一度決まったら人物の動きでは切り替えない。
  // 地面判定の候補カウンタとは混ぜない（混ぜると地面候補の連続回数が人物判定で進んでしまう）
  if ((recPoseRot != null && !recheck) || recPoseNg || recPoseBusy || (recGroundTickN > 10 && !recheck)) return;
  recPoseBusy = true;
  try {
    if (!pose) { try { await Promise.race([initPose(), sleep(10000).then(() => { throw new Error('pose init timeout'); })]); } catch (e) { recPoseNg = true; throw e; } hideOverlay(); }      // 準備が戻らなくても向き判定を止めたままにしない      // 姿勢推定エンジンの準備表示は録画画面の下に出るため、終わったら消す
    let best = null, bestScore = -1, second = -1;
    for (const rot of [0, 90, 180, 270]) {
      const s = await recPoseScore(rot);
      if (s > bestScore) { second = bestScore; bestScore = s; best = rot; }
      else if (s > second) second = s;
      if (recMR || !recStream || recPoseRot != null) return;          // 途中で録画開始・終了・地面判定の採用があったら判定を捨てる（録画中の回転固定を守る）
    }
    if (best != null && bestScore >= 2.2 && bestScore - second >= 0.5) {
      if (recPoseCand === best) recPoseCandN++; else { recPoseCand = best; recPoseCandN = 1; }
      if (recPoseCandN >= 2) { recAdoptRot(best, '人物', recPoseCandN); recRotState = `向き自動判定：${best}°（人物から）`; }
      else recRotState = `向き判定中：候補${best}°（人物・${recPoseCandN}/2回）`;
      recUpdateInfo();
    }
  } catch (e) {} finally { recPoseBusy = false; }
}
function recRotLabel(){ const b2 = $('#btnRecRot2'); if (b2) b2.textContent = `回転：${S.recRot}°`; }      // 回転ボタンは録画画面内だけ（設定内の「録画の回転」は2026-12-16に削除）
function recRotBtnLock(){                       // 録画中は回転ボタンを押せなくする（録画開始後は回転固定。2026-12-14 ユーザー依頼）。向き判定のやり直し中も二重実行を防ぐ
  const lock = !!recMR || recFrozenRot != null;
  const b2 = $('#btnRecRot2'); if (b2) b2.disabled = lock;
  const br = $('#btnRecRotRedo'); if (br) br.disabled = lock || recRotRedoing || recSettingsAutoPending;
}
function recFinishRotRedo(){      // 向き判定のやり直しが終わったら点滅を止める
  if (recRotRedoWatch) { clearInterval(recRotRedoWatch); recRotRedoWatch = 0; }
  if (!recRotRedoing) { recEnsurePreview(); return; }      // 終了済みでも、録画前プレビューが消えていたら戻す
  recRotRedoing = false;
  recSetBusyBlink('#btnRecRotRedo', false);
  recRotBtnLock();
  recEnsurePreview();                           // 自動回転が終わった後も録画前プレビューを表示し続ける（2026-12-20 実機報告）
}
function recEnsurePreview(){                    // 録画画面が開いている間、プレビュー映像を表示し続けるための自己回復。カメラは開き直さない（使用許可を繰り返し求めない）ので、保持中のストリームの再開・再生・描画ループの回し直しだけを行う
  if (!recStream || $('#recModal').classList.contains('hidden')) return;
  const track = recStream.getVideoTracks ? recStream.getVideoTracks()[0] : null;
  if (track && track.readyState === 'live' && !track.enabled) track.enabled = true;      // 閉じている間の無効化が残っていたら戻す（画面が開いている間だけ）
  const v = $('#recSrc');
  if (v) {
    if (v.srcObject !== recStream) v.srcObject = recStream;
    if (v.paused && v.play) v.play().catch(() => {});
  }
  if (Date.now() - recLastDrawAt > 1500) { cancelAnimationFrame(recRAF); recDraw(); }      // 描画ループが止まっていたら回し直す
  else recDrawFrame();                          // 回転採用・情報行の伸縮で表示領域が変わっても、その場で描き直す
}
function recSetRecordingLayout(on){             // 録画中レイアウトの切り替え（2026-12-14 ユーザー依頼）
  // recording クラスを付けると、ログ（情報行・探索内訳）・説明文・カメラ／解像度／fps選択・
  // 再検出／探索／回転／閉じるボタンが消え、その分 #recStage が広がってカメラ画像が大きくなる。
  // 残るのは映像・録画時間（#recTime）・fps（#camFps）・回転固定表示（#recRotInfo）・
  // 録画終了ボタンだけ。クラスを外せば元の表示に戻る（要素自体は消さないので、
  // 情報行・説明文の内容もそのまま残る）
  const modal = $('#recModal'); if (modal) modal.classList.toggle('recording', !!on);
  const ri = $('#recRotInfo');
  if (ri) ri.textContent = on && recFrozenRot != null ? `回転${recFrozenRot}°固定` : '';
}
function recRedoRot(){      // 向き判定をやり直す。カメラは開き直さないので使用許可は求められない。現在の向きは判定が決まるまで仮表示として残す。実行中はログではなくボタンの点滅で示す
  if (recMR || recFrozenRot != null || recRotRedoing) return;
  recGroundCand = null; recGroundCandN = 0; recPoseCand = null; recPoseCandN = 0; recGroundTickN = 0;
  recRecheckTicks = 10; S.recRot = 0; recRotLabel();
  recRotRedoing = true;
  recSetBusyBlink('#btnRecRotRedo', true);
  recRotRedoWaitMs = 0;
  if (recRotRedoWatch) clearInterval(recRotRedoWatch);
  recRotRedoWatch = setInterval(() => {      // 映像が取れない・人物判定が戻らない場合も、探索中を除く15秒でやり直しを終えて操作へ戻す（プレビューは止めない）
    if (!recRotRedoing) { clearInterval(recRotRedoWatch); recRotRedoWatch = 0; return; }
    if (recProbing) return;                  // 最高fps探索中は判定を止めているので数えない
    recRotRedoWaitMs += 500;
    if (recRotRedoWaitMs < 15000) return;
    recRecheckTicks = 0;
    if (recPoseRot == null) recRotState = '向き自動判定：判定できていません（時間切れ。回転ボタンで合わせてください）';
    recFinishRotRedo(); recUpdateInfo();
    if (recStream && !$('#recModal').classList.contains('hidden')) { cancelAnimationFrame(recRAF); recDraw(); }      // プレビュー描画も改めて回し直す
  }, 500);
  recPoseRotTick();
}
function recRequestSettingsAuto(fromSettings){      // 自動実行を依頼し、カメラが開く前から点滅・ボタン名で実行待ちを示す（開く処理の途中で依頼されても、開き終わった時点で必ず実行する）
  recSettingsAutoPending = true;
  if (fromSettings) recSettingsAutoFromSettings = true;      // 再検出からの依頼では、最初のカメラ設定の初回を消費しない
  recSetBusyBlink('#btnRecProbe', true);
  recSetBusyBlink('#btnRecRotRedo', true);
}
function recClearSettingsAutoVisual(){      // 自動実行できない・画面を閉じたときは点滅・ボタン名を戻す（実行中そのものは止めない）
  if (!recProbing) recSetBusyBlink('#btnRecProbe', false);
  if (!recRotRedoing) recSetBusyBlink('#btnRecRotRedo', false);
  recRotBtnLock();
}
async function recRunFirstSettingsAuto(gen0){      // 立ち上がった後の最初のカメラ設定だけ、最高fps探索と向き判定のやり直しを自動で行う
  if ((!recSettingsAutoPending && recFirstSettingsAutoDone) || gen0 !== recOpenGen || recMR || recFrozenRot != null || !recStream || $('#recModal').classList.contains('hidden')) return false;
  if (recSettingsAutoFromSettings || !recSettingsAutoPending) recFirstSettingsAutoDone = true;      // 最初のカメラ設定からの自動実行だけ初回を消費する（2回目以降のカメラ設定では自動実行しない。再検出の自動実行では消費せず、その後の最初のカメラ設定でも自動実行する）
  recSettingsAutoPending = false; recSettingsAutoFromSettings = false;
  recRedoRot();                                 // 向き判定も開始状態にし、ボタンを点滅・「向き判定やり直し中」にする。探索中は解像度が変わるため本判定は探索後に進む
  S.recResFpsUserSet = false; saveRecCam();     // 手動選択があっても、最初のカメラ設定では最高fpsを実際に探索する。記憶を超えた場合だけ記憶を更新する判定は探索側で維持する
  while (recProbing && gen0 === recOpenGen && recStream && !$('#recModal').classList.contains('hidden')) await recSleep(100);      // 前の画面の探索が残っている場合は終わるのを待ってから再探索する（探索中表示はその間も続く）
  if (gen0 !== recOpenGen || !recStream || $('#recModal').classList.contains('hidden')) return true;
  await recProbeFastest(true);                  // 保存済み結果で済ませず実際に探索し、実行中はボタンを点滅・「最高fps探索中」にする。開いているトラックへの制約適用のみで、カメラは開き直さない
  if (gen0 === recOpenGen && recStream && recRotRedoing && !$('#recModal').classList.contains('hidden')) recPoseRotTick();      // 探索で止まっていた向き判定を、定期実行を待たずに再開する
  return true;
}
function cycleRecRot(){
  if (recMR || recFrozenRot != null) {          // 録画中は手動回転も効かせない（プレビュー・直接録画・キャンバス録画の全経路で固定）
    const note = $('#recNote'); if (note && !$('#recModal').classList.contains('hidden')) note.textContent = '録画中は回転を固定しています。回転を変える場合は、録画を止めてから回転ボタンを押してください。';
    return;
  }
  S.recRot = (S.recRot + 90) % 360; recRotLabel(); recUpdateInfo(); recEnsurePreview();
}

function recDrawFrame(){                        // プレビュー1フレームの描画（回転適用済み・表示領域いっぱいに拡大）
  const v = $('#recSrc'), cv = $('#recCanvas'), stage = $('#recStage');
  if (!v || !cv || !stage) return;
  if (!stage.clientWidth || !stage.clientHeight) return;      // 情報行が伸びて表示領域が一瞬潰れても、キャンバスを極小化して映像を消さない（直前の大きさのまま残す）
  const ctx = cv.getContext('2d');
  if (v.videoWidth && v.videoHeight) {
    const rot = recTotalRot(), swap = (rot % 180 !== 0);
    const ow = swap ? v.videoHeight : v.videoWidth, oh = swap ? v.videoWidth : v.videoHeight;
    const sc = Math.min(stage.clientWidth / ow, stage.clientHeight / oh);
    const W = Math.max(2, Math.round(ow * sc)), H = Math.max(2, Math.round(oh * sc));
    // 表示サイズ（style）は表示領域に合わせて変えるが、キャンバスの実ピクセル数
    // （cv.width/height）は録画中は変えない。キャンバス録画は captureStream で
    // この実ピクセル数をそのまま録るため、録画中に変えると録画映像の解像度が
    // 途中で変わってしまう。録画開始時に大きくした表示領域へ先に合わせてから
    // captureStream を作る（startRec）ので、録画解像度は開始時の大きさで固定され、
    // 録画中の画面サイズ変化（ファイル名バーの出入り等）は表示の拡大縮小だけになる。
    // 直接録画（回転0°）はカメラストリームを録るので、どちらにせよ影響しない
    if (!recMR && (cv.width !== W || cv.height !== H)) { cv.width = W; cv.height = H; }
    if (cv.style.width !== W + 'px') cv.style.width = W + 'px';
    if (cv.style.height !== H + 'px') cv.style.height = H + 'px';
    const bw = cv.width, bh = cv.height;       // 描画は実ピクセル数に対して行う（表示サイズとは別）
    ctx.save();
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, bw, bh);
    ctx.translate(bw / 2, bh / 2); ctx.rotate(rot * Math.PI / 180);
    const dw = swap ? bh : bw, dh = swap ? bw : bh;
    try { ctx.drawImage(v, -dw / 2, -dh / 2, dw, dh); } catch (e) {}
    ctx.restore();
  }
}
function recDraw(){
  recLastDrawAt = Date.now();
  try { recDrawFrame(); } catch (e) {}      // 1回の描画失敗でプレビュー全体を止めない
  // 提示確認のチェーンが止まっている場合の保険：取り込みが250ms以上無ければ1コマ取り込む（録画が空にならないようにする。通常は提示ごとに取り込むため、ここには来ない）
  if (recMR && recCanvasTrack && Date.now() - recCanvasReqAt > 250) { recCanvasReqAt = Date.now(); try { recCanvasTrack.requestFrame(); } catch (e) {} }
  recRAF = requestAnimationFrame(recDraw);
}
let recCanvasTrack = null, recCanvasReqAt = 0;  // キャンバス録画の取り込みトラック。新しいカメラコマが提示されたときだけ requestFrame する（同じ画の重複コマを保存しないため）
function recCanvasStream(){                     // 回転を適用して録るキャンバスのストリーム。希望fpsで定期取り込みすると、カメラの実コマより速い場合に同じ画が重複して保存され、コマ送りで数字だけ増えて画が変わらなくなる（2026-12-17 報告。自動開始では実測fpsがまだ測れていないこともある）
  const cv = $('#recCanvas'), v = $('#recSrc');
  const want = S.recFpsReq || 30;
  const capped = recFps > 0 ? Math.max(15, Math.min(want, Math.round(recFps))) : Math.min(want, 60);      // 実測が無い間は希望値をそのまま使わない
  if (v && 'requestVideoFrameCallback' in v) {
    try {
      const stream = cv.captureStream(0);       // 定期取り込みを止め、新しいカメラコマの提示ごとに1コマだけ取り込む
      const track = stream.getVideoTracks()[0];
      if (track && typeof track.requestFrame === 'function') { recCanvasTrack = track; return stream; }
    } catch (e) {}
  }
  recCanvasTrack = null;
  return cv.captureStream(capped);
}
let recFpsLastMt = null;                        // 直前に数えた提示フレームのメディア時刻（同じフレームの再提示を数えないため）
function recFpsTick(gen, meta){                 // カメラのフレームレートを数えて右上に表示する
  if (gen !== recFpsGen) return;                // 開き直し前のチェーンは止める
  if ($('#recModal').classList.contains('hidden')) return;      // 録画画面を閉じてカメラを保持している間は数えない（再開時に recStartFpsTick で始める）
  // rVFC は表示リフレッシュ（120Hz等）ごとに発火し、同じカメラフレームを再提示することがある。
  // 発火回数をそのまま数えると、60fpsカメラでも120fpsと測れてしまい、その値を録画直後の
  // 読み込みへ引き継ぐと S.fps が実fpsの約2倍になって「2回押して1コマ進む」状態になる。
  // そのため、メディア時刻が変わったときだけ数える
  const mt = meta && typeof meta.mediaTime === 'number' ? meta.mediaTime : null;
  if (mt == null || mt !== recFpsLastMt) {
    recFpsCount++; recFpsLastMt = mt;
    if (recMR && recCanvasTrack) { recDrawFrame(); recCanvasReqAt = Date.now(); try { recCanvasTrack.requestFrame(); } catch (e) {} }      // 新しいカメラコマが提示されたときだけキャンバスへ取り込む（同じ画の重複コマを保存しない）
  }
  const now = performance.now();
  if (recFpsAt && now - recFpsAt >= 500) { recFps = Math.round(recFpsCount * 1000 / (now - recFpsAt) * 10) / 10; const el = $('#camFps'); if (el) el.textContent = recFps ? `${recFps} fps` : ''; recFpsCount = 0; recFpsAt = now; }
  if (!recFpsAt) recFpsAt = now;
  const v = $('#recSrc');
  if (v && recStream && 'requestVideoFrameCallback' in v) v.requestVideoFrameCallback((now2, meta2) => recFpsTick(gen, meta2));
}
function recCamFallback(msg){      // アプリ内録画が使えない環境では、カメラアプリ撮影へのボタンを出す。iPadでは「次回から直接カメラアプリを開く」ことを覚える
  recSettingsAutoPending = false; recSettingsAutoFromSettings = false; recClearSettingsAutoVisual();      // カメラが開けなかった場合は自動実行待ちと点滅を残さない（次に開けたときに改めて依頼される）
  $('#recNote').textContent = msg;
  $('#btnRecCamApp').classList.remove('hidden');
  $('#btnRecStart').classList.add('hidden');
  Store.set('gsa.recAppNg', '1');
}
let recOpenGen = 0;      // 録画画面の世代。閉じた後に開く処理が完了して、閉じたはずのカメラが開き直る経路を塞ぐ
function recMaybeAutoStart(gen0, autoStart){      // 一回録画した後の「動画取り込み」では、カメラが開けたら録画開始ボタンを待たずにそのまま録画する
  if (!autoStart || gen0 !== recOpenGen || recMR) return;
  if ($('#recModal').classList.contains('hidden')) return;
  recOpening = false;      // 開く処理は終わっている（startRec の多重起動防止に引っかからないようにする。openRecorder の finally でも戻す）
  if (!startRec()) $('#btnRecStart').classList.remove('hidden');      // 自動開始できなかった場合だけ、従来どおり手動で開始できる画面に戻す
}
async function openRecorder(keep, reason, opts){
  if (recStopPending) return;                   // 録画終了直後の解析準備中は録画画面を開き直さない（解析準備の表示をそのまま残す）
  const autoStart = !!(opts && opts.autoStart);      // 設定の「録画設定」からは自動開始しない（opts.fromSettings）
  if (!autoStart && !recFirstSettingsAutoDone) recRequestSettingsAuto(true);      // 立ち上がった後の最初のカメラ設定では、入口が設定の「録画設定」でも「動画取り込み」から録画を選んだ場合でも、カメラが開く前から自動実行待ちとして点滅させる（入口を「録画設定」ボタンだけに限ると、取り込みから入った最初のカメラ設定で自動実行されなかった。2026-12-17 実機報告）
  if (S.busy || S.rtExport || (typeof intakeBusy !== 'undefined' && intakeBusy) || S.restoring) { recSettingsAutoPending = false; recSettingsAutoFromSettings = false; recClearSettingsAutoVisual(); showError('書き出し・読み込み中は録画画面を開けません。終わってからお試しください。', true); return; }
  if (!$('#relayModal').classList.contains('hidden') || ((typeof relayKnownRecording !== 'undefined' && relayKnownRecording === true) && !relayStopCancelled())) { recSettingsAutoPending = false; recSettingsAutoFromSettings = false; recClearSettingsAutoVisual(); showError('録画画面を開いている間は、もう一方の録画画面を開けません。録画を終えるか画面を閉じてからお試しください。', true); return; }      // 中継録画中・中継画面表示中に直接カメラを開いて競合させない（変換中に解析だけ中断した場合は、変換完了を待って解放してから開く）
  if (opts && 'fromSettings' in opts) recOpenedFromSettings = !!opts.fromSettings;      // カメラ切替・再検出での開き直し（reason 指定）では、開いた経路を引き継ぐ
  if (recOpening) return;      // 開く処理の途中での再依頼は世代を進めずに受ける（世代を進めると進行中の開く処理が捨てられ、自動実行も画面表示も行われなくなる）。自動実行待ちは開き終わった時点で実行される
  const firstSettingsAuto = recSettingsAutoPending || (!autoStart && !recFirstSettingsAutoDone);      // 最初のカメラ設定でカメラが開けなかった場合、同じ画面でのカメラ切替・再検出でも自動実行する
  const gen0 = ++recOpenGen;
  stopPlayAll();      // 録画画面の裏で再生・再生開始待ちが進まないように止める（録画画面中は再生系キーが効かず止める手段が無いため）
  recPoseNg = false;      // 姿勢推定の初期化が1回失敗しても、次に開いたときは再試行する（恒久的に人物補助判定を無効化しない）      // reason は、カメラ切替・再検出など getUserMedia が避けられない操作の案内文（指定時は保持中のカメラを使わず開き直す）
  recKeep = !!keep;
  closeMenu();
  recOpening = true;
  try {
    if (typeof relayReleaseForDirect === 'function') await relayReleaseForDirect();      // 中継側がカメラを保持・プレビュー中のまま直接カメラを開くと競合するため、先に中継側を解放する（次回中継を開くときは新規オープン扱い）
    if (gen0 !== recOpenGen) return;
    const heldTrack = reason ? null : recLiveTrack();      // 保持中のカメラが使えるなら、getUserMedia を実行せず再開する（使用許可を求められない）
    if (!heldTrack) {
      recStopStream();
      recPoseRot = null; recPoseRotCount = 0; recPoseTickN = 0; recRotSrc = ''; recGroundCand = null; recGroundCandN = 0; recGroundTickN = 0; recPoseCand = null; recPoseCandN = 0;
      recRotState = '向き自動判定：判定中…';      // 判定が始まる前から状態を出す（何も出ない状態を作らない）
      S.recRot = 0; recRecheckTicks = 0;      // 新しく開くカメラでは前回の手動回転を持ち越さない
      recProbeMsg = '';                           // 前回開いたときの探索表示を持ち越さない
    }
    recFrozenRot = null;
    recSetRecordingLayout(false);               // 開くときは必ず元の表示（ログ・説明・設定選択あり）から始める
    recRotBtnLock();
    $('#recModal').classList.remove('hidden');
    $('#btnRecStart').classList.toggle('hidden', autoStart); $('#btnRecStop').classList.add('hidden'); $('#recTime').classList.add('hidden'); $('#btnRecCamApp').classList.add('hidden');      // 自動開始のときは録画開始ボタンを出さない（開けたらそのまま録画する）
    recSyncResFpsUI();                          // 保存済みの希望値（選択肢に無い解像度・fpsを含む）をそのまま表示する
    $('#recNote').textContent = reason || ((autoStart ? '録画を開始します。' : '') + (recLastAutoStopNote ? recLastAutoStopNote + ' ' : '') + (heldTrack ? 'カメラを保持していたため、使用許可を求めずに再開しました。' : '') + (recKeep ? '継続：いまの補助線をそのまま使って読み込みます（補助線の処理をしないぶん速くなります）。' : '録画を止めると、そのまま通常の読み込みを行います。'));
    recLastAutoStopNote = '';
    recRotLabel();
    recBuildCamOptions();
    if (heldTrack) {                            // 保持中のカメラを再開する（向き判定の結果も引き継ぐ。閉じている間にカメラの向きが変わっている可能性があるため、最初の10回だけ変更条件を初回採用と同じに緩めて再確認する）
      recRecheckTicks = 10;
      heldTrack.enabled = true;                 // 閉じている間は無効化して映像取得を止めていた
      const v = $('#recSrc'); if (v) { if (v.srcObject !== recStream) v.srcObject = recStream; v.play().catch(() => {}); }
      recStartFpsTick();
      recRefreshDevices().then(() => { if (gen0 === recOpenGen) { recSyncResFpsUI(); recUpdateInfo(); } }).catch(() => {});      // 一覧の更新だけ（許可は求められない）。外部カメラが現れていても自動では切り替えない。一覧取得の応答待ちで、カメラ設定に入った時点の自動実行を遅らせない
      recSyncResFpsUI(); recUpdateInfo();
      cancelAnimationFrame(recRAF); recDraw();
      clearInterval(recPoseTimer);
      recPoseTimer = setInterval(recPoseRotTick, 900);
      setTimeout(recPoseRotTick, 500);
      recCaptureEntryCondition();      // 設定に入った時点でfpsを出している条件を記憶してから、探索・手動適用へ進む
      if (firstSettingsAuto || recSettingsAutoPending) await recRunFirstSettingsAuto(gen0);      // 最初のカメラ設定・カメラ再検出後では、保存結果や手動選択で済ませず最高fps探索と向き判定を自動で行う
      else if (!S.recResFpsUserSet) await recProbeFastest(false);      // 設定が合っていれば制約適用なしで済む（保存結果の表示だけ更新される）
      else await recApplyManualSetting();
      if (gen0 !== recOpenGen) return;
      if (recSettingsAutoPending) await recRunFirstSettingsAuto(gen0);      // 開く処理の途中で自動実行を依頼された場合も、開き終わった時点で必ず実行する
      if (gen0 !== recOpenGen) return;
      recMaybeAutoStart(gen0, autoStart);      // 保持カメラの再開では向き判定も引き継いでいるため、そのまま録画を開始できる
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { recCamFallback('この環境ではアプリ内録画に対応していません。「カメラアプリで撮影」をお使いください。'); return; }
    await recRefreshDevices(); if (gen0 !== recOpenGen) return;
    recUseSavedProbeBeforeOpen();             // 保存済み探索結果を、最初の getUserMedia の解像度・fps制約として渡す
    // 開くカメラを決める。名前がまだ取れていない（許可前）場合は、前回開いたカメラを
    // 最初から指定して、開いた後の選び直し（getUserMedia再実行）をできるだけ避ける。
    let wantId = null, wantLabel = '';
    if (S.recCamMode === 'manual') {
      const d = recFindSavedDevice(recDevices);
      if (d) { wantId = d.deviceId || null; wantLabel = d.label || ''; }
      // 保存していたカメラが現在の一覧に無い場合は、その指定では開かない。
      // 保存はブラウザ側に残るため、アンインストールしても消えず、
      // 存在しないカメラのまま何もできなくなる。自動で開き、
      // 「カメラ再検出」で一覧を取り直せるようにする（保存自体は残し、
      // カメラが戻れば再び選べる）。
      else { S.recCamMode = 'auto'; const pick2 = recPickExternal(recDevices); if (pick2) { wantId = pick2.deviceId || null; wantLabel = pick2.label || ''; } }
    } else if (S.recCamMode === 'auto') {
      const d = recPickExternal(recDevices);
      if (d) { wantId = d.deviceId || null; wantLabel = d.label || ''; }
      else if (S.recLastCamId && recIsExternalLabel(S.recLastCamLabel)) { wantId = S.recLastCamId; wantLabel = S.recLastCamLabel; }
    }
    if (wantId && camLeaseOtherIds().has(wantId)) {
      // もう一方のGolfSwingAnalyzerが使用中のカメラは開かない（相手の撮影を壊さないため）
      $('#recNote').textContent = '選んだカメラは、もう一方のGolfSwingAnalyzerで使用中です。別のカメラを選んでください（正面用・後方用で別々のカメラを指定してください）。';
      recBuildCamOptions();
      return;
    }
    const wantExact = !!(wantId && S.recCamMode === 'manual');
    try {
      const stream0 = await recOpenCamera(wantId, wantExact); if (gen0 !== recOpenGen) { stream0.getTracks().forEach(t => t.stop()); return; } recAttachStream(stream0);
      if (wantExact && recCurId && recCurId !== wantId) {
        // 選んだカメラと違うカメラが開いた場合は、そのまま使わず
        // 止める（もう一方と同じ映像・相手の録画を壊すのを防ぐ）
        recStopStream();
        $('#recNote').textContent = '選択したカメラと違うカメラが開いたため、止めました。「カメラ再検出」で一覧を取り直してから、もう一度選んでください。';
        recBuildCamOptions();
        return;
      }
      if (recCurId && camLeaseOtherIds().has(recCurId)) {
        // もう一方の画面が使用中のカメラが開いた場合は止める
        recStopStream();
        $('#recNote').textContent = 'もう一方のGolfSwingAnalyzerで使用中のカメラが開いたため、止めました。別のカメラを選んでください（正面用・後方用で別々のカメラを指定してください）。';
        recBuildCamOptions();
        return;
      }
      await recRefreshDevices(); if (gen0 !== recOpenGen) return;                // 許可後は名前が取れるので、希望のカメラと違えば開き直す
      let pick = null;
      if (S.recCamMode === 'manual') pick = recFindSavedDevice(recDevices);
      else if (S.recCamMode === 'auto') pick = recPickExternal(recDevices);
      if (pick && pick.deviceId && pick.deviceId !== recCurId) {
        // 許可前はカメラ名が取れず希望カメラを最初から指定できなかった場合だけ、ここで切り替える。
        // getUserMedia の再実行になるため、使用許可を求められる可能性を先に表示する。
        $('#recNote').textContent = '希望のカメラへ切り替えます。カメラの使用許可を求められる場合があります。';
        recStopStream();
        const stream1 = await recOpenCamera(pick.deviceId, S.recCamMode === 'manual'); if (gen0 !== recOpenGen) { stream1.getTracks().forEach(t => t.stop()); return; } recAttachStream(stream1);
        if (S.recCamMode === 'manual' && recCurId && pick.deviceId && recCurId !== pick.deviceId) {
          recStopStream();
          $('#recNote').textContent = '選択したカメラと違うカメラが開いたため、止めました。「カメラ再検出」で一覧を取り直してから、もう一度選んでください。';
          recBuildCamOptions();
          return;
        }
      } else if (S.recCamMode === 'auto' && !pick) {
        // 一覧（enumerateDevices）に外部カメラが出ていなくても、前回開いたカメラの指定で
        // 実際に外部カメラが開けている場合がある。そのときに「一覧にありません。内蔵カメラで
        // 録画します」と出すと、情報行の外部カメラ表示と矛盾する（2026-12-14 実機報告）。
        // 案内は一覧ではなく、実際に開けているカメラに合わせる
        if (recIsExternalLabel(recCurLabel)) $('#recNote').textContent = '外部USBカメラで録画します（一覧には表示されていませんが、接続できています）。';
        else if (recIsInternalLabel(recCurLabel)) $('#recNote').textContent = '外部USBカメラは一覧にありません。内蔵カメラで録画します。接続を確認して「カメラ再検出」を押してください。';
        else $('#recNote').textContent = '外部USBカメラは一覧にありません。現在のカメラで録画します。接続を確認して「カメラ再検出」を押してください。';
      }
    } catch (e) { recCamFallback('カメラを開始できませんでした：' + ((e && e.message) || e) + '。「カメラアプリで撮影」も使えます。'); return; }
    Store.del('gsa.recAppNg');      // アプリ内録画が使えたら、次回もアプリ内録画から開く
    if (recCurId || recCurLabel) { S.recLastCamId = recCurId; S.recLastCamLabel = recCurLabel; saveRecCam(); }      // 次回は最初から同じカメラを指定し、開き直しを避ける
    recSyncResFpsUI();
    recUpdateInfo();
    cancelAnimationFrame(recRAF); recDraw();
    // 向き判定は解像度・fpsの適用を待たずに始める（適用待ちの間、判定が走っていないように見えるため）。
    // 最高fps探索中は判定側で止まる。地面判定は軽いので0.9秒間隔にし、3回連続の採用まで約2秒にする
    clearInterval(recPoseTimer);
    recPoseTimer = setInterval(recPoseRotTick, 900);
    setTimeout(recPoseRotTick, 500);            // 開いてすぐ一度、地面・床で向きを判定する（以後0.9秒間隔、同じ判定が続いたときだけ採用）
    recCaptureEntryCondition();      // 設定に入った時点でfpsを出している条件を記憶してから、探索・手動適用へ進む
    if (firstSettingsAuto || recSettingsAutoPending) await recRunFirstSettingsAuto(gen0);      // 最初のカメラ設定・カメラ再検出後では、保存結果や手動選択で済ませず最高fps探索と向き判定を自動で行う
    else if (!S.recResFpsUserSet) await recProbeFastest(false);      // 未設定（手動変更なし）なら、最高fpsになる解像度を探索して初期値にする。探索済みカメラは保存結果を使う
    else await recApplyManualSetting();       // 手動選択も、開いたトラックへの制約適用だけで希望値に合わせる（開き直さない）
    if (gen0 !== recOpenGen) return;
    if (recSettingsAutoPending) await recRunFirstSettingsAuto(gen0);      // 開く処理の途中で自動実行を依頼された場合も、開き終わった時点で必ず実行する
    if (gen0 !== recOpenGen) return;
    recMaybeAutoStart(gen0, autoStart);
  } finally {
    if (gen0 === recOpenGen) recOpening = false;      // 再検出・閉じるで世代が進んだ古い開く処理が、新しい開く処理の状態を消さない
    if (gen0 === recOpenGen && recSettingsAutoPending && recStream && !recMR && !$('#recModal').classList.contains('hidden')) recRunFirstSettingsAuto(recOpenGen);      // 開く処理の途中で依頼され、途中の確認箇所を過ぎていた場合も、開き終わった時点で必ず自動実行する
  }
}
function closeRecorder(release){                // release が真の場合だけカメラを完全に解放する。通常は保持し、次回は許可を求めずに再開する
  recSettingsAutoPending = false; recSettingsAutoFromSettings = false;      // 閉じたら自動実行待ちは持ち越さない（次回の最初の録画設定・カメラ再検出で改めて依頼される）
  recFinishRotRedo(); recRecheckTicks = 0; recClearSettingsAutoVisual();      // 閉じたら向き判定のやり直し表示（点滅）も終わらせる
  if (release) recDoneOnce = false;            // カメラを完全に終了したら、次回は向き・画角を確認できる録画画面から始める（自動開始しない）
  recOpenGen++;                                // 開く処理の途中でも、閉じた後は完了させない
  recOpening = false;                          // 開く処理が応答しないまま閉じても、次に開く・再検出できるようにする
  recProbeCancel = true;                        // 探索中なら中断する
  if (recMR && recMR.state !== 'inactive') { recMR.onstop = null; try { recMR.stop(); } catch (e) {} }
  recMR = null; clearInterval(recTimer); clearInterval(recPoseTimer);
  recFrozenRot = null; recSetRecordingLayout(false); recRotBtnLock();      // 録画終了後は元の表示に戻し、回転ボタンを再び押せるようにする
  cancelAnimationFrame(recRAF);
  recFpsGen++;                                  // fps計数チェーンを止める（保持中は数えない）
  const track = release ? null : recLiveTrack();
  if (track) track.enabled = false;             // 保持中は映像取得を止める（電池・発熱を抑え、見ていない間の撮影もしない）。ストリーム自体は生かすので次回 getUserMedia が要らない
  else recStopStream();
  $('#recModal').classList.add('hidden');
}
function startRec(){
  if (!recStream || recMR || recOpening || S.busy || S.rtExport || (typeof intakeBusy !== 'undefined' && intakeBusy)) return false;
  const liveTrack = recLiveTrack(); if (liveTrack) liveTrack.enabled = true;      // 保持から再開した直後でも映像が止まったまま録画しない
  if (recProbing) { $('#recNote').textContent = '最高fps探索中です。終わってから録画開始してください。'; return false; }
  recChunks = []; recBytes = 0; recAutoStopped = false; recFinishing = false;
  // 録画開始後は回転を固定する（2026-12-14 ユーザー依頼）。固定は全経路に効く：
  // プレビュー描画（recDraw）は recTotalRot 経由でこの固定値だけを使い、キャンバス録画は
  // そのプレビューを captureStream で録る。直接録画は固定値が0°のときだけ使う。
  // 地面・人物判定は録画中は走らず（recPoseRotTick が recMR で止まる。判定の途中で
  // 録画が始まった場合も結果を捨てる）、手動回転ボタンも録画中は効かない（cycleRecRot）
  recFrozenRot = recTotalRot();
  recDirect = (recFrozenRot === 0);             // 回転不要ならカメラストリームを直接録り、高速fpsの全コマを残す
  // ログ・説明・設定選択を消してカメラ画像を大きくする（2026-12-14 ユーザー依頼）。
  // 切り替えは captureStream を作る前に行い、広がった表示領域へキャンバスの
  // 実ピクセル数を合わせて1フレーム描いておく。こうするとキャンバス録画の解像度は
  // 大きくした表示領域の大きさで始まり、録画中は固定される（recDrawFrame 参照。
  // 先に描いておくことで、サイズ変更で消えた真っ黒なフレームが先頭に入らない）
  recSetRecordingLayout(true);
  recDrawFrame();
  const v = $('#recSrc');
  let stream;
  try {
    recCanvasTrack = null;
    if (recDirect) stream = recStream;
    else stream = recCanvasStream();      // 新しいカメラコマが提示されたときだけ取り込む（同じ画の重複コマを保存しない）
  } catch (e) { recFrozenRot = null; recSetRecordingLayout(false); recRotBtnLock(); $('#recNote').textContent = '録画を開始できませんでした：' + ((e && e.message) || e); return false; }
  let mime = '';
  for (const m of ['video/mp4', 'video/webm;codecs=vp9', 'video/webm']) { if (window.MediaRecorder && MediaRecorder.isTypeSupported(m)) { mime = m; break; } }
  const fpsForBps = recFps > 0 ? recFps : (S.recFpsReq || 60);
  const bps = Math.round(Math.min(45000000, Math.max(8000000, (v.videoWidth || 1920) * (v.videoHeight || 1080) * fpsForBps * 0.12)));
  try { recMR = new MediaRecorder(stream, mime ? { mimeType:mime, videoBitsPerSecond:bps } : undefined); }
  catch (e) {
    if (!recDirect) { recFrozenRot = null; recSetRecordingLayout(false); recRotBtnLock(); $('#recNote').textContent = '録画を開始できませんでした：' + ((e && e.message) || e); return false; }
    recDirect = false;                          // 直接録画が使えない環境ではキャンバス経由に落とす
    try { recMR = new MediaRecorder(recCanvasStream(), mime ? { mimeType:mime, videoBitsPerSecond:bps } : undefined); }
    catch (e2) { recFrozenRot = null; recSetRecordingLayout(false); recRotBtnLock(); $('#recNote').textContent = '録画を開始できませんでした：' + ((e2 && e2.message) || e2); return false; }
  }
  recMR.ondataavailable = e => {
    if (!e.data || !e.data.size) return;
    recChunks.push(e.data); recBytes += e.data.size;
    if (recBytes >= REC_MAX_BYTES && !recAutoStopped && recMR && recMR.state === 'recording') {
      // 容量上限で自動停止し、録れた分は捨てずに通常の読み込みへ渡す
      // （止め忘れ・長回しでメモリを使い切り、下流の600MB閾値を超えるのを防ぐ）
      recAutoStopped = true;
      stopRec();      // 容量上限の自動停止でも、手動停止と同じくすぐ録画画面を離れて解析準備の画面にする
    }
  };
  recMR.onerror = e => {      // エンコーダエラーで録画中表示のまま固まらないようにする。録れた分があれば読み込みへ渡す
    const msg = '録画中にエラーが発生しました：' + ((e && e.error && e.error.message) || (e && e.message) || e);
    if (recChunks.length) { recLastAutoStopNote = msg + ' 録れた分を読み込みます。'; if (recMR && recMR.state !== 'inactive') { if (stopRec()) return; } finishRec(); }
    else {
      recMR = null; clearInterval(recTimer); recFrozenRot = null; recSetRecordingLayout(false); recRotBtnLock();
      $('#btnRecStart').classList.remove('hidden'); $('#btnRecStop').classList.add('hidden'); $('#recTime').classList.add('hidden');
      $('#recNote').textContent = msg + ' もう一度お試しください。';
      if (intakeIsCancelled(recStopGen) && !recStopPending) { setAnalysisCancelNote('解析を中断しましたが、録画中にエラーが発生し、録れた分がありませんでした。もう一度録画してください。', null); endIntakeGen(recStopGen); }
      else if (recStopPending) { recEndAnalysisWait(); hideOverlay(); $('#recModal').classList.remove('hidden'); }      // 停止を押した直後のエラーで録れた分が無い場合は、解析準備の画面に残さず録画画面へ戻す
    }
  };
  recMR.onstop = finishRec;
  try { recMR.start(250); }
  catch (e) { recMR = null; recFrozenRot = null; recSetRecordingLayout(false); recRotBtnLock(); $('#recNote').textContent = '録画を開始できませんでした：' + ((e && e.message) || e); return false; }
  recStartAt = Date.now();
  releasePreviousForRecording();      // 録画開始が確定したら前回表示のフレーム列等を解放し、メモリ表示を今回分から始める
  recFinishRotRedo(); recRecheckTicks = 0;      // 録画開始で回転は固定されるため、向き判定のやり直し表示（点滅）も終わらせる
  recRotBtnLock();                              // 録画中は回転ボタンを押せなくする
  recUpdateInfo();                              // 情報行に「現在の回転：合計○°（録画中は固定）」を出す
  $('#recNote').textContent = recDirect
    ? `カメラ映像を直接録画しています（回転は${recFrozenRot}°で固定。高速フレームレートの全コマを残します）。`
    : `回転${recFrozenRot}°を適用して録画しています（録画中は回転固定。高速フレームレートでは全コマが入らない場合があります）。`;
  $('#btnRecStart').classList.add('hidden'); $('#btnRecStop').classList.remove('hidden'); $('#recTime').classList.remove('hidden');
  const tick = () => { const s = Math.floor((Date.now() - recStartAt) / 1000); $('#recTime').textContent = `🔴REC ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}\nどのキーでも停止＆解析` + (recBytes >= REC_MAX_BYTES * 0.8 ? '\n容量上限に近づいています（上限で自動終了して読み込みます）' : ''); };      // 左上に容量数字は出さない（メモリ使用量推定に含まれる同じ量の二重表示になるため。2026-12-24 ユーザー依頼）
  tick(); updateRecMem(); recTimer = setInterval(tick, 500);
  recDoneOnce = true;      // 一回録画を開始したら、次に立ち上げるまでは「動画取り込み」で録画開始を促さずそのまま録画する
  return true;
}
function stopRec(){                             // 録画終了（手動・容量上限・エラー時の共通経路）。MediaRecorder の確定（onstop）を待たず、押した直後に録画画面を離れて解析準備の画面へ切り替える（2026-12-21 ユーザー依頼）。カメラ保持・トラック無効化などの後始末は従来どおり finishRec → closeRecorder で行うため、ここでは画面を隠すだけにして録画データの確定を邪魔しない
  if (!recMR || recMR.state === 'inactive' || recStopPending) return false;
  $('#recModal').classList.add('hidden');
  recShowAnalysisWait('録画を終了しました。カメラから受け取った録画データを確定し、動画ファイルにまとめています（約' + Math.max(1, Math.round(recBytes / 1048576)) + ' MB）。終わり次第、動画を読み込んで画像認識（解析）へ進みます。');      // 内部カメラ・外部USBカメラ直接とも同じ処理・同じ表示にする
  try { recMR.stop(); }
  catch (e) {                                   // 止められなかった場合は解析準備の画面に残さず、録画画面へ戻して理由を出す
    recEndAnalysisWait(); hideOverlay();
    $('#recModal').classList.remove('hidden');
    $('#recNote').textContent = '録画を終了できませんでした：' + ((e && e.message) || e) + ' もう一度「停止＆解析」を押してください。';
    return false;
  }
  return true;
}
function finishRec(){
  if (recFinishing) return; recFinishing = true;      // エラーと停止の両方から呼ばれても一度だけ処理する
  clearInterval(recTimer);
  if (recAutoStopped) recLastAutoStopNote = `録画容量が上限（約${Math.round(REC_MAX_BYTES / 1048576)}MB）に達したため自動停止し、録れた分を読み込みました。`;
  const type = (recMR && recMR.mimeType) || 'video/webm';
  const blob = new Blob(recChunks, { type });
  recMR = null; recChunks = []; recCanvasTrack = null;
  if (!blob.size) {
    closeRecorder();
    if (intakeIsCancelled(recStopGen)) { setAnalysisCancelNote('解析を中断しましたが、録画データが空だったため読み込めませんでした。もう一度録画してください。', null); endIntakeGen(recStopGen); }
    else recFailAnalysisWait('録画データが空だったため、画像認識（解析）へ進めませんでした。もう一度録画してください。');      // 解析準備の画面を出したままにしない
    return;
  }
  const ext = type.includes('mp4') ? 'mp4' : 'webm';
  const d = new Date(), p = n => String(n).padStart(2, '0');
  const name = `rec-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.${ext}`;
  const f = new File([blob], name, { type });
  if (exitAllRequested) {                       // 「アプリ終了」で止めた録画は読み込まず、終了画面から保存できるようにする
    recEndAnalysisWait(); endIntakeGen(recStopGen);
    closeRecorder(true);
    const a = $('#exitSave');
    if (a) { a.href = URL.createObjectURL(blob); a.download = name; a.textContent = '録画した動画を保存（' + name + '）'; a.classList.remove('hidden'); }
    return;
  }
  const keep = recKeep;
  recOpenedFromSettings = false;      // 録画を終えたら設定へは戻らず、通常の読み込みへ進む
  // 録画時のfpsを読み込み側へ引き継ぐ（高速fpsは再生計測では表示速度に縛られて測れないため）。
  // 基本はカメラ報告fps（トラック設定）を優先するが、報告120fpsでも実測29.9fpsしか
  // ない環境（2026-12-14 実機確認）では報告どおり届いていないため、探索と同じ
  // recProbeEffectiveFps で判定し、S.fps が実fpsの約4倍にならないようにする
  const recTrack = recStream && recStream.getVideoTracks()[0];
  const recTs = recTrack && recTrack.getSettings ? recTrack.getSettings() : {};
  const knownFps = recProbeEffectiveFps(recTs.frameRate || 0, recFps || 0) || (S.recFpsReq || 0);
  closeRecorder();
  noteImportUsed('rec');      // 録画を行った後は、次回の「動画取り込み」で選択を出さず直接録画にする（2026-12-12 ユーザー依頼）
  if (intakeIsCancelled(recStopGen)) {          // 確定中に「設定」で中断：読み込まず、設定から読み込み直し・保存できるよう保持する（画面・設定を上書きしない）
    recOpenedFromSettings = false;
    setAnalysisCancelNote('解析を中断しました。録画「' + name + '」は保持しています。下のボタンで読み込み直すか、保存できます。', f, { keep:!!keep, knownFps, fromRecording:true });
    endIntakeGen(recStopGen);
    return;
  }
  recUpdateAnalysisWait('録画データを確定しました（約' + Math.max(1, Math.round(blob.size / 1048576)) + ' MB）。動画を読み込んで、画像認識（解析）へ進みます。');
  recEndAnalysisWait();                         // ここから通常の読み込み進捗表示（録画した動画を読み込み中…→形式確認→fps判定→姿勢推定の準備→解析）がそのまま続く
  handleFile(f, { keep:!!keep, knownFps, fromRecording:true, gen:recStopGen });      // 録画した動画を通常の読み込み処理へ（継続録画は補助線を維持）
}
if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) {
  let recDevChangeTimer = null;
  navigator.mediaDevices.addEventListener('devicechange', () => {      // 外部カメラの抜き差しに追随する（USB-Cam.html と同じ考え方）
    clearTimeout(recDevChangeTimer);
    recDevChangeTimer = setTimeout(async () => {
      await recRefreshDevices();
      if ($('#recModal').classList.contains('hidden') || recMR || recOpening) return;
      if (S.recCamMode === 'auto') {            // 外部カメラが現れても自動では切り替えない（許可ダイアログを突然出さないため）
        const pick = recPickExternal(recDevices);
        // 既に外部カメラで開けている場合は案内しない（一覧のdeviceIdが現在のものと
        // 食い違う環境で、外部カメラ使用中なのに切り替えを促す矛盾した表示になるため）
        if (pick && pick.deviceId && pick.deviceId !== recCurId && !recIsExternalLabel(recCurLabel)) {
          $('#recNote').textContent = '外部USBカメラが見つかりました。切り替える場合は「カメラ再検出」を押してください。その際、カメラの使用許可を求められる場合があります。';
        }
      }
    }, 400);
  });
}
$('#fileCam').addEventListener('change', e => { const f = e.target.files[0]; if (f) { recDoneOnce = true; noteImportUsed('rec'); handleFile(f, { keep:S.recMode === 'keep', fromRecording:true }); } e.target.value = ''; });      // カメラアプリで撮影した場合も「録画を行った」扱いで、次回は直接録画にする。読み込み・解析の段階表示も録画経由と同じにする
async function startTopRecording(){
  if (recStopPending) return;                   // 録画終了直後の解析準備中は次の録画を割り込ませない
  if (!$('#recModal').classList.contains('hidden') || !$('#relayModal').classList.contains('hidden')) return;      // 録画画面表示中は取り込みを重ねない（直接・中継とも）      // 「動画取り込み」ボタン（取り込み方法＝録画のとき）：録画方法の選択に従う。中継プログラム選択時は中継経路へ。USBカメラ直接では従来どおり、この起動で一回録画していれば録画開始を促さずそのまま録画し、まだなら録画画面（設定・開始ボタン）を開く。録画モード（通常／継続）は設定先頭で切り替える
  if (!relayAvailable && typeof relayProbe === 'function') await relayProbe();      // 立ち上がり後に中継プログラムを起動した場合に備え、録画を始める直前にも有無を判定する
  if (S.recMethod === 'relay') { relayStartFromImport(); return; }
  const isiOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const appNg = Store.get('gsa.recAppNg', null, null) != null;
  if (isiOS && appNg) $('#fileCam').click();      // この環境でアプリ内録画が使えなかったことがある場合は、直接カメラアプリを開く（前回失敗したときだけ）
  else openRecorder(S.recMode === 'keep', null, { autoStart:recDoneOnce, fromSettings:false });
}
$('#recFpsSel').addEventListener('change', e => {      // フレームレート変更は開いているトラックへの制約適用だけで反映する（許可を繰り返し求めない）
  S.recFpsReq = +e.target.value || 60;
  S.recResFpsUserSet = true;
  recApplyManualSetting();
});
$('#recResSel').addEventListener('change', e => {      // 解像度変更もカメラを開き直さず、制約適用だけで反映する。手動選択として覚え、探索結果で上書きしない
  S.recResReq = e.target.value || '1920x1080';
  S.recResFpsUserSet = true;
  recApplyManualSetting();
});
$('#btnRecProbe').addEventListener('click', async () => {      // 最高fpsを再探索する。記憶しておいたfpsを超える条件があれば最高fpsの記憶を更新し、無ければ維持する（手動選択は解除する）
  if (recMR || recProbing) return;
  if (!recStream) { $('#recNote').textContent = 'カメラが開始してから「最高fpsを探索」を押してください。'; return; }
  if (!recEntryCond || recEntryCond.key !== recProbeKey()) recCaptureEntryCondition();      // 設定に入った時点の条件が未記録なら、探索前の現在の条件を記憶する
  S.recResFpsUserSet = false; saveRecCam();
  await recProbeFastest(true);
});
$('#recCamSel').addEventListener('change', e => {      // カメラ変更は getUserMedia が避けられないため、許可を求められる可能性を表示してから開く
  const v = e.target.value;
  if (v === 'auto' || v === 'internal') { S.recCamMode = v; }
  else {
    const d = recDevices[+v.slice(4)];
    if (!d || !d.deviceId) {                    // 一覧に無い・実在を指せない項目は選ばせない
      S.recCamMode = 'auto'; saveRecCam(); recBuildCamOptions();
      $('#recNote').textContent = 'そのカメラは現在見つかりません。カメラ選択を「自動」に戻しました。「カメラ再検出」で一覧を取り直してください。';
      return;
    }
    S.recCamMode = 'manual';
    S.recCamId = d.deviceId || '';
    S.recCamLabel = d.label || '';
  }
  saveRecCam();
  if (!recMR) { recOpening = false; openRecorder(recKeep, 'カメラを切り替えます。カメラの使用許可を求められる場合があります。'); }      // 開く処理の途中・開けていない場合でも切り替えを効かせる
});
$('#btnRecRedetect').addEventListener('click', async () => {      // 外部カメラを接続し直したときの再検出（自動選択に戻して開く。許可を求められる場合がある）
  if (recMR) return;
  recRequestSettingsAuto();      // カメラ再検出後も、立ち上がり後の最初の録画設定と同じように最高fps探索と向き判定を自動実行する（2026-12-17 ユーザー依頼）
  S.recCamMode = 'auto'; S.recCamId = ''; S.recCamLabel = ''; saveRecCam();      // 保存されていた存在しないカメラの指定も消す（再インストールでも残るため）
  recOpenGen++; recOpening = false; recStopStream();      // 開く処理が応答しない場合でも、再検出を効かせる
  await recRefreshDevices();
  openRecorder(recKeep, 'カメラを再検出して開きます。カメラの使用許可を求められる場合があります。');
});
$('#btnRecCamApp').addEventListener('click', () => { recOpenedFromSettings = false; closeRecorder(true); $('#fileCam').click(); });      // カメラアプリと競合しないよう、保持中のカメラを解放してから開く
$('#btnRecRot2').addEventListener('click', cycleRecRot);
$('#btnRecRotRedo').addEventListener('click', recRedoRot);
$('#btnRecStart').addEventListener('click', startRec);
$('#btnRecStop').addEventListener('click', () => { stopRec(); });      // 押した直後に録画画面を離れて解析準備の画面へ切り替える
$('#btnRecSettings').addEventListener('click', () => { if (S.recMethod === 'relay') { relayOpenSettings(false, true); return; } if (!recFirstSettingsAutoDone) recRequestSettingsAuto(true); openRecorder(S.recMode === 'keep', null, { autoStart:false, fromSettings:true }); });      // 中継でも直接でも同じ形の録画設定画面を開く      // 再検出と同じく、開く処理に入る前に自動実行を依頼して点滅表示にする      // 設定の「録画設定」：カメラ・解像度・fps・回転などを変える画面を開く（自動では録画を開始しない）
$('#btnRecClose').addEventListener('click', () => { const back = recOpenedFromSettings; recOpenedFromSettings = false; noteImportCancel(); closeRecorder(); if (back) openMenu(); });      // 録画せずに閉じた場合はキャンセル扱い（ポップアップで選んだ直後なら次回タップで選択を再表示する）。カメラは保持し、次回は許可を求めずに再開する。設定から開いた場合は設定へ戻る
$('#btnRecRelease').addEventListener('click', () => { const back = recOpenedFromSettings; recOpenedFromSettings = false; noteImportCancel(); closeRecorder(true); if (back) openMenu(); });      // カメラを完全に終了する（次回開くときは使用許可を求められる場合がある）
window.addEventListener('pagehide', () => { if (recStream) recStopStream(); });      // ページを閉じるときは保持をやめる（カメラ使用中表示・他アプリとの競合を残さない）
window.addEventListener('pagehide', () => {      // GolfSwingAnalyzer が閉じられたら中継プログラムも終了させる
  // relayAvailable（立ち上がり判定）が false でも、自分の台のポートへ
  // 終了通知を送る（判定に失敗したまま使えていた場合に中継を残さない）
  try {
    const body = JSON.stringify({ client:relayClientId, instance:GSA_INSTANCE.num });
    if (navigator.sendBeacon) navigator.sendBeacon(relayBase() + '/bye', new Blob([body], { type:'application/json' }));
    else fetch(relayBase() + '/bye', { method:'POST', headers:{ 'Content-Type':'application/json' }, body, keepalive:true }).catch(() => {});
  } catch (e) {}
});
window.addEventListener('pageshow', e => { if (e.persisted) { try { gsaLeaseClaim(); } catch (err) {} recFirstSettingsAutoDone = false; recSettingsAutoPending = false; recSettingsAutoFromSettings = false; recClearSettingsAutoVisual(); relayHeld = false; relayKnownRecording = null; relayLastStatus = null; recSetBusyBlink('#btnRelayProbe', false); recSetBusyBlink('#btnRelayRotRedo', false); if (relayAvailable) relayProbe(); } });      // 中継側も新しい立ち上がりとして扱う（保持は pagehide の終了通知で終わっている前提。状態は取り直す）      // 閉じて立ち上げ直した画面が復元された場合は、新しい立ち上がりとして最初の録画設定で再び自動実行する

/* ================= PC中継録画（中継プログラム経由・追加の選択肢） =================
   PCに接続した外部USBカメラを、同じPCで動く中継プログラム（localhost HTTP API、
   既定 http://127.0.0.1:8765）経由で録画する経路。設定「録画方法」で
   「USBカメラ直接」（従来経路。このアプリが直接カメラを読み込む）と
   「中継プログラム」の2択を選べ、選択は端末に保存する。「動画取り込み」から
   録画を選んだときもこの選択に従う。直接経路の動作は従来どおり変えない。
   立ち上がり時に中継プログラムの有無を判定し（保存済みアドレスの /status へ
   短時間だけ接続を試みる）、無ければ「中継プログラム」の選択肢と
   「PC中継録画」欄を表示しない。GolfSwingAnalyzerだけしかない場合に、
   外部プログラムへアクセスする選択肢自体を出さないためである。
   中継プログラムを後から起動した場合は、設定を開くときに再判定する。
   それ以外の通信は、ユーザーが中継関係のボタンを押したときだけ行う。
   API: GET /status、GET /devices、POST /start {device?,width?,height?,fps?}、
   POST /stop（停止・変換後に latest が使える）、GET /latest（最新MP4本体）。
   録画終了後は最新の録画を自動で読み込み、通常の読み込み処理（handleFile）へ渡す。
   通常録画／継続録画（S.recMode）に従い、継続録画では補助線を維持する。 */
S.recMethod = Store.get('gsa.recMethod', v => v === 'direct' || v === 'relay', 'direct');      // 録画方法：'direct'＝USBカメラ直接（既定・従来経路）、'relay'＝中継プログラム経由
S.relayOutputMode = Store.get('gsa.relayOutputMode', v => v === 'mp4' || v === 'mjpeg', 'mjpeg');      // 録画後の表示：'mjpeg'＝MJPEGで処理（既定。2026-12-24 ユーザー依頼）、'mp4'＝MP4変換後表示。保存済みの明示選択は保持する。2台目以降はStoreの台別キーで分離される
const RELAY_DEFAULT_ADDR = 'http://127.0.0.1:' + GSA_INSTANCE.port;      // 2台同時使用では台ごとに別ポートの中継プログラムへつなぐ（1台目8765、2台目8766、…）
let relayBusy = false;                          // 中継プログラムとの通信中か（二重実行防止）
let relayBusyKind = '';                         // 通信の種類（'preview'/'probe'/'check' は閉じる・カメラ終了可、'start'/'stop'/'load' は不可。直接録画の開始・停止が同期で終わるのと揃えるため）
let relayKnownRecording = null;                 // 録画中かどうか（null＝未確認。ボタンの有効・無効に使う）
let relayHeld = false;                          // 「閉じる」でカメラを保持した状態か（直接録画の保持と同じ意味。保持中は映像を止め、次回は設定・回転を引き継いで再開する。中継側では ffmpeg を止めてセッションだけ残すため、カメラ使用中表示は残らない）
let relayStarting = false;                      // 録画開始の依頼中か（直接録画と同じく開始を押した時点で録画中レイアウトにする。失敗したら設定画面に戻す）
let relayKeyStopPending = false;                // 録画開始の依頼中にキーが押されたら、開始が確認できた直後に「停止＆解析」と同じ経路で止めるための保留（開始に失敗したら捨てる）
let relayOpenGen = 0;                           // 中継録画画面の世代。閉じた後に開く処理が完了して画面やプレビューが復活しないようにする（直接録画の recOpenGen と同じ）
let relayClosePromise = null;                   // 閉じる・カメラ終了の後始末（保持・解放の確認）。再び開くときは終わるのを待つ
let relayUserSet = false;                       // 解像度・fps を手動で変更したか（直接録画の S.recResFpsUserSet と同じ。手動選択は探索結果で上書きしない）
let relayProbeKeySaved = '';                    // 最高fps探索結果を最後に使ったカメラ名（次回入口の初期値に使う。直接録画の S.recProbeLabel と同じ）
let relayEntryCond = null;                      // カメラ設定に入った時点でfpsを出していた条件（直接録画の recEntryCond と同じ考え方）
let relayDeviceNames = new Map();               // カメラ選択の値→生のカメラ名（選択肢の「（外部候補）」等の表示を中継へ送らないため）
let relayDeviceUids = new Map();                // カメラ選択の値→uid（Macの列挙番号は入れ替わり得るため、安定識別子として送る）
// 録画済み（recDoneOnce）と初回自動実行（recFirstSettingsAutoDone）は直接・中継で共通にする。
// 経路別に持つと、直接で録画した後に中継へ切り替えた場合などに「2回目直接開始」「初回だけ自動実行」が経路ごとにずれるため。
let relayLastStatus = null;                     // 最後に取得した /status の内容
let relayDeviceIds = new Map();                 // カメラ選択の値（文字列）→ /devices の id（元の型のまま送るため）
let relaySavedDevice = '';                      // 保存済みカメラ id（/devices で実在を確認するまでは選択肢に出さず、送らない）
let relaySavedDeviceName = '';                  // 保存済みカメラ名（id が入れ替わっても名前で照合するため）
let relaySavedDeviceUid = '';                   // 保存済みカメラ uid（名前末尾 [uid:...] 由来。番号より優先して照合する）
let relaySavedPending = false;                  // 保存済みカメラの実在確認がまだか（確認前に保存で消さないため）
let relayProbeCancel = false;                   // カメラ再検出で最高fps探索を中断するか
const relayFetchCtls = new Set();               // 進行中の通信（再検出で中断できるようにする）
let relayAvailable = false;                     // 中継プログラムが使えるか（立ち上がり判定で確認できるまで選択肢を出さない）
let relaySavedMethod = S.recMethod;             // 保存済みの録画方法（中継が無い間は直接経路で動かし、見つかれば戻す）
let relayMethodChosen = false;                  // この起動でユーザーが録画方法を明示的に選んだか（選んでいなければ、中継プログラムが見つかった時点で中継を選ぶ。以前に保存された「USBカメラ直接」が残っていても、中継プログラムを起動した意図を優先する）
let relayProbeBusy = false;                     // 有無判定の実行中か
let relayOpenedFromSettings = false;            // 設定から中継録画画面を開いたか（閉じたら設定へ戻る）
let relayPreviewTimer = 0;                      // 設定変更後のプレビュー開き直し待ち
let relayRecStartAt = 0;                        // 録画開始時刻（経過時間表示用）
let relayRecTickTimer = 0;                      // 録画経過時間の更新（直接録画と同じ500ms間隔）
let relayRot = 0;                               // 手動回転（0/90/180/270）。直接録画の回転ボタンと同じ
let relayAutoRot = null, relayRotSrc = '';      // 向き自動判定の結果と根拠（'地面'／'人物'）
let relayGroundCand = null, relayGroundCandN = 0, relayGroundTickN = 0;
let relayPoseCand = null, relayPoseCandN = 0;
let relayRotState = '';                         // 向き判定の状態文（情報行に常に出す）
let relayRotTimer = 0, relayRotBusy = false, relayPoseNg = false;
let relayFrozenRot = null;                      // 録画中は回転を固定する（録画開始時の合計回転）
let relayProbing = false;                       // 最高fps探索の実行中か
let relayProbeMsg = '';                         // 探索の結果の表示文（情報行に付ける）
let relayRotRedoing = false;                    // 向き判定をやり直し中か
let relayRotRedoWatch = 0, relayRotRedoWaitMs = 0;      // やり直しの見張り（直接録画と同じ時間切れ）
let relayPreviewReconnectAt = 0;                // プレビュー映像が消えたときの再接続を繰り返しすぎないための時刻
let relayPreviewExpected = false;               // 録画画面でプレビューが一度表示できたか（表示できた後は、判定・探索・設定変更の終了後も表示し続ける。閉じる・カメラ終了・録画終了で戻す）
let relayPreviewRestartAt = 0, relayPreviewRestartFails = 0;      // 中継側プレビュー自体が止まったときの開き直し（繰り返しすぎないため間隔と回数を限る）
let relayRecheckTicks = 0;                      // 向き判定を緩めて再確認する残り回数
let relayReleased = false;                      // 「カメラ終了」後で、次回開くときは新規オープン（回転・向き判定を初期化）にするか
const relayClientId = 'gsa-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
let relayHeartbeatTimer = 0;
let relayHeartbeatSent = false;                 // 生存確認を一度でも送ったか（終了時に「もう一つの画面が使っているか」を clients 数で判定するため）
function relayAddrPort(){                       // 接続先アドレスのポート（取れなければ null）
  try { const u = new URL(relayBase()); return u.port ? +u.port : null; } catch (e) { return null; }
}
function relayAddrIsOwnRange(){                 // 接続先がこのPCの台割り当て範囲（127.0.0.1:8765〜8774）か
  try {
    const u = new URL(relayBase());
    return (u.hostname === '127.0.0.1' || u.hostname === 'localhost') && +u.port >= 8765 && +u.port <= 8774;
  } catch (e) { return false; }
}
let relayAddrFixing = false;
function relayFixAddrToOwnPort(){               // 接続先が別台の中継を指していたら、自分の台のポートへ直して判定し直す
  if (relayAddrFixing) return;
  if (!relayAddrIsOwnRange() || relayAddrPort() === GSA_INSTANCE.port) return;
  relayAddrFixing = true;
  $('#relayAddr').value = RELAY_DEFAULT_ADDR;
  relayKnownRecording = null; relayLastStatus = null; relayHeld = false;
  relaySave();
  relaySetStatus('接続先が別台の中継プログラムを指していたため、この画面（' + GSA_INSTANCE.label + '）の接続先 ' + RELAY_DEFAULT_ADDR + ' へ直しました。');
  setTimeout(() => { relayProbe().finally(() => { relayAddrFixing = false; }); }, 60);      // 判定の途中から呼ばれても、終わってから判定し直す
}
function relayHeartbeat(){                      // 画面が開いている間、中継プログラムへ生存確認を送る（閉じたら中継も終了するため）
  // 一度つながった後は、判定が一時的に外れても（relayAvailable=false）
  // 生存確認を止めない。止めると中継側が「画面が閉じられた」と判断して
  // 自動終了し、直接録画を使った後に中継へ切り替えたときには中継が
  // 落ちている状態になる（2026-12-24 実機報告）。応答が戻れば有無判定も
  // 取り直して選択肢を復活させる
  if (exitAllRequested) return;      // 「アプリ終了」後は生存確認で中継を復活させない
  if (!relayAvailable && !relayHeartbeatTimer) return;
  // 何台目の画面かも送る。中継側ログに残り、台が食い違う場合は
  // 応答で分かるので接続先を自分の台へ直す（両画面が同じ中継に
  // つながる事故の自己回復）
  relayHeartbeatSent = true;
  fetch(relayBase() + '/heartbeat', { method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify({ client:relayClientId, instance:GSA_INSTANCE.num, port:GSA_INSTANCE.port }) })
    .then(r => r.json().catch(() => null))
    .then(st => {
      if (st && st.mismatch) relayFixAddrToOwnPort();
      else if (st && st.ok && !relayAvailable) relayProbe();
    })
    .catch(() => {});
}
function relayHeartbeatStart(){
  if (relayHeartbeatTimer) return;
  relayHeartbeat();
  relayHeartbeatTimer = setInterval(relayHeartbeat, 2000);      // 生存確認は2秒ごと（中継側の途絶判定は、解析で画面が忙しい・タブが裏に回ってタイマーが間引かれる場合に備えて長めに取る）
  // 裏に回っていた画面が戻った直後にも送る（タイマー間引きで途絶扱いにしない）
  if (typeof document.addEventListener === 'function') document.addEventListener('visibilitychange', () => { if (!document.hidden) relayHeartbeat(); });
  window.addEventListener('focus', relayHeartbeat);
  window.addEventListener('pageshow', relayHeartbeat);
}
function relaySetAvailable(v){                  // 中継プログラムの有無に応じて選択肢と「PC中継録画」欄の表示を切り替える
  relayAvailable = !!v;
  if (relayAvailable) relayHeartbeatStart();
  const row = $('#rowRecMethod'), sec = $('#relaySection'), outBox = $('#relayOutputBox');
  if (row) row.classList.toggle('hidden', !relayAvailable);
  if (sec) sec.classList.toggle('hidden', !relayAvailable);
  if (outBox) outBox.classList.toggle('hidden', !relayAvailable);      // 「MP4変換後表示／MJPEGで処理」は設定の「録画設定」ボタンの上に置くが、中継が無いときは出さない（2026-12-24 ユーザー依頼）
  if (!relayAvailable && S.recMethod === 'relay') S.recMethod = 'direct';      // 無い間は直接経路で動かす（保存済み選択は消さない）
  if (relayAvailable && relaySavedMethod === 'relay') S.recMethod = 'relay';   // 見つかれば保存済み選択へ戻す
  if (relayAvailable && !relayMethodChosen) { S.recMethod = 'relay'; relaySavedMethod = 'relay'; Store.set('gsa.recMethod', 'relay'); }      // この起動で録画方法を明示的に選んでいなければ、中継プログラムが見つかった時点で中継を選ぶ（以前の「USBカメラ直接」の保存が残っていて、起動しているのに直接カメラが開いて「認識していない」ように見えるのを防ぐ。設定で直接を選べばこの起動中は直接のまま）
  relayMethodUI();
  relayOutputModeUI();
}
async function relayProbe(){                    // 立ち上がり時（と設定を開くとき）に中継プログラムの有無を判定する
  if (relayProbeBusy || relayBusy) return;
  relayProbeBusy = true;
  try {
    const base = relayBase();
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 3000) : null;      // ブラウザのローカルネットワーク接続許可の確認などで応答が遅れる場合があるため、短すぎる時間切れで「無い」と誤判定しない
    try {
      const res = await fetch(base + '/status', { method:'GET', cache:'no-store', signal: ctrl ? ctrl.signal : undefined });
      const st = await res.json().catch(() => null);
      // 中継プログラムらしい応答の場合だけ「ある」と判定する（別のサーバーの誤認防止）
      relaySetAvailable(!!(res.ok && st && typeof st.recording === 'boolean' && 'ffmpeg' in st));
      if (relayAvailable) {
        relayLastStatus = st; relayKnownRecording = !!st.recording; relayButtons(); relayOutputModeUI();
        // 応答した中継が別台（別ポート）なら、自分の台へ接続先を直す。
        // 保存済みアドレスやタブ再利用で両画面が同じ中継につながるのを防ぐ
        if (st.instance && st.instance !== GSA_INSTANCE.num && relayAddrIsOwnRange()) relayFixAddrToOwnPort();
      }
    } finally { if (timer) clearTimeout(timer); }
  } catch (e) {
    relaySetAvailable(false);                   // 接続できない＝中継プログラムが無いものとして選択肢を出さない
  } finally { relayProbeBusy = false; }
}
function relayMethodUI(){                       // 録画方法の2択ボタンと「録画設定」ボタンの表示を S.recMethod に合わせる
  const bd = $('#btnRecMethodDirect'), br = $('#btnRecMethodRelay'), bs = $('#btnRecSettings');
  if (bd) bd.classList.toggle('on', S.recMethod !== 'relay');
  if (br) br.classList.toggle('on', S.recMethod === 'relay');
  if (bs) bs.textContent = '録画設定';      // 中継でも直接でも、同じ形の録画設定画面を開く。録画した後にもう一度設定を変える入口であることが分かる文言にする
}
function relayMjpegCapable(){      // 中継プログラムがMJPEGで処理に対応しているか（/status の capabilities.mjpegFrames）
  return !!(relayLastStatus && relayLastStatus.capabilities && relayLastStatus.capabilities.mjpegFrames);
}
function relayEffectiveOutputMode(){      // 実際に /start へ送る方式。旧中継ではMJPEGを選んでいてもMP4変換にする（選択自体は保存したまま）
  return (S.relayOutputMode === 'mjpeg' && relayMjpegCapable()) ? 'mjpeg' : 'mp4';
}
function relayOutputModeUI(){      // 「録画後の表示」の2択（MP4変換後表示／MJPEGで処理）。旧中継ではMJPEG選択を無効化し理由を表示する
  const bm = $('#btnRelayOutMp4'), bj = $('#btnRelayOutMjpeg'), note = $('#relayOutputNote');
  if (!bm || !bj) return;
  const mjpeg = S.relayOutputMode === 'mjpeg';
  bm.classList.toggle('on', !mjpeg);
  bj.classList.toggle('on', mjpeg);
  const known = !!relayLastStatus;
  const capable = relayMjpegCapable();
  bj.disabled = relayAvailable && known && !capable;
  bm.disabled = false;
  if (note) {
    note.textContent = (relayAvailable && known && !capable)
      ? 'この中継プログラムは「MJPEGで処理」に対応していません。中継プログラムを更新すると選べます。いまは「MP4変換後表示」で録画します。'
      : '「MJPEGで処理」（既定）は、MP4へ変換せずJPEGフレームのまま解析・再生・書き出しを行います。長時間の録画では、まず最後の約20秒だけを取得して解析し、保持しなかった古い分は中継プログラム側の原本でも破棄してメモリを解放します（メモリ使用量（推定）がシステム限界の約40%を超える分も同様です）。';
  }
}
function relaySetStatus(txt, isErr){      // 長い状態文は設定「PC中継録画」欄だけに出す。録画画面に出すと直接録画画面より下部が長くなり、プレビュー高さまで変わって見分けがつくため
  const el2 = $('#relaySettingsStatus');
  if (el2) { el2.textContent = txt; el2.classList.toggle('err', !!isErr); }
}
function relayNote(txt){ const el = $('#relayNote'); if (el) el.textContent = txt || ''; }      // 録画画面の説明文（直接録画の #recNote と同じ位置・同じ短さ）
function relayShortError(e){      // 録画画面には短い理由だけ出し、詳しい案内は設定「PC中継録画」欄の状態文に残す
  const m = String((e && e.message) || e || '');
  const head = m.split('\n')[0];
  return head.length > 160 ? head.slice(0, 160) + '…' : head;
}
async function relayWaitBusySettle(){ while (relayBusy) await recSleep(100); }      // 閉じる・カメラ終了の後始末で、進行中のプレビュー開始・探索が終わるのを待つ
function relayButtons(){                        // 直接録画画面と同じく、録画中は設定類を隠して停止だけを出す。開始依頼中も同じレイアウトにする（2回目録画で設定画面が見えないように）
  const dis = relayBusy;
  const rec = relayKnownRecording === true;
  const set = (id, off) => { const el = $(id); if (el) el.disabled = !!off; };
  const modal = $('#relayModal');
  if (modal) modal.classList.toggle('recording', rec || relayStarting);
  const bs = $('#btnRelayStart'), bt = $('#btnRelayStop');
  if (bs) bs.classList.toggle('hidden', rec || relayStarting);
  if (bt) bt.classList.toggle('hidden', !rec);
  set('#btnRelayCheck', rec || relayBusyKind === 'start' || relayBusyKind === 'stop' || relayBusyKind === 'load');      // プレビュー開始・探索の途中でもカメラ再検索できるようにする
  set('#btnRelayStart', dis || rec);
  set('#btnRelayStop', dis || !rec);
  set('#btnRelayLoad', dis || rec);
  set('#btnRelayOutMp4', rec || relayBusyKind === 'start' || relayBusyKind === 'stop' || relayBusyKind === 'load');
  if (relayAvailable && relayLastStatus && !relayMjpegCapable()) set('#btnRelayOutMjpeg', true);
  else set('#btnRelayOutMjpeg', rec || relayBusyKind === 'start' || relayBusyKind === 'stop' || relayBusyKind === 'load');
  set('#btnRelayRedetect', rec || relayStarting || relayBusyKind === 'start' || relayBusyKind === 'stop' || relayBusyKind === 'load');      // 開けないカメラで試行中でも再検出を押せるようにする（押すと試行を中断して一覧を取り直す）
  set('#btnRelayProbe', dis || rec || relayProbing);
  set('#btnRelayRot', rec || relayStarting);
  set('#btnRelayRotRedo', dis || rec || relayRotRedoing);
  // 閉じる・カメラ終了は、直接録画と同じくプレビュー開始・探索・接続確認の途中でも押せる（画面はすぐ閉じ、後始末は裏で確認する）。
  // 録画開始・停止（変換）・読み込みの途中だけは押せない（直接録画では開始・停止がその場で終わり、閉じるボタン自体が隠れるため）。
  const closeLock = rec || relayStarting || relayBusyKind === 'start' || relayBusyKind === 'stop' || relayBusyKind === 'load';
  set('#btnRelayClose', closeLock);
  set('#btnRelayRelease', closeLock);
  for (const id of ['#relayAddr', '#relayResSel', '#relayFpsSel']) set(id, dis || rec);
  set('#relayCamSel', rec || relayBusyKind === 'start' || relayBusyKind === 'stop' || relayBusyKind === 'load');      // カメラ選択は試行中でも変えられる（存在しないカメラから逃げられるように）
  relayOverlayUI();
}
function relayDeviceRot(){                        // 端末の向きによる判定（直接録画の recDeviceRot と同じ。地面・人物で判定できない場合のフォールバック）
  const img = $('#relayPreview'); if (!img || !img.naturalWidth) return 0;
  const ang = (screen.orientation && screen.orientation.angle) || 0;
  if (!ang) return 0;
  const scrLand = window.innerWidth >= window.innerHeight, vidLand = img.naturalWidth >= img.naturalHeight;
  return (scrLand !== vidLand) ? (360 - ang) % 360 : 0;
}
function relayTotalRot(){ return relayFrozenRot != null ? relayFrozenRot : (((relayAutoRot != null ? relayAutoRot : relayDeviceRot())) + relayRot) % 360; }
function relayRotLabel(){ const b = $('#btnRelayRot'); if (b) b.textContent = `回転：${relayRot}°`; }
function relayPreviewLayout(){                  // プレビュー画像を表示領域いっぱいにし、合計回転を適用する（直接録画のキャンバス描画と同じ見え方）
  const img = $('#relayPreview'), stage = $('#relayStage');
  if (!img || !stage) return;
  const st = relayLastStatus;
  const iw = img.naturalWidth || (st && st.width) || 0, ih = img.naturalHeight || (st && st.height) || 0;
  if (!iw || !ih || !stage.clientWidth || !stage.clientHeight) return;
  const rot = relayTotalRot(), swap = (rot % 180 !== 0);
  const ow = swap ? ih : iw, oh = swap ? iw : ih;
  const sc = Math.min(stage.clientWidth / ow, stage.clientHeight / oh);
  const bw = Math.max(2, Math.round(ow * sc)), bh = Math.max(2, Math.round(oh * sc));
  img.style.maxWidth = 'none'; img.style.maxHeight = 'none';      // 回転後の外接矩形が表示領域に収まる大きさにしているため、要素自体への最大幅・高さ制限で潰さない（横倒しカメラの回転後に映像が消える経路を塞ぐ）
  img.style.width = (swap ? bh : bw) + 'px';
  img.style.height = (swap ? bw : bh) + 'px';
  img.style.transform = rot ? `rotate(${rot}deg)` : '';
}
function relayUpdateInfo(){                     // 情報行（直接録画画面と同じ並び・文言）
  const el = $('#relayCamInfo'); if (!el) return;
  const st = relayLastStatus;
  const cam = st && st.camera && typeof st.camera === 'object' ? (st.camera.name || st.camera.id) : (st && st.camera);
  // どの台・どのポートの中継につながっているかを常に出す（2台同時使用の
  // 切り分け用。2026-12-24 は両画面とも1台目につながっていたのに
  // 画面では分からなかった）
  let relayPort = GSA_INSTANCE.port;
  try { const u = new URL(relayBase()); if (u.port) relayPort = +u.port; } catch (e) {}
  let tx = `${GSA_INSTANCE.label}（中継${relayPort}）　カメラ：` + (cam || '（名前不明）');
  if (cam && recIsExternalLabel(String(cam))) tx += '（外部）';
  if (st && st.width > 0 && st.height > 0) tx += `　${st.width}×${st.height}`;
  if (st && st.fps > 0) tx += `　カメラ報告 ${Math.round(st.fps)} fps`;
  const res = $('#relayResSel').value, fps = $('#relayFpsSel').value;
  tx += `　希望 ${res === 'auto' ? '自動' : res.replace('x', '×')} / ${fps === 'auto' ? '自動' : fps + ' fps'}`;
  if (relayRotState) tx += `　${relayRotState}`;
  else if (relayAutoRot != null) tx += `　向き自動判定：${relayAutoRot}°（${relayRotSrc || '地面'}から）`;
  if (st && (st.previewing || st.recording)) tx += `　現在の回転：合計${relayTotalRot()}°${relayFrozenRot != null ? '（録画中は固定）' : ''}`;
  if (st && st.colorInfo) tx += `　色情報：${st.colorInfo}${st.colorConversion ? '（' + st.colorConversion + '）' : ''}`;      // 色の切り分け用（入力形式・色タグと変換内容）
  if (relayProbeMsg) tx += `　${relayProbeMsg}`;
  el.textContent = tx;
}
function relayOverlayUI(){                      // プレビュー右上の実fpsと左上の録画経過時間（直接録画画面と同じ位置）
  const st = relayLastStatus;
  const fpsEl = $('#relayCamFps'), timeEl = $('#relayRecTime'), rotEl = $('#relayRotInfo');
  if (fpsEl) fpsEl.textContent = st && st.actualFps > 0 ? (Math.round(st.actualFps * 10) / 10) + ' fps' : '';
  if (timeEl) {
    const rec = relayKnownRecording === true || relayStarting;
    timeEl.classList.toggle('hidden', !rec);
    if (rec && relayRecStartAt) {
      const sec = Math.max(0, Math.floor((Date.now() - relayRecStartAt) / 1000));
      timeEl.textContent = `🔴REC ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}\nどのキーでも停止＆解析`;      // 直接録画と同じ表示。左上に容量数字は出さない（右下のメモリ使用量推定に録画データ分として含まれる同じ量の二重表示になるため。2026-12-24 ユーザー依頼）
    }
  }
  if (rotEl) rotEl.textContent = relayKnownRecording === true && relayFrozenRot != null ? `回転${relayFrozenRot}°固定` : '';
  updateRecMem();
  relayUpdateInfo();
  relayPreviewLayout();
}
function relayDeviceValue(){                    // 選択中カメラの id（自動・内蔵なら undefined＝送らない）。/devices の id の型（数値・文字列）を保つ
  const v = $('#relayCamSel').value;
  if (!v || v === '__internal__') return undefined;
  if (relayDeviceIds.has(v)) return relayDeviceIds.get(v);
  return undefined;                             // 一覧で実在を確認できていないカメラは送らない（存在しないカメラで固まらないため）
}
function relayUidFromName(name){ const m = /\[uid:([^\]]+)\]/.exec(String(name || '')); return m ? m[1].trim() : ''; }
function relayResetToAuto(note){                // 存在しない・開けないカメラの選択を自動に戻して保存する（保存は再インストールでも残るため）
  relaySavedDevice = ''; relaySavedDeviceName = ''; relaySavedDeviceUid = ''; relaySavedPending = false;
  const sel = $('#relayCamSel'); if (sel) sel.value = '';
  relaySave();
  if (note) relayNote(note);
}
function relaySave(){                           // アドレス・カメラ・解像度・fps希望を端末に保存する（次回起動時も保持）
  const sel = $('#relayCamSel');
  const pending = relaySavedPending && sel.value !== '__internal__' && relayDeviceValue() === undefined;
  Store.setJSON('gsa.relay', {
    addr: $('#relayAddr').value.trim(),
    device: sel.value === '__internal__' ? '__internal__' : (pending ? relaySavedDevice : (relayDeviceValue() === undefined ? '' : relayDeviceValue())),
    deviceName: pending ? relaySavedDeviceName : (sel.value && sel.value !== '__internal__' ? (relayDeviceNames.get(sel.value) || '') : ''),
    deviceUid: pending ? relaySavedDeviceUid : (sel.value && sel.value !== '__internal__' ? (relayDeviceUids.get(sel.value) || relayUidFromName(relayDeviceNames.get(sel.value) || '')) : ''),
    res: $('#relayResSel').value,
    fps: $('#relayFpsSel').value,
    userSet: relayUserSet,
    probeKey: relayProbeKeySaved
  });
}
function relayRawDeviceName(){ const v = $('#relayCamSel').value; return relayDeviceNames.get(v) || ''; }
function relayRawDeviceUid(){ const v = $('#relayCamSel').value; return relayDeviceUids.get(v) || relayUidFromName(relayDeviceNames.get(v) || ''); }
function relayBase(){                           // 入力されたアドレスを接続先として使える形にする（末尾の / を外し、http:// が無ければ補う）
  let a = $('#relayAddr').value.trim();
  if (!a) a = RELAY_DEFAULT_ADDR;
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(a)) a = 'http://' + a;
  let u = null;
  try { u = new URL(a); } catch (e) { u = null; }
  if (!u || (u.protocol !== 'http:' && u.protocol !== 'https:') || !u.hostname) {
    const err = new Error('中継プログラムのアドレスが正しくありません。「' + $('#relayAddr').value.trim() + '」を確認してください（例：' + RELAY_DEFAULT_ADDR + '）。');
    err.relayMsg = true; throw err;
  }
  return (u.origin + u.pathname).replace(/\/+$/, '');
}
function relayNetError(e, base, action){        // 接続できないときの案内（従来機能には影響しないことを明記する）
  let head;
  if (e && e.name === 'AbortError') head = action + 'が時間切れになりました。中継プログラムが応答していません。';
  else head = action + 'で中継プログラムに接続できませんでした。';
  const err = new Error(head + '\n接続先：' + base + '\nPCで同梱の start-relay.command（Mac）／start-relay.bat（Windows）をダブルクリックして中継プログラムが起動しているか、アドレスが合っているか確認してください。ブラウザにローカルネットワークへの接続許可を求められた場合は許可してください。起動しているのに接続できない場合は、中継プログラム側でこのページからの接続を許可する設定（CORS）が必要です。\n中継プログラムが無くても、ファイル読み込みや「USBカメラ直接」の録画など従来の機能はそのまま使えます。');
  err.relayMsg = true;
  return err;
}
async function relayFetchJson(path, opts, timeoutMs, action){      // 中継APIを呼び、JSON応答を返す。HTTPエラー・ok:false は中継側の文面を添えて失敗にする
  const base = relayBase();
  const ctl = ('AbortController' in window) ? new AbortController() : null;
  if (ctl) relayFetchCtls.add(ctl);
  const timer = ctl ? setTimeout(() => ctl.abort(), timeoutMs) : 0;
  try {
    const res = await fetch(base + path, Object.assign({ cache:'no-store' }, opts || {}, ctl ? { signal:ctl.signal } : {}));
    const txt = await res.text();
    let data = null;
    try { data = txt ? JSON.parse(txt) : null; } catch (e) { data = null; }
    const serverMsg = data && (data.error || data.message) ? String(data.error || data.message) : (txt && txt.length <= 200 ? txt.trim() : '');
    if (!res.ok || (data && data.ok === false)) {
      const err = new Error(action + 'に失敗しました（HTTP ' + res.status + '）。' + (serverMsg ? '\n中継プログラムの応答：' + serverMsg : '') + '\n状態を確認するには「接続確認（状態更新）」を押してください。');
      err.relayMsg = true; throw err;
    }
    if (data == null || typeof data !== 'object') {
      const err = new Error(action + 'の応答を読み取れませんでした。接続先が中継プログラムのアドレスか確認してください（接続先：' + base + '）。');
      err.relayMsg = true; throw err;
    }
    return data;
  } catch (e) {
    if (e && e.relayMsg) throw e;
    throw relayNetError(e, base, action);
  } finally { clearTimeout(timer); if (ctl) relayFetchCtls.delete(ctl); }
}
async function relayCancelInFlight(){           // プレビュー開始・探索の試行を中断して、カメラ再検索できる状態に戻す
  relayProbeCancel = true;
  try { await fetch(relayBase() + '/preview-cancel', { method:'POST', headers:{ 'Content-Type':'application/json' }, body:'{}' }); } catch (e) {}      // 古い中継には無い場合がある。その場合は通信の中断だけ行う
  for (const ctl of [...relayFetchCtls]) { try { ctl.abort(); } catch (e) {} }
  const t0 = Date.now();
  while ((relayBusy || relayProbing) && Date.now() - t0 < 15000) await recSleep(100);
}
function relayFmtSize(n){
  if (!(n >= 0) || !isFinite(n)) return '';
  if (n >= 1073741824) return (n / 1073741824).toFixed(2) + ' GB';
  if (n >= 1048576) return (n / 1048576).toFixed(1) + ' MB';
  if (n >= 1024) return Math.round(n / 1024) + ' KB';
  return Math.round(n) + ' バイト';
}
function relayFmtMtime(v){                      // mtime は秒・ミリ秒の数値でも日時文字列でも受け付ける
  if (v == null || v === '') return '';
  let t = NaN;
  if (typeof v === 'number') t = v > 1e12 ? v : v * 1000;
  else t = Date.parse(String(v));
  if (!isFinite(t)) return String(v);
  try { return new Date(t).toLocaleString('ja-JP'); } catch (e) { return String(v); }
}
function relayLatestName(st){                   // 最新ファイル名（パスが含まれていてもファイル名だけにする）
  const l = st && st.latest;
  const raw = typeof l === 'string' ? l : (l && l.name ? String(l.name) : '');
  return raw.split(/[\\/]/).pop().trim();
}
function relayStatusText(st){                   // /status の内容を表示文にする（録画中・実fps・コマ数・最新ファイル名など）
  const lines = [st.recording ? '● 録画中です' : (st.previewing ? 'プレビュー中です（まだ録画していません）' : '○ 録画していません')];
  const cam = st.camera && typeof st.camera === 'object' ? (st.camera.name || st.camera.id) : st.camera;
  if (cam) lines.push('カメラ：' + cam);
  if (st.width > 0 && st.height > 0) lines.push('解像度：' + st.width + '×' + st.height);
  const fpsParts = [];
  if (st.fps > 0) fpsParts.push('設定 ' + (Math.round(st.fps * 10) / 10) + ' fps');
  if (st.actualFps > 0) fpsParts.push('実 ' + (Math.round(st.actualFps * 10) / 10) + ' fps');
  if (fpsParts.length) lines.push('フレームレート：' + fpsParts.join('／'));
  if (st.requested) {      // 希望モード（自動だったか指定だったか）と、実際に開いたモードの出所。低fpsフォールバックを通常成功と見分けられるようにする
    const rq = st.requested;
    const reqTxt = (!rq.width && !rq.height && !rq.fps) ? '自動' : ((rq.width && rq.height ? rq.width + '×' + rq.height : '解像度自動') + '／' + (rq.fps ? rq.fps + ' fps' : 'fps自動'));
    lines.push('希望モード：' + reqTxt + (st.modeSource ? '（出所：' + st.modeSource + '）' : ''));
  }
  if (st.rotation) lines.push('回転：' + st.rotation + '°（録画ファイルへ適用されます）');
  if (st.colorInfo) lines.push('色情報：' + st.colorInfo + (st.colorConversion ? '（' + st.colorConversion + '）' : ''));
  if (st.warning) lines.push('注意：' + st.warning);      // 中継側の警告（既定フォールバック・希望より低いfps等）を画面にも出す
  if (st.frames != null && isFinite(st.frames)) lines.push('コマ数：' + Number(st.frames).toLocaleString('ja-JP') + ' コマ');
  if (st.recording && st.stalled) lines.push('注意：フレームが' + (st.lastFrameAgeSec != null ? Math.round(st.lastFrameAgeSec) + '秒' : 'しばらく') + '届いていません。カメラの接続と、他のアプリがカメラを使用していないか確認してください。');
  const name = relayLatestName(st);
  if (st.latestKind === 'mjpeg') lines.push('最新の録画：JPEGフレーム' + (name ? '（' + name + '）' : '') + '（変換なし）');
  else if (name) {
    const l = st.latest && typeof st.latest === 'object' ? st.latest : {};
    const extra = [relayFmtSize(l.size), relayFmtMtime(l.mtime)].filter(Boolean).join('、');
    lines.push('最新の録画：' + name + (extra ? '（' + extra + '）' : ''));
  } else lines.push('最新の録画：まだありません');
  if (st.outputMode === 'mjpeg') lines.push('録画後の表示：MJPEGで処理');
  else if (st.outputMode === 'mp4') lines.push('録画後の表示：MP4変換後表示');
  if (st.fullConverting) lines.push('全体の変換中です（最後の約30秒は先に再生できます）。終わったら「最新の録画を読み込む」で全体を読み込めます。');
  if (st.ffmpeg === false) lines.push('注意：中継プログラム側で ffmpeg が見つかっていないようです。録画後の変換ができない場合があります。');
  if (st.platform) lines.push('中継プログラム：' + st.platform + (st.version ? '（版 ' + st.version + '）' : '') + (st.instance ? '　' + st.instance + '台目' : '') + (st.port ? '（ポート' + st.port + '）' : ''));
  return lines.join('\n');
}
function relayApplyStatus(st){                  // 状態を覚えてボタンの可否を合わせる
  if (!relayAvailable && st && typeof st.recording === 'boolean' && 'ffmpeg' in st) relaySetAvailable(true);      // 立ち上がり判定に失敗していても、状態が取れたら生存確認を始める（中継が孤立しないように）
  relayLastStatus = st;
  relayKnownRecording = !!st.recording;
  if (typeof st.held === 'boolean' && !st.recording && !st.previewing) relayHeld = st.held;      // 中継側の保持状態に合わせる（古い中継では held が無いので触らない）
  if (st.recording) recDoneOnce = true;         // 録画中であることが分かれば、次回「動画取り込み」では設定画面（停止ボタン）を開く。録画済みは直接・中継共通
  if (st.recording && st.rotation != null) relayFrozenRot = st.rotation;      // 録画中の回転固定を中継側の値に合わせる
  if (!st.recording && relayFrozenRot != null && !relayBusy) relayFrozenRot = null;
  if (st.recording && !relayRecStartAt) relayRecStartAt = Date.now();
  if (!st.recording && !relayStarting) relayRecStartAt = 0;
  if ((st.recording || relayStarting) && !relayRecTickTimer) relayRecTickTimer = setInterval(relayOverlayUI, 500);
  if (!st.recording && !relayStarting && relayRecTickTimer) { clearInterval(relayRecTickTimer); relayRecTickTimer = 0; }
  relayPreviewUI(st);
  if (st.recording || st.previewing) relayAutoPoll();
  relayButtons();
  relayOutputModeUI();
}
let relayPollTimer = 0;                        // 録画中の状態自動更新タイマー
function relayPreviewUI(st){                   // プレビュー中・録画中は映像を表示する。録画画面が開いていて一度表示できた後は、判定・探索・設定変更・セッション切替の途中の状態で映像を消さない（最後の画を残し、見張りがつなぎ直す／開き直す）
  const img = $('#relayPreview'); if (!img || !img.style || !img.dataset) return;
  if (st && (st.recording || st.previewing)) {
    if (!$('#relayModal').classList.contains('hidden')) relayPreviewExpected = true;      // この画面ではプレビュー表示を維持する対象にする
    let base = ''; try { base = relayBase() + '/preview'; } catch (e) { return; }
    // 録画開始・設定変更・探索では中継側でカメラを開き直すため、映像の送り元が
    // 新しいセッションに替わる。表示先が同じ '/preview' のままだと、切れた
    // 古い接続のままになって録画中モニターできなくなる。セッションが替わったら
    // 表示先を作り直して新しい映像へつなぎ直す。
    const key = (st.recording ? 'rec:' : 'prev:') + (st.original || st.startedAt || '');
    const now = Date.now();
    if (!img.dataset.errHook) {                 // 接続が切れたら、録画中・プレビュー中の間だけ自動でつなぎ直す
      img.dataset.errHook = '1';
      img.addEventListener('error', () => {
        const cur = relayLastStatus;
        if (!cur || !(cur.recording || cur.previewing)) return;
        img.dataset.key = '';
        setTimeout(() => { const s2 = relayLastStatus; if (s2 && (s2.recording || s2.previewing)) relayPreviewUI(s2); }, 500);
      });
    }
    if (img.dataset.key !== key || img.dataset.base !== base) {
      img.dataset.key = key; img.dataset.base = base; img.dataset.at = String(now);
      img.crossOrigin = 'anonymous';          // 地面・床判定で画素を読むため（中継側は CORS を許可している。付けないと判定用キャンバスが読めず、人物判定だけに落ちて終わらなくなる）
      img.src = base + '?s=' + encodeURIComponent(key) + '&t=' + now;
    }
    img.style.display = 'block';
    relayPreviewLayout();
  } else if (relayPreviewExpected && img.dataset.key && !relayReleased
      && !$('#relayModal').classList.contains('hidden')
      && relayBusyKind !== 'stop' && relayBusyKind !== 'load'
      && !(st && st.phase === 'converting')) {
    img.style.display = 'block';                // 一時的に「プレビュー中ではない」状態が来ても消さない。録画開始でだけ表示が戻る状態にしない（2026-12-20 実機報告）。回復は relayEnsurePreviewImage が行う
  } else {
    img.style.display = 'none';
    if (img.dataset.key) { img.removeAttribute('src'); img.dataset.key = ''; img.dataset.base = ''; }
  }
}
function relayAutoPoll(){                      // 録画画面が開いている間は1秒ごとに状態を取り直す（録画中はコマ数・実fps・停止を自動表示し、録画前はプレビューが消えたら戻す）
  if (relayPollTimer) return;
  relayPollTimer = setInterval(async () => {
    if (relayBusy) return;
    if ($('#relayModal').classList.contains('hidden') && relayKnownRecording !== true) { clearInterval(relayPollTimer); relayPollTimer = 0; return; }      // 画面を閉じたら止める。録画前プレビューが止まった状態でも、画面が開いている間は止めない（止めると回復の機会が無くなる）
    try {
      const st = await relayFetchJson('/status', null, 8000, '状態の取得');
      relayApplyStatus(st);
      if (st.recording) relaySetStatus('録画中です。終了するときは「停止＆解析」を押すか、キーボードのどのキーを押しても終了できます（終了後は自動で読み込んで解析します）。\n' + relayStatusText(st), !!st.stalled);
      else if (st.previewing) relayOverlayUI();
      relayEnsurePreviewImage();                // 自動回転・探索・設定変更の終了後も、録画前プレビューを表示し続ける
    } catch (e) { relayEnsurePreviewImage(); }  // 一時的な取得失敗では止めず、映像が消えていたらつなぎ直す
  }, 1000);
}
function relayBuildCamOptions(devices){         // /devices のカメラ一覧を選択肢にする。保存していたカメラが一覧に無ければ自動に戻して、その旨を返す
  const sel = $('#relayCamSel');
  sel.dataset.wantInternal = sel.value === '__internal__' ? '1' : '';
  const cur = relayDeviceValue() !== undefined ? relayDeviceValue() : (relaySavedPending ? relaySavedDevice : undefined);
  const curName = relaySavedPending ? relaySavedDeviceName : (sel.value ? (relayDeviceNames.get(sel.value) || '') : '');
  const curUid = relaySavedPending ? (relaySavedDeviceUid || relayUidFromName(relaySavedDeviceName)) : (sel.value ? (relayDeviceUids.get(sel.value) || relayUidFromName(relayDeviceNames.get(sel.value) || '')) : '');
  relayDeviceIds = new Map();
  sel.textContent = '';
  const auto = document.createElement('option');
  auto.value = ''; auto.textContent = '自動（外部USB優先）';
  sel.appendChild(auto);
  const internal = document.createElement('option');
  internal.value = '__internal__'; internal.textContent = '内蔵カメラ';
  sel.appendChild(internal);
  // 内蔵指定のままでも一覧は作る（後で個別指定へ切り替えられるよう、直接録画と同じく全カメラを選択肢に出す）
  relayDeviceNames = new Map();
  relayDeviceUids = new Map();
  const relayBusyIds = new Set();
  const nameCount = {};
  for (const d of devices) if (d && d.name) nameCount[String(d.name)] = (nameCount[String(d.name)] || 0) + 1;
  const nameSeen = {};
  for (const d of devices) {
    if (!d || d.id == null) continue;
    const opt = document.createElement('option');
    opt.value = String(d.id);
    const rawName = d.name ? String(d.name) : String(d.id);
    const kind = recIsExternalLabel(d.name) ? '（外部候補）' : (recIsInternalLabel(d.name) ? '（内蔵候補）' : '');      // 直接録画のカメラ選択肢と同じ文言
    // 同じ型のカメラが2台あると名前が同じになるため、通し番号で区別する（正面・後方用）
    let dup = '';
    if (d.name && nameCount[rawName] > 1) { nameSeen[rawName] = (nameSeen[rawName] || 0) + 1; dup = `（同名 ${nameSeen[rawName]}/${nameCount[rawName]}）`; }
    const busy = !!d.inUseByOther;      // もう一方の中継プログラムが使用中（2台同時使用）
    if (busy) { relayBusyIds.add(opt.value); opt.disabled = true; }
    opt.textContent = rawName + kind + dup + (busy ? '（もう一方で使用中）' : '');           // カメラ名は textContent で入れる（HTMLとして解釈させない）
    relayDeviceIds.set(opt.value, d.id);
    relayDeviceNames.set(opt.value, rawName);   // 中継へ送る名前・保存する名前は候補表示を付けない生の名前
    const duid = d.uid ? String(d.uid) : relayUidFromName(rawName);
    if (duid) relayDeviceUids.set(opt.value, duid);
    sel.appendChild(opt);
  }
  const pick = v => { relaySavedPending = false; relaySavedDevice = ''; relaySavedDeviceName = ''; relaySavedDeviceUid = ''; sel.value = v; return ''; };
  if (sel.dataset.wantInternal === '1') { relaySavedPending = false; sel.value = '__internal__'; return ''; }
  // 復元照合は uid → 一意な名前 → id の順。Mac の一覧番号は列挙順で
  // 入れ替わり得るため、番号を先に照合すると選んだカメラと違う
  // カメラを選んでしまう（2026-12-24 実機報告）。同名が複数ある
  // 場合だけ id で区別する（Windows の Alternative name は安定）
  if (curUid) {
    for (const [v, uid] of relayDeviceUids) if (uid === curUid) return pick(v);
  }
  const nameMatches = curName ? [...relayDeviceNames].filter(([, name]) => name === curName).map(([v]) => v) : [];
  if (nameMatches.length === 1) return pick(nameMatches[0]);
  if (cur !== undefined && relayDeviceIds.has(String(cur))) return pick(String(cur));
  if (nameMatches.length > 1) {                 // 同名複数で id が無い場合は、もう一方で使用中でない方を選ぶ
    const free = nameMatches.find(v => !relayBusyIds.has(v));
    if (free) return pick(free);
  }
  sel.value = '';
  const had = (cur !== undefined && cur !== '') || !!curUid || !!curName;
  relaySavedDevice = ''; relaySavedDeviceName = ''; relaySavedDeviceUid = ''; relaySavedPending = false;      // 存在しないカメラの保存を消す（次回・再インストール後も残さない）
  return had ? '\n保存していたカメラが一覧に無かったため、カメラ選択を「自動」に戻しました。「カメラ再検出」で一覧を取り直せます。' : '';
}
async function relayCheck(){                    // カメラ再検索（接続確認）：/status と /devices を取得して表示する
  if (relayBusyKind === 'start' || relayBusyKind === 'stop' || relayBusyKind === 'load' || relayKnownRecording === true) return;
  if (relayBusy || relayProbing) await relayCancelInFlight();      // 開けないカメラの試行中でも再検索できるようにする
  if (relayBusy) return;
  relaySave();
  relayBusy = true; relayBusyKind = 'check'; relayButtons();
  relaySetStatus('中継プログラムへ接続しています…');
  try {
    const st = await relayFetchJson('/status', null, 8000, '接続確認');
    relayApplyStatus(st);
    let note = '';
    try {
      const dv = await relayFetchJson('/devices', null, 25000, 'カメラ一覧の取得');      // 中継側のカメラ一覧取得は最大20秒待つため、それより長く待つ
      const devs = Array.isArray(dv.devices) ? dv.devices : [];
      note = relayBuildCamOptions(devs);
      // 接続できてもカメラが無ければ録画は始められないため、一覧の結果も表示する（「接続できました」だけでは原因が分からない）
      note += devs.length
        ? '\nカメラ：' + devs.map(d => String((d && d.name) || (d && d.id) || '')).filter(Boolean).join('、')
        : '\nカメラが見つかりませんでした。' + (dv.error ? String(dv.error) : 'USBカメラの接続と、他のアプリがカメラを使用していないかを確認してください。');
      relaySave();
    } catch (e) { note = '\nカメラ一覧は取得できませんでした（' + ((e && e.message) || e) + '）。カメラ選択はそのままです。'; }
    relaySetStatus('接続できました。\n' + relayStatusText(st) + note);
  } catch (e) {
    relaySetStatus((e && e.message) || String(e), true);
    if (!$('#relayModal').classList.contains('hidden')) relayNote(relayShortError(e));
  } finally { relayBusy = false; relayBusyKind = ''; relayButtons(); }
}
function relayProgressPoll(label, gen){              // 開始・停止（変換）の待ち時間に、中継プログラムの状態を定期的に表示する（長く待つときに止まって見えないように）
  let polling = false;
  const timer = setInterval(async () => {
    if (polling) return;
    polling = true;
    try {
      const st = await relayFetchJson('/status', null, 8000, '状態の取得');
      relayLastStatus = st;
      const extra = st.converting
        ? '変換中です' + (st.convertingFrames > 0 ? '（' + Number(st.convertingFrames).toLocaleString('ja-JP') + ' コマ変換済み）' : '') + '。'
        : (st.recording ? '録画中です（' + Number(st.frames || 0).toLocaleString('ja-JP') + ' コマ）。' : '中継プログラムが処理中です。');
      relaySetStatus((gen && intakeIsCancelled(gen)) ? '解析を中断しました。変換・保存は裏で続けます。' + extra + '終わったら「最新の録画を読み込む」で読み込めます。' : label + '\n' + extra + 'お待ちください。');      // 中断後は設定欄の案内を変換中の表示で上書きしない
      if (recStopPending) recUpdateAnalysisWait(st.outputMode === 'mjpeg' || st.latestKind === 'mjpeg'
        ? '録画を終了しました。中継プログラムがJPEGフレームを準備しています。' + extra + '終わり次第、JPEGフレームを取得して画像認識（解析）へ進みます。'
        : '録画を終了しました。中継プログラムが録画をMP4へ変換しています。' + extra + '終わり次第、動画を取得して画像認識（解析）へ進みます。');      // 録画画面を離れた後の画面にも、いま行っている処理と変換の進み具合を出す（設定欄だけに出すと、待っている画面では止まって見える）
    } catch (e) { /* 状態が取れなくても本体の完了待ちは続ける */ }
    polling = false;
  }, 2000);
  return () => clearInterval(timer);
}
function relayRequestBody(override){                    // 選択中のカメラ・解像度・フレームレート・回転（自動の項目は送らない）
  const body = {};
  const dev = relayDeviceValue();
  if ($('#relayCamSel').value === '__internal__') body.internal = true;
  if (dev !== undefined) {
    body.device = dev;
    const rawName = relayRawDeviceName();
    if (rawName) body.deviceName = rawName;     // Macのデバイス番号は接続順で入れ替わることがあるため、名前でも照合できるように送る（候補表示は付けない）
    const rawUid = relayRawDeviceUid();
    if (rawUid) body.deviceUid = rawUid;        // uid があれば中継側は番号より uid を優先し、現在の列挙番号へ変換して開く
  }
  const res = $('#relayResSel').value;
  if (res !== 'auto') { const m = /^(\d+)x(\d+)$/.exec(res); if (m) { body.width = +m[1]; body.height = +m[2]; } }
  const fps = $('#relayFpsSel').value;
  if (fps !== 'auto' && +fps > 0) body.fps = +fps;
  body.rotation = relayTotalRot();              // 回転は録画開始時に固定され、変換時に録画ファイルへ適用される
  if (override) Object.assign(body, override);
  return body;
}
function relayOpenedCameraMismatch(st){         // 選択したカメラと実際に開いたカメラが違う場合は、その説明を返す（同じなら空）
  const sel = $('#relayCamSel');
  if (!st || !sel.value || sel.value === '__internal__') return '';      // 自動・内蔵指定は開いたカメラが正
  const wantName = relayRawDeviceName(), wantUid = relayRawDeviceUid();
  const gotName = st.camera && typeof st.camera === 'object' ? (st.camera.name || '') : (st.camera || '');
  const gotUid = st.deviceUid || relayUidFromName(gotName);
  if (wantUid && gotUid && wantUid !== gotUid) return `選択したカメラ「${wantName}」と違うカメラ「${gotName}」が開いています`;
  if (wantName && gotName && wantName !== gotName) return `選択したカメラ「${wantName}」と違うカメラ「${gotName}」が開いています`;
  // 同名カメラ複数台では名前が同じでも別カメラのことがある。uid が
  // 取れない場合は id で確かめる（Mac は uid があるためここへ来ない）
  if (!wantUid && wantName) {
    const sameName = [...relayDeviceNames.values()].filter(n => n === wantName).length;
    const wantId = relayDeviceValue();
    if (sameName > 1 && wantId !== undefined && st.device != null && String(st.device) !== String(wantId)) {
      return `選択したカメラ「${wantName}」と違う同名カメラが開いています`;
    }
  }
  return '';
}
async function relayPreviewStart(opts){             // 録画前プレビュー：直接録画画面と同じく、開始前に映像と実際の解像度・fpsを確認できるようにする
  opts = opts || {};
  if (relayBusy || relayKnownRecording === true) return null;
  if ($('#relayModal').classList.contains('hidden') && !opts.allowHidden) return null;
  relayReleased = false;
  relaySave();
  if ($('#recModal').classList.contains('hidden') && directReleaseForRelay()) await recSleep(350);      // 直接カメラを保持したまま中継プレビューを開くと競合して「カメラが見つかりません」になるため、解放してOS側の解放を待ってから開く（カメラ選択の切り替え経由でも同じ。次回直接を開くときは新規オープン扱い）
  relayBusy = true; relayBusyKind = 'preview'; relayButtons();
  try {
    const st = await relayFetchJson('/preview-start', { method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify(relayRequestBody(opts.body)) }, 120000, 'プレビュー開始');
    relayApplyStatus(st);
    if (!st.previewing) {                       // 応答が成功でも実際にプレビューが始まっていなければ成功表示にしない
      relaySetStatus('プレビューを開始できませんでした。中継プログラムの状態を確認してください。\n' + relayStatusText(st), true);
      if (!opts.quiet) relayNote('カメラを開始できませんでした。接続を確認して「カメラ再検出」を押してください。');
      return null;
    }
    relayHeld = false;
    const mismatch = relayOpenedCameraMismatch(st);
    if (mismatch) {
      // 選択と違うカメラが開いたら黙って成功扱いにしない。理由を出し、
      // uid 指定で1回だけ開き直す（古い中継では直らない場合がある）
      relaySetStatus(mismatch + '。カメラ一覧の番号が入れ替わった可能性があります。' + (opts.verifyRetried ? '「カメラ再検出」で一覧を取り直してから、もう一度選んでください。' : '選択したカメラで開き直します。') + '\n' + relayStatusText(st), true);
      relayNote(mismatch + '。「カメラ再検出」で一覧を取り直してから、もう一度選んでください。');
      if (!opts.verifyRetried) setTimeout(() => { if (!$('#relayModal').classList.contains('hidden') && relayKnownRecording !== true) relayPreviewStart({ quiet:true, verifyRetried:true }); }, 400);
      return st;
    }
    relaySetStatus('プレビュー中です。カメラ・解像度・フレームレートを確認して「録画開始」を押してください。\n' + relayStatusText(st), !!st.warning);
    if (!opts.quiet && st.warning) relayNote(st.warning);
    return st;
  } catch (e) {
    const msg = String((e && e.message) || e || '');
    if (/現在見つかりません|見つかりませんでした/.test(msg) && $('#relayCamSel').value && $('#relayCamSel').value !== '__internal__' && !relayDeviceIds.has($('#relayCamSel').value)) {
      // 一覧に無いカメラだけ「自動」へ戻す。一覧にあるのに開けなかった
      // 場合は選択を保ち、もう一度選ぶ／再検出で開き直せるようにする
      // （2026-12-25「リストには出るが選択しても画像が得られない」）
      relayResetToAuto('選択したカメラは現在見つかりません。カメラ選択を「自動」に戻しました。「カメラ再検出」で一覧を取り直してください。');
    } else if (!opts.quiet) relayNote('カメラを開始できませんでした：' + relayShortError(e));
    relaySetStatus(msg + '\n古い中継プログラムでは録画前プレビューが使えません。その場合も「録画開始」は押せます。', true);
    return null;
  } finally { relayBusy = false; relayBusyKind = ''; relayButtons(); }
}
async function relayPreviewHold(){              // 「閉じる」：映像を止めてカメラを保持する（直接録画の保持と同じ意味）。中継側では ffmpeg を止め、セッションと設定だけ残すためカメラ使用中表示は残らない
  clearTimeout(relayPreviewTimer); relayPreviewTimer = 0;
  if (relayKnownRecording === true) return false;
  try {
    const st = await relayFetchJson('/preview-hold', { method:'POST', headers:{ 'Content-Type':'application/json' }, body:'{}' }, 30000, 'プレビュー停止');
    relayApplyStatus(st);
    relayHeld = !st.previewing;                 // 実際に映像が止まったことを確認してから保持扱いにする
    return relayHeld;
  } catch (e) {
    // 古い中継プログラムには /preview-hold が無い。その場合はプレビュー停止で代用する（設定・回転の保持は画面側で同じに保つ）
    try {
      const st = await relayFetchJson('/preview-stop', { method:'POST', headers:{ 'Content-Type':'application/json' }, body:'{}' }, 30000, 'プレビュー停止');
      relayApplyStatus(st);
      relayHeld = !st.previewing;
      return relayHeld;
    } catch (e2) {
      relayHeld = false;
      relaySetStatus('プレビューを止められませんでした：' + ((e2 && e2.message) || String(e2)), true);
      return false;
    }
  }
}
async function relayPreviewStop(){              // 「カメラ終了」：保持も含めて完全に解放する。解放できたことを状態で確認してから返す
  clearTimeout(relayPreviewTimer); relayPreviewTimer = 0;
  if (relayKnownRecording === true) return false;
  try {
    const st = await relayFetchJson('/preview-stop', { method:'POST', headers:{ 'Content-Type':'application/json' }, body:'{}' }, 30000, 'プレビュー停止');
    relayApplyStatus(st);
    const released = !st.previewing && st.held !== true;
    if (released) relayHeld = false;
    return released;
  } catch (e) {
    relaySetStatus('カメラを終了できませんでした：' + ((e && e.message) || String(e)), true);
    return false;
  }
}
async function relayReleaseForDirect(){         // 直接カメラを開く前に、中継側の保持・プレビューを解放する（同じカメラの競合防止）
  if (!relayAvailable || (relayKnownRecording === true && !relayStopCancelled())) return;      // 変換中に解析だけ中断した場合は、変換完了（下の待ち）後に解放する
  if (!relayHeld && !(relayLastStatus && relayLastStatus.previewing) && !relayBusy) return;
  await relayWaitBusySettle();
  if (relayKnownRecording === true) return;
  if (await relayPreviewStop()) { relayHeld = false; relayReleased = true; }
}
function directReleaseForRelay(){               // 中継カメラを開く前に、直接側の保持カメラを解放する（同じカメラの競合防止）
  // 直接録画を閉じるとカメラは保持（トラック無効化のみでストリームは生きたまま）
  // される。そのまま中継へ切り替えると、中継側 ffmpeg が同じUSBカメラを
  // 開けず、中継が落ちたように見える（2026-12-24 実機報告
  // 「USB-カメラ直接から中継モードにすると、中継は落ちています」）。
  // 直接側には relayReleaseForDirect があったのに、逆向きが無かった
  if (recMR) return false;                      // 直接録画中は解放しない（呼び出し側のガードで止まる）
  if (!recStream && !recOpening) return false;
  recOpenGen++;                                 // 直接側の開く処理が途中でも、後からカメラを開き直さない
  recOpening = false;
  recProbeCancel = true;
  recStopStream();                              // トラックを止めてOS側のカメラ占有を解く
  recDoneOnce = false;                          // 次回直接を開くときは録画画面から（カメラ終了と同じ扱い）
  return true;
}
function relayPreviewRestartSoon(){             // 設定変更後は少し待ってプレビューを開き直す（連続変更で何度も開かない）
  relaySave();
  relayUpdateInfo();
  if (relayReleased || relayProbing || $('#relayModal').classList.contains('hidden') || relayKnownRecording === true) return;
  clearTimeout(relayPreviewTimer);
  relayPreviewTimer = setTimeout(() => { relayPreviewTimer = 0; if (relayBusy) { relayPreviewRestartSoon(); return; } relayPreviewStart(); }, 500);      // 通信中なら捨てずに後で開き直す（最新の希望値で開く）
}

/* ---------- 中継でも最高fps探索・回転・向き判定（直接録画と同じ操作） ---------- */
function relayProbeCacheLoad(){ return Store.getJSON('gsa.relayProbe', v => v && typeof v === 'object' && !Array.isArray(v), {}); }
function relayProbeCacheSave(cache){      // カメラ名ごとに無制限に増やさない。新しい順に8件だけ残す（直接録画と同じ）
  const entries = Object.entries(cache || {}).filter(([, v]) => v && typeof v === 'object');
  entries.sort((a, b) => (+b[1].at || 0) - (+a[1].at || 0));
  Store.setJSON('gsa.relayProbe', Object.fromEntries(entries.slice(0, 8)));
}
function relayEntryCacheLoad(){ return Store.getJSON('gsa.relayEntryCond', v => v && typeof v === 'object' && !Array.isArray(v), {}); }
function relayProbeKey(st){ const cam = st && st.camera && typeof st.camera === 'object' ? (st.camera.name || st.camera.id) : (st && st.camera); return cam ? String(cam) : 'camera'; }
function relayRememberedCond(key, cache){      // 記憶しておいた最高fpsの条件（設定に入った時点の条件と探索済み結果の高い方。直接録画の recRememberedCond と同じ）
  let best = recCondFromStored(relayEntryCacheLoad()[key]);
  if (relayEntryCond && relayEntryCond.key === key) best = recBetterCond(best, relayEntryCond);
  best = recBetterCond(best, recCondFromStored((cache || relayProbeCacheLoad())[key]));
  return best;
}
function relayCaptureEntryCondition(st){      // カメラ設定に入った時点で実際にfpsを出している条件を記憶する（直接録画と同じ）
  if (!st || !(st.width > 0) || !(st.height > 0) || !(st.fps > 0)) return null;
  const key = relayProbeKey(st);
  const cond = { key, res:`${st.width}x${st.height}`, w:st.width, h:st.height, fps:Math.round(st.fps), measured:st.actualFps || 0 };
  const stored = relayEntryCacheLoad();
  const remembered = recBetterCond(recCondFromStored(stored[key]), cond);
  relayEntryCond = { key, res:remembered.res, w:remembered.w, h:remembered.h, fps:remembered.fps, measured:remembered.measured || 0 };
  if (!stored[key] || remembered.fps !== Math.round(+stored[key].fps || 0) || remembered.res !== stored[key].res) {
    stored[key] = { res:remembered.res, fps:remembered.fps, at:Date.now() };
    const entries = Object.entries(stored).filter(([, v]) => v && typeof v === 'object');
    entries.sort((a, b) => (+b[1].at || 0) - (+a[1].at || 0));
    Store.setJSON('gsa.relayEntryCond', Object.fromEntries(entries.slice(0, 8)));
  }
  if (relayProbeKeySaved !== key) { relayProbeKeySaved = key; relaySave(); }
  return relayEntryCond;
}
function relaySyncResFpsUI(w, h, fps){
  recEnsureOption($('#relayResSel'), `${w}x${h}`, `${w}×${h}`);
  recEnsureOption($('#relayFpsSel'), fps, `${fps} fps`);
  $('#relayResSel').value = `${w}x${h}`;
  $('#relayFpsSel').value = String(fps);
  relaySave(); relayUpdateInfo();
}
function relayUseSavedProbeBeforeOpen(){      // 保存済み探索結果を、プレビューを開く最初の希望値として使う（直接録画の recUseSavedProbeBeforeOpen と同じ）
  if (relayUserSet) return;                   // 手動選択が優先
  const key = relayRawDeviceName() || relayProbeKeySaved;
  if (!key) return;
  const hit = relayRememberedCond(key);
  if (!hit) return;
  relayProbeKeySaved = key;
  relaySyncResFpsUI(hit.w, hit.h, hit.fps);
}
function relayModeMatches(st, w, h, fps){ return !!(st && st.previewing && st.width === w && st.height === h && (!fps || !st.fps || Math.abs(Math.round(st.fps) - fps) <= 2)); }
async function relayApplyCachedProbe(st){      // 探索済みカメラは保存結果を初期値として使う（毎回探索しない）。未探索なら探索する。直接録画の開くときの扱いと同じ
  const key = relayProbeKey(st);
  const hit = relayRememberedCond(key);
  if (!hit) { await relayProbeFastest(); return; }
  if (relayModeMatches(st, hit.w, hit.h, hit.fps)) {
    relaySyncResFpsUI(hit.w, hit.h, hit.fps);
    relayProbeMsg = `最高fps：${hit.w}×${hit.h} / ${hit.fps} fps（探索済み）`;
    relayUpdateInfo();
    return;
  }
  const applied = await relayPreviewStart({ quiet:true, body:{ width:hit.w, height:hit.h, fps:hit.fps, strict:true } });
  if (relayModeMatches(applied, hit.w, hit.h, hit.fps)) {
    relaySyncResFpsUI(hit.w, hit.h, hit.fps);
    relayProbeMsg = `最高fps：${hit.w}×${hit.h} / ${hit.fps} fps（探索済み）`;
  } else {
    relayProbeMsg = `最高fps：${hit.w}×${hit.h} / ${hit.fps} fps（探索済み）。その条件でプレビューを開けなかったため、実際は ${applied && applied.width ? applied.width + '×' + applied.height : '不明'} です（次回開くときは希望値で開始します）`;
    relaySyncResFpsUI(hit.w, hit.h, hit.fps);      // 希望値としては保存し、次回入口の初期値にする（直接録画と同じ）
  }
  relayUpdateInfo();
}
async function relayProbeFastest(){      // 候補モードを指定モードのみで実際に開き、報告fpsと実測fpsで最高速を選ぶ（直接録画の探索と同じ判定）
  if (relayProbing || relayKnownRecording === true || $('#relayModal').classList.contains('hidden')) return;
  if (relayBusy) { await relayWaitBusySettle(); if (relayProbing || relayKnownRecording === true || $('#relayModal').classList.contains('hidden')) return; }
  relayProbing = true; relayProbeCancel = false;
  recSetBusyBlink('#btnRelayProbe', true);
  relayProbeMsg = ''; relayUpdateInfo();
  try {
    let st = relayLastStatus;
    if (!st || !st.previewing) st = await relayPreviewStart({ quiet:true, body:{ width:undefined, height:undefined, fps:undefined } });
    if (!st) { relayProbeMsg = '最高fps探索でプレビューを開けませんでした'; relayUpdateInfo(); return; }
    const key = relayProbeKey(st);
    const cache = relayProbeCacheLoad();
    let remembered = relayRememberedCond(key, cache);
    if (st.width > 0 && st.height > 0 && st.fps > 0) {
      const entry = { res:`${st.width}x${st.height}`, w:st.width, h:st.height, fps:Math.round(st.fps), measured:st.actualFps || 0 };
      remembered = recBetterCond(remembered, entry);      // 設定に入った時点の条件より低ければ記憶を維持する
    }
    let modes = Array.isArray(st.supportedModes) ? st.supportedModes.map(m => ({ w:+m[0], h:+m[1], fps:+m[2] })).filter(m => m.w > 0 && m.h > 0 && m.fps > 0) : [];
    if (!modes.length) modes = [[1280,720,120],[1920,1080,60],[640,360,260],[1280,720,60],[640,480,120],[1920,1080,30]].map(([w,h,fps]) => ({ w, h, fps }));
    // 解像度ごとに最高fpsだけを残し、fpsの高い順に最大6候補を実際に開いて測る
    // （直接録画は候補解像度を最大12種まで試せるが、中継は1候補ごとにカメラを開き直すため上限を6種にしている。残る差として明記する）
    const byRes = new Map();
    for (const m of modes) { const k = m.w + 'x' + m.h; if (!byRes.has(k) || m.fps > byRes.get(k).fps) byRes.set(k, m); }
    const cands = [...byRes.values()].sort((a, b) => b.fps - a.fps || b.w * b.h - a.w * a.h).slice(0, 6);
    const results = [], rows = [];
    for (const c of cands) {
      if (relayProbeCancel || $('#relayModal').classList.contains('hidden') || relayKnownRecording === true) return;
      const got = await relayPreviewStart({ quiet:true, body:{ width:c.w, height:c.h, fps:c.fps, strict:true } });
      if (!got) { rows.push(`${c.w}×${c.h}@${Math.round(c.fps)}:開けません`); continue; }
      await recSleep(800);
      let cur = got;
      try { cur = await relayFetchJson('/status', null, 8000, '状態の取得'); relayApplyStatus(cur); } catch (e) {}
      if (cur.width !== c.w || cur.height !== c.h) { rows.push(`${c.w}×${c.h}:解像度不一致(${cur.width || '?'}×${cur.height || '?'})`); continue; }
      const reported = cur.fps || 0, measured = cur.actualFps || 0;
      const fps = recProbeEffectiveFps(reported, measured);
      rows.push(`${c.w}×${c.h}:報告${Math.round(reported || 0)}/実測${measured ? Math.round(measured * 10) / 10 : '-'}`);
      if (fps > 0) results.push({ w:c.w, h:c.h, fps });
    }
    if ($('#relayModal').classList.contains('hidden')) return;
    const detail = '探索内訳：' + rows.join('、');
    const best = recPickFastest(results);
    const bestFps = best ? Math.round(best.fps) : 0;
    if (!best || (remembered && bestFps <= remembered.fps)) {
      if (!remembered) { relayProbeMsg = `最高fps探索で候補が見つかりませんでした　${detail}`; relayUpdateInfo(); return; }
      // 記憶した条件で実際に開き直せたことを確認してから「維持しました」と表示し、記憶を更新する
      const applied = await relayPreviewStart({ quiet:true, body:{ width:remembered.w, height:remembered.h, fps:remembered.fps, strict:true } });
      if ($('#relayModal').classList.contains('hidden')) return;      // 途中で閉じたら探索結果を反映しない（直接録画の探索中断と同じ）
      relayUserSet = false;
      relaySyncResFpsUI(remembered.w, remembered.h, remembered.fps);      // 希望値としては維持する（直接録画と同じ）
      if (relayModeMatches(applied, remembered.w, remembered.h, remembered.fps)) {
        cache[key] = { res:remembered.res, fps:remembered.fps, measured:remembered.measured || 0, at:Date.now() };
        relayProbeCacheSave(cache);
        relayProbeKeySaved = key; relaySave();
        relayProbeMsg = `最高fps：${remembered.w}×${remembered.h} / ${remembered.fps} fps（記憶しておいたfpsを超える条件がなかったため、その条件を維持しました）　${detail}`;
      } else {
        relayProbeMsg = `最高fps：${remembered.w}×${remembered.h} / ${remembered.fps} fps（記憶しておいたfpsを超える条件はありませんでしたが、その条件でプレビューを開き直せなかったため、実際は ${applied && applied.width ? applied.width + '×' + applied.height : '不明'} です。次回開くときは希望値で開始します）　${detail}`;
      }
      relayUpdateInfo();
      return;
    }
    // 探索結果で実際に開き直せたことを確認してから、選択肢と記憶を更新する
    const applied = await relayPreviewStart({ quiet:true, body:{ width:best.w, height:best.h, fps:bestFps, strict:true } });
    if ($('#relayModal').classList.contains('hidden')) return;
    if (!relayModeMatches(applied, best.w, best.h, bestFps)) {
      relayProbeMsg = `最高fps探索で ${best.w}×${best.h} / ${bestFps} fps が見つかりましたが、その条件でプレビューを開き直せなかったため、初期値は変更していません　${detail}`;
      relayUpdateInfo();
      return;
    }
    await recSleep(500);
    let measured = applied.actualFps || 0;
    try { const cur = await relayFetchJson('/status', null, 8000, '状態の取得'); relayApplyStatus(cur); measured = cur.actualFps || measured; } catch (e) {}
    relayUserSet = false;
    relaySyncResFpsUI(best.w, best.h, bestFps);
    cache[key] = { res:`${best.w}x${best.h}`, fps:bestFps, measured:Math.round(measured * 10) / 10, at:Date.now() };
    relayProbeCacheSave(cache);
    relayProbeKeySaved = key; relaySave();
    relayProbeMsg = `最高fps：${best.w}×${best.h} / ${bestFps} fps（探索結果を初期値にしました${measured > 0 ? `、実測 ${Math.round(measured * 10) / 10} fps` : ''}）　${detail}`;
    relayUpdateInfo();
  } finally {
    relayProbing = false;
    recSetBusyBlink('#btnRelayProbe', false);
    relayButtons();
    relayEnsurePreviewImage();                  // 探索が終わった後も録画前プレビューを表示し続ける
  }
}
function relayAdoptRot(best, src, count){      // 自動判定を採用する。手動回転で合わせていた場合は合計が変わらないよう補正する
  const old = relayAutoRot;
  if (old != null && old !== best && relayRot !== 0) { relayRot = (relayRot + old - best + 360) % 360; relayRotLabel(); }
  relayAutoRot = best; relayRotSrc = src;
  relayPreviewLayout(); relayUpdateInfo();
}
function relayEnsurePreviewImage(){      // 録画画面が開いている間、プレビュー映像を表示し続けるための自己回復。判定・探索・設定変更・カメラ切替・再検出の終了後に消えたままにしない
  const st = relayLastStatus, img = $('#relayPreview');
  if (!img || $('#relayModal').classList.contains('hidden') || relayReleased) return;
  if (relayProbeCancel || relayBusy || relayProbing || relayStarting || relayPreviewTimer) return;      // 再検出で中断した直後・プレビュー開始・探索・設定変更の開き直し・録画開始の途中は、その処理に任せる（二重に開かない）
  if (!relayPreviewExpected && !(st && st.recording)) return;      // まだ一度も表示できていない画面・閉じる途中では、開く処理／後始末に任せる
  const now = Date.now();
  if (st && (st.previewing || st.recording)) {
    relayPreviewRestartFails = 0;
    if (img.style && img.style.display !== 'block') img.style.display = 'block';
    if (!img.naturalWidth || !img.dataset.key || !img.src) {      // 中継側は映像を送っているのに画面側の接続が切れている場合は、表示先を作り直してつなぎ直す（3秒に1回まで）
      if (now - relayPreviewReconnectAt < 3000) return;
      relayPreviewReconnectAt = now;
      img.dataset.key = ''; img.dataset.base = '';
      relayPreviewUI(st);
    } else relayPreviewLayout();                // 回転採用・情報行の伸縮で表示領域が変わっても、その場で合わせ直す
    return;
  }
  // 中継側のプレビュー自体が止まっている（カメラを開き直す途中で終わった・ffmpegが終了した等）。
  // 一度表示できた画面では、録画開始を待たずにプレビューを開き直す。開き直しは10秒間隔・連続3回までとし、
  // カメラが外れている等で開けない場合は案内を出して、ユーザーの「カメラ再検出」に任せる。
  if (!relayPreviewExpected || relayKnownRecording === true) return;
  if (st && st.phase === 'converting') return;
  if (now - relayPreviewRestartAt < 10000 || relayPreviewRestartFails >= 3) return;
  relayPreviewRestartAt = now; relayPreviewRestartFails++;
  relayPreviewStart({ quiet:true }).then(ok => {
    if (ok) { relayPreviewRestartFails = 0; return; }
    if (!$('#relayModal').classList.contains('hidden') && relayPreviewRestartFails >= 3) relayNote('カメラ映像が止まりました。接続を確認して「カメラ再検出」を押してください。');
  }).catch(() => {});
}
function relayFinishRotRedo(){
  if (relayRotRedoWatch) { clearInterval(relayRotRedoWatch); relayRotRedoWatch = 0; }
  if (!relayRotRedoing) { relayEnsurePreviewImage(); return; }      // 終了済みでも、録画前プレビューが消えていたら戻す
  relayRotRedoing = false;
  recSetBusyBlink('#btnRelayRotRedo', false);
  relayButtons();
  relayEnsurePreviewImage();                    // 自動回転が終わった後も録画前プレビューを表示し続ける（2026-12-20 実機報告）
}
async function relayRotTick(){
  try { await relayRotTickBody(); }
  finally {
    if (relayRotRedoing && (relayKnownRecording === true || $('#relayModal').classList.contains('hidden') || (relayRecheckTicks <= 0 && !relayRotBusy))) relayFinishRotRedo();
    relayEnsurePreviewImage();                  // 判定中・判定終了後・探索中も、録画画面が開いている間はプレビューを表示し続ける
  }
}
async function relayRotTickBody(){      // 地面・床を主判定、人物を補助にする（直接録画と同じ判定・採用条件）
  if (relayKnownRecording === true || relayProbing || relayReleased || $('#relayModal').classList.contains('hidden')) return;
  const img = $('#relayPreview');
  if (!img || !img.naturalWidth) { if (relayRecheckTicks > 0) relayRecheckTicks--; relayEnsurePreviewImage(); return; }      // 映像が消えても再確認を進め、プレビューへつなぎ直す
  relayGroundTickN++;
  const recheck = relayRecheckTicks > 0;
  if (recheck) relayRecheckTicks--;
  const gs = recGroundScores(img);
  if (gs) {
    let best = null, bestScore = -1e9, second = -1e9;
    for (const rot of [0, 90, 180, 270]) {
      const sc = gs[rot];
      if (sc > bestScore) { second = bestScore; bestScore = sc; best = rot; }
      else if (sc > second) second = sc;
    }
    const margin = bestScore - second;
    if (best != null && margin >= 0.35) {
      if (relayGroundCand === best) relayGroundCandN++; else { relayGroundCand = best; relayGroundCandN = 1; }
      const need = (relayAutoRot == null || relayAutoRot === best || recheck) ? 3 : (margin >= 0.9 ? 3 : (margin >= 0.55 ? 5 : 8));
      if (relayGroundCandN >= need && relayAutoRot !== best) relayAdoptRot(best, '地面', relayGroundCandN);
      else if (relayAutoRot === best) relayRotSrc = '地面';
      if (relayAutoRot != null && relayAutoRot === best) relayRotState = `向き自動判定：${relayAutoRot}°（地面から）`;
      else if (relayAutoRot != null) relayRotState = `向き自動判定：${relayAutoRot}°（${relayRotSrc || '地面'}から）・変更候補${best}°（差${margin.toFixed(2)}・${Math.min(relayGroundCandN, need)}/${need}回）`;
      else relayRotState = `向き判定中：候補${best}°（地面・差${margin.toFixed(2)}・${Math.min(relayGroundCandN, 3)}/3回）`;
      relayUpdateInfo();
      return;
    }
    relayGroundCandN = Math.max(0, relayGroundCandN - 1); if (!relayGroundCandN) relayGroundCand = null;
    if (relayAutoRot != null && !recheck) { relayRotState = `向き自動判定：${relayAutoRot}°（${relayRotSrc || '地面'}から）`; relayUpdateInfo(); return; }
    relayRotState = relayGroundTickN <= 6
      ? `向き判定中：地面・床を探しています（候補${best}°・差${margin.toFixed(2)}）`
      : `向き自動判定：判定できていません（候補${best}°・差${margin.toFixed(2)}。回転ボタンで合わせてください）`;
    relayUpdateInfo();
  }
  if ((relayAutoRot != null && !recheck) || relayPoseNg || relayRotBusy || (relayGroundTickN > 10 && !recheck)) return;
  relayRotBusy = true;
  try {
    if (!pose) { try { await Promise.race([initPose(), sleep(10000).then(() => { throw new Error('pose init timeout'); })]); } catch (e) { relayPoseNg = true; throw e; } hideOverlay(); }      // 準備が戻らなくても向き判定を止めたままにしない
    let best = null, bestScore = -1, second = -1;
    for (const rot of [0, 90, 180, 270]) {
      const sc = await recPoseScore(rot, img);
      if (sc > bestScore) { second = bestScore; bestScore = sc; best = rot; }
      else if (sc > second) second = sc;
      if (relayKnownRecording === true || $('#relayModal').classList.contains('hidden')) return;
    }
    if (best != null && bestScore >= 2.2 && bestScore - second >= 0.5) {
      if (relayPoseCand === best) relayPoseCandN++; else { relayPoseCand = best; relayPoseCandN = 1; }
      if (relayPoseCandN >= 2) { relayAdoptRot(best, '人物', relayPoseCandN); relayRotState = `向き自動判定：${best}°（人物から）`; }
      else relayRotState = `向き判定中：候補${best}°（人物・${relayPoseCandN}/2回）`;
      relayUpdateInfo();
    }
  } catch (e) {} finally { relayRotBusy = false; }
}
function relayStartRotTimer(){
  if (relayRotTimer) return;
  relayRotTimer = setInterval(relayRotTick, 900);
  relayRotTick();
}
function relayStopRotTimer(){ if (relayRotTimer) { clearInterval(relayRotTimer); relayRotTimer = 0; } }
function relayRedoRot(){      // 向き判定をやり直す。実行中はボタンの点滅とボタン名で示す
  if (relayKnownRecording === true || relayRotRedoing) return;
  relayGroundCand = null; relayGroundCandN = 0; relayPoseCand = null; relayPoseCandN = 0; relayGroundTickN = 0;
  relayRecheckTicks = 10; relayRot = 0; relayRotLabel(); relayPreviewLayout();
  relayRotRedoing = true;
  recSetBusyBlink('#btnRelayRotRedo', true);
  relayRotRedoWaitMs = 0;
  if (relayRotRedoWatch) clearInterval(relayRotRedoWatch);
  relayRotRedoWatch = setInterval(() => {      // 映像が取れない・人物判定が戻らない場合も、探索中を除く15秒でやり直しを終えて操作へ戻す（プレビューは止めない）
    if (!relayRotRedoing) { clearInterval(relayRotRedoWatch); relayRotRedoWatch = 0; return; }
    if (relayProbing) return;                // 最高fps探索中は判定を止めているので数えない
    relayRotRedoWaitMs += 500;
    relayEnsurePreviewImage();
    if (relayRotRedoWaitMs < 15000) return;
    relayRecheckTicks = 0;
    if (relayAutoRot == null) relayRotState = '向き自動判定：判定できていません（時間切れ。回転ボタンで合わせてください）';
    relayFinishRotRedo(); relayUpdateInfo(); relayEnsurePreviewImage();
  }, 500);
  relayStartRotTimer();
}
function relayCycleRot(){      // 手動回転。録画中は固定のため効かせない
  if (relayKnownRecording === true || relayStarting) {
    relayNote('録画中は回転を固定しています。回転を変える場合は、録画を止めてから回転ボタンを押してください。');
    return;
  }
  relayRot = (relayRot + 90) % 360;
  relayRotLabel(); relayPreviewLayout(); relayUpdateInfo(); relayEnsurePreviewImage();
}
function relayResetRotation(){      // 新規オープン・カメラ切替・再検出・カメラ終了後：前回の手動回転と自動判定を持ち越さない（直接録画と同じ）
  relayAutoRot = null; relayRot = 0; relayRotSrc = '';
  relayGroundCand = null; relayGroundCandN = 0; relayPoseCand = null; relayPoseCandN = 0; relayGroundTickN = 0;
  relayRotState = '向き自動判定：判定中…';
  relayRecheckTicks = 0; relayPoseNg = false;
  relayRotLabel(); relayPreviewLayout();
}
function relayCloseModal(release){      // 閉じる／カメラ終了の共通処理。画面は直接録画と同じくすぐ閉じ、保持・解放の確認は裏で行う
  relayKeyStopPending = false;
  if (relayKnownRecording === true || relayStarting) return;
  if (relayBusyKind === 'start' || relayBusyKind === 'stop' || relayBusyKind === 'load') return;
  const back = relayOpenedFromSettings;
  relayOpenedFromSettings = false;
  const gen0 = ++relayOpenGen;                  // 開く処理・探索の途中で閉じたら、その完了で画面やプレビューを復活させない
  relayPreviewExpected = false; relayPreviewRestartFails = 0;      // 閉じたらプレビュー維持の対象から外す（裏で開き直さない）
  if (relayPollTimer) { clearInterval(relayPollTimer); relayPollTimer = 0; }
  relayStopRotTimer(); relayFinishRotRedo(); relayRecheckTicks = 0;
  recSetBusyBlink('#btnRelayProbe', false); recSetBusyBlink('#btnRelayRotRedo', false);
  clearTimeout(relayPreviewTimer); relayPreviewTimer = 0;
  noteImportCancel();                           // 録画せずに閉じた場合はキャンセル扱い（直接録画と同じ。ポップアップで選んだ直後なら次回タップで選択を再表示する）
  if (release) {
    recDoneOnce = false;                        // カメラを完全に終了したら、次回は向き・画角を確認できる録画画面から始める（自動開始しない。直接録画と同じ）
    relayHeld = false; relayReleased = true;
    relayResetRotation(); relayProbeMsg = '';
  }
  $('#relayModal').classList.add('hidden');
  relayPreviewUI({ recording:false, previewing:false });
  if (back) openMenu();
  relayClosePromise = (async () => {
    await relayWaitBusySettle();                // プレビュー開始・探索・接続確認の途中なら終わるのを待ってから保持・解放する
    if (gen0 !== relayOpenGen) return;          // 既に開き直されていたら、新しい画面のプレビューを止めない
    if (relayKnownRecording === true) return;
    if (release) {
      const released = await relayPreviewStop();
      if (released) relaySetStatus('カメラを終了しました。次回開くときは録画画面から始まります。');
      // 解放できなかった場合は relayPreviewStop が状態文に理由を出している（成功表示はしない）
    } else {
      await relayPreviewHold();                 // 保持できたかどうかは relayHeld に反映される（失敗理由は状態文へ）
    }
    relayButtons();
  })();
}
async function relayReleaseCamera(){ relayCloseModal(true); }      // 「カメラ終了」：画面を閉じて完全に解放し、次回は録画画面から（直接録画と同じ）
async function relayStart(){                    // 録画開始：選択中のカメラ・解像度・フレームレート（自動の項目は送らない）で /start を呼ぶ
  if (relayBusy || relayKnownRecording === true) return false;
  if (relayProbing) { relayNote('最高fps探索中です。終わってから録画開始してください。'); return false; }      // 直接録画と同じ
  clearTimeout(relayPreviewTimer); relayPreviewTimer = 0;
  relaySave();
  const body = relayRequestBody();
  body.outputMode = relayEffectiveOutputMode();      // 録画後の表示（MP4変換後表示／MJPEGで処理）を録画開始時に伝える
  // 直接カメラのストリームを保持したままだと,中継プログラム側で
  // カメラを開けない場合があるため、中継録画を始める前に解放する
  // （直接録画中・録画画面を開いている間は触らない）。
  let releasedNote = '';
  if ($('#recModal').classList.contains('hidden') && directReleaseForRelay()) {
    await recSleep(350);      // OS側の解放が間に合わないと中継側で「カメラが見つかりません」になるため少し待つ
    releasedNote = '\n直接カメラの保持を解放しました（次に直接録画を開くときは、カメラの使用許可を求められる場合があります）。';
  }
  relayFrozenRot = relayTotalRot();      // 録画開始後は回転を固定する（直接録画と同じ）
  relayFinishRotRedo(); relayRecheckTicks = 0;
  relayStarting = true; relayRecStartAt = Date.now();      // 開始を押した時点で録画中レイアウトにする（設定画面を挟んで見せない。直接録画と同じ）
  relayBusy = true; relayBusyKind = 'start'; if (!relayRecTickTimer) relayRecTickTimer = setInterval(relayOverlayUI, 500); relayButtons(); relayOverlayUI();
  relaySetStatus('録画開始を依頼しています…');
  const stopPoll = relayProgressPoll('録画開始を依頼しています…（カメラの対応モードを順に試す場合があります）');
  try {
    const started = await relayFetchJson('/start', { method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify(body) }, 120000, '録画開始');      // 中継側は対応モードを順に試すため、30秒では足りない場合がある
    if (!started || started.recording !== true) {
      // 応答が成功でも実際に録画中になっていなければ成功表示にしない。状態で確かめる
      let st = null;
      try { st = await relayFetchJson('/status', null, 8000, '状態の取得'); relayApplyStatus(st); } catch (e) {}
      if (!st || !st.recording) {
        relayFrozenRot = null;
        relaySetStatus('録画を開始できませんでした。中継プログラムの状態を確認してください。' + (st ? '\n' + relayStatusText(st) : ''), true);
        relayNote('録画を開始できませんでした。接続を確認して、もう一度お試しください。');
        return false;
      }
      started.recording = true;
      Object.assign(started, st);
    }
    relayApplyStatus(started);
    const recMismatch = relayOpenedCameraMismatch(started);
    if (recMismatch) relayNote('注意：' + recMismatch + '。このまま録画を続けると違うカメラの映像になります。「停止＆解析」で止めて、「カメラ再検出」から選び直してください。');
    releasePreviousForRecording();      // 録画開始が確定したら前回表示のフレーム列等を解放し、メモリ表示を今回分から始める
    recDoneOnce = true;                         // 実際に録画中であることを確認してから「一回録画した」扱いにする（直接・中継共通）
    relayHeld = false;
    if (!recMismatch) relayNote(`カメラ映像を直接録画しています（回転は${relayFrozenRot}°で固定。高速フレームレートの全コマを残します）。`);
    relaySetStatus('録画を開始しました。終了するときは「停止＆解析」を押すか、キーボードのどのキーを押しても終了できます（終了後は自動で読み込んで解析します）。プレビューと実fps・コマ数は自動で更新されます。' + releasedNote + '\n' + relayStatusText(started));
    return true;
  } catch (e) {
    if (/現在見つかりません/.test(String((e && e.message) || e || '')) && $('#relayCamSel').value && $('#relayCamSel').value !== '__internal__' && !relayDeviceIds.has($('#relayCamSel').value)) relayResetToAuto('選択したカメラは現在見つかりません。カメラ選択を「自動」に戻しました。「カメラ再検出」で一覧を取り直してください。');      // 一覧にあるカメラは選択を保つ（プレビュー開始と同じ）
    // 既に録画中だった場合など、開始できなかった理由を状態で確かめる（同じボタン操作の中だけ）
    try {
      const st = await relayFetchJson('/status', null, 8000, '状態の取得');
      relayApplyStatus(st);
      if (st.recording) {
        releasePreviousForRecording();      // 既に録画中だった場合も前回表示分を解放する
        recDoneOnce = true;
        relaySetStatus('既に録画中でした。終了するときは「停止＆解析」を押すか、キーボードのどのキーを押しても終了できます（終了後は自動で読み込んで解析します）。\n' + relayStatusText(st));
        return true;
      }
    } catch (e2) { /* 状態も取れなければ、元の失敗を案内する */ }
    relayFrozenRot = null;
    relaySetStatus((e && e.message) || String(e), true);
    relayNote('録画を開始できませんでした：' + relayShortError(e));
    return false;
  } finally { stopPoll(); relayBusy = false; relayBusyKind = ''; relayStarting = false; if (relayKnownRecording !== true) relayRecStartAt = 0; relayButtons(); relayOverlayUI();
    if (relayKeyStopPending) { relayKeyStopPending = false; if (relayKnownRecording === true && !recStopPending && !exitAllRequested && !$('#relayModal').classList.contains('hidden')) setTimeout(() => { relayStop(); }, 0); }      // 開始依頼中に押されたキーで、開始確認直後に止める。開始に失敗していたら何もしない
  }
}
function relayLoadGuard(){                      // 読み込みを始められない状態なら、その理由を返す（大きな動画を取得する前に確かめる）
  if (S.busy || S.rtExport) return '書き出し中のため、いまは読み込めません。書き出しが終わってから「最新の録画を読み込む」を押してください。';
  if (intakeBusy || S.restoring) return '動画の読み込み・復元中のため、いまは読み込めません。終わってから「最新の録画を読み込む」を押してください。';
  if ((typeof recMR !== 'undefined' && recMR) || !$('#recModal').classList.contains('hidden')) return '録画画面を開いているため、いまは読み込めません。録画を終えるか画面を閉じてから「最新の録画を読み込む」を押してください。';
  return '';
}

function relayParseFramesBundle(buf, expected){      // /frames/bundle の連結バイナリを切り分ける（各フレーム：uint32LE長さ＋uint32LE ptsMs＋JPEG）
  const u8 = new Uint8Array(buf), dv = new DataView(buf);
  const frames = [], ptsMs = [];
  let off = 0;
  while (off < u8.length) {
    if (off + 8 > u8.length) throw new Error('JPEGフレームの取得データが途中で終わっています。');
    const len = dv.getUint32(off, true), pts = dv.getUint32(off + 4, true);
    off += 8;
    if (!(len > 0) || off + len > u8.length) throw new Error('JPEGフレームの取得データが壊れています。');
    frames.push(new Blob([u8.slice(off, off + len)], { type:'image/jpeg' }));
    ptsMs.push(pts);
    off += len;
    if (expected != null && frames.length > expected + 1) throw new Error('JPEGフレームの取得数が想定より多くなっています。');
  }
  return { frames, ptsMs };
}
async function relayFetchFramesBundle(from, toExcl, ctl){      // to は終端の次（排他）として要求する。終端を含む実装でも不足・余分を補正する
  const base = relayBase();
  const fetchBundle = async (f, t) => {
    const res = await fetch(base + '/frames/bundle?from=' + f + '&to=' + t, Object.assign({ cache:'no-store' }, ctl ? { signal:ctl.signal } : {}));
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      let msg = '';
      try { const d = JSON.parse(txt); msg = d && (d.error || d.message) ? String(d.error || d.message) : ''; } catch (e) { msg = txt.length <= 200 ? txt.trim() : ''; }
      const err = new Error('JPEGフレームを取得できませんでした（HTTP ' + res.status + '）。' + (msg ? '\n中継プログラムの応答：' + msg : ''));
      err.relayMsg = true; err.httpStatus = res.status; throw err;
    }
    return res.arrayBuffer();
  };
  let parsed;
  try {
    parsed = relayParseFramesBundle(await fetchBundle(from, toExcl), toExcl - from);
  } catch (e) {
    // 終端を含む実装で to=総数 が範囲外になる場合だけ、終端を1つ戻して取り直す
    if (e && e.httpStatus && toExcl > from) parsed = relayParseFramesBundle(await fetchBundle(from, toExcl - 1), toExcl - from);
    else throw e;
  }
  const expected = toExcl - from;
  if (parsed.frames.length === expected + 1) {      // 終端を含む実装：余分な最後の1コマは次の束で取る
    parsed.frames.length = expected; parsed.ptsMs.length = expected;
  } else if (parsed.frames.length === expected - 1 && expected > 1) {
    // 終端を含む実装で最後の1コマが不足した場合：個別取得で補う
    const i = toExcl - 1;
    const res = await fetch(base + '/frames/' + i + '.jpg', Object.assign({ cache:'no-store' }, ctl ? { signal:ctl.signal } : {}));
    if (!res.ok) { const err = new Error('JPEGフレームを取得できませんでした（HTTP ' + res.status + '）。'); err.relayMsg = true; throw err; }
    parsed.frames.push(await res.blob());
    parsed.ptsMs.push(null);      // ptsはmeta側を使う
  }
  if (parsed.frames.length !== expected) {
    const err = new Error('JPEGフレームの取得数が合いませんでした（' + parsed.frames.length + ' / ' + expected + ' コマ）。「最新の録画を読み込む」で読み込み直してください。');
    err.relayMsg = true; throw err;
  }
  return parsed;
}
const MJPEG_TAIL_SEC = 20;      // MJPEGで処理：まず最後のこの秒数だけを取得して解析する（録画が長くても取得量・解析量を末尾基準で一定にするため。スイングがこの窓に収まらなければ前に広げて取り直す）
function mjpegTailStartIndex(meta, tailSec){      // 末尾 tailSec 秒の先頭フレーム番号。pts が無ければ fps から推定する
  const total = Math.max(0, Math.floor(+meta.frameCount) || 0);
  if (!total) return 0;
  const pts = Array.isArray(meta.ptsMs) && meta.ptsMs.length === total ? meta.ptsMs : null;
  if (pts && isFinite(+pts[total - 1])) {
    const fromMs = +pts[total - 1] - tailSec * 1000;
    let lo = 0, hi = total - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (+pts[mid] < fromMs) lo = mid + 1; else hi = mid; }
    return lo;
  }
  const fps = meta.actualFps > 0 ? +meta.actualFps : (meta.fps > 0 ? +meta.fps : 30);
  return Math.max(0, total - Math.ceil(tailSec * fps));
}
async function relayDiscardMjpeg(name, frameCount, keepFromIndex){      // 本体が破棄した古いフレームは中継側でも破棄する（2026-12-24 ユーザー依頼「録画を破棄した分は中継側でも保持する必要はない」「中継側で破棄しなければメモリは解放できません」）。原本MKVを保持範囲だけに切り詰め、中継の索引キャッシュも解放させる。失敗しても表示中の解析結果には影響しない（古い中継では未対応のため、その場合は原本が残るだけ）
  if (!(keepFromIndex > 0)) return null;
  try {
    const r = await relayFetchJson('/frames/discard', {
      method:'POST', headers:{ 'Content-Type':'application/json' },
      body: JSON.stringify({ name, frameCount, keepFromIndex })
    }, 120000, '破棄分の削除');
    return r;
  } catch (e) {
    console.warn('中継側の破棄に失敗しました（原本は残っています）', e);
    return null;
  }
}
async function relayDoLoadMjpeg(st, fromStop, gen){      // MJPEGで処理：meta＋bundleでフレーム列を取得し、共通の解析尾部へ渡す
  if (intakeIsCancelled(gen)) return false;
  const guard = relayLoadGuard();
  if (guard) {
    relaySetStatus(guard, true);
    if (fromStop) { const err = new Error(guard); err.relayMsg = true; throw err; }
    return false;
  }
  const base = relayBase();
  const ctl = ('AbortController' in window) ? new AbortController() : null;
  relayLoadCtl = ctl;      // 「設定」での中断では取得だけ止める（録画は中継側に残る）
  const progress = (done, total) => {
    const txt = 'JPEGフレーム取得中 ' + done + '/' + total;
    if (fromStop && recStopPending) recUpdateAnalysisWait('録画を終了しました。' + txt + '。取得でき次第、画像認識（解析）へ進みます。');
    setPhase(txt, total > 0 ? done / total : 0, '中継プログラムからJPEGフレームを取得しています。');
  };
  try {
    progress(0, 0);
    const metaRes = await fetch(base + '/frames/meta', Object.assign({ cache:'no-store' }, ctl ? { signal:ctl.signal } : {}));
    const metaTxt = await metaRes.text();
    let meta = null;
    try { meta = metaTxt ? JSON.parse(metaTxt) : null; } catch (e) { meta = null; }
    if (!metaRes.ok || !meta || typeof meta !== 'object') {
      const msg = meta && (meta.error || meta.message) ? String(meta.error || meta.message) : (metaTxt && metaTxt.length <= 200 ? metaTxt.trim() : '');
      const err = new Error('JPEGフレームの情報を取得できませんでした（HTTP ' + metaRes.status + '）。' + (msg ? '\n中継プログラムの応答：' + msg : '') + '\n「接続確認（状態更新）」で最新の録画があるか確認してください。');
      err.relayMsg = true; throw err;
    }
    const total = Math.floor(+meta.frameCount) || 0;
    if (!(total > 0) || !(+meta.width > 0) || !(+meta.height > 0)) {
      const err = new Error('JPEGフレームがありませんでした。中継プログラム側で録画が正常に終わっているか確認してください。');
      err.relayMsg = true; throw err;
    }
    /* 取得範囲は末尾基準で決める（2026-12-24：「MJPEGなのでフレーム単位で
       画像があるので、後ろからでもコーデックでの処理はmp4よりは軽いはず」。
       従来はメモリ上限（推定の約40%）に収まる限り全フレームを取得してから
       解析していたため、後ろから探索しても取得・保持・登録が録画全体に
       比例していた）。まず最後の約20秒だけを取得して解析し、スイングが
       窓に収まらない（見つからない／構えの文脈が窓の先頭で切れる）場合だけ
       窓を倍に広げて、不足分だけを追加取得して解析し直す。メモリ上限の
       破棄（約40%）は従来どおりで、それより前は取得しない。
       解析が終わったら、保持しなかった古い分は中継側でも破棄する
       （relayDiscardMjpeg。原本MKVの切り詰めと索引解放） */
    const memPlan = mjpegKeepPlan(meta);
    const memStart = memPlan.startIndex;
    const name = String(meta.name || relayLatestName(st) || 'relay-recording.mp4');
    const metaPts = Array.isArray(meta.ptsMs) ? meta.ptsMs : [];
    let tailSec = MJPEG_TAIL_SEC;
    let frames = [], ptsMs = [], fetchedFrom = total;      // 取得済み範囲は [fetchedFrom, total)。窓を広げるときは不足分だけ前に足す
    while (true) {
      const startIdx = Math.max(memStart, mjpegTailStartIndex(meta, tailSec));
      const keepTotal = total - startIdx;
      if (startIdx < fetchedFrom) {
        const addTotal = fetchedFrom - startIdx;
        const addFrames = new Array(addTotal), addPts = new Array(addTotal);
        let done = 0;
        progress(0, addTotal);
        const chunk = 240;
        const ranges = [];
        for (let f = startIdx; f < fetchedFrom; f += chunk) ranges.push([f, Math.min(fetchedFrom, f + chunk)]);
        let nextRange = 0, loadFailed = null;
        const worker = async () => {
          while (nextRange < ranges.length && !loadFailed) {
            if (intakeIsCancelled(gen)) return;
            const [f, t] = ranges[nextRange++];
            let parsed;
            try { parsed = await relayFetchFramesBundle(f, t, ctl); }
            catch (e) {
              if (!loadFailed) loadFailed = e;
              if (ctl) { try { ctl.abort(); } catch (e2) {} }      // 片方が失敗したらもう片方の取得も止める（不要な通信・進捗表示を残さない）
              return;
            }
            for (let i = 0; i < parsed.frames.length; i++) {
              addFrames[f - startIdx + i] = parsed.frames[i];
              addPts[f - startIdx + i] = parsed.ptsMs[i] != null ? parsed.ptsMs[i] : (metaPts[f + i] != null ? metaPts[f + i] : null);
            }
            done += parsed.frames.length;
            if (!loadFailed && !intakeIsCancelled(gen)) progress(done, addTotal);
          }
        };
        await Promise.all([worker(), worker()]);      // 並行2本で取得する
        if (loadFailed && !intakeIsCancelled(gen)) throw loadFailed;
        if (intakeIsCancelled(gen)) return false;      // 取得中に中断：設定を閉じたり読み込んだりしない
        if (exitAllRequested) return false;
        for (let i = 0; i < addTotal; i++) {
          if (!addFrames[i] || !addFrames[i].size) {
            const err = new Error('JPEGフレームの取得が途中で終わりました（' + (startIdx + i) + ' コマ目）。「最新の録画を読み込む」で読み込み直してください。');
            err.relayMsg = true; throw err;
          }
          if (addPts[i] == null) addPts[i] = metaPts[startIdx + i] != null ? metaPts[startIdx + i] : (meta.fps > 0 ? Math.round((startIdx + i) * 1000 / meta.fps) : (startIdx + i) * 33);
        }
        frames = addFrames.concat(frames);
        ptsMs = addPts.concat(ptsMs);
        fetchedFrom = startIdx;
      }
      const canExpand = startIdx > memStart;
      const keepBytes = frames.reduce((a, b) => a + b.size, 0);
      const tailSecShown = (metaPts.length === total && total > 1)
        ? Math.max(1, Math.round((metaPts[total - 1] - metaPts[startIdx]) / 1000))
        : Math.max(1, Math.round(tailSec));
      const tailNote = startIdx > 0
        ? '録画が長いため、まず最後の約' + tailSecShown + '秒だけを取得して解析します（それより前は解析後に破棄します）。'
        : '';
      const discardNote = memStart > 0 ? mjpegDiscardNote(memPlan) : '';
      relaySetStatus('最新の録画「' + name + '」（JPEG ' + keepTotal.toLocaleString('ja-JP') + ' フレーム、' + relayFmtSize(keepBytes) + '）を読み込みます。解析を開始します。' + (tailNote ? '\n' + tailNote : '') + (discardNote ? '\n' + discardNote : ''));
      relayPreviewExpected = false; relayPreviewRestartFails = 0;
      if (relayPollTimer) { clearInterval(relayPollTimer); relayPollTimer = 0; }
      relayStopRotTimer(); relayFinishRotRedo();
      if (fromStop) relayHeld = true;
      relayOpenedFromSettings = false;
      $('#relayModal').classList.add('hidden');
      closeMenu();
      noteImportUsed('rec');
      setAnalysisCancelNote('', null);
      recUpdateAnalysisWait('JPEGフレームを取得しました（' + keepTotal.toLocaleString('ja-JP') + ' フレーム）。' + (tailNote || discardNote) + '画像認識（解析）へ進みます。');
      recEndAnalysisWait();
      // 保持範囲に合わせてmetaも末尾だけにする（索引全体をメモリに残さない。時刻は保持開始を0として扱う）
      const keepMeta = Object.assign({}, meta, {
        frameCount: keepTotal, totalBytes: keepBytes,
        durationSec: (metaPts.length === total && total > 1)
          ? Math.max(0, (metaPts[total - 1] - metaPts[startIdx]) / 1000) + 1 / Math.max(1, meta.actualFps || meta.fps || 30)
          : meta.durationSec,
        ptsMs: Array.isArray(meta.ptsMs) ? meta.ptsMs.slice(startIdx) : meta.ptsMs,
        sizes: Array.isArray(meta.sizes) ? meta.sizes.slice(startIdx) : meta.sizes,
        discard: memStart > 0 ? memPlan : null,
        tailNote
      });
      const result = {};
      await handleMjpegFrames(keepMeta, frames, ptsMs, {
        keep:S.recMode === 'keep', fromRecording:true, gen, name, result,
        suppressError: canExpand      // 窓を広げて再試行できる間は、スイング未検出をエラー表示しない
      });
      if (intakeIsCancelled(gen) || exitAllRequested) return false;
      if (!result.ok) {
        if (canExpand && result.error && result.error.gsaSwingNotFound) { tailSec *= 2; continue; }      // スイングが窓の外：窓を倍に広げて不足分だけ取得し直す
        return true;      // エラー表示は解析側で済んでいる
      }
      // 構えの文脈が窓の先頭で切れている場合は、補助線・ワンスイング範囲の
      // 精度を落とさないよう、窓を広げて解析し直す（動き出し t0 が
      // パス2窓の開始余白 1.2+0.4*sf より窓先頭に近い場合）
      if (canExpand && result.t0 != null && result.t0 < Math.max(1.0, 1.2 + 0.4 * (result.sf || 1))) { tailSec *= 2; continue; }
      // 保持しなかった古い分（末尾先行で取得しなかった分＋メモリ破棄分）は
      // 中継側でも破棄し、原本と索引のメモリを解放する。本体側でさらに
      // 破棄された場合は、その分も含めた保持開始位置を渡す
      const keptCount = (S.src && S.src.kind === 'mjpeg' && Array.isArray(S.src.frames)) ? S.src.frames.length : keepTotal;
      const finalStart = startIdx + Math.max(0, keepTotal - keptCount);
      if (finalStart > 0) {
        const discarded = await relayDiscardMjpeg(name, total, finalStart);
        if (discarded && discarded.ok) {
          relaySetStatus('最新の録画「' + name + '」を解析しました。保持しなかった古い' + Number(discarded.discardedFrames || finalStart).toLocaleString('ja-JP') + 'コマは中継プログラム側でも破棄し、メモリを解放しました。');
        }
      }
      return true;
    }
  } catch (e) {
    if (intakeIsCancelled(gen)) return false;
    if (e && e.relayMsg) throw e;
    throw relayNetError(e, base, 'JPEGフレームの取得');
  } finally {
    if (relayLoadCtl === ctl) relayLoadCtl = null;
  }
}
async function relayDoLoad(st, fromStop, useTail, gen){          // /latest（長い録画の末尾先行時は /tail）を取得して通常の読み込み処理へ渡す（呼び出し側で relayBusy を保持していること）
  const outputMode = (st && (st.outputMode || st.latestKind)) || null;      // 分岐は設定値でなく /status・/stop 応答を正とする
  if (outputMode === 'mjpeg') return relayDoLoadMjpeg(st, fromStop, gen);
  if (intakeIsCancelled(gen)) return false;      // 中断済み：取得も読み込みもしない（録画は中継側に残る）
  const guard = relayLoadGuard();
  if (guard) {
    relaySetStatus(guard, true);
    if (fromStop) { const err = new Error(guard); err.relayMsg = true; throw err; }      // 停止直後は録画画面を離れて解析準備の画面にいるため、黙って戻るとその画面のまま固まる。relayStop の失敗処理へ渡す
    return false;
  }
  if (fromStop && recStopPending) recUpdateAnalysisWait(useTail ? '録画を終了しました。変換が終わった最後の約30秒を中継プログラムから取得しています。取得でき次第、動画を読み込んで画像認識（解析）へ進みます（全体の変換は裏で続いています）。' : '録画を終了しました。MP4への変換が終わり、変換した動画を中継プログラムから取得しています。取得でき次第、動画を読み込んで画像認識（解析）へ進みます。');
  const base = relayBase();
  const ctl = ('AbortController' in window) ? new AbortController() : null;
  relayLoadCtl = ctl;                           // 「設定」での中断では取得だけ止める（変換・録画ファイルには触らない）
  const timer = ctl ? setTimeout(() => ctl.abort(), 600000) : 0;      // 大きな録画でも取得できるよう長めに待つ
  let blob = null, dispName = '';
  try {
    const res = await fetch(base + (useTail ? '/tail' : '/latest'), Object.assign({ cache:'no-store' }, ctl ? { signal:ctl.signal } : {}));
    const ctype = (res.headers.get('Content-Type') || '').toLowerCase();
    if (!res.ok || ctype.includes('application/json')) {
      const txt = await res.text();
      let msg = '';
      try { const d = JSON.parse(txt); msg = d && (d.error || d.message) ? String(d.error || d.message) : ''; } catch (e) { msg = txt.length <= 200 ? txt.trim() : ''; }
      const err = new Error('最新の録画を取得できませんでした（HTTP ' + res.status + '）。' + (msg ? '\n中継プログラムの応答：' + msg : '') + '\nまだ録画が無いか、変換が終わっていない可能性があります。「接続確認（状態更新）」で最新の録画があるか確認してください。');
      err.relayMsg = true; throw err;
    }
    const disp = res.headers.get('Content-Disposition') || '';
    const mStar = /filename\*=UTF-8''([^;]+)/i.exec(disp), mPlain = /filename="?([^";]+)"?/i.exec(disp);
    try { dispName = mStar ? decodeURIComponent(mStar[1]) : (mPlain ? mPlain[1] : ''); } catch (e) { dispName = mPlain ? mPlain[1] : ''; }
    blob = await res.blob();
  } catch (e) {
    if (e && e.relayMsg) throw e;
    throw relayNetError(e, base, '最新の録画の取得');
  } finally { clearTimeout(timer); if (relayLoadCtl === ctl) relayLoadCtl = null; }
  if (intakeIsCancelled(gen)) return false;      // 取得中に中断：設定を閉じたり読み込んだりしない
  if (!blob || !blob.size) {
    const err = new Error('最新の録画が空でした。中継プログラム側で録画・変換が正常に終わっているか確認し、「接続確認（状態更新）」で状態を見てください。');
    err.relayMsg = true; throw err;
  }
  let name = relayLatestName(st) || dispName.split(/[\\/]/).pop().trim();
  if (!name) {
    const d = new Date(), p = n => String(n).padStart(2, '0');
    name = 'relay-' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds()) + '.mp4';
  }
  if (!/\.[a-zA-Z0-9]+$/.test(name)) name += '.mp4';
  const file = new File([blob], name, { type: blob.type && blob.type.startsWith('video/') ? blob.type : 'video/mp4' });
  const knownFps = st && st.actualFps > 0 ? st.actualFps : (st && st.fps > 0 ? st.fps : undefined);      // 録画時の実fpsを引き継ぐ（直接録画と同じ扱い。コンテナから読めればそちらが優先される）
  relaySetStatus(useTail
    ? '録画が長いため、まず最後の約30秒（「' + name + '」の末尾、' + relayFmtSize(blob.size) + '）を読み込んで解析します。全体の変換は裏で続いています。終わったら設定の「最新の録画を読み込む」で全体を読み込めます。'
    : '最新の録画「' + name + '」（' + relayFmtSize(blob.size) + '）を読み込みます。解析を開始します。');
  relayPreviewExpected = false; relayPreviewRestartFails = 0;      // 録画を終えて読み込みへ進んだら、プレビュー維持の対象から外す
  if (relayPollTimer) { clearInterval(relayPollTimer); relayPollTimer = 0; }
  relayStopRotTimer(); relayFinishRotRedo();
  if (fromStop) relayHeld = true;               // 録画を終えたらカメラは保持扱い（直接録画の finishRec と同じ。次回は設定・回転を引き継ぐ）
  relayOpenedFromSettings = false;              // 録画を終えたら設定へは戻らず、通常の読み込みへ進む（直接録画と同じ）
  $('#relayModal').classList.add('hidden');
  closeMenu();
  noteImportUsed('rec');                        // 録画を行った後は、次回の「動画取り込み」で選択を出さず直接録画にする（設定「録画設定」から録画した場合も含む。直接録画と同じ）
  setAnalysisCancelNote('', null);              // 読み込みへ進むので前回の中断案内は消す
  recUpdateAnalysisWait('変換した動画を取得しました（約' + Math.max(1, Math.round(blob.size / 1048576)) + ' MB）。動画を読み込んで、画像認識（解析）へ進みます。');
  recEndAnalysisWait();                         // ここから通常の読み込み進捗表示（録画した動画を読み込み中…→形式確認→fps判定→姿勢推定の準備→解析）がそのまま続く。内部カメラ撮影時と同じ処理・同じ表示
  handleFile(file, { keep:S.recMode === 'keep', knownFps, fromRecording:true, gen });      // 通常録画／継続録画の設定に従う（継続録画では補助線を維持）
  return true;
}
let relayFullPollTimer = 0;
function relayFullConvertPoll(){                // 末尾先行後の全体変換が終わったら知らせる（表示中の映像は切り替えない）
  if (relayFullPollTimer) return;
  relayFullPollTimer = setInterval(async () => {
    try {
      const st = await relayFetchJson('/status', null, 8000, '状態の取得');
      relayLastStatus = st;
      if (!st.fullConverting) {
        clearInterval(relayFullPollTimer); relayFullPollTimer = 0;
        relaySetStatus(st.error
          ? '全体の変換に失敗しました（' + st.error + '）。表示中の最後の約30秒と、原本は残っています。'
          : '全体の変換が終わりました。設定の「最新の録画を読み込む」で全体を読み込めます（いま表示中の最後の約30秒はそのまま再生・書き出しできます）。\n' + relayStatusText(st), !!st.error);
      }
    } catch (e) { clearInterval(relayFullPollTimer); relayFullPollTimer = 0; }      // 中継が終了したら見張りも終わる
  }, 3000);
}
async function relayLoad(){                     // 「最新の録画を読み込む」単独の読み込み
  if (relayBusy) return;
  if (recStopPending || (typeof intakeBusy !== 'undefined' && intakeBusy) || S.busy || S.rtExport || S.restoring) { relaySetStatus(relayLoadGuard() || 'いまは読み込めません。終わってから「最新の録画を読み込む」を押してください。', true); return; }      // 進行中の解析を世代で無効化しない
  relaySave();
  const gen = beginIntakeGen(); relayLoadGen = gen;
  relayBusy = true; relayBusyKind = 'load'; relayButtons();
  relaySetStatus('中継プログラムの状態を確認しています…');
  let handedOff = false;
  try {
    const st = await relayFetchJson('/status', null, 8000, '状態の取得');
    if (intakeIsCancelled(gen)) { relaySetStatus('解析を中断しました。「最新の録画を読み込む」で読み込み直せます。'); return; }
    relayApplyStatus(st);
    if (st.recording) { relaySetStatus('いま録画中です。録画中の動画はまだ読み込めません。「停止＆解析」を押すと、終了後に自動で読み込んで解析します。\n' + relayStatusText(st), true); return; }
    if (st.latestKind !== 'mjpeg' && !relayLatestName(st) && !(st.latest && typeof st.latest === 'object')) { relaySetStatus('まだ録画がありません。「録画開始」で録画してからお試しください。\n' + relayStatusText(st), true); return; }
    const useTail = st.latestKind !== 'mjpeg' && !!(st.fullConverting && st.tail);      // 全体変換中は前の録画ではなく、いまの録画の末尾先行分を読み込む。JPEG方式では末尾先行を使わない
    relaySetStatus((st.latestKind === 'mjpeg' ? '最新の録画（JPEGフレーム）を取得しています…\n' : useTail ? '全体の変換中です。まず最後の約30秒を取得しています…\n' : '最新の録画を取得しています…\n') + relayStatusText(st));
    handedOff = await relayDoLoad(st, false, useTail, gen);
    if (!handedOff && intakeIsCancelled(gen)) { relaySetStatus('解析を中断しました。「最新の録画を読み込む」で読み込み直せます。'); return; }
    if (useTail && handedOff) relayFullConvertPoll();
  } catch (e) {
    if (intakeIsCancelled(gen)) relaySetStatus('解析を中断しました。録画は中継プログラム側に残っています。「最新の録画を読み込む」で読み込み直せます。');
    else relaySetStatus((e && e.message) || String(e), true);
  } finally { relayBusy = false; relayBusyKind = ''; relayLoadGen = 0; if (!handedOff) endIntakeGen(gen); relayButtons(); }
}
function relayRestoreRecordingScreen(note){     // 停止に失敗して中継側でまだ録画中の場合だけ、録画画面へ戻して「停止＆解析」を押し直せるようにする
  recEndAnalysisWait(); endIntakeGen(recStopGen); hideOverlay();
  $('#relayModal').classList.remove('hidden');
  relayPreviewExpected = true;
  relayAutoPoll(); relayButtons(); relayOverlayUI();
  if (note) relayNote(note);
}
async function relayStop(){                     // 録画終了：押した直後に録画画面を離れて解析準備の画面へ切り替え、/stop（長い録画は末尾先行分まで）→ 状態確認 → 自動で読み込む（全体変換は裏で続く。2026-12-21 ユーザー依頼）
  if (relayBusy || recStopPending) return;
  relaySave();
  relayBusy = true; relayBusyKind = 'stop'; relayButtons();
  $('#relayModal').classList.add('hidden');     // 変換の完了を待たず、まず録画画面から離れる
  if (relayPollTimer) { clearInterval(relayPollTimer); relayPollTimer = 0; }
  relayStopRotTimer(); relayFinishRotRedo(); relayPreviewExpected = false;
  const mjpegHint = typeof relayLastStatus !== 'undefined' && relayLastStatus && (relayLastStatus.outputMode === 'mjpeg' || relayLastStatus.latestKind === 'mjpeg');
  recShowAnalysisWait(mjpegHint
    ? '録画を終了しました。中継プログラムがJPEGフレームを準備しています。終わり次第、JPEGフレームを取得して画像認識（解析）へ進みます。'
    : '録画を終了しました。中継プログラムが録画をMP4へ変換しています（録画の長さによっては時間がかかります）。終わり次第、動画を取得して読み込み、画像認識（解析）へ進みます。');
  const gen = recStopGen; relayStopGen = gen;
  relaySetStatus(mjpegHint ? '録画を終了し、JPEGフレームを準備しています…' : '録画を終了し、変換しています…（録画の長さによっては時間がかかります）');
  const stopPoll = relayProgressPoll(mjpegHint ? '録画を終了し、JPEGフレームを準備しています…' : '録画を終了し、変換しています…（録画の長さによっては時間がかかります）', gen);
  try {
    const stopped = await relayFetchJson('/stop', { method:'POST', headers:{ 'Content-Type':'application/json' }, body:'{}' }, 600000, '停止＆解析');
    let st = stopped && typeof stopped === 'object' ? stopped : null;
    try { const cur = await relayFetchJson('/status', null, 8000, '状態の取得'); relayApplyStatus(cur); st = cur; } catch (e) { if (st) relayApplyStatus(st); }
    if (st && stopped) {      // 停止・読み込みの分岐は /stop・/status 応答の outputMode / latestKind を正とする
      if (!st.outputMode && stopped.outputMode) st.outputMode = stopped.outputMode;
      if (!st.latestKind && stopped.latestKind) st.latestKind = stopped.latestKind;
      if (stopped.outputMode) st.outputMode = stopped.outputMode;
      if (stopped.latestKind) st.latestKind = stopped.latestKind;
    }
    if (st && st.recording) {                   // 停止応答が成功でも録画中なら成功表示・読み込みをしない
      relaySetStatus('録画を終了できませんでした。中継プログラムではまだ録画中です。もう一度「停止＆解析」を押してください。\n' + relayStatusText(st), true);
      relayRestoreRecordingScreen('録画を終了できませんでした。中継プログラムではまだ録画中です。もう一度「停止＆解析」を押してください。');
      return;
    }
    relayKnownRecording = false; relayButtons();
    noteImportUsed('rec');                      // 録画を終えた時点で、次回取り込みの記憶に残す（読み込みが後で失敗しても録画自体は行われている）
    if (exitAllRequested) { recEndAnalysisWait(); endIntakeGen(gen); hideOverlay(); return; }      // 「アプリ終了」中は変換済みファイルを残すだけで、読み込み・解析へは進まない
    if (intakeIsCancelled(gen)) {               // 変換中に「設定」で中断：変換・保存は終わっている。自動読み込みせず、設定から読み込める状態にする（画面・設定を上書きしない）
      relayHeld = true; if ($('#relayModal').classList.contains('hidden')) relayOpenedFromSettings = false;
      const useTail0 = !(st && (st.outputMode === 'mjpeg' || st.latestKind === 'mjpeg')) && !!((stopped && stopped.tailFirst) || (st && st.fullConverting && st.tail));
      relaySetStatus(useTail0
        ? '解析を中断しました。全体の変換は裏で続いています。終わったら「最新の録画を読み込む」で全体を読み込めます（最後の約30秒も同じボタンで読み込めます）。'
        : '解析を中断しました。変換・保存は終わっています。「最新の録画を読み込む」で読み込めます。' + (st ? '\n' + relayStatusText(st) : ''));
      if (useTail0) relayFullConvertPoll();
      endIntakeGen(gen);
      return;
    }
    const useTail = !(st && (st.outputMode === 'mjpeg' || st.latestKind === 'mjpeg')) && !!((stopped && stopped.tailFirst) || (st && st.fullConverting && st.tail));
    relaySetStatus(useTail
      ? '録画を終了しました。録画が長いため、まず最後の約30秒を読み込んで解析します。全体の変換は裏で続いています。'
      : '録画を終了しました。最新の録画を読み込みます…' + (st ? '\n' + relayStatusText(st) : ''));
    const loaded = await relayDoLoad(st, true, useTail, gen);
    if (!loaded && intakeIsCancelled(gen)) {      // 取得中に「設定」で中断：エラー画面で上書きせず、設定から読み込める状態にする
      relayHeld = true;
      relaySetStatus('解析を中断しました。録画は中継プログラム側に残っています。「最新の録画を読み込む」で読み込めます。' + (st ? '\n' + relayStatusText(st) : ''));
      endIntakeGen(gen);
      return;
    }
    if (!loaded) throw new Error('最新の録画を読み込めませんでした。設定の「最新の録画を読み込む」で読み込める場合があります。');
    if (useTail) relayFullConvertPoll();      // 全体変換の完了を待って知らせる（表示中の末尾はそのまま再生できる）
  } catch (e) {
    if (exitAllRequested) { recEndAnalysisWait(); endIntakeGen(gen); hideOverlay(); return; }      // 終了処理中は終了画面に任せる（解析準備の表示を残さない）
    // 停止に失敗した場合は状態を確かめ、録画が続いているのかを案内する（古い録画を誤って読み込まないため自動読み込みはしない）
    try {
      const st = await relayFetchJson('/status', null, 8000, '状態の取得');
      relayApplyStatus(st);
      const msg = ((e && e.message) || String(e)) + '\n' + (st.recording
        ? '中継プログラムではまだ録画中です。もう一度「停止＆解析」を押してください。'
        : '中継プログラムでは録画していません。変換が終わっていれば、設定の「最新の録画を読み込む」で読み込めます。');
      if (intakeIsCancelled(gen) && !st.recording) {      // 中断後の失敗：設定・画面を上書きせず、設定欄にだけ残す
        relayHeld = true;
        relaySetStatus('解析を中断しました。' + msg + '\n' + relayStatusText(st), true);
        endIntakeGen(gen);
        return;
      }
      relaySetStatus(msg + '\n' + relayStatusText(st), true);
      if (st.recording) relayRestoreRecordingScreen(msg);      // まだ録画中なら録画画面へ戻して停止を押し直せるようにする（中断していても録画が続いていることは知らせる）
      else recFailAnalysisWait(msg);            // 録画が終わっている場合は解析準備の画面に残さず、理由と次の操作を出す
    } catch (e2) {
      const msg = ((e && e.message) || String(e)) + '\n変換が続いている場合は、しばらく待ってから設定の「接続確認（状態更新）」で状態を確認し、「最新の録画を読み込む」を押してください。';
      relaySetStatus(msg, true);
      if (intakeIsCancelled(gen)) { endIntakeGen(gen); return; }      // 中断後は解析準備のエラー画面を出さない
      recFailAnalysisWait(msg);
    }
  } finally { stopPoll(); relayBusy = false; relayBusyKind = ''; relayStopGen = 0; relayButtons(); }
}
/* ================= 録画中のキー操作で停止＆解析（2026-12-24 ユーザー依頼） =================
   録画中はキーボードのどのキーを押しても、「停止＆解析」ボタンとまったく同じ
   経路（直接録画は stopRec、中継録画は relayStop）で録画を止めて画像認識
   （解析）へ進む。録画前（プレビュー／カメラ設定中）・動画表示中・解析準備中
   では何もしないので、コマ送り（N/V 等）や Esc の既存のキー操作は変わらない。
   受付範囲は原則すべて（文字・数字・記号・スペース・Enter・矢印・Esc・
   ファンクションキー・Delete 等。Shift／Ctrl／Alt／Meta との組み合わせも、
   主キー側で受け付ける）。例外は次のものだけ：
   - 修飾キー単独（Shift／Control／Alt／Meta／AltGraph／CapsLock／NumLock／
     ScrollLock／Fn 等）：組み合わせ操作の途中で止まってしまい、Ctrl+R 等の
     後続キーで再読み込み・終了が起きる恐れがあるため。組み合わせの主キーを
     押した時点で止まる。
   - IME 変換中（isComposing／key='Process'／keyCode 229）と Dead キー、
     Unidentified：文字入力の途中・判定不能なキーで止めないため。
   - 長押しの自動リピート（repeat）：二重停止・二重解析を防ぐ。停止に失敗して
     録画画面へ戻った場合は、キーを離して押し直せば再試行できる。
   入力欄・選択欄にフォーカスが残っていても受け付ける（録画中はそれらが隠れて
   いるため、フォーカスの残りでキー停止が効かなくなる方が困る）。
   受け付けたキーは preventDefault と伝播停止で、ボタンへのフォーカス経由の
   二重実行・スペースでの再生切替・F5 再読み込み等の既定動作を止める。
   ただし OS／ブラウザが予約している組み合わせ（Cmd+Q、Ctrl+W 等）はページ側
   では止められない場合がある。
   中継録画の開始依頼中（録画中レイアウトだが開始確認前）に押された場合は
   relayKeyStopPending に保留し、開始が確認できた直後に止める。 */
const REC_KEY_STOP_EXCLUDED = new Set(['Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'NumLock', 'ScrollLock', 'Fn', 'FnLock', 'Dead', 'Process', 'Unidentified']);
window.addEventListener('keydown', e => {
  if (e.repeat || e.isComposing || e.keyCode === 229 || !e.key || REC_KEY_STOP_EXCLUDED.has(e.key)) return;
  if (exitAllRequested || recStopPending || relayStopCancelled()) return;      // アプリ終了中・停止直後の解析準備中は割り込ませない（連打・長押しでも二重に止めない）。変換中に解析だけ中断した状態は録画中ではないので、ESC等の既存キーへ渡す
  const directRec = !!recMR && recMR.state === 'recording' && !$('#recModal').classList.contains('hidden');
  const relayRec = relayKnownRecording === true && !$('#relayModal').classList.contains('hidden');
  const relayStartWait = relayStarting && !$('#relayModal').classList.contains('hidden');
  if (!directRec && !relayRec && !relayStartWait) return;      // 録画中以外では何もしない（既存のキー操作にそのまま渡す）
  e.preventDefault();
  e.stopPropagation();      // 既存のキー処理（Esc・コマ送り等）やフォーカス中のボタン実行と二重に働かせない
  if (directRec) { stopRec(); return; }      // 「停止＆解析」ボタンと同じ経路
  if (relayRec && !relayBusy) { relayStop(); return; }      // 同上。通信中（停止・変換等）の二重実行は relayStop 側でも防ぐ
  if (relayStartWait || relayBusyKind === 'start') relayKeyStopPending = true;      // 中継の開始依頼中：開始確認後に止める（それ以外の通信中は保留を残さない）
}, true);      // キャプチャ段階で受け、他のキー処理より先に判定する

async function relayOpenSettings(fromImport, fromSettings){         // 直接録画と同じ全画面の録画設定画面を開き、プレビューを開始する
  if (recStopPending) return false;             // 録画終了直後の解析準備中は録画画面を開き直さない（直接録画と同じ）
  if (S.busy || S.rtExport || (typeof intakeBusy !== 'undefined' && intakeBusy) || S.restoring) { showError('書き出し・読み込み中は録画画面を開けません。終わってからお試しください。', true); return false; }      // 直接録画と同じガード
  if (!$('#recModal').classList.contains('hidden') || recMR) { showError('録画画面を開いている間は、もう一方の録画画面を開けません。録画を終えるか画面を閉じてからお試しください。', true); return false; }
  if (!$('#relayModal').classList.contains('hidden')) return true;
  stopPlayAll();                                // 録画画面の裏で再生・再生開始待ちが進まないように止める（直接録画と同じ）
  relayOpenedFromSettings = !!fromSettings;
  closeMenu();
  if (directReleaseForRelay()) await recSleep(350);      // 直接側が保持しているカメラを解放してから中継で開く（競合で中継が開けないのを防ぐ。OS側の解放が間に合わない場合があるため少し待つ）
  if (!relayAvailable) await relayProbe();      // 直接を使っている間に判定が外れていた場合も、ここで中継の有無を取り直す
  if (relayClosePromise) { try { await relayClosePromise; } catch (e) {} relayClosePromise = null; }      // 閉じる・カメラ終了の後始末が終わってから開く
  const gen0 = ++relayOpenGen;
  const convertingCancelled = relayStopCancelled();      // 変換中に解析だけ中断した状態：録画中ではない。変換完了を待ってからプレビューを開く
  const held = relayHeld && (relayKnownRecording !== true || convertingCancelled);
  if (!held && relayKnownRecording !== true) { relayResetRotation(); relayProbeMsg = ''; }      // 新規オープンは回転・探索表示を持ち越さない（直接録画と同じ）
  else relayRecheckTicks = 10;                  // 保持から再開した場合は、向きが変わっていないか緩めて再確認する（直接録画と同じ）
  relayFrozenRot = (relayKnownRecording === true && !convertingCancelled) ? relayFrozenRot : null;
  relayPreviewExpected = relayKnownRecording === true && !convertingCancelled; relayPreviewRestartFails = 0;      // プレビューが表示できてから維持対象にする（開く途中で見張りと競合させない）
  $('#relayModal').classList.remove('hidden');
  relayAutoPoll();                              // 画面が開いている間、状態確認とプレビュー回復を続ける
  relayMethodUI(); relayRotLabel(); relayButtons();
  relayNote(convertingCancelled ? '前の録画の変換が終わるのを待っています。終わり次第、プレビューを開きます。' : (held ? 'カメラを保持していたため、使用許可を求めずに再開しました。' : '') + (S.recMode === 'keep' ? '継続：いまの補助線をそのまま使って読み込みます（補助線の処理をしないぶん速くなります）。' : '録画を止めると、そのまま通常の読み込みを行います。'));
  relayUpdateInfo();
  if (relayKnownRecording === true && !convertingCancelled) { relayAutoPoll(); return true; }
  const firstAuto = !recFirstSettingsAutoDone;      // 立ち上がった後の最初のカメラ設定だけ自動実行する（直接・中継共通。2回目直接開始ではここへ来ない）
  if (firstAuto) { recSetBusyBlink('#btnRelayProbe', true); recSetBusyBlink('#btnRelayRotRedo', true); }
  relayUseSavedProbeBeforeOpen();               // 保存済み探索結果を、プレビューを開く最初の希望値として使う
  await relayWaitBusySettle();                  // 設定欄の接続確認等が進行中なら終わるのを待つ
  if (gen0 !== relayOpenGen || $('#relayModal').classList.contains('hidden')) return false;
  await relayCheck();                           // カメラ一覧と状態をそろえてからプレビューを開く
  if (gen0 !== relayOpenGen || $('#relayModal').classList.contains('hidden')) return false;
  if (relayKnownRecording === true) { relayAutoPoll(); return true; }
  const st = await relayPreviewStart({ quiet:true });
  if (gen0 !== relayOpenGen || $('#relayModal').classList.contains('hidden')) return false;
  if (!st) {                                    // プレビューが開けなかった場合は初回自動実行を消費しない（次回入口・カメラ切替・再検出で改めて実行する）
    recSetBusyBlink('#btnRelayProbe', false); recSetBusyBlink('#btnRelayRotRedo', false);
    relayNote('カメラを開始できませんでした。接続を確認して「カメラ再検出」を押してください。');
    return false;
  }
  relayCaptureEntryCondition(st);
  relayStartRotTimer();
  if (!$('#relayCamSel').value && recIsInternalLabel(relayProbeKey(st))) relayNote('外部USBカメラは一覧にありません。内蔵カメラで録画します。接続を確認して「カメラ再検出」を押してください。');      // 直接録画と同じ案内
  if (firstAuto) {
    recFirstSettingsAutoDone = true;            // カメラが開けてから初回を消費する（直接録画と同じ）
    relayUserSet = false; relaySave();          // 手動選択があっても、最初のカメラ設定では最高fpsを実際に探索する
    relayRedoRot();
    await relayProbeFastest();
    if (gen0 === relayOpenGen && !$('#relayModal').classList.contains('hidden')) relayRotTick();
  } else if (!relayUserSet) {
    await relayApplyCachedProbe(relayLastStatus);      // 探索済みは保存結果、未探索は探索（直接録画の開くときと同じ）
  } else {
    relayProbeMsg = '解像度・fpsは手動選択中です（「最高fpsを探索」で最高速の初期値に戻せます）';
    relayUpdateInfo();
  }
  return gen0 === relayOpenGen && !$('#relayModal').classList.contains('hidden');
}
async function relayRedetect(){                 // カメラ再検出後も最高fps探索と向き判定を自動実行する（直接録画と同じ。再検出では初回自動実行を消費しない）
  if (relayKnownRecording === true || relayStarting || relayBusyKind === 'start' || relayBusyKind === 'stop' || relayBusyKind === 'load') return;
  relayNote('カメラを再検索しています…');
  if (relayBusy || relayProbing) await relayCancelInFlight();      // 開けないカメラの試行中でも再検出できるようにする
  if (relayBusy || relayKnownRecording === true) { relayNote('いまはカメラを再検索できません。少し待ってから「カメラ再検出」を押してください。'); return; }
  relayProbeCancel = false;
  relayResetToAuto('');                         // 保存されていた存在しないカメラの指定を消してから一覧を取り直す
  relayReleased = false; relayHeld = false;
  relayResetRotation(); relayProbeMsg = '';
  recSetBusyBlink('#btnRelayProbe', true); recSetBusyBlink('#btnRelayRotRedo', true);
  relayNote('カメラを再検出して開きます。カメラの使用許可を求められる場合があります。');
  const gen0 = relayOpenGen;
  await relayCheck();
  if (gen0 !== relayOpenGen || $('#relayModal').classList.contains('hidden') || relayKnownRecording === true) { recSetBusyBlink('#btnRelayProbe', false); recSetBusyBlink('#btnRelayRotRedo', false); return; }
  relayUseSavedProbeBeforeOpen();
  const st = await relayPreviewStart({ quiet:true });
  if (!st) { recSetBusyBlink('#btnRelayProbe', false); recSetBusyBlink('#btnRelayRotRedo', false); return; }
  if (!relayOpenedCameraMismatch(st)) relayNote('カメラを再検出しました。');
  relayCaptureEntryCondition(st);
  relayStartRotTimer();
  relayUserSet = false; relaySave();
  relayRedoRot();
  await relayProbeFastest();
  if (gen0 === relayOpenGen && !$('#relayModal').classList.contains('hidden')) relayRotTick();
}
async function relayCloseSettings(){ relayCloseModal(false); }            // 「閉じる」：カメラを保持して画面を閉じる（直接録画と同じ）
function relayStartFromImport(){                // 「動画取り込み」→録画で中継プログラムが選ばれている場合。初回は設定画面、一回録画した後は設定画面を挟まずそのまま録画する（直接録画と同じ）
  if (recStopPending) return;                   // 録画終了直後の解析準備中は次の録画を割り込ませない
  if (relayKnownRecording === true || !recDoneOnce) { relayOpenSettings(true, false); return; }
  if (S.busy || S.rtExport || (typeof intakeBusy !== 'undefined' && intakeBusy) || S.restoring) { showError('書き出し・読み込み中は録画画面を開けません。終わってからお試しください。', true); return; }
  if (!$('#recModal').classList.contains('hidden') || recMR) { showError('録画画面を開いている間は、もう一方の録画画面を開けません。録画を終えるか画面を閉じてからお試しください。', true); return; }
  stopPlayAll();
  relayOpenedFromSettings = false;
  closeMenu();
  relayOpenGen++;
  relayRecheckTicks = 10;
  $('#relayModal').classList.remove('hidden');
  relayMethodUI(); relayRotLabel();
  relayNote('録画を開始します。' + (S.recMode === 'keep' ? '継続：いまの補助線をそのまま使って読み込みます（補助線の処理をしないぶん速くなります）。' : '録画を止めると、そのまま通常の読み込みを行います。'));
  relayStarting = true; relayButtons(); relayOverlayUI(); relayAutoPoll();      // 設定画面と開始ボタンを見せず、最初から録画中レイアウトで開く
  (async () => {
    if (directReleaseForRelay()) await recSleep(350);      // 直接側の保持カメラを解放してから中継で録画する（競合防止。設定画面経由と同じ）
    if (!relayAvailable) await relayProbe();
    if (relayClosePromise) { try { await relayClosePromise; } catch (e) {} relayClosePromise = null; }
    await relayWaitBusySettle();
    relayStarting = false;
    const ok = await relayStart();
    if (!ok && !$('#relayModal').classList.contains('hidden')) {
      // 自動開始できなかった場合だけ、手動で開始できる設定画面に戻す（直接録画と同じ）
      relayButtons(); relayOverlayUI();
      relayStartRotTimer();
      if (!relayLastStatus || !relayLastStatus.previewing) relayPreviewStart({ quiet:true }).then(st => { if (st) relayCaptureEntryCondition(st); });
    }
  })();
}
{      // 中継関係の初期表示と操作。立ち上がり時に中継プログラムの有無を判定し、無ければ選択肢を出さない
  const saved = Store.getJSON('gsa.relay', v => v && typeof v === 'object' && !Array.isArray(v), null) || {};
  if (typeof saved.addr === 'string' && saved.addr.trim()) $('#relayAddr').value = saved.addr.trim();
  if (GSA_INSTANCE.suffix || GSA_INSTANCE.served) {
    // 2台目以降（中継から配信された画面を含む）は、保存済みアドレスが
    // 別台の既定ポート（8765等）を指していたら自分の台のポートへ
    // 直す（1台目の中継を奪い合わないため）。
    // 手で入れた別のアドレスはそのまま使う
    const m = ($('#relayAddr').value || '').match(/^https?:\/\/127\.0\.0\.1:(\d{2,5})\/?$/);
    if (!$('#relayAddr').value.trim() || (m && +m[1] >= 8765 && +m[1] <= 8784 && +m[1] !== GSA_INSTANCE.port)) $('#relayAddr').value = RELAY_DEFAULT_ADDR;
  }
  // 保存済みの希望値は、選択肢に無い解像度・fps（探索で得た 1600×900 や 90fps 等）もそのまま保持する（直接録画と同じ検証）
  if (saved.res === 'auto' || /^\d{2,5}x\d{2,5}$/.test(saved.res || '')) { recEnsureOption($('#relayResSel'), saved.res, saved.res === 'auto' ? '自動' : saved.res.replace('x', '×')); $('#relayResSel').value = saved.res; }
  if (isFinite(+saved.fps) && +saved.fps > 0) { const fps = Math.max(15, Math.min(300, Math.round(+saved.fps))); recEnsureOption($('#relayFpsSel'), fps, `${fps} fps`); $('#relayFpsSel').value = String(fps); }
  relayUserSet = !!saved.userSet;
  if (typeof saved.probeKey === 'string') relayProbeKeySaved = saved.probeKey;
  if (saved.device === '__internal__') {
    $('#relayCamSel').value = '__internal__';
  } else if (saved.device !== '' && saved.device != null) {
    // 保存済みカメラは、/devices で実在を確認するまで選択肢に出さない。
    // 以前はここで選択肢として出し、そのまま選ばれていたため、
    // 存在しないカメラを選べてしまい、保存がブラウザ側に残るため
    // アンインストールしても直らなかった。確認できれば一覧側で選ばれ、
    // 無ければ自動に戻して保存も消える。
    relaySavedDevice = saved.device;
    relaySavedDeviceName = typeof saved.deviceName === 'string' ? saved.deviceName : '';
    relaySavedDeviceUid = typeof saved.deviceUid === 'string' && saved.deviceUid ? saved.deviceUid : relayUidFromName(relaySavedDeviceName);      // 旧保存設定（名前末尾 [uid:...] のみ）でも uid 照合できるようにする
    relaySavedPending = true;
    $('#relayCamSel').value = '';
  }
  relayUseSavedProbeBeforeOpen();               // 探索キャッシュを次回入口の初期値にする（手動選択が優先）
  relaySetAvailable(false);                     // 判定できるまでは選択肢を出さない
  relayButtons();
  relayProbe();                                 // 立ち上がり判定（無ければ選択肢は表示されない）
  const pickMethod = m => {                     // 録画方法の選択だけを行う（直接を選んでも中継を選んでも、その場で録画設定画面は開かない）
    S.recMethod = m;
    relaySavedMethod = m;
    relayMethodChosen = true;
    Store.set('gsa.recMethod', m);
    relayMethodUI();
    if (m === 'relay') {                        // 直接から中継へ切り替えた時点で、中継の有無と生存確認を取り直す（直接を使っている間に判定が外れていると、中継が落ちたように見えるため）
      relayHeartbeat();
      if (!relayAvailable) relayProbe();
    }
  };
  $('#btnRecMethodDirect').addEventListener('click', () => pickMethod('direct'));
  $('#btnRecMethodRelay').addEventListener('click', () => pickMethod('relay'));
  $('#btnRelayClose').addEventListener('click', relayCloseSettings);
  $('#btnRelayRedetect').addEventListener('click', relayRedetect);
  $('#btnRelayProbe').addEventListener('click', async () => {      // 最高fpsを再探索する（手動選択は解除する。直接録画と同じ）
    if (relayKnownRecording === true || relayProbing) return;
    relayUserSet = false; relaySave();
    await relayProbeFastest();
  });
  $('#btnRelayRot').addEventListener('click', relayCycleRot);
  $('#btnRelayRotRedo').addEventListener('click', relayRedoRot);
  $('#btnRelayRelease').addEventListener('click', relayReleaseCamera);
  $('#relayPreview').addEventListener('load', relayPreviewLayout);
  window.addEventListener('resize', relayPreviewLayout);
  const pickOutputMode = m => {
    if (m === 'mjpeg' && relayAvailable && relayLastStatus && !relayMjpegCapable()) { relayOutputModeUI(); return; }
    S.relayOutputMode = m;
    Store.set('gsa.relayOutputMode', m);
    relayOutputModeUI();
  };
  const btnOutMp4 = $('#btnRelayOutMp4'), btnOutMjpeg = $('#btnRelayOutMjpeg');
  if (btnOutMp4) btnOutMp4.addEventListener('click', () => pickOutputMode('mp4'));
  if (btnOutMjpeg) btnOutMjpeg.addEventListener('click', () => pickOutputMode('mjpeg'));
  relayOutputModeUI();
  $('#btnRelayCheck').addEventListener('click', relayCheck);
  $('#btnRelayStart').addEventListener('click', relayStart);
  $('#btnRelayStop').addEventListener('click', relayStop);
  $('#btnRelayLoad').addEventListener('click', relayLoad);
  $('#relayAddr').addEventListener('change', () => {
    relaySave();
    relayKnownRecording = null; relayLastStatus = null; relayHeld = false; relayButtons();      // 接続先が変わったら、前の接続先の状態は使わない
    relaySetStatus('アドレスを変更しました。「接続確認（状態更新）」を押して接続を確認してください。');
    relayProbe();                               // 接続先が変わったら有無を判定し直す
  });
  $('#relayAddr').addEventListener('keydown', e => { if (e.key === 'Enter') relayCheck(); });
  $('#relayCamSel').addEventListener('change', async () => {      // カメラ切替は新規オープンと同じ扱い：回転・向き判定を初期化し、初回自動実行／保存済み探索／手動選択のどれかを適用する（直接録画と同じ）
    const selV = $('#relayCamSel').value;
    if (selV && selV !== '__internal__' && !relayDeviceIds.has(selV)) {      // 一覧に無いカメラは選ばせない
      relayResetToAuto('そのカメラは現在見つかりません。カメラ選択を「自動」に戻しました。「カメラ再検出」で一覧を取り直してください。');
      return;
    }
    relaySavedPending = false; relaySavedDevice = ''; relaySavedDeviceName = ''; relaySavedDeviceUid = '';
    relaySave();
    if (relayBusy || relayProbing) await relayCancelInFlight();      // 開けないカメラの試行中でも切り替えられるようにする
    relayProbeCancel = false;
    if (relayKnownRecording === true || relayStarting || $('#relayModal').classList.contains('hidden')) return;
    relayHeld = false; relayReleased = false;
    relayResetRotation(); relayProbeMsg = '';
    relayNote('カメラを切り替えます。カメラの使用許可を求められる場合があります。');
    const gen0 = relayOpenGen;
    const firstAuto = !recFirstSettingsAutoDone;
    if (firstAuto) { recSetBusyBlink('#btnRelayProbe', true); recSetBusyBlink('#btnRelayRotRedo', true); }
    relayUseSavedProbeBeforeOpen();
    while (relayProbing) await recSleep(100);      // 探索の途中でカメラを切り替えて競合させない
    await relayWaitBusySettle();
    if (gen0 !== relayOpenGen || $('#relayModal').classList.contains('hidden') || relayKnownRecording === true) { recSetBusyBlink('#btnRelayProbe', false); recSetBusyBlink('#btnRelayRotRedo', false); return; }
    const st = await relayPreviewStart({ quiet:true });
    if (gen0 !== relayOpenGen || $('#relayModal').classList.contains('hidden')) return;
    if (!st) { recSetBusyBlink('#btnRelayProbe', false); recSetBusyBlink('#btnRelayRotRedo', false); relayNote('カメラを開始できませんでした。接続を確認して「カメラ再検出」を押してください。'); return; }
    if (!relayOpenedCameraMismatch(st)) relayNote('カメラを切り替えました。');
    relayCaptureEntryCondition(st);
    relayStartRotTimer();
    if (firstAuto) {
      recFirstSettingsAutoDone = true;
      relayUserSet = false; relaySave();
      relayRedoRot();
      await relayProbeFastest();
      if (gen0 === relayOpenGen && !$('#relayModal').classList.contains('hidden')) relayRotTick();
    } else if (!relayUserSet) {
      await relayApplyCachedProbe(relayLastStatus);
    } else {
      relayProbeMsg = '解像度・fpsは手動選択中です（「最高fpsを探索」で最高速の初期値に戻せます）';
      relayUpdateInfo();
    }
  });
  for (const id of ['#relayResSel', '#relayFpsSel']) $(id).addEventListener('change', () => {      // 解像度・fpsの手動変更は手動選択として覚え、プレビューへすぐ反映する（直接録画と同じ）
    relayUserSet = true;
    relayProbeMsg = '解像度・fpsは手動選択中です（「最高fpsを探索」で最高速の初期値に戻せます）';
    relayPreviewRestartSoon();
  });
  $('#btnMenu').addEventListener('click', () => { if (!relayAvailable) relayProbe(); });      // 後から中継プログラムを起動した場合は、設定を開くときに再判定して選択肢を出す
  // Esc で録画画面を閉じるのは直接録画には無いため、中継でも閉じない（閉じる／カメラ終了ボタンで閉じる）
  window.addEventListener('storage', e => {      // 別窓で録画方法を変えたら追随する（アドレス等は編集中の入力を上書きしないため対象外）
    // 同じ台の別窓だけに追随する（正面・後方で録画方法を分けられる）
    if (e.key === Store.key('gsa.recMethod') && (e.newValue === 'direct' || e.newValue === 'relay')) { relaySavedMethod = e.newValue; relayMethodChosen = true; S.recMethod = relayAvailable ? e.newValue : 'direct'; relayMethodUI(); }
  });
}

/* ================= 同じ台の画面が2つある場合の自己回復 =================
   同じファイルURLの既存タブ再利用・タブ複製などで、同じ台（同じ中継）を
   名乗る画面が2つ生きると、両方とも同じ中継につながって同じ映像になり、
   もう一方の中継が孤立する（2026-12-24 実機報告）。2台目以降は中継自身が
   配信するURLで開くため通常は起きないが、手動複製等に備えて、後から来た
   画面が「画面が1つもつながっていない中継」へ自動で移る。
   移るのは別ポートの中継が実際に応答し、接続中の画面が無い場合だけ。
   iPad の2窓・リサイズ復元では中継が応答しないため何も起きない */
const gsaPageBornAt = Date.now();
const GSA_LEASE_KEY = 'gsa.pageLeases.v1';
function gsaLeaseMap(){
  try {
    const v = JSON.parse(localStorage.getItem(GSA_LEASE_KEY) || '{}');
    if (!v || typeof v !== 'object') return {};
    const now = Date.now();
    for (const num of Object.keys(v)) {
      const pages = v[num];
      if (!pages || typeof pages !== 'object') { delete v[num]; continue; }
      for (const id of Object.keys(pages)) if (!pages[id] || now - (pages[id].at || 0) > 8000) delete pages[id];
      if (!Object.keys(pages).length) delete v[num];
    }
    return v;
  } catch (e) { return {}; }
}
function gsaLeaseClaim(){
  try {
    const m = gsaLeaseMap();
    const num = String(GSA_INSTANCE.num);
    if (!m[num]) m[num] = {};
    m[num][relayClientId] = { born:gsaPageBornAt, at:Date.now() };
    localStorage.setItem(GSA_LEASE_KEY, JSON.stringify(m));
  } catch (e) {}
}
function gsaLeaseRelease(){
  try {
    const m = gsaLeaseMap();
    const num = String(GSA_INSTANCE.num);
    if (m[num]) { delete m[num][relayClientId]; if (!Object.keys(m[num]).length) delete m[num]; }
    localStorage.setItem(GSA_LEASE_KEY, JSON.stringify(m));
  } catch (e) {}
}
const gsaBcSeniors = new Map();                 // BroadcastChannel で見つけた同じ台の先行画面
let gsaBc = null;
try {
  if ('BroadcastChannel' in window) {
    gsaBc = new BroadcastChannel('gsa-instance-v1');
    gsaBc.addEventListener('message', e => {
      const d = e.data || {};
      if (d.num !== GSA_INSTANCE.num || !d.from || d.from === relayClientId) return;
      if (d.type === 'hello') { try { gsaBc.postMessage({ type:'alive', num:GSA_INSTANCE.num, from:relayClientId, born:gsaPageBornAt }); } catch (err) {} }
      if (d.type === 'alive' || d.type === 'hello') gsaBcSeniors.set(d.from, { born:d.born || 0, at:Date.now() });
    });
    gsaBc.postMessage({ type:'hello', num:GSA_INSTANCE.num, from:relayClientId, born:gsaPageBornAt });
  }
} catch (e) {}
function gsaSeniorPage(){                       // 自分より先に開いていた同じ台の画面（無ければ null）
  let best = null;
  const consider = (id, born, at) => {
    if (!id || id === relayClientId) return;
    const senior = born < gsaPageBornAt || (born === gsaPageBornAt && id < relayClientId);
    if (senior && (!best || born < best.born)) best = { id, born, at };
  };
  const pages = gsaLeaseMap()[String(GSA_INSTANCE.num)] || {};
  for (const id of Object.keys(pages)) consider(id, pages[id].born || 0, pages[id].at || 0);
  for (const [id, v] of gsaBcSeniors) if (Date.now() - v.at < 8000) consider(id, v.born, v.at);
  return best;
}
async function gsaProbeRelayPort(port, timeoutMs){      // そのポートの中継状態（応答しなければ null）
  const ctl = ('AbortController' in window) ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), timeoutMs || 800) : 0;
  try {
    const res = await fetch('http://127.0.0.1:' + port + '/status', { cache:'no-store', signal:ctl ? ctl.signal : undefined });
    const st = await res.json().catch(() => null);
    return (res.ok && st && typeof st.recording === 'boolean' && 'ffmpeg' in st) ? st : null;
  } catch (e) { return null; } finally { clearTimeout(timer); }
}
let gsaDuplicateChecked = false;
async function gsaCheckDuplicateInstance(retry){
  if (exitAllRequested) return;
  await recSleep(900);
  const senior = gsaSeniorPage();
  if (!senior) return;
  // リサイズ復元で作り直された画面は、古い画面の記録が残っていても
  // 古い画面はもう更新しない。先行画面が生きて更新し続ける場合だけ
  // 重複とみなす
  const seniorAt = senior.at;
  await recSleep(2600);
  const again = gsaSeniorPage();
  if (!again || again.id !== senior.id) return;
  const leasePages = gsaLeaseMap()[String(GSA_INSTANCE.num)] || {};
  const leaseAlive = leasePages[senior.id] && leasePages[senior.id].at > seniorAt;
  const bcAlive = gsaBcSeniors.has(senior.id) && Date.now() - gsaBcSeniors.get(senior.id).at < 8000;
  if (!leaseAlive && !bcAlive) return;
  if (S.file || recMR || relayKnownRecording === true || exitAllRequested) return;      // 作業中・録画中の画面は移さない
  // 空いている中継（接続中の画面が無い・起動直後でない）を探す
  const leases = gsaLeaseMap();
  const candidates = [];
  for (let port = 8765; port <= 8774; port++) {
    if (port === GSA_INSTANCE.port) continue;
    const num = port - 8765 + 1;
    if (leases[String(num)] && Object.keys(leases[String(num)]).length) continue;      // その台の画面が既にいる
    candidates.push(port);
  }
  const probed = await Promise.all(candidates.map(async port => ({ port, st:await gsaProbeRelayPort(port, 800) })));
  for (const { port, st } of probed) {
    const num = port - 8765 + 1;
    if (!st || st.instance !== num || st.clients !== 0) continue;
    if (st.relayStartedAt && Date.now() / 1000 - st.relayStartedAt < 10) continue;      // 起動直後は、その台の画面が接続中かもしれない
    relaySetStatus('同じ' + GSA_INSTANCE.label + 'の画面が既にあるため、この画面は' + num + '台目（中継' + port + '）へ移ります。');
    location.href = 'http://127.0.0.1:' + port + '/GolfSwingAnalyzer.html#gsaRelayPort=' + port + '&gsaInstance=' + num;
    return;
  }
  if (!retry) { setTimeout(() => gsaCheckDuplicateInstance(true), 8000); return; }      // 空き中継が起動直後だった場合に備えてもう一度
  relaySetStatus('注意：同じ' + GSA_INSTANCE.label + 'の画面が2つ開いています。両方とも同じ中継（ポート' + GSA_INSTANCE.port + '）につながるため、別々のカメラでも同じ映像になります。正面・後方で使う場合は、もう1つ中継プログラムを起動してから画面を開き直してください。', true);
}
gsaLeaseClaim();
setInterval(gsaLeaseClaim, 2000);
window.addEventListener('pagehide', gsaLeaseRelease);
window.addEventListener('hashchange', () => {
  // 既存タブのURLハッシュだけが書き換わった場合（中継が2台目のURLを
  // 開いて既存タブが再利用された等）は、読み直して台を取り直す。
  // 中継から配信された画面はポートで台が確定しているため対象外
  if (GSA_INSTANCE.served || exitAllRequested) return;
  const src = location.hash || '';
  const mp = src.match(/gsaRelayPort=(\d{2,5})/), mn = src.match(/gsaInstance=(\d{1,2})/);
  if (!mp && !mn) return;
  const port = mp ? +mp[1] : GSA_INSTANCE.port;
  const num = mn ? +mn[1] : (port > 8765 && port <= 8784 ? port - 8765 + 1 : 1);
  if (port !== GSA_INSTANCE.port || num !== GSA_INSTANCE.num) location.reload();
});
setTimeout(() => { if (!gsaDuplicateChecked) { gsaDuplicateChecked = true; gsaCheckDuplicateInstance(false); } }, 300);

/* ================= アプリ終了 =================
   GolfSwingAnalyzer と中継プログラムの両方を終了する（2026-12-20 ユーザー依頼）。
   録画中・変換中の場合は安全に止めてから終了する。中継録画は停止・変換して
   ファイルを保存してから中継プログラムが終了し、直接録画は終了画面から
   保存できるようにする。ブラウザの制約で、スクリプトで開いていない
   画面（タブ）は window.close() で閉じられない場合があるため、その場合は
   終了画面に閉じ方を表示する。 */
async function exitAll(){
  if (exitAllRequested) return;
  const directRec = !!recMR;                    // 録画終了を押して録画データの確定待ち（解析準備の画面）の場合も含める。確定前に閉じると保存リンクが出る前に終了してしまうため
  const relayRec = relayKnownRecording === true;
  const converting = !!(relayLastStatus && (relayLastStatus.converting || relayLastStatus.fullConverting));
  // 2026-12-24 ユーザー依頼：もう一度終了を確認せず、押したらすぐに終了処理へ入る。
  // 録画中・変換中でも確認ダイアログは出さず、下の安全な停止・変換・保存を
  // そのまま行ってから終了する（直接録画は終了画面から保存できる）。
  exitAllRequested = true;
  if (typeof syncStabCheckbox === 'function') syncStabCheckbox();      // 終了前も表示を状態へ合わせる（動画未取得・未判定ならOFF・理由空。取得済みなら判定／手動の結果のまま）
  // 中継側の探索・プレビュー再開・状態確認を止める。止めないと、終了処理の
  // 途中で探索の次の候補やプレビュー再開が始まり、中継プログラムの終了が
  // いつまでも終わらない場合がある（使用後の終了が遅い報告への対処）。
  try {
    relayOpenGen++;
    relayPreviewExpected = false;
    if (relayPollTimer) { clearInterval(relayPollTimer); relayPollTimer = 0; }
    if (relayPreviewTimer) { clearTimeout(relayPreviewTimer); relayPreviewTimer = 0; }
    relayStopRotTimer();
    const rm = $('#relayModal'); if (rm) rm.classList.add('hidden');
  } catch (e) {}
  recEndAnalysisWait(); hideOverlay();          // 録画終了直後の解析準備中から終了した場合も、その表示を終了画面の下に残さない
  const ov = $('#exitOverlay'), msg = $('#exitMsg'), statusEl = $('#exitStatus'), dotsEl = $('#exitDots');
  if (ov) ov.classList.remove('hidden');
  const setMsg = t => { if (msg) msg.textContent = t; };
  // 終了待ちの間、画面が止まって見えないよう経過秒数と点の動きを刻々と更新する
  // （2026-12-21 ユーザー報告: すべて終了後に画面が止まったままで、フリーズして
  // 中継プログラムだけが止まらないように見えた）。中継プログラムの応答待ち
  // （/shutdown・/status の通信中）でもこの表示だけは動き続ける。
  const exitT0 = Date.now();
  let exitPhase = 'GolfSwingAnalyzer の終了処理をしています。';
  let exitDone = false;
  const exitTick = () => {
    const sec = Math.floor((Date.now() - exitT0) / 1000);
    if (dotsEl) dotsEl.textContent = exitDone ? '✓' : '●'.repeat(1 + (sec % 5));
    if (statusEl) statusEl.textContent = exitPhase + '\n経過 ' + sec + ' 秒';
  };
  const setPhase = t => { exitPhase = t; exitTick(); };
  exitTick();
  const exitTimer = setInterval(exitTick, 500);
  setMsg('終了しています…\n中継プログラムが終了したら、この画面を閉じます。');
  try { stopPlayAll(); } catch (e) {}
  // 直接録画：止めて、終了画面から保存できるようにする（読み込み・解析へは進まない）
  if (directRec) {
    setMsg('録画を止めています…\n録画データを確定したら、中継プログラムの終了へ進みます。');
    setPhase('直接録画を止めて、録画データを確定しています。終了画面から保存できるようにします。');
    try { recMR.stop(); } catch (e) {}
    for (let i = 0; i < 100 && recMR; i++) await recSleep(100);
  }
  try { closeRecorder(true); } catch (e) {}      // カメラを完全に解放する（保持も終わらせる）
  // 中継プログラム：relayAvailable（立ち上がり判定）の結果にかかわらず、
  // 自分の台のポートの中継を必ず確認して終了させる。判定に失敗したまま
  // でもプレビュー等は使えてしまうため、判定結果だけで終了を送らないと
  // 中継が残る（2026-12-24 実機報告）。録画中なら停止・変換、変換中なら
  // 完了を待ってから終了する
  let relayNote = '';
  const ownPort = relayAddrPort() || GSA_INSTANCE.port;
  const otherPageAlive = !!gsaSeniorPage()
    || Object.keys(gsaLeaseMap()[String(GSA_INSTANCE.num)] || {}).some(id => id !== relayClientId);
  // プレビュー開始・探索の試行中なら先に中断を伝える（録画開始・停止・
  // 読み込みの途中は中断しない。中継側の終了処理が安全に止める）
  if (relayProbing || (relayBusyKind && relayBusyKind !== 'start' && relayBusyKind !== 'stop' && relayBusyKind !== 'load')) {
    relayProbeCancel = true;
    try {
      const ctl = ('AbortController' in window) ? new AbortController() : null;
      const timer = ctl ? setTimeout(() => ctl.abort(), 1500) : 0;
      await fetch(relayBase() + '/preview-cancel', { method:'POST', headers:{ 'Content-Type':'application/json' }, body:'{}', signal:ctl ? ctl.signal : undefined }).catch(() => {});
      clearTimeout(timer);
    } catch (e) {}
    for (const ctl of [...relayFetchCtls]) { try { ctl.abort(); } catch (e) {} }
  }
  setMsg(relayRec ? '中継録画を止めて変換・保存しています…\n終わってから中継プログラムを終了し、この画面を閉じます。'
    : converting ? '変換が終わるのを待っています…\n終わってから中継プログラムを終了し、この画面を閉じます。'
    : '中継プログラムの終了を待っています…\n中継プログラムが終了したら、この画面を閉じます。');
  setPhase('自分の台（' + GSA_INSTANCE.label + '・ポート' + ownPort + '）の中継プログラムを確認しています。');
  let ownSt = null;
  try {
    const st = await relayFetchJson('/status', null, 2500, '状態の取得');
    if (st && typeof st.recording === 'boolean' && 'ffmpeg' in st) ownSt = st;
  } catch (e) { ownSt = null; }
  if (ownSt && otherPageAlive && !relayRec && !ownSt.recording
      && typeof ownSt.clients === 'number'
      && ownSt.clients > (relayHeartbeatSent ? 1 : 0)) {
    // 自分が生存確認を送っていれば clients には自分が含まれる。
    // relayAvailable（有無判定）が一時的に外れているだけで
    // 「もう一つの画面が使っている」と誤判定して中継を残さない
    // （2026-12-25 実機報告：ESCで終了しても中継が残る）。
    // 同じ台のもう一つの画面がこの中継を使っている。こちらだけ閉じて
    // 中継は残す（もう一方の終了時に中継も終了する）
    relayNote = '同じ' + GSA_INSTANCE.label + 'のもう一つの画面が中継プログラム（ポート' + ownPort + '）を使っているため、中継プログラムは残しました。';
    setPhase(relayNote);
  } else if (ownSt) {
    try {
      setPhase('中継プログラム（' + (ownSt.instance || GSA_INSTANCE.num) + '台目・ポート' + (ownSt.port || ownPort) + '）へ終了を伝えています。応答を待っています。');
      await relayFetchJson('/shutdown', { method:'POST', headers:{ 'Content-Type':'application/json' }, body:'{}' }, 8000, 'アプリ終了');
      setPhase('中継プログラムへ終了を伝えました。中継プログラムが終了するのを待っています。終了したら、この画面を閉じます。');
      // 中継プログラムが応答しなくなるまで待つ（変換中は進捗を表示する）。
      // 確認はポート・台が一致する中継に対して行い、別の台の中継が
      // 応答した場合は自分の台は終了したものとみなす。
      // 上限は変換・録画中は従来どおり約600秒、それ以外は120秒
      const longWait = ownSt.recording || ownSt.converting || ownSt.fullConverting;
      const exitDeadline = Date.now() + (longWait ? 600000 : 120000);
      let exitConfirmed = false;
      let lastShutdownResend = Date.now();
      while (Date.now() < exitDeadline) {
        await recSleep(1000);      // 確認が速すぎると中継ログが /status で埋まり、終了できない理由が読めなくなる
        if (Date.now() - lastShutdownResend >= 30000) {
          // 応答が続く場合は終了要求を送り直す（古い中継・一時的な
          // 取りこぼしでも、終了処理が始まっていない状態で待ち続けない）
          lastShutdownResend = Date.now();
          try { await relayFetchJson('/shutdown', { method:'POST', headers:{ 'Content-Type':'application/json' }, body:'{}' }, 8000, 'アプリ終了'); } catch (e) {}
        }
        try {
          const st = await relayFetchJson('/status', null, 1500, '状態の取得');
          if (st && ownSt.instance && st.instance && st.instance !== ownSt.instance) {
            relayNote = '中継プログラム（' + ownSt.instance + '台目・ポート' + ownPort + '）は終了しました。';
            exitConfirmed = true; break;
          }
          relayLastStatus = st;
          if (st.converting || st.fullConverting) { setMsg('変換しています…（' + Number(st.convertingFrames || 0).toLocaleString('ja-JP') + ' コマ変換済み）\n変換・保存が終わってから中継プログラムを終了し、この画面を閉じます。'); setPhase('中継プログラムは変換中です（まだ応答があります）。変換・保存の完了を待っています。'); }
          else if (st.recording) { setMsg('中継録画を止めて変換・保存しています…\n終わってから中継プログラムを終了し、この画面を閉じます。'); setPhase('中継プログラムは録画の停止・変換・保存中です（まだ応答があります）。完了を待っています。'); }
          else {
            setMsg('中継プログラムの終了を待っています…\n中継プログラムが終了したら、この画面を閉じます。');
            const waitReason = st.shutdownWait
              || (st.phase === 'starting' || st.startCalls > 0 ? 'カメラ開始処理の中断'
                : st.phase === 'previewing' ? 'プレビューの停止' : '終了処理');
            setPhase('中継プログラムは終了処理中です（' + waitReason + 'を待っています）。進捗が無い場合は中継プログラム側で強制終了します。応答が無くなったら終了したと判断して、この画面を閉じます。');
          }
        } catch (e) {
          relayNote = '中継プログラム（' + (ownSt.instance || GSA_INSTANCE.num) + '台目・ポート' + ownPort + '）は終了しました。';
          setPhase('中継プログラムの終了を確認しました。この画面を閉じます。');
          exitConfirmed = true; break;
        }
      }
      if (!exitConfirmed) relayNote = '中継プログラム（ポート' + ownPort + '）の終了を確認できませんでした。残っている場合は、中継プログラムの画面で Ctrl+C を押して終了してください。';
    } catch (e) {
      // 古い中継プログラムには /shutdown が無い。その場合は終了通知で
      // 自動終了させる（録画中なら停止・変換してから終了する）。
      relayNote = '中継プログラムへ終了を伝えました（古い版のため、数秒後に自動で終了します。録画中・変換中の場合は保存してから終了します）。';
      setPhase('中継プログラムへ終了を伝えました（古い版のため自動終了を待ちます）。この画面を閉じます。');
    }
  } else {
    // 状態取得に失敗しても、終了要求だけは自分の台のポートへ
    // 送ってみる（状態取得だけが一時的に失敗した場合に中継を
    // 残さないため。2026-12-25「ESCで終了しても中継が残る」）。
    let shutdownSent = false;
    try {
      await fetch('http://127.0.0.1:' + ownPort + '/shutdown', { method:'POST', headers:{ 'Content-Type':'application/json' }, body:'{}' });
      shutdownSent = true;
    } catch (e) {}
    if (shutdownSent) {
      let gone = false;
      for (let k = 0; k < 50 && !gone; k++) { await recSleep(200); gone = !(await gsaProbeRelayPort(ownPort, 700)); }
      relayNote = gone
        ? '中継プログラム（' + GSA_INSTANCE.label + '・ポート' + ownPort + '）は終了しました。'
        : '中継プログラム（ポート' + ownPort + '）の終了を確認できませんでした。残っている場合は、中継プログラムの画面で Ctrl+C を押して終了してください。';
    } else {
      relayNote = '自分の台（' + GSA_INSTANCE.label + '・ポート' + ownPort + '）の中継プログラムは、既に終了していました。';
    }
    setPhase(relayNote);
  }
  // 画面が1つもつながっていない中継（孤立）が残っていないか確認する。
  // 2つの画面が同じ中継につながっていた場合、もう一方の中継は画面が
  // 無いまま残るため、ここで終了させる。録画中・変換中の中継と、
  // その台の画面が生きている中継は触らない
  if (relayAddrIsOwnRange()) {
    try {
      const leases = gsaLeaseMap();
      const ports = [];
      for (let port = 8765; port <= 8774; port++) if (port !== ownPort) ports.push(port);
      const probed = await Promise.all(ports.map(async port => ({ port, st:await gsaProbeRelayPort(port, 700) })));
      for (let { port, st } of probed) {
        const num = port - 8765 + 1;
        if (!st || st.instance !== num || st.clients !== 0) continue;
        if (st.recording || st.converting || st.fullConverting) continue;
        if (leases[String(num)] && Object.keys(leases[String(num)]).length) continue;
        // 起動直後はその台の画面が接続中かもしれないため、少し待って
        // 再確認する。以前は起動後20秒以内を一律に残していたため、
        // 2つ立ち上げてすぐESCで終了すると、画面がつながっていない
        // 中継が残った（2026-12-25 実機報告：2つの場合だけ残り、
        // 1つだけなら消える）。待っても画面がつながらなければ
        // 孤立した中継として終了させる。
        if (st.relayStartedAt && Date.now() / 1000 - st.relayStartedAt < 20) {
          setPhase('画面がつながっていない' + num + '台目の中継プログラム（ポート' + port + '）を確認しています。');
          await recSleep(3000);
          st = await gsaProbeRelayPort(port, 700);
          if (!st || st.instance !== num || st.clients !== 0) continue;
          if (st.recording || st.converting || st.fullConverting) continue;
          const leases2 = gsaLeaseMap();
          if (leases2[String(num)] && Object.keys(leases2[String(num)]).length) continue;
        }
        setPhase('画面がつながっていない' + num + '台目の中継プログラム（ポート' + port + '）も終了させています。');
        let gone = false;
        try {
          await fetch('http://127.0.0.1:' + port + '/shutdown', { method:'POST', headers:{ 'Content-Type':'application/json' }, body:'{}' });
          for (let k = 0; k < 75 && !gone; k++) { await recSleep(200); gone = !(await gsaProbeRelayPort(port, 700)); }
        } catch (e) { gone = !(await gsaProbeRelayPort(port, 700)); }
        relayNote += (relayNote ? '\n' : '') + (gone
          ? '画面がつながっていなかった' + num + '台目の中継プログラム（ポート' + port + '）も終了しました。'
          : '画面がつながっていない' + num + '台目の中継プログラム（ポート' + port + '）が残っています。中継プログラムの画面で Ctrl+C を押して終了してください。');
      }
    } catch (e) {}
  }
  if (relayHeartbeatTimer) { clearInterval(relayHeartbeatTimer); relayHeartbeatTimer = 0; }
  try {
    const body = JSON.stringify({ client:relayClientId });
    if (navigator.sendBeacon) navigator.sendBeacon(relayBase() + '/bye', new Blob([body], { type:'application/json' }));
  } catch (e) {}
  exitDone = true;
  setPhase(relayNote || '終了処理が終わりました。');
  setMsg('終了しました。' + (relayNote ? '\n' + relayNote : '') + '\nこの画面を閉じます…');
  exitTick();
  try { window.close(); } catch (e) {}           // スクリプトで開いた画面なら閉じる。閉じられない場合は下の案内どおり手で閉じてもらう
  // ブラウザの制約で自動で閉じられない画面では、閉じようとした後も残る。
  // その場合も「止まったまま」に見えないよう、閉じ方を明示して経過表示は止める。
  setTimeout(() => {
    clearInterval(exitTimer);
    if (dotsEl) dotsEl.textContent = '✓';
    const save = $('#exitSave');
    const hasSave = !!(save && !save.classList.contains('hidden'));
    setMsg('終了しました。' + (relayNote ? '\n' + relayNote : '') + '\nこの画面（タブ）は自動では閉じられませんでした。お手数ですが、この画面（タブ）を閉じてください。' + (hasSave ? '\n録画した動画は、下のリンクから保存できます。' : ''));
    if (statusEl) statusEl.textContent = '終了処理は完了しています（経過 ' + Math.floor((Date.now() - exitT0) / 1000) + ' 秒）。';
  }, 2000);
}
for (const id of ['#btnExitAllTop', '#btnExitAll', '#btnRecExitAll', '#btnRelayExitAll']) {      // 本体画面（トップ行）・設定・直接録画画面・中継録画画面のどれからでも同じ「アプリ終了」
  const b = $(id);
  if (b) b.addEventListener('click', exitAll);
}
