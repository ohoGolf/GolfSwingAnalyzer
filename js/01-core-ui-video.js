const $ = s => document.querySelector(s);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const mid = (a, b) => [(a[0]+b[0])/2, (a[1]+b[1])/2];
const dist = (a, b) => Math.hypot(a[0]-b[0], a[1]-b[1]);
const median = arr => { const s=[...arr].sort((x,y)=>x-y), n=s.length; return n ? (n%2 ? s[(n-1)/2] : (s[n/2-1]+s[n/2])/2) : NaN; };
const fmt = t => t.toFixed(2) + ' s';
/* 端末設定の保存先（localStorage）への共通アクセス。キーと保存形式は従来のまま変えない
   （旧ビルドへ戻しても設定が読めるようにするため）。統一するのは読み書きの入口だけで、
   1つのJSONへはまとめない（1か所の破損で全設定を失ったり、Stage Managerの2窓で
   全体を上書きし合ったりしないため）。検証関数を渡すと、不正な値は既定値に落ちる */
const Store = {
  get(key, validate, fallback){ try { const v = localStorage.getItem(key); return (v != null && (!validate || validate(v))) ? v : fallback; } catch (e) { return fallback; } },
  set(key, value){ try { localStorage.setItem(key, String(value)); } catch (e) {} },
  del(key){ try { localStorage.removeItem(key); } catch (e) {} },
  getJSON(key, validate, fallback){ try { const v = JSON.parse(localStorage.getItem(key) || 'null'); return (v != null && (!validate || validate(v))) ? v : fallback; } catch (e) { return fallback; } },
  setJSON(key, value){ try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {} }
};

const S = {
  file:null, url:null, vw:0, vh:0, dur:0, fps:30,
  setup:null, T:1, dirx:1, view:'back', viewAuto:'back',
  O:null, Oauto:false, Onote:'',
  start:0, end:0, t0:0, tp:0,
  badKeys:false,            // キーフレーム位置表（stss）が無い動画：Chrome でシークが飛ぶため、コマ送りは再生しながら進む精密方式にする
  repaired:false,           // 読み込み時にキーフレーム情報を修復できた動画か
  rangeMode:'one',          // スライダーの範囲：'one'＝ワンスイング区間（既定）、'all'＝全区間
  loadMode:'normal',        // 読み込みモード：'normal'＝通常読み込み、'keep'＝継続読み込み（設定先頭で切替）
  recMode:'normal',         // 録画モード：'normal'＝通常録画、'keep'＝継続録画（設定先頭で切替）
  importSrc:'file',         // 「動画取り込み」ボタンの取り込み方法：'file'＝ファイルから読み込み（既定）、'rec'＝録画。localStorage（gsa.importSrc）に保存し、再起動後も保持する（09で読み込む）
  zoomToolsOn:true,         // 右端の「拡大」「縮小」・パン用矢印ボタンの表示（既定ON）。設定でON/OFFでき、localStorage（gsa.zoomTools）に保存して再起動後も保持する（09で読み込む）
  timeLogOn:false,          // 読み込み直後に動画右上へ出す処理時間の表示（アプリ起動時はOFF。2026-12-22 ユーザー依頼）。設定一番下でON/OFFできるが、次回起動時は再びOFFに戻る
  diagOn:false,             // 動画表示中に左上へ出す診断文字の表示（アプリ起動時はOFF。2026-12-22 ユーザー依頼）。設定一番下でON/OFFできるが、次回起動時は再びOFFに戻る
  expW:0,                   // 書き出し横幅（px）：0＝自動（ズーム・パンで表示に使っている部分の元動画解像度そのまま、既定）、正の値＝その横幅で書き出す（高さは縦横比維持）。設定で変更でき、localStorage（gsa.expW）に保存して再起動後も保持する（09で読み込む）
  analyzed:false, busy:false,
  dupSuspected:false       // 同じ画の重複コマが疑われる動画（録画でカメラの実コマより速いfpsで保存された等）。コマ送りで同じ画を飛ばす判断に使う
};
const video = document.createElement('video');
video.muted = true; video.playsInline = true; video.preload = 'auto';
let wv = video;          // 作業用の動画要素：初回の解析は video を使い、解析後に別の要素に切り替える（プレビューを自由に動かせるようにするため）
video.style.cssText = 'position:fixed;left:0;top:0;width:160px;height:90px;opacity:0.01;pointer-events:none';      // 2pxの極小表示では、PC（Chrome）で提示コマが間引かれて飛ぶ疑いがあるため、提示対象として十分な大きさにする（不透明度0.01で画面にはほぼ見えない。実機診断: PCで描画9/18msでも飛8・復8、iPadでは正常）
document.body.appendChild(video);

/* ---------------- UI helpers ---------------- */
let phaseEls = null;
let barHintDbg = '';      // 上部タップ案内の判定値（js/12 が更新し、診断行に付ける。実機スクショで判定の内訳を確認するため）
function setPhase(txt, frac, status){
  if (!phaseEls) phaseEls = { ov:$('#overlay'), ec:$('#btnErrClose'), ph:$('#phase'), fl:$('#fill'), st:$('#status') };
  phaseEls.ov.classList.remove('hidden'); phaseEls.ec.classList.add('hidden');
  if (txt != null && phaseEls.ph.textContent !== txt) phaseEls.ph.textContent = txt;
  if (frac != null) { const w = Math.round(frac*100) + '%'; if (phaseEls.fl.style.width !== w) phaseEls.fl.style.width = w; }      // 書き出し・解析では毎コマ呼ばれるので、変わっていない表示は書き直さない
  if (status != null && phaseEls.st.textContent !== status) phaseEls.st.textContent = status;
}
let errKeepPrev = false;      // エラーを閉じたときに前の動画の表示を残すか（読み込み前チェックで弾いた場合。10の閉じるボタンで使う）
function showError(msg, keepPrev){ errKeepPrev = !!keepPrev; $('#overlay').classList.remove('hidden'); $('#err').textContent = msg; $('#btnErrClose').classList.remove('hidden'); }
function hideOverlay(){ $('#overlay').classList.add('hidden'); }

/* ---------------- 動画の読み込み・シーク ---------------- */
/* 動画の位置を動かす。どんな状況でも固まらないように、(1)シーク中は現在位置を信用しない、(2)完了通知が来ないときは再試行し、(3)動画要素が壊れていたら読み直し、(4)最後は待たずに先へ進む */
function seekCore(t, el, capMs){
  return new Promise(res => {
    let done = false, tries = 0, tmr = 0;
    // 同じ要素への新しいシークが始まったら、古いシークは用済みとして即座に終わらせる。
    // これが無いと、古いシークの再試行（下の currentTime 代入）が後から実行されて、
    // 新しい位置へ進んだ表示を古い位置へ巻き戻す（Nキーでコマが送られたり戻ったりする原因）
    const gen = (el._gsaSeekGen = (el._gsaSeekGen || 0) + 1);
    const fin = () => { if (done) return; done = true; clearTimeout(tmr); el.removeEventListener('seeked', fin); res(); };
    if (!el.seeking && el.readyState >= 2 && Math.abs(el.currentTime - t) < 0.0004) { setTimeout(fin, 0); return; }   // シーク中は currentTime が目標値を返すので、seeking のときはこの近道を使わない
    el.addEventListener('seeked', fin);
    const startedAt = Date.now();
    const arm = () => { tmr = setTimeout(() => {
      if (done) return;
      if (gen !== el._gsaSeekGen) return fin();      // 新しいシークに取って代わられた：再試行で位置を触らない
      if (!el.seeking && el.readyState >= 2 && Math.abs(el.currentTime - t) < Math.min(0.05, 0.5 / Math.max(1, S.fps || 30))) return fin();      // 受け入れ誤差は半コマ未満（0.05秒固定だと60fpsで約3コマずれて完了扱いになる）
      if (Date.now() - startedAt > (capMs || 3000)) return fin();                  // 総時間の上限：seeking が真のまま完了通知が来ない状態（iPad の復帰直後など）でも必ず終わらせる。これが無いと、コマ操作のループがこのシークを待ち続けて占有され、後続のキー指示が処理されなくなる（2026-12-13「コマ送りキーが効かなくなりました」）。位置は触らないので、遅れて完了したシークの絵は次の操作で描き直される。コマ送りでは短い上限を渡し、1回の操作が数秒止まらないようにする（2026-12-14 IMG_3852.MOV「コマ送りで途中から止まって進まなくなります」）
      if (el.seeking) { arm(); return; }                                // シークが進行中なら現在位置を触らない（触るとシークが最初からやり直しになり、遅い環境ではいつまでも目的のフレームに届かず「コマが飛んで」見える）
      if (Date.now() - startedAt < 1500) { arm(); return; }             // 完了通知が来ない場合の再試行は従来どおり1.5秒待ってから。ただし上の完了判定は短い間隔で繰り返す（同じコマ内への小さなシークでは seeked が来ない環境があり、1.5秒待つとコマ送りが毎回引っかかる）
      if (++tries >= 3) return fin();                                   // 完了通知が来ない：再試行し、それでも駄目なら先へ進む（画面が固まらないことを優先）
      try { el.currentTime = t + (tries === 1 ? 0.0005 : -0.0005); } catch (e) {}
      arm();
    }, 10); };      // 完了判定の間隔：seeked が来ない環境では、この間隔がそのまま1回あたりの余分な待ちになる（書き出し・解析スキャンでは数百回シークする）ため短くする。再試行・上限の時刻判定は従来どおり
    arm();
    try { el.currentTime = t; } catch (e) { fin(); }
  });
}
async function reviveVideo(el){                    // 動画要素がエラー状態・読み込みが外れた状態（iPad のメモリ不足など）のとき、同じ動画を読み直す
  if (!S.url) return;
  try {
    el.src = S.url; el.load();
    await new Promise(res => { const h = () => { el.removeEventListener('loadeddata', h); res(); }; el.addEventListener('loadeddata', h); setTimeout(res, 6000); });
  } catch (e) {}
}
async function seek(t, el, capMs){
  el = el || wv;
  t = Math.min(Math.max(0, t), Math.max(0, S.dur - 0.001));
  if (el.error || el.readyState === 0) await reviveVideo(el);
  await seekCore(t, el, capMs);
}
async function ensureWork(){                        // 解析・書き出し用の動画要素を用意する（無ければ作り、読み込めなければ従来どおり video を共用する）
  if (wv !== video || !S.url) return;
  const url0 = S.url, seq0 = (typeof videoSeq !== 'undefined' ? videoSeq : 0);
  let w = null;
  try {
    w = document.createElement('video'); w.muted = true; w.playsInline = true; w.preload = 'auto'; w.src = url0;
    // 画面に置いていない要素では提示確認（rVFC）が発火しない環境があるため、2pxで画面に置く
    w.style.cssText = 'position:fixed;left:0;top:0;width:160px;height:90px;opacity:0.01;pointer-events:none;z-index:-1';      // 2pxでは提示確認（rVFC）が発火しない・間引かれる環境があり、向き確認や提示待ちが上限までかかる（プレビュー要素と同じ大きさにする）
    document.body.appendChild(w);
    await new Promise((res, rej) => { w.onloadeddata = res; w.onerror = () => rej(new Error('work video')); setTimeout(() => rej(new Error('timeout')), 10000); });
    // 待っている間に動画が切り替わっていたら、古い動画の要素を作業用にしない（寸法が偶然一致しても）
    if (S.url === url0 && (typeof videoSeq === 'undefined' || videoSeq === seq0) && w.videoWidth === S.vw && w.videoHeight === S.vh) wv = w;
    else { try { w.removeAttribute('src'); w.load(); w.remove(); } catch (e) {} }
  } catch (e) {
    if (w) { try { w.removeAttribute('src'); w.load(); w.remove(); } catch (e2) {} }
    console.warn('作業用の動画要素を作れませんでした。プレビューと共用します', e);
  }
}
function releaseWork(){ if (wv !== video) { try { wv.removeAttribute('src'); wv.load(); wv.remove(); } catch (e) {} } wv = video; }
async function sniffCodec(file){          // ファイルの先頭と末尾（moov は末尾にあることも多い）から映像コーデックの目印を探す（エラーの理由を具体的にするため）
  try {
    let s = '';
    s += new TextDecoder('latin1').decode(new Uint8Array(await file.slice(0, 262144).arrayBuffer()));
    if (file.size > 262144) s += new TextDecoder('latin1').decode(new Uint8Array(await file.slice(Math.max(0, file.size - 1048576)).arrayBuffer()));
    if (s.includes('hvc1') || s.includes('hev1')) return 'hevc';
    if (s.includes('mp4v')) return 'mp4v';
    if (s.includes('avc1')) return 'avc';
    if (s.includes('vp09') || s.includes('vp08')) return 'vp';
  } catch (e) {}
  return '';
}
function mp4vMessage(name){          // MPEG-4 Part 2（mp4v）はどのブラウザでも再生できないため、理由と対処を具体的に伝える（2022-09-22-102733.mp4 で確認）
  return '「' + name + '」は MPEG-4 Part 2（mp4v）形式のため、このアプリでは再生できません。拡張子が .mp4 でも、中身のコーデックが違うと読み込めません。H.264 形式に変換したファイルなら読み込めます。変換の方法が分からなければ、このファイルを Muse に渡してください。変換したコピーを用意します。';
}
async function codecOfFile(file){          // moov の stsd（コーデック表）を実際にたどって映像コーデック名を返す。文字列検索の sniffCodec と違い、メタデータ中の偶然の一致では誤判定しないので、読み込み前の判定に使える。判定できなければ ''
  const parse = buf => {
    const dv = new DataView(buf), n = buf.byteLength;
    const typeAt = o => String.fromCharCode(dv.getUint8(o), dv.getUint8(o + 1), dv.getUint8(o + 2), dv.getUint8(o + 3));
    function boxes(start, end){ const out = []; let o = start; while (o + 8 <= end) { let sz = dv.getUint32(o), hdr = 8; if (sz === 1) { sz = Number(dv.getBigUint64(o + 8)); hdr = 16; } else if (sz === 0) sz = end - o; if (sz < 8 || o + sz > end) break; out.push({ t:typeAt(o + 4), o, sz, hdr }); o += sz; } return out; }
    let moov = null;
    for (const b of boxes(0, n)) if (b.t === 'moov') { moov = b; break; }
    if (!moov) {      // 末尾スライスが mdat の途中から始まる場合は 'moov' のバイト列から探す（detectBadKeys と同じ方法）
      const u8 = new Uint8Array(buf);
      for (let i = 4; i + 4 <= n && !moov; i++) {
        if (u8[i] === 0x6d && u8[i + 1] === 0x6f && u8[i + 2] === 0x6f && u8[i + 3] === 0x76) {
          const o = i - 4, sz = dv.getUint32(o);
          if (sz >= 8 && o + sz <= n) moov = { t:'moov', o, sz, hdr:8 };
        }
      }
    }
    if (!moov) return [];
    const types = [];
    const descend = (box, path) => {
      if (!path.length) {      // stsd：版・フラグ4バイト＋件数4バイト＋先頭エントリ（サイズ4バイト＋形式名4バイト）
        if (box.o + box.hdr + 16 <= box.o + box.sz) types.push(typeAt(box.o + box.hdr + 12));
        return;
      }
      for (const b of boxes(box.o + box.hdr, box.o + box.sz)) if (b.t === path[0]) descend(b, path.slice(1));
    };
    descend(moov, ['trak', 'mdia', 'minf', 'stbl', 'stsd']);
    return types;
  };
  try {
    let types = parse(await file.slice(0, 262144).arrayBuffer());
    if (!types.length && file.size > 262144) types = parse(await file.slice(Math.max(0, file.size - 1048576)).arrayBuffer());
    for (const c of ['avc1', 'hvc1', 'hev1', 'av01', 'vp09', 'vp08']) if (types.includes(c)) return c;      // 再生できる映像トラックがあればそちらを優先（mp4v との二重トラック等の誤判定防止）
    if (types.includes('mp4v')) return 'mp4v';
    return types[0] || '';
  } catch (e) { return ''; }
}
async function detectBadKeys(file){          // MP4/MOV の映像トラックにキーフレーム位置表（stss）があるかを調べる。無いファイルは形式上「全フレームがキーフレーム」扱いになり、Chrome ではシークが次の本物のキーフレームまで飛ぶ（コマ送り・スライダーでフレームが飛ぶ原因）。moov は先頭か末尾にあるので両端から探す
  const walk = buf => {
    const dv = new DataView(buf), n = buf.byteLength;
    const typeAt = o => String.fromCharCode(dv.getUint8(o), dv.getUint8(o + 1), dv.getUint8(o + 2), dv.getUint8(o + 3));
    function boxes(start, end){ const out = []; let o = start; while (o + 8 <= end) { let sz = dv.getUint32(o), hdr = 8; if (sz === 1) { sz = Number(dv.getBigUint64(o + 8)); hdr = 16; } else if (sz === 0) sz = end - o; if (sz < 8 || o + sz > end) break; out.push({ t:typeAt(o + 4), o, sz, hdr }); o += sz; } return out; }
    function find(start, end, path){ if (!path.length) return { s:start, e:end }; for (const b of boxes(start, end)) { if (b.t !== path[0]) continue; if (path.length === 1) return { s:b.o + b.hdr, e:b.o + b.sz }; const r = find(b.o + b.hdr, b.o + b.sz, path.slice(1)); if (r) return r; } return null; }
    let moov = null;
    for (const b of boxes(0, n)) if (b.t === 'moov') { moov = b; break; }
    if (!moov) {      // スライスが mdat の途中から始まっている場合（末尾の moov を末尾スライスで読むとき）は、先頭からの走査では見つからないので 'moov' のバイト列から探す
      const u8 = new Uint8Array(buf);
      for (let i = 4; i + 4 <= n && !moov; i++) {
        if (u8[i] === 0x6d && u8[i + 1] === 0x6f && u8[i + 2] === 0x6f && u8[i + 3] === 0x76) {
          const o = i - 4, sz = dv.getUint32(o);
          if (sz >= 8 && o + sz <= n) moov = { t:'moov', o, sz, hdr:8 };
        }
      }
    }
    if (!moov) return null;
    for (const tr of boxes(moov.o + moov.hdr, moov.o + moov.sz)) {
      if (tr.t !== 'trak') continue;
      const h = find(tr.o + tr.hdr, tr.o + tr.sz, ['mdia', 'hdlr']); if (!h) continue;
      if (typeAt(h.s + 8) !== 'vide') continue;      // hdlr の中身：version/flags(4) + pre_defined(4) の次が handler_type
      const stbl = find(tr.o + tr.hdr, tr.o + tr.sz, ['mdia', 'minf', 'stbl']); if (!stbl) return null;
      return boxes(stbl.s, stbl.e).some(b => b.t === 'stss');
    }
    return null;
  };
  try {
    const head = await file.slice(0, Math.min(file.size, 4 * 1024 * 1024)).arrayBuffer();
    let r = walk(head); if (r !== null) return !r;
    if (file.size > 4 * 1024 * 1024) { const tail = await file.slice(Math.max(0, file.size - 8 * 1024 * 1024)).arrayBuffer(); r = walk(tail); if (r !== null) return !r; }
  } catch (e) {}
  return false;
}
async function repairBadKeys(file){          // キーフレーム位置表（stss）が無い MP4/MOV を、読み込み時にアプリ内で修復する：映像サンプルの中身を見て本物のキーフレーム（IDR）を探し、stss を作って moov に挿入した Blob を返す。修復後は通常の動画とまったく同じにシークできる。失敗したら null（元のファイルで読み込む）
  try {
    const buf = await file.arrayBuffer();
    const u8 = new Uint8Array(buf), dv = new DataView(buf), n = buf.byteLength;
    const typeAt = o => String.fromCharCode(u8[o], u8[o + 1], u8[o + 2], u8[o + 3]);
    function boxes(start, end){ const out = []; let o = start; while (o + 8 <= end) { let sz = dv.getUint32(o), hdr = 8; if (sz === 1) { sz = Number(dv.getBigUint64(o + 8)); hdr = 16; } else if (sz === 0) sz = end - o; if (sz < 8 || o + sz > end) break; out.push({ t:typeAt(o + 4), o, sz, hdr }); o += sz; } return out; }
    function find(start, end, path){ if (!path.length) return { s:start, e:end }; for (const b of boxes(start, end)) { if (b.t !== path[0]) continue; if (path.length === 1) return { s:b.o + b.hdr, e:b.o + b.sz, box:b }; const r = find(b.o + b.hdr, b.o + b.sz, path.slice(1)); if (r) return r; } return null; }
    const top = boxes(0, n);
    const moovB = top.find(b => b.t === 'moov'); if (!moovB) return null;
    const mdatB = top.find(b => b.t === 'mdat');
    let vt = null, stbl = null, kids = null;
    for (const tr of boxes(moovB.o + moovB.hdr, moovB.o + moovB.sz)) {
      if (tr.t !== 'trak') continue;
      const h = find(tr.o + tr.hdr, tr.o + tr.sz, ['mdia', 'hdlr']); if (!h || typeAt(h.s + 8) !== 'vide') continue;
      const sb = find(tr.o + tr.hdr, tr.o + tr.sz, ['mdia', 'minf', 'stbl']); if (!sb) continue;
      vt = tr; stbl = sb; kids = boxes(sb.s, sb.e); break;
    }
    if (!stbl || kids.some(b => b.t === 'stss')) return null;          // 既に stss がある（壊れていない）なら何もしない
    const kb = t => kids.find(b => b.t === t);
    const stsdB = kb('stsd'), sttsB = kb('stts'), stscB = kb('stsc'), stszB = kb('stsz');
    const coB = kb('stco') || kb('co64');
    if (!stsdB || !sttsB || !stscB || !stszB || !coB) return null;
    if (typeAt(stsdB.o + stsdB.hdr + 12) !== 'avc1') return null;          // 対象は H.264（avc1）だけ。stsd の中身：version/flags(4)＋entry_count(4)＋エントリの size(4) の次が 'avc1'
    let lenSize = 4;          // avcC から NAL 長フィールドのバイト数を得る
    { const s = stsdB.o, e = stsdB.o + stsdB.sz; for (let i = s; i + 8 < e; i++) { if (typeAt(i + 4) === 'avcC') { lenSize = (u8[i + 8 + 4] & 3) + 1; break; } } }
    const u32 = o => dv.getUint32(o);
    const szC = stszB.o + stszB.hdr, fixedSz = u32(szC + 4), nSamp = u32(szC + 8);
    if (!nSamp || nSamp > 3000000) return null;
    const sizes = new Uint32Array(nSamp);
    for (let i = 0; i < nSamp; i++) sizes[i] = fixedSz || u32(szC + 12 + i * 4);
    const coC = coB.o + coB.hdr, nChunk = u32(coC + 4), is64 = coB.t === 'co64';
    const chunkOff = new Array(nChunk);
    for (let i = 0; i < nChunk; i++) chunkOff[i] = is64 ? Number(dv.getBigUint64(coC + 8 + i * 8)) : u32(coC + 8 + i * 4);
    const scC = stscB.o + stscB.hdr, nSc = u32(scC + 4), scEnt = [];
    for (let i = 0; i < nSc; i++) scEnt.push([u32(scC + 8 + i * 12), u32(scC + 12 + i * 12)]);
    const keys = [];
    let sample = 0;
    for (let c = 0; c < nChunk && sample < nSamp; c++) {
      let per = 0; for (const [first, cnt] of scEnt) { if (first <= c + 1) per = cnt; else break; }
      let off = chunkOff[c];
      for (let k = 0; k < per && sample < nSamp; k++, sample++) {
        const end = off + sizes[sample]; let p = off, idr = false, guard = 0;
        while (p + lenSize < end && guard++ < 64) {
          let ln = 0; for (let b = 0; b < lenSize; b++) ln = ln * 256 + u8[p + b];
          if (ln <= 0 || p + lenSize + ln > end + lenSize) break;
          if ((u8[p + lenSize] & 0x1f) === 5) { idr = true; break; }
          p += lenSize + ln;
        }
        if (idr) keys.push(sample + 1);
        off = end;
      }
    }
    if (!keys.length) return null;
    const stssLen = 16 + keys.length * 4, stss = new Uint8Array(stssLen), sd = new DataView(stss.buffer);
    sd.setUint32(0, stssLen); stss.set([0x73, 0x74, 0x73, 0x73], 4);          // 'stss'
    sd.setUint32(12, keys.length);
    keys.forEach((k, i) => sd.setUint32(16 + i * 4, k));
    const ins = sttsB.o + sttsB.sz;          // stts の直後に挿入する
    const out = new Uint8Array(n + stssLen), odv = new DataView(out.buffer);
    out.set(u8.subarray(0, ins), 0); out.set(stss, ins); out.set(u8.subarray(ins), ins + stssLen);
    const anc = [moovB, vt];          // 挿入点を含む祖先ボックスのサイズを増やす（moov, trak, mdia, minf, stbl）
    for (const p of [['mdia'], ['mdia', 'minf'], ['mdia', 'minf', 'stbl']]) { const r = find(vt.o + vt.hdr, vt.o + vt.sz, p); if (r && r.box) anc.push(r.box); }
    for (const b of anc) { if (b.hdr === 16) odv.setBigUint64(b.o + 8, BigInt(b.sz + stssLen)); else odv.setUint32(b.o, b.sz + stssLen); }
    if (mdatB && moovB.o < mdatB.o) {          // moov が mdat より前にある場合は、全トラックのチャンクオフセットを挿入分だけずらす
      for (const tr of boxes(moovB.o + moovB.hdr, moovB.o + moovB.sz)) {
        if (tr.t !== 'trak') continue;
        for (const t2 of ['stco', 'co64']) {
          const r = find(tr.o + tr.hdr, tr.o + tr.sz, ['mdia', 'minf', 'stbl', t2]); if (!r || !r.box) continue;
          const cnt = u32(r.s + 4), is6 = t2 === 'co64';
          const base = r.s + 8 + (r.box.o >= ins ? stssLen : 0);
          for (let i = 0; i < cnt; i++) {
            if (is6) odv.setBigUint64(base + i * 8, odv.getBigUint64(base + i * 8) + BigInt(stssLen));
            else odv.setUint32(base + i * 4, odv.getUint32(base + i * 4) + stssLen);
          }
        }
      }
    }
    return new Blob([out], { type: file.type || 'video/mp4' });
  } catch (e) { return null; }
}
async function loadVideo(file){
  releaseWork();
  if (S.url) URL.revokeObjectURL(S.url);
  S.url = URL.createObjectURL(file);
  video.src = S.url;
  await new Promise((res, rej) => {
    const timer = setTimeout(() => rej(new Error('動画の読み込みが時間切れになりました。もう一度お試しください。')), 30000);      // loadeddata も error も来ない場合に進捗表示のまま固まらないようにする（iPadのデコーダ停滞対策）
    video.onloadeddata = () => { clearTimeout(timer); res(); };
    video.onerror = async () => { clearTimeout(timer);
      const c = await sniffCodec(file);
      if (c === 'hevc') rej(new Error('この動画は HEVC（H.265）形式で、いまのブラウザ／端末では再生に対応していません。iPhone・iPad の Safari や、HEVC 拡張機能入りの Edge では再生できる場合があります。PC の Chrome で見る場合は、動画を H.264 形式に変換してお試しください。'));
      else if (c === 'mp4v') rej(new Error(mp4vMessage(file.name)));
      else rej(new Error('この動画を読み込めませんでした（コーデック非対応の可能性があります）'));
    };
  });
  S.vw = video.videoWidth; S.vh = video.videoHeight; S.dur = video.duration;
  if (!isFinite(S.dur) || S.dur <= 0.5) throw new Error('動画の長さを取得できませんでした');
}
function snapFps(f){          // 標準的なフレームレートに近い値はその値に寄せる（59.94等）。寄せられない値はそのまま（録画動画の62.95fps等）
  if (!(f > 0) || !isFinite(f)) return 0;
  const std = [23.976,24,25,29.97,30,48,50,59.94,60,119.88,120,239.76,240,260];
  let best = std[0]; for (const s of std) if (Math.abs(s-f) < Math.abs(best-f)) best = s;
  return Math.abs(best-f)/best < 0.03 ? best : Math.round(f*100)/100;
}
async function fpsFromContainer(file){          // MP4/MOV の stts（フレーム間隔表）から実フレームレートを読む。再生して測る方法は表示リフレッシュ（60Hz等）より速い動画ではコマが間引かれて測れず、120/260fps録画でfpsを誤ってコマ戻しがずれるため、コンテナの値が取れればそちらを優先する
  const walk = buf => {
    const dv = new DataView(buf), n = buf.byteLength;
    const typeAt = o => String.fromCharCode(dv.getUint8(o), dv.getUint8(o + 1), dv.getUint8(o + 2), dv.getUint8(o + 3));
    function boxes(start, end){ const out = []; let o = start; while (o + 8 <= end) { let sz = dv.getUint32(o), hdr = 8; if (sz === 1) { sz = Number(dv.getBigUint64(o + 8)); hdr = 16; } else if (sz === 0) sz = end - o; if (sz < 8 || o + sz > end) break; out.push({ t:typeAt(o + 4), o, sz, hdr }); o += sz; } return out; }
    function find(start, end, path){ if (!path.length) return { s:start, e:end }; for (const b of boxes(start, end)) { if (b.t !== path[0]) continue; if (path.length === 1) return { s:b.o + b.hdr, e:b.o + b.sz }; const r = find(b.o + b.hdr, b.o + b.sz, path.slice(1)); if (r) return r; } return null; }
    let moov = null;
    for (const b of boxes(0, n)) if (b.t === 'moov') { moov = b; break; }
    if (!moov) {      // スライスが mdat の途中から始まる場合（末尾の moov）は 'moov' のバイト列から探す（detectBadKeys と同じ方法）
      const u8 = new Uint8Array(buf);
      for (let i = 4; i + 4 <= n && !moov; i++) {
        if (u8[i] === 0x6d && u8[i + 1] === 0x6f && u8[i + 2] === 0x6f && u8[i + 3] === 0x76) {
          const o = i - 4, sz = dv.getUint32(o);
          if (sz >= 8 && o + sz <= n) moov = { t:'moov', o, sz, hdr:8 };
        }
      }
    }
    if (!moov) return 0;
    for (const tr of boxes(moov.o + moov.hdr, moov.o + moov.sz)) {
      if (tr.t !== 'trak') continue;
      const h = find(tr.o + tr.hdr, tr.o + tr.sz, ['mdia', 'hdlr']); if (!h || typeAt(h.s + 8) !== 'vide') continue;
      const md = find(tr.o + tr.hdr, tr.o + tr.sz, ['mdia', 'mdhd']); if (!md) continue;
      const ver = dv.getUint8(md.s);
      const timescale = dv.getUint32(md.s + (ver === 1 ? 20 : 12));      // mdhd：version/flags＋作成/更新時刻の次が timescale
      const st = find(tr.o + tr.hdr, tr.o + tr.sz, ['mdia', 'minf', 'stbl', 'stts']); if (!st || !timescale) continue;
      const cnt = dv.getUint32(st.s + 4);
      if (!cnt || cnt > 100000 || st.s + 8 + cnt * 8 > st.e) continue;
      let frames = 0, units = 0;
      for (let i = 0; i < cnt; i++) { const c = dv.getUint32(st.s + 8 + i * 8), d = dv.getUint32(st.s + 12 + i * 8); frames += c; units += c * d; }
      if (frames > 1 && units > 0) { const f = timescale * frames / units; if (f >= 5 && f <= 1000) return f; }
    }
    return 0;
  };
  const countSamples = buf => {            // 総サンプル数（フレーム数）を数える。MediaRecorder の断片化MP4は stts が空で上の方法では読めないため、moof 内の trun のサンプル数を合計する。通常MP4では stsz のサンプル数を使う
    const dv = new DataView(buf), n = buf.byteLength;
    const typeAt = o => String.fromCharCode(dv.getUint8(o), dv.getUint8(o + 1), dv.getUint8(o + 2), dv.getUint8(o + 3));
    let samples = 0;
    const scan = (start, end, depth) => {
      let o = start;
      while (o + 8 <= end) {
        let sz = dv.getUint32(o), hdr = 8;
        if (sz === 1) { sz = Number(dv.getBigUint64(o + 8)); hdr = 16; } else if (sz === 0) sz = end - o;
        if (sz < 8 || o + sz > end) break;
        const t = typeAt(o + 4);
        if (t === 'trun' && o + hdr + 8 <= o + sz) samples += dv.getUint32(o + hdr + 4);            // trun：version/flags の次が sample_count
        else if (t === 'stsz' && o + hdr + 12 <= o + sz) samples += dv.getUint32(o + hdr + 8);      // stsz：version/flags＋sample_size の次が sample_count
        else if (depth < 6 && ['moov', 'trak', 'mdia', 'minf', 'stbl', 'moof', 'traf'].includes(t)) scan(o + hdr, o + sz, depth + 1);
        o += sz;
      }
    };
    scan(0, n, 0);
    return samples;
  };
  try {
    let f = walk(await file.slice(0, Math.min(file.size, 4 * 1024 * 1024)).arrayBuffer());
    if (!f && file.size > 4 * 1024 * 1024) f = walk(await file.slice(Math.max(0, file.size - 8 * 1024 * 1024)).arrayBuffer());
    if (!f && S.dur > 0 && file.size <= 256 * 1024 * 1024) {      // stts で読めない形式（断片化MP4等）は、総フレーム数÷長さで求める。録画直後は引き継いだ実測fpsよりこちらの実値を優先する（実測は表示リフレッシュで水増しされる場合がある）
      const samples = countSamples(await file.arrayBuffer());
      if (samples > 10) { const g = samples / S.dur; if (g >= 5 && g <= 1000) f = g; }
    }
    return f;
  } catch (e) { return 0; }
}
async function estimateFps(file, knownFps){
  S.dupSuspected = false;
  if (file) { const cf = await fpsFromContainer(file); if (cf) {
    // 録画直後で、ファイルのコマ数÷長さが録画時の実測（カメラが実際に排出した
    // コマの速さ）のほぼ整数倍になっている場合は、同じ画が重複して保存されて
    // いる疑いが強い。そのまま格子にすると、コマ送りで画が変わらないのに
    // コマ数字だけ増え、時々大きく進む（2026-12-17 録画動画の報告）。
    // 格子は実測側に合わせ、重複コマはコマ送り側でも飛ばす
    if (knownFps > 0 && cf > knownFps * 1.4) {
      const ratio = cf / knownFps;
      if (Math.abs(ratio - Math.round(ratio)) < 0.25) { S.dupSuspected = true; return snapFps(knownFps); }
    }
    return snapFps(cf);
  } }      // コンテナの実値が最優先（表示速度に縛られない）
  if (knownFps > 0) return snapFps(knownFps);      // 録画直後は録画時の実測fpsを引き継ぐ（WebM等でコンテナから読めない場合）
  if (!('requestVideoFrameCallback' in video)) return 30;
  await seek(Math.min(0.3, S.dur/3));
  const times = [];
  await new Promise(res => {
    let n = 0, done = false;
    const fin = () => { if (!done) { done = true; video.pause(); res(); } };
    const cb = (now, meta) => { times.push(meta.mediaTime); if (++n < 30) video.requestVideoFrameCallback(cb); else fin(); };
    video.requestVideoFrameCallback(cb);
    video.play().catch(fin);
    setTimeout(fin, 3000);
  });
  const d = [];
  for (let i=1;i<times.length;i++){ const x = times[i]-times[i-1]; if (x > 0.002 && x < 0.2) d.push(x); }
  if (d.length < 3) return 30;
  return snapFps(1/median(d));
}

