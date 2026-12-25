/* ---------------- 姿勢推定（MediaPipe Pose・オフライン） ---------------- */
let pose = null, poseQueue = [], poseUrls = [], aw = 0, ah = 0, lastMask = null;      // poseQueue は推定結果の受け取り待ちを送信順に並べたもの（時間切れした分は捨て印を残し、遅れて届いた結果が次のフレームの結果として紛れ込まないようにする）
const an = document.createElement('canvas');
const actx = an.getContext('2d', { willReadFrequently: true });
async function b64ToBlobURL(id, type){
  const txt = document.getElementById(id).textContent.trim();
  if (!txt) return URL.createObjectURL(new Blob([], {type}));
  const buf = await (await fetch('data:application/octet-stream;base64,' + txt)).arrayBuffer();
  return URL.createObjectURL(new Blob([buf], {type}));
}
async function initPose(){
  if (pose) return;
  setPhase('姿勢推定エンジンを準備中…', 0.04, '体の位置を読み取るエンジンを読み込んでいます（初回のみ数秒かかります）。終わり次第、スイングを探します');
  // 埋め込みアセットのBase64デコードは互いに独立なので並行に行う（初回読み込みの待ち時間短縮。結果は従来と同じ）
  const [uLoader, uSimdJs, uWasm, uPacked, uBinarypb, uTflite] = await Promise.all([
    b64ToBlobURL('a-loader', 'text/javascript'),
    b64ToBlobURL('a-simdjs', 'text/javascript'),
    b64ToBlobURL('a-wasm', 'application/wasm'),
    b64ToBlobURL('a-packed', 'application/octet-stream'),
    b64ToBlobURL('a-binarypb', 'application/octet-stream'),
    b64ToBlobURL('a-tflite', 'application/octet-stream')
  ]);
  const urls = {
    'pose_solution_packed_assets_loader.js': uLoader,
    'pose_solution_simd_wasm_bin.js':        uSimdJs,
    'pose_solution_simd_wasm_bin.wasm':      uWasm,
    'pose_solution_packed_assets.data':      uPacked,
    'pose_web.binarypb':                     uBinarypb,
    'pose_landmark_full.tflite':             uTflite,
    'pose_solution_simd_wasm_bin.data':      URL.createObjectURL(new Blob([], {type:'application/octet-stream'}))
  };
  poseUrls = Object.values(urls);      // 解放用に保持する（読み込むたびに約16MB分のBlob URLが蓄積しないように）
  pose = new Pose({ locateFile: f => urls[f] || (console.warn('missing asset', f), f) });
  pose.setOptions({ modelComplexity:1, smoothLandmarks:false, enableSegmentation:false,
                    minDetectionConfidence:0.3, minTrackingConfidence:0.3, selfieMode:false });
  pose.onResults(r => {
    const entry = poseQueue.shift();
    if (!entry || entry.dead) return;      // 時間切れした推定の遅れた結果は捨てる（次のフレームの結果にしない。マスクも上書きしない）
    lastMask = r.segmentationMask || null;
    entry.res(r.poseLandmarks ? r.poseLandmarks.map(l => [l.x*S.vw, l.y*S.vh, l.visibility ?? 0]) : null);
  });
  try { await pose.initialize(); }
  catch (e) {      // 初期化に失敗したら壊れたエンジンを残さない（次回、作り直せるようにする）
    try { pose.close(); } catch (e2) {}
    pose = null;
    for (const u of poseUrls) { try { URL.revokeObjectURL(u); } catch (e2) {} }
    poseUrls = [];
    throw e;
  }
}
async function runPose(){
  const entry = { res: null, dead: false };
  const p = new Promise(res => { entry.res = res; });
  poseQueue.push(entry);
  try { await pose.send({ image: an }); }
  catch (e) { entry.dead = true; return null; }      // 送信自体の例外はこのサンプルだけ欠測にする（スキャン全体を落とさない）
  const r = await Promise.race([p, sleep(8000).then(() => null)]);
  if (r === null) entry.dead = true;      // タイムアウトした推定の結果が遅れて届いても、後続の別フレームの結果として紛れ込まないようにする（読み込みごとの位置のばらつき対策）
  return r;
}
async function detectAt(t){
  if (srcIsMjpeg()) {      // JPEG方式では動画要素をシークせず、JPEGフレームそのもので推定する
    let drew = false;
    const got = await decodeAt([t], src => { actx.drawImage(src, 0, 0, aw, ah); drew = true; });
    if (!got || !drew) return null;
    return runPose();
  }
  await seek(t);
  await framePresented(wv, t);      // 提示前の古いフレームで推定しない（iPadで読み込みごとに結果が変わる原因になる）
  actx.drawImage(wv, 0, 0, aw, ah);
  return runPose();
}

