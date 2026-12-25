/* ================= 作業の保存と復元 =================
   iPad などで、画面サイズを大きく変えたり別のアプリに切り替えたりすると、ブラウザがページを読み込み直すことがある。
   そのときに動画と作業（補助線・範囲・表示位置・設定）が消えないように、動画ファイルと作業内容を IndexedDB に保存し、
   読み込み直されたときに自動で復元する。保存はこのタブ専用（タブごとに別の保存先）なので、2つ並べて使っても混ざらない。 */
function disposePose(){
  if (pose) { try { pose.close(); } catch (e) {} }
  pose = null; poseQueue = []; lastMask = null;
  for (const u of poseUrls) { try { URL.revokeObjectURL(u); } catch (e) {} }      // 埋め込みアセットのBlob URLを解放する（動画を読み込むたびに蓄積しないように）
  poseUrls = [];
}
const Persist = (() => {
  const DB = 'gsa-session', STORE = 's', FIELDS = ['fps','setup','T','dirx','view','viewAuto','O','Oauto','Onote','start','end','t0','tp','ttop','tStart','slow','layoutMode','silM','headAnchorDx','customN','shaftUp','ratio1','keepInfo','cap','vw','vh','dur','rangeMode','loadMode','recMode','recFpsReq','badKeys','repaired'];
  let sid = null;
  const SID_KEY = 'gsa.sid' + GSA_INSTANCE.suffix;      // 2台同時使用では保存先も台ごとに分ける（同じタブで正面用→後方用へ移っても作業を引き継がない）
  try { sid = sessionStorage.getItem(SID_KEY); if (!sid) { sid = Math.random().toString(36).slice(2) + Date.now().toString(36); sessionStorage.setItem(SID_KEY, sid); } } catch (e) {}
  let disabled = !sid || !window.indexedDB, timer = 0, savedFile = null, restoring = false;
  const instanceId = Math.random().toString(36).slice(2), bornAt = Date.now();      // この画面の識別と起動時刻（保存先の競合でどちらが先に使っていたかを決めるため）
  let bc = null;      // 同じ保存先を使う別の画面（タブの複製など）が生きていないか確かめるための連絡用
  try { if ('BroadcastChannel' in window) { bc = new BroadcastChannel('gsa-sid'); if (bc.start) bc.start(); bc.addEventListener('message', e => { if (e.data && e.data.type === 'who' && e.data.sid === sid && e.data.from !== instanceId) bc.postMessage({ type:'here', sid, from: instanceId, born: bornAt }); }); } } catch (e) {}
  function probeLive(target){      // target の保存先を使っている生きた画面があれば、その画面の情報（起動時刻等）を返す。無ければ null
    if (!bc) return Promise.resolve(null);
    return new Promise(res => {
      const h = e => { if (e.data && e.data.type === 'here' && e.data.sid === target && e.data.from !== instanceId) { bc.removeEventListener('message', h); res(e.data); } };
      bc.addEventListener('message', h);
      bc.postMessage({ type:'who', sid: target, from: instanceId, born: bornAt });
      setTimeout(() => { bc.removeEventListener('message', h); res(null); }, 300);
    });
  }
  async function claimSid(){      // iPadのステージマネージャで画面を複製すると sessionStorage も複製され、保存先が重なって互いの作業を上書きする。先に使っている画面があれば、この画面は新しい保存先にする
    if (disabled || !bc) return;
    const other = await probeLive(sid);
    if (!other) return;
    // リサイズで作り直された画面と、複製された新しい画面が同時に起動すると、
    // 互いを「先に使っている画面」とみなして両方とも保存先を変えてしまい、
    // 元の動画の保存先が誰にも引き継がれず消えてしまう。起動が早い方を元の画面として残し、
    // 後から来た方だけが新しい保存先にする（同時刻なら識別子の大小で決める）
    const otherFirst = (other.born || 0) < bornAt || ((other.born || 0) === bornAt && String(other.from || '') < instanceId);
    if (otherFirst) { sid = Math.random().toString(36).slice(2) + Date.now().toString(36); try { sessionStorage.setItem(SID_KEY, sid); } catch (e) {} savedFile = null; }
  }
  /* 以前あった「保存先の引き継ぎ（adoptSid）」は廃止した：新しく立ち上げたときにも前の画像が出てしまうため。復元は同じセッション（sessionStorage が生きている間）の読み込み直しだけに効かせ、新規の立ち上げは初期画面にする（2026-12-03 ユーザー指示）。
     ただし Stage Manager でウィンドウサイズを変えると WebView 自体が作り直され、sessionStorage ごと失われて
     表示していた動画が消えてしまう（2026-12-16 ユーザー報告。1画面で見ていた動画を残したまま、もう1画面を
     並べて別の動画を表示したい使い方）。そこで「つい今まで生きていて、他に使っている画面が無い保存先」だけを
     引き継ぐ例外を設けたが、意図して閉じてすぐ立ち上げ直した場合にも前の動画が見えてしまった
     （2026-12-17 ユーザー報告「新しく立ち上げたときに、前回の動画の画像が見える」）。
     そこで通常の立ち上げでは、直前にその画面でウィンドウサイズ変更が起きていた記録がある場合だけ
     引き継ぐ。リサイズの記録が無い新規立ち上げは、閉じてすぐでもまっさらな取り込み画面になる。
     生きている画面がある保存先は奪わないので、2画面目を新しく立ち上げた場合も初期画面のままになる */
  const LIVE_KEY = 'gsa.liveSessions.v1';
  const RESIZE_KEY = 'gsa.resizeRestore.v1' + GSA_INSTANCE.suffix;      // リサイズ復元の記録も台ごとに分ける（2窓が同時にリサイズしても上書きし合わない）
  let lastResizeMarkAt = 0;
  function resizeMark(){
    try { const v = JSON.parse(localStorage.getItem(RESIZE_KEY) || 'null'); return (v && typeof v === 'object') ? v : null; } catch (e) { return null; }
  }
  function noteResize(){      // サイズ変更のたびに記録する。WebViewが作り直された後の画面が「リサイズ直後」か「新規立ち上げ」かを区別するため
    if (disabled || !sid || !S.analyzed) return;
    const now = Date.now();
    if (now - lastResizeMarkAt < 1000) return;      // ドラッグ中は連続発火するため、記録は1秒に1回までにする
    lastResizeMarkAt = now;
    try { localStorage.setItem(RESIZE_KEY, JSON.stringify({ sid, at: now, w: window.innerWidth, h: window.innerHeight })); } catch (e) {}
    heartbeat();
  }
  function resizeAdoptAllowed(mark, cand, now, navType){      // 純粋な判定だけを切り出し、模擬検証できるようにする
    if (navType === 'reload') return true;      // 明示的な再読み込みは新規立ち上げではない
    return !!(mark && mark.sid === cand && now - (mark.at || 0) <= 20e3);
  }
  function sizeChangedAdoptAllowed(entry, now, w, h){      // リサイズ記録が残る前に作り直された場合の補助判定。直前まで生きていた画面と大きさが大きく違う場合だけ
    return !!(entry && entry.w && entry.h && now - (entry.at || 0) <= 20e3 &&
      (Math.abs(w - entry.w) > 40 || Math.abs(h - entry.h) > 40));
  }
  function liveRegistry(){
    try { const v = JSON.parse(localStorage.getItem(LIVE_KEY) || '{}'); return (v && typeof v === 'object') ? v : {}; } catch (e) { return {}; }
  }
  function heartbeat(){
    if (disabled || !sid) return;
    try {
      const reg = liveRegistry(), now = Date.now();
      const prev = reg[sid];
      // 復元中・起動直後はまだ表示できていなくても、元の画面の「動画表示中」の印を消さない
      // （その間に再度作り直されると、引き継ぎ候補から外れて動画が消えてしまうため）
      reg[sid] = { at: now, inst: GSA_INSTANCE.num, analyzed: !!S.analyzed || restoring || !!(prev && prev.analyzed && now - bornAt < 120e3), w: window.innerWidth, h: window.innerHeight };
      for (const k of Object.keys(reg)) if (!reg[k] || now - (reg[k].at || 0) > 86400e3) delete reg[k];      // 1日以上前の記録は片付ける
      localStorage.setItem(LIVE_KEY, JSON.stringify(reg));
    } catch (e) {}
  }
  function adoptCandidate(reg, now, ownSid, maxAge){      // 引き継ぎ候補を新しい順に返す（純粋な判定だけを切り出し、模擬検証できるようにする）
    return Object.keys(reg || {})
      .filter(k => k !== ownSid && reg[k] && reg[k].analyzed && (reg[k].inst || 1) === GSA_INSTANCE.num && now - (reg[k].at || 0) <= maxAge)      // 引き継ぎ候補は同じ台の画面だけ（正面用の作業を後方用が引き継がない）
      .sort((a, b) => (reg[b].at || 0) - (reg[a].at || 0));
  }
  async function adoptRecent(){
    if (disabled || !bc || S.file) return false;      // 生存確認ができない環境では、生きている画面の保存先を奪う危険があるため引き継がない
    try {
      const own = await get(sid + ':state');
      if (own) return false;      // 自分の保存先に作業がある通常の読み込み直しは、従来どおりそちらを復元する
    } catch (e) { return false; }
    let navType = '';
    try { const nav = performance.getEntriesByType && performance.getEntriesByType('navigation')[0]; navType = nav ? nav.type : ''; } catch (e) {}
    const maxAge = navType === 'reload' ? 600e3 : 20e3;      // 明示的な再読み込みでは少し長く、それ以外はリサイズ直後の作り直しだけ
    const mark = resizeMark(), reg = liveRegistry();
    for (const cand of adoptCandidate(reg, Date.now(), sid, maxAge)) {
      if (!resizeAdoptAllowed(mark, cand, Date.now(), navType) &&
          !sizeChangedAdoptAllowed(reg[cand], Date.now(), window.innerWidth, window.innerHeight)) continue;      // リサイズの証拠が無い新規立ち上げでは、閉じてすぐでも前回の動画を出さない
      if (await probeLive(cand)) continue;      // 使っている画面が生きている保存先は奪わない（2画面目の新規立ち上げは初期画面のまま）
      try {
        const [fl, st] = await Promise.all([get(cand + ':file'), get(cand + ':state')]);
        if (!fl || !st || !st.segs) continue;
      } catch (e) { continue; }
      sid = cand; savedFile = null;
      try { sessionStorage.setItem(SID_KEY, sid); localStorage.removeItem(RESIZE_KEY); } catch (e) {}      // 引き継ぎは1回だけ。記録を残すと、その後の新規立ち上げでも前回の動画が出てしまう
      heartbeat();
      return true;
    }
    return false;
  }
  const openDb = () => new Promise((res, rej) => { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore(STORE); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const run = async (mode, fn) => {
    const db = await openDb();
    try { return await new Promise((res, rej) => { const t = db.transaction(STORE, mode); const rq = fn(t.objectStore(STORE)); t.oncomplete = () => res(rq ? rq.result : undefined); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error || new Error('abort')); }); }
    finally { db.close(); }
  };
  const get = k => run('readonly', s => s.get(k)), put = (k, v) => run('readwrite', s => s.put(v, k)), del = k => run('readwrite', s => s.delete(k)), keys = () => run('readonly', s => s.getAllKeys());
  function snapshot(){
    const st = { savedAt: Date.now(), name: S.file.name, type: S.file.type, lastModified: S.file.lastModified, segs: S.segs, winCrop: S.winCrop, stabEnabled: !!(S.stab && S.stab.enabled), stabManual: (S.stab && typeof S.stab.manual === 'boolean') ? S.stab.manual : null, selView: $('#selView').value, previewT, vStart: S.vStart, vEnd: S.vEnd };
    for (const k of FIELDS) st[k] = S[k];
    // 保存待ちの間に線や表示窓を編集しても、保存済みの状態が後から書き換わらないよう複製する
    // （参照のままだと、ファイルは旧・線は新という組で保存され得る）
    try { return JSON.parse(JSON.stringify(st)); } catch (e) { return st; }
  }
  let saveChain = Promise.resolve(), saveGen = 0;      // 保存と削除を直列化し、世代で古い保存を捨てる（別動画のファイルと今の状態が組になったり、削除が新しい保存を消したりしないため）
  function save(){
    if (disabled || restoring || !S.analyzed || !S.file) return Promise.resolve();
    if (srcIsMjpeg()) return Promise.resolve();      // MJPEGで処理方式は作業復元の対象外（合成Fileは空で、JPEG列全体を保存すると巨大になる。録画は中継側から読み込み直せる）
    heartbeat();      // 保存した作業が「今表示している動画」であることを生存記録にも残す
    if (!S.file.size || S.file.size > 600 * 1048576) return Promise.resolve();      // 空・巨大データは保存しない                  // 大きすぎる動画は保存しない（端末の保存容量を使い切らないため）
    const file0 = S.file, state0 = snapshot(), gen0 = saveGen;      // 保存開始時点でファイルと状態を固定する（待機中に動画が替わっても混ざらない）
    saveChain = saveChain.then(async () => {
      if (gen0 !== saveGen) return;
      try {
        if (savedFile !== file0) { await put(sid + ':file', file0); if (gen0 === saveGen) savedFile = file0; }
        if (gen0 !== saveGen) return;
        await put(sid + ':state', state0);
      } catch (e) { console.warn('作業の保存に失敗しました', e); if (e && /quota/i.test(String(e.name || e))) disabled = true; }
    });
    return saveChain;
  }
  function saveSoon(){ if (disabled) return; clearTimeout(timer); timer = setTimeout(save, 1500); }
  function reset(){
    clearTimeout(timer); savedFile = null; saveGen++;
    if (disabled) return Promise.resolve();
    saveChain = saveChain.then(async () => { try { await del(sid + ':file'); await del(sid + ':state'); } catch (e) {} });
    return saveChain;
  }
  async function purge(){                                  // 他のタブの古い保存（3日以上前、または新しい方から3件を超えるもの）を片付ける
    try {
      const ks = (await keys()).filter(k => String(k).endsWith(':state') && !String(k).startsWith(sid + ':'));
      const rows = []; for (const k of ks) { const v = await get(k); rows.push({ k, at: v && v.savedAt || 0 }); }
      rows.sort((a, b) => b.at - a.at);
      const reg = liveRegistry(), now = Date.now();
      for (let i = 0; i < rows.length; i++) {
        if (!(i >= 3 || now - rows[i].at > 3 * 86400e3)) continue;
        const p = String(rows[i].k).slice(0, -6);
        // 生きている画面・つい今まで生きていた画面の保存は消さない。2画面目を立ち上げたときの
        // 片付けで、並べて使っている1画面目の作業が消え、その画面がリサイズで作り直されたときに
        // 復元できなくなる経路を塞ぐ（2026-12-16 ウィンドウサイズ変更で動画が消える報告）
        if (reg[p] && now - (reg[p].at || 0) <= 600e3) continue;
        if (await probeLive(p)) continue;
        await del(p + ':state'); await del(p + ':file');
      }
    } catch (e) {}
  }
  async function restore(){
    if (disabled) return false;
    let fl, st;
    try { [fl, st] = await Promise.all([get(sid + ':file'), get(sid + ':state')]); } catch (e) { return false; }
    if (!fl || !fl.size || !st || !st.segs || S.file ||      // 空ファイルの保存（旧・異常データ）は復元しない
        (typeof intakeBusy !== 'undefined' && intakeBusy) || S.busy || S.rtExport) return false;
    restoring = true; S.restoring = true; $('#btnImport').disabled = true;
    let loadSeq = videoSeq;
    try {
      setPhase('前回の作業を復元しています…', 0.05, st.name || '');
      const file = new File([fl], st.name || 'video.mp4', { type:st.type || fl.type || 'video/mp4', lastModified:st.lastModified || 0 });
      loadSeq = invalidatePreviewForNewVideo();      // 復元でも動画の切り替えとして扱い、前の動画のフレームキャッシュ・表示画像・提示記録を無効化する（通常の読み込みと同じ扱い）
      Object.assign(S, { file, src:{ kind:'mp4' }, analyzed:false, customs:[], customN:0, addMode:false, sel:null, motionBox:null, stab:null, winCrop:null, segs:[], O:null, silM:null, vStart:null, vEnd:null, keepInfo:null, tm:null, frames:null });
      syncStabCheckbox();      // 復元の判定が終わるまではOFF・判定理由空
      await loadVideo(file);
      if (loadSeq !== videoSeq) return false;      // 待っている間に別の動画の読み込みが始まっていたら、復元を止める
      if ((st.vw && Math.abs(S.vw - st.vw) > 2) || (st.vh && Math.abs(S.vh - st.vh) > 2) || (st.dur && Math.abs(S.dur - st.dur) > 0.5)) throw new Error('保存した作業と動画の寸法・長さが一致しません');      // ファイルと状態が食い違う保存を、別の動画の補助線として復元しない
      stage.classList.remove('empty'); $('#dropHint').classList.add('hidden');      // 復元できたら「空」の見た目（ドロップ案内）を消す（残っていると動画の横に案内文が出てしまう）
      for (const k of FIELDS) {
        if (st[k] === undefined) continue;
        if (k === 'loadMode' || k === 'recMode') {
          // 読み込み・録画モードの正は端末設定。端末設定が無い旧スナップショットからだけ一度移行し、
          // 古い作業の復元で現在の端末設定を上書きしない
          const key = k === 'loadMode' ? 'gsa.loadMode' : 'gsa.recMode';
          if (Store.get(key, v => v === 'normal' || v === 'keep', null) == null && (st[k] === 'normal' || st[k] === 'keep')) { S[k] = st[k]; Store.set(key, st[k]); }
          continue;
        }
        if (k === 'recFpsReq') continue;      // 録画fpsの正はカメラ設定（gsa.recCam）。旧スナップショットの値で二重管理に戻さない
        S[k] = st[k];
      }
      S.segs = st.segs; S.customs = S.segs.filter(g => g.custom); clearUndo();   // 復元直後はundo履歴なし（調整済みの線は「元に戻す」で自動位置へ戻せる）
      $('#selView').value = st.selView || 'auto';
      setPhase('前回の作業を復元しています…', 0.5, '背景の揺れを調べています');
      try { await prepareStabilization(); } catch (e) { console.warn('復元時の安定化判定に失敗しました。ONとして続けます', e); stabFailedFallback(); }
      if (loadSeq !== videoSeq) return false;
      if (S.stab) setStabilize(stabRestoreEnabled(st, S.stab.auto), typeof st.stabManual === 'boolean' ? st.stabManual : undefined);      // 手動切替の記録があれば尊重し、無い旧保存のOFFで新しい自動判定（ON）を上書きしない。余白（mx/my）も戻す
      try { await computeAutoCrop(); } catch (e) { console.warn('復元時の初期表示範囲の計算に失敗しました。全体表示で続けます', e); S.winCrop = null; ensureWS(); }
      if (typeof dmx !== 'undefined') dmx = null;      // 安定化・初期表示範囲の計測で使った高速復号のメモリを解放する
      if (loadSeq !== videoSeq) return false;      // 表示を有効にする前に、別の読み込みに取って代わられていないか確認する
      if (st.winCrop) { const restoredWS = normalizeWS(st.winCrop); if (restoredWS) S.winCrop = restoredWS; }      // 旧保存データの表示位置もそのまま使える。壊れている場合は計算済みの初期表示を残す
      ensureWS();
      clipSegsToWindow();                   // 端点を表示範囲の中に収める
      S.tm = { load:0, total:0 };
      S.analyzed = true;
      previewT = previewTarget = clampTimeToRangeMode(Math.min(Math.max(st.previewT == null ? S.start : st.previewT, 0), S.dur));      // 旧保存データの広がったスライダー範囲・区間外位置を持ち越さない
      setScrubRange();
      { const b = $('#btnRangeMode'); if (b) b.textContent = S.rangeMode === 'all' ? '全区間' : 'ワンスイング'; }
      modeUI();
      document.body.classList.add('has-video');
      for (const id of PANELS) $(id).classList.remove('hidden');
      zoomToolsUI();      // 復元時も拡大・縮小・パンボタンは設定がOFFなら出さない
      refreshInfo(); fitView();
      fcResumeAt = Date.now() + 3000;      // 初期表示が終わるまではキャッシュ構築を始めず、進捗表示も残す（通常読み込みと同じ。解析・安定化でシークした先の画を最初に見せない）
      await showInitialStill(previewT);      // 初期表示は提示時刻を確認して控えた復元位置の静止画で出す（通常読み込みと同じ）
      hideOverlay();
      if (loadSeq !== videoSeq) return false;
      fcResumeAt = 0;      // 初期表示が終わったので、フレームキャッシュ構築をすぐ始める（通常読み込みと同じ）
      fitView(); paint();
      savedFile = file;
      return true;
    } catch (e) {
      if (loadSeq !== videoSeq) return false;      // 別の読み込みに取って代わられた後の失敗では、新しい動画の画面を消したりエラーを出したりしない
      console.warn('復元できませんでした', e);
      S.analyzed = false; S.file = null; S.stab = null; syncStabCheckbox();      // 復元失敗後は動画未取得＝OFF・判定理由空
      clearView(); stage.classList.add('empty'); $('#dropHint').classList.remove('hidden');      // 空の状態に戻し、途中で描いたフレームを残さない
      showError('前回の作業（動画と補助線）の復元に失敗しました。お手数ですが、動画を読み込み直してください。');      // 無言で空に戻すと「リセットされた」ように見えるため、理由を表示する
      return false;
    } finally { restoring = false; S.restoring = false; $('#btnImport').disabled = false; }
  }
  const touchEvents = ['pointerup', 'keyup', 'change', 'input'];
  for (const ev of touchEvents) document.addEventListener(ev, () => { if (S.analyzed) saveSoon(); }, true);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { heartbeat(); save(); } });
  window.addEventListener('pagehide', () => { heartbeat(); save(); });
  // 生存記録は保存先の競合解決（claimSid）と引き継ぎ判定（adoptRecent）の後に始める。
  // 先に書くと、複製された2画面目が元の画面の「動画表示中」の記録を上書きしてしまう
  setTimeout(async () => {
    if (disabled) return;
    await claimSid(); await adoptRecent();
    heartbeat(); setInterval(heartbeat, 4000);      // この画面が生きていることを記録する（リサイズで作り直された後の画面が、引き継いでよい保存先か判断するため）
    await purge(); await restore(); heartbeat();
  }, 50);
  const clearBtn = document.getElementById('btnClearSaved'); if (clearBtn) clearBtn.addEventListener('click', async () => { await reset(); clearBtn.textContent = '消しました'; setTimeout(() => { clearBtn.textContent = '保存した作業を消す'; }, 2000); });
  return { save, saveSoon, reset, restore, noteResize };
})();

