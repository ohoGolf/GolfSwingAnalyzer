/* ================= iPad など：画面の復帰・文字選択・上側の余白 ================= */
// 別のアプリから戻ったとき・スリープから戻ったとき：待機中の印をリセットし、動画要素が外れていれば読み直し、コマ送りと同じ効果（少し動かして戻す）でデコーダーを起こしてから描き直す
let waking = false, wasHidden = false;
async function wake(){
  if (waking || !S.analyzed || document.visibilityState === 'hidden') return;
  if (!wasHidden) return;      // 「隠れていた→見えた」遷移でのみ行う（フォーカスが戻っただけで再生を止めない）
  wasHidden = false;
  if (S.busy || S.rtExport || (typeof intakeBusy !== 'undefined' && intakeBusy) || S.restoring || (typeof recMR !== 'undefined' && recMR)) return;      // 書き出し・読み込み・復元・録画中は共有動画要素をシークしない
  if (playActive() || previewBusy || previewNext !== null || stepQueue.length) return;      // 再生・操作中は止めたりシークしたりしない
  waking = true;
  const op0 = userOpSeq;      // 復帰処理中にユーザーが操作したら、古い位置へシーク・停止して上書きしない
  try {
    stopPlayAll();      // 待機中の印（previewBusy）は外から落とさない（実行中の表示処理ループの排他を壊し、二重ループになるため。固まった処理は世代管理と上限時間で見捨てられる）
    if (srcIsMjpeg()) { fitView(); paint(); updateTimeUI(); return; }      // JPEG方式は動画要素を起こさず、表示コマのJPEGフレームを描き直すだけ
    if (video.error || video.readyState < 2) await reviveVideo(video);
    if (op0 !== userOpSeq || playing || playStarting || previewBusy || previewNext !== null || stepQueue.length) return;
    const t = Math.min(Math.max(previewT, 0), Math.max(0, S.dur - 0.06));
    await seek(t + 0.04, video);
    if (op0 !== userOpSeq || playing || playStarting || previewBusy || previewNext !== null || stepQueue.length) return;
    try { const pr = video.play(); if (pr) await Promise.race([pr, sleep(700)]); if (op0 === userOpSeq && !playing && !playStarting) video.pause(); } catch (e) {}      // 一度再生してデコーダーを起こす（iPadでは、停止したままシークしても新しいフレームが表示されず、スライダーやコマ送りが効かないように見えるため。再開後に再生ボタンで直るのはこのため）
    if (op0 !== userOpSeq || playing || playStarting || previewBusy || previewNext !== null || stepQueue.length) return;
    await seek(t, video);
    if (op0 !== userOpSeq || playing || playStarting || previewBusy || previewNext !== null || stepQueue.length) return;
    fitView(); paint(); updateTimeUI();
  } catch (e) { console.warn('wake', e); }
  finally { waking = false; }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') setTimeout(wake, 80); else { wasHidden = true; if (!S.busy) releaseWork(); } });   // 画面が隠れるときは作業用の動画要素を手放してメモリを空ける
window.addEventListener('pageshow', () => setTimeout(wake, 80));
window.addEventListener('focus', () => setTimeout(wake, 120));
// 指をスライドしたときに文字や部品が選択されて、画面が固まったように見えるのを防ぐ（入力欄は除く）
document.addEventListener('selectstart', e => { const t = e.target && e.target.nodeType === 1 ? e.target : (e.target && e.target.parentElement); if (!(t && t.closest && t.closest('input,select,textarea'))) e.preventDefault(); });
document.addEventListener('contextmenu', e => { const t = e.target; if (!(t && t.closest && t.closest('input,select,textarea,a'))) e.preventDefault(); });
// 起動直後は iPad ビューアのファイル名バーが表示されて全体が下にシフトし、動画表示エリアが
// そのぶん狭い。ウィンドウ上部付近（上側の余白の帯）をタップするとバーが消えて全体が上に
// シフトし、動画を広く見られることが実機で分かっている（2026-12-12 ユーザー報告）。
// そのタップと同じことをページ側から自動実行できないか検討した結果:
// - 合成したタップ／クリックはビューア（ネイティブ）側のジェスチャ判定には届かない。
// - スクロールの疑似操作（前ビルドで試行）は実機で効かなかったため取りやめた。
// - フルスクリーン要求は、対応している環境（document.fullscreenEnabled）でのみ、
//   起動時と上部帯への最初のタップ時に試す。ユーザー操作起点でないと拒否される環境や
//   非対応のビューアでは何も起きない（失敗は握りつぶす）。PCでは勝手に全画面にしないよう
//   iOS系タッチ端末に限る。
// 自動実行が保証できないため、次善策として上側の余白の帯（--toppad）を意図的に
// タップ消費しない領域として残し、そこへ「タップするとファイル名表示が消える」案内を出す。
// 案内はバーが表示されて全体が下にシフトし、動画画面が狭くなっている状態で出し、
// バーが消えて上にシフトし動画が広くなった状態では消す。
// 2026-12-14 ユーザー実機報告: バー表示中は案内が見えず、バー非表示で見える＝逆。
// 旧判定（baseH=初回指標・maxH=最大指標・seenWide）には次の欠陥があった:
// - 起動時にバーが非表示（広い状態）だと seenWide が立たず、バー出入りを一度観測するまで
//   広い状態のまま案内が出続ける（初期状態の前提に依存していた）。
// - baseH は下がる方向・maxH は上がる方向にしか動かないため、窓のリサイズや遷移途中の値で
//   基準が汚染されると判定が固定化する。
// - 更新が resize 等のイベント依存で、バー出入りで resize が来ずタップもビューア側に
//   消費される形では状態遷移を取りこぼし、古い表示のまま固定される。
// - 配置が env(safe-area-inset-top) にバー高さが含まれる前提で、含まれない形では文が
//   帯の上部に置かれてバーの裏に隠れる（実機スクショ測定: バー下端は上端から約86px、
//   ヘッダー上端はバー表示時約142px・非表示時約56pxで、その間の帯は約56px）。
// そこで判定は「観測した2状態（小さい方＝狭い／大きい方＝広い）のどちらに近いか」で行い、
// 初期状態を前提にしない。まだ1状態しか観測していない間は絶対的な信号
// （押し下げ量・全高かどうか）で判定し、どちらとも言えない場合だけ従来どおり
// 「起動直後はバー表示」を前提に案内を出す。配置は CSS の safe-area 計算に頼らず、
// 毎回の更新で文の下端をヘッダー上端に合わせて帯の中（バーの下端より下）に置く。
// 帯以外は従来どおり全タップ消費で、バーが出入りして画面が上下する状態は壊さない
(function(){
  const isiOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (!isiOS || !isTouchDevice()) return;
  const hint = $('#barHint'); if (!hint) return;
  // 上側の余白は56px固定（設定項目は2026-12-16に削除。旧保存値が0等でも案内帯が
  // 無くならないよう、保存値は読まない）。--toppad を設定する処理はこの後にもあるため、
  // 初回判定の前に先に適用する（初回だけ余白0として判定しない）
  document.documentElement.style.setProperty('--toppad', '56px');
  const toppad = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--toppad')) || 0;
  // 状態の指標: バーの出入りは環境により (a) WebView が縮んで innerHeight が減る、
  // (b) バーが重なって safe-area ぶんヘッダーが下がる、(c) visualViewport が縮む／
  // ずれる、のいずれか（または複合）で現れる。そこで指標を
  // 「min(innerHeight, visualViewport高さ) − ヘッダー上端位置 ＋ 上側の余白
  //   − visualViewportの上ずれ」とし、どの形でもバー表示＝指標小・非表示＝指標大に
  // なるようにする。上側の余白を足すのは、設定で余白を変えても指標が動かないため
  // （ヘッダー上端には余白が含まれるので相殺される）
  const measure = () => {
    const hdr = document.querySelector('header.top');
    const ht = hdr ? hdr.getBoundingClientRect().top : toppad();
    const vv = window.visualViewport;
    const vh = vv && vv.height ? Math.min(window.innerHeight, vv.height) : window.innerHeight;
    const vo = vv ? (vv.offsetTop || 0) : 0;
    const sy = window.screenY != null ? window.screenY : (window.screenTop || 0);      // WebView の枠自体が上下する形ではページ側の寸法・位置が変わらなくても、枠の画面上の位置が変わることがある。診断とシフト検出に使う
    return { h: vh - ht + toppad() - vo, ht, sy };
  };
  let lo = null;       // 観測した指標の小さい方（バー表示・狭い状態の目安）
  let hi = null;       // 観測した指標の大きい方（バー非表示・広い状態の目安）
  let lastW = window.innerWidth;
  let dismissed = false;      // 上部帯タップでバーが切り替わったのに指標が変わらない環境（WebViewの枠だけが上下し、ページ側の寸法・位置に一切現れない形）では、判定では追随できない。その場合はタップ自体を「切り替えできた／覚えた」印として案内を消す
  let dismissedConfirmed = false;      // 指標の動きで「バーが消えた」と確認できた消去か。確認できない消去（指標無変化の反転）は仮の消去として扱い、バー表示が続く場合は後で案内を戻す（2026-12-16 実機報告: 動画操作中に案内が消えたまま戻らなかった。スクショではバー表示・ht=142なのに消去印が立っていた）
  let dismissedAt = 0;      // 仮の消去をした時刻（戻すまでの猶予判定用）
  let prevBarShown = null;
  let hintShown = false;      // 直近の更新で案内を出していたか（帯タップが「バーを消すタップ」か「バーが戻るタップ」かの判定に使う）
  let lastSy = null;      // 直近の WebView 枠の画面上位置（枠だけが上下する形のシフト検出用）
  let lastH = null, stableN = 0, awayN = 0, outlierN = 0;      // 基準へ入れてよい安定サンプルの判定用（遷移途中・リサイズ中の値を基準にしない）
  let lastZoomAt = null, falseStreak = 0, menuTopWritten = -1;
  let lastBandTapAt = 0;      // 帯タップの時刻（枠の上下移動を、窓ドラッグではなくバー出入りとみなす範囲を限るため）
  const update = () => {
    if (typeof playing !== 'undefined' && playing) return;      // 再生中は500msごとのレイアウト読み取り（getBoundingClientRect等）を行わない（周期的な引っかかりの要因になる。案内の状態は再生中に変わらず、停止後の更新で追随する）
    // 窓の幅が変わったら（Stage Manager の窓リサイズ・2画面・向き変更）高さの基準も
    // 変わるので取り直す。バーの出入りでは幅は変わらない
    if (Math.abs(window.innerWidth - lastW) > 2) { lo = null; hi = null; lastW = window.innerWidth; lastH = null; stableN = 0; awayN = 0; outlierN = 0; }
    const m = measure(), h = m.h;
    // 基準（lo/hi）へ入れるのは安定したサンプルだけにする。ピンチ中・ピンチ終了直後、
    // 全画面中、数値入力のキーボード表示中は指標が一時的に大きく動き、基準を汚染する。
    // バー出入りの遷移途中や窓の高さリサイズ中の中間値も、2回連続でほぼ同じ値に
    // なるまでは基準に入れない（判定自体は毎回行う）
    const zooming = window.visualViewport && window.visualViewport.scale > 1.01;
    if (zooming) lastZoomAt = Date.now();
    const ae = document.activeElement;
    const excludeReason = zooming ? 'zoom' : (lastZoomAt !== null && Date.now() - lastZoomAt < 1000 ? 'zoom後' : (document.fullscreenElement ? '全画面' : (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA') ? '入力中' : '')));
    // 設定パネルの上端は、実測したヘッダーの押し下げ量（上側の余白を超えた分＝
    // ファイル名バーの高さ）に合わせる。ただし入力中・ピンチ中など指標が一時的に
    // 動く間は更新せず、上限も110pxに抑える。以前は入力中の膨らんだ実測値をそのまま
    // 渡し、固定ヘッダーとその上の真っ白な帯がメニュー内容を隠した
    // （2026-12-16 実機報告。診断は除外:入力中だった）。変化が小さい間は書き換えない
    if (!excludeReason && !(window.scrollY > 2)) {
      const menuTop = Math.min(110, Math.max(0, Math.round(m.ht - toppad())));
      if (menuTopWritten < 0 || Math.abs(menuTop - menuTopWritten) >= 4) { menuTopWritten = menuTop; document.documentElement.style.setProperty('--menuTop', menuTop + 'px'); }
    }
    if (lastH !== null && Math.abs(h - lastH) <= 3) stableN++; else stableN = 1;
    lastH = h;
    const stable = stableN >= 2;
    if (!excludeReason && lo === null && hi === null) { lo = h; hi = h; }      // 最初の1サンプルだけは基準の種にする（起動直後に帯タップされても、初期状態を2状態判定へ使えるように）
    else if (!excludeReason && stable) {
      const candLo = lo === null ? h : Math.min(lo, h);
      const candHi = hi === null ? h : Math.max(hi, h);
      if (candHi - candLo > 220) {
        // 観測幅が220pxを超える値は外れ値として基準更新だけ見送る。以前は両基準を
        // その値へリセットしていたため、遷移中の値に基準が固定されることがあった。
        // 安定した値が4回続いてなお幅が大きい場合だけ、窓の大きさ自体が変わったと
        // みなして安定値で取り直す
        if (++outlierN >= 4) { lo = h; hi = h; outlierN = 0; awayN = 0; }
      } else {
        lo = candLo; hi = candHi; outlierN = 0;
        // 高さだけの窓リサイズ後は、安定値が両基準から離れた中間に来ることがある。
        // その状態が4回続いたら近い方の基準を安定値へ寄せて自己回復する
        // （バー表示が長く続く通常ケースでは安定値が lo 近傍なので発火しない）
        if (hi - lo >= 24 && h - lo >= 30 && hi - h >= 30) {
          if (++awayN >= 4) { if (h - lo <= hi - h) lo = h; else hi = h; awayN = 0; }
        } else awayN = 0;
      }
    } else if (!stable) { awayN = 0; outlierN = 0; }
    let barShown;
    if (m.ht > toppad() + 30) {
      // ヘッダーが上側の余白より30px以上押し下げられている＝ファイル名バーが重なって
      // 表示されている形（実機: バー表示 ht=142、非表示 ht=56、余白56）。
      // 指標の2状態判定より優先する絶対信号で、基準が汚染されていても逆転しない
      barShown = true;
    } else if (hi !== null && lo !== null && hi - lo >= 24) {
      // 2状態を観測済み: 近い方で判定する（初期状態の前提に依存しない）。
      // ちょうど中間（遷移途中）は案内を出す側に倒し、次の更新で確定させる
      barShown = (h - lo) <= (hi - h);
    } else {
      // まだ1状態しか観測していない: 起動直後はバー表示が前提のため案内を出す。
      // 以前は「innerHeight が画面全高に近い＝バー非表示」と判定していたが、実機
      // （2026-12-14 IMG_3905.PNG、ビルド12.38）ではバー表示中でも案内が出なかった。
      // screen.height が WebView の高さそのものを返したり、バーの出入りが WebView の
      // 枠の上下移動だけでページ側の寸法に現れなかったりすると、この絶対判定は
      // バー表示中でも「非表示」になり、案内が永久に出ない。絶対判定は使わず、
      // バーが一度出入りして指標が変われば2状態判定へ、指標が変わらなければ
      // 上部帯タップ自体を印に案内を消す（下の pointerdown 処理）
      barShown = true;
    }
    // WebView の枠だけが上下する形では、ページ側の指標が変わらなくても枠の画面上位置が
    // 変わる。案内表示中に枠が上へ動いたら「上にシフトした」とみなして案内を消し、
    // タップで消した後に枠が下へ戻ったら案内を戻す（2026-12-15 実機報告:
    // タップして上にシフトした後も案内が出たままだった）
    if (lastSy !== null && Math.abs(m.sy - lastSy) >= 12 && Date.now() - lastBandTapAt < 2000) {
      // 枠の上下移動は帯タップ直後だけバー出入りとみなす（Stage Managerで窓を
      // 縦にドラッグ移動しただけでも screenY は変わるため、それを誤認しない）
      if (m.sy < lastSy && hintShown) { dismissed = true; dismissedConfirmed = true; dismissedAt = Date.now(); }
      else if (m.sy > lastSy && dismissed) { dismissed = false; dismissedConfirmed = false; }
    }
    lastSy = m.sy;
    if (!barShown) { if (++falseStreak >= 2) { dismissed = false; dismissedConfirmed = false; } }      // 遷移途中の1サンプルでタップで消した案内を復活させない。2回連続で「消えた」ときだけ印を解く
    else falseStreak = 0;
    if (barShown && prevBarShown === false) { dismissed = false; dismissedConfirmed = false; }      // 指標で「バーが戻った」と分かったら、タップで消した案内も戻す
    // 指標の動きで確認できていない仮の消去は、バー表示が20秒続いたら解いて案内を戻す。
    // 帯タップがビューアに届かずバーが消えなかった場合に、案内だけ消えたまま
    // 戻らない状態を残さないため（確認できた消去は対象外）
    if (dismissed && !dismissedConfirmed && barShown && dismissedAt && Date.now() - dismissedAt > 20000) dismissed = false;
    prevBarShown = barShown;
    barHintDbg = ' bar=' + (barShown ? 1 : 0) + ' h=' + Math.round(h) + ' ht=' + Math.round(m.ht) + ' lo=' + Math.round(lo) + ' hi=' + Math.round(hi) + ' ih=' + window.innerHeight + ' sy=' + Math.round(m.sy) + ' st=' + stableN + (excludeReason ? ' 除外:' + excludeReason : '') + (dismissed ? (dismissedConfirmed ? ' 消' : ' 消仮') : '');      // 診断行用（実機スクショで判定の内訳を確認する）
    // 配置: 文の下端をヘッダー上端に合わせる（帯の中・バーの下端より下）。
    // CSS の safe-area 計算だけでは、safe-area にバー高さが含まれない形で文が
    // バーの裏に隠れるため、実測したヘッダー位置で毎回合わせ直す
    hint.style.top = Math.max(0, m.ht - 26) + 'px';
    hintShown = toppad() >= 40 && barShown && !dismissed && !document.fullscreenElement;
    hint.classList.toggle('hidden', !hintShown);
  };
  const tryFullscreen = () => {
    try {
      if (document.fullscreenEnabled && !document.fullscreenElement && document.documentElement.requestFullscreen) {
        const p = document.documentElement.requestFullscreen();
        if (p && p.catch) p.catch(() => {});      // ユーザー操作起点でない等の拒否は無視する
      }
    } catch (e) {}
  };
  update();      // 起動直後の状態でまず判定する（バー非表示で起動した場合は案内を出さない）
  setTimeout(() => {      // レイアウトが落ち着いた頃にもう一度判定し、フルスクリーンを一度だけ試す
    update();
    tryFullscreen();
  }, 50);
  setTimeout(update, 400);
  window.addEventListener('resize', update);
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', update);
    window.visualViewport.addEventListener('scroll', update);
  }
  // バーの出入りで resize が来ない形や、タップがビューア側に消費されてページに
  // 届かない形でも追随できるよう、タップの少し後と定期ポーリングでも判定し直す
  window.addEventListener('pointerdown', e => {
    // 帯より下の通常操作（動画の操作など）があった時点で、バー表示が続いているのに
    // 仮の消去で案内が消えたままなら戻す。帯タップ直後の猶予（2.5秒）は除く
    if (dismissed && !dismissedConfirmed && Date.now() - dismissedAt > 2500 && e.clientY != null) {
      const m = measure();
      if (e.clientY >= m.ht && m.ht > toppad() + 30) dismissed = false;
    }
    setTimeout(update, 350); setTimeout(update, 800);
  }, { passive:true });
  setInterval(update, 500);
  window.addEventListener('orientationchange', () => setTimeout(() => {      // 向きが変わると高さの基準が変わるので取り直す
    lo = null; hi = null; lastW = window.innerWidth; lastH = null; stableN = 0; awayN = 0; outlierN = 0; update();
  }, 500));
  // 上部帯へのタップは消費しない（ビューア側へ届いてバーが消える）。そのタップを起点に
  // フルスクリーンも一度だけ試す（対応環境ではバーごと消えて表示が最大になる可能性がある）。
  // 帯の下端はヘッダー上端で判定する（バーが重なる形では帯が toppad より下にあるため）
  let fsTried = false;
  const onBandTap = e => {
    const t = e.changedTouches && e.changedTouches[0];
    const y = e.clientY != null ? e.clientY : (t ? t.clientY : null);
    if (y == null) return;
    // 帯タップとして扱うのは、余白そのもの（body／html）へのタップだけにする。
    // 設定パネル・モーダル・ボタン等のUIへのタップはページ側で消費され、
    // ビューアのバーは切り替わらない。以前は設定パネル上部（開始・現在位置など
    // yがヘッダー上端より上の位置）のタップも帯タップと誤認し、バー表示中なのに
    // 案内だけ消えたままになった（2026-12-16 実機報告）
    const tgt = e.target;
    if (!(tgt === document.body || tgt === document.documentElement || tgt === hint)) return;
    const m0 = measure();
    if (y >= m0.ht) return;
    const now = Date.now();
    if (now - lastBandTapAt < 700) return;      // 同じタップで pointerdown／touchstart／touchend／click が重なって来ても1回として扱う
    lastBandTapAt = now;
    const wasShown = hintShown;
    const wasDismissed = dismissed;
    // 帯タップはビューア側でバーを切り替える操作そのもの。切り替え後の状態は
    // 環境により指標に現れる形と現れない形（WebView の枠だけが上下する形）がある。
    // 旧処理は「指標が変わらなければ消す」だけだったため、指標が変わっても
    // ヘッダー押し下げの絶対信号で barShown が真のままになる形や、枠のシフトが
    // 指標に現れない形では、タップして上にシフトした後も案内が残った
    // （2026-12-15 実機報告）。そこで、落ち着いた後の指標の動きとタップ前の
    // 表示状態から決める:
    // - 指標が「バーが戻った」方向へ動いたら案内を出す
    // - 指標が「バーが消えた」方向へ動いたら案内を消す（指標で消えたと分かる場合は
    //   update 側で印が解け、バーが戻れば判定で案内も戻る）
    // - 指標が変わらなければ、タップ前の表示を反転する（案内が出ていたタップは
    //   バーを消すタップ、タップで消した後の帯タップはバーが戻るタップ）
    setTimeout(() => {
      const m1 = measure();
      const dh = m1.h - m0.h, dht = m1.ht - m0.ht, dsy = m1.sy - m0.sy;
      if (dh <= -12 || dht >= 12 || dsy >= 12) { dismissed = false; dismissedConfirmed = false; }
      else if (dh >= 12 || dht <= -12 || dsy <= -12) { dismissed = true; dismissedConfirmed = true; dismissedAt = Date.now(); }
      else if (wasShown) { dismissed = true; dismissedConfirmed = false; dismissedAt = Date.now(); }      // 指標無変化の反転は仮の消去（バーが消えなかった場合は操作・時間で案内を戻す）
      else if (wasDismissed) { dismissed = false; dismissedConfirmed = false; }
      update();
    }, 900);
    if (fsTried) return;
    fsTried = true;
    tryFullscreen();
  };
  // ビューアがタップを消費する形では pointerdown が届かないことがあるため、
  // touch 系・click も含めて拾う（消費自体はしないのでバーの切り替えは妨げない）
  for (const type of ['pointerdown', 'touchstart', 'touchend', 'click']) {
    window.addEventListener(type, onBandTap, { passive:true, capture:true });
  }
})();
// 上側の余白（タッチ端末は56px固定、PCは0。設定項目は2026-12-16に削除し、
 // 旧保存値 gsa.toppad は読まない）
(function(){
  const v = isTouchDevice() ? 56 : 0;
  document.documentElement.style.setProperty('--toppad', v + 'px');
  setTimeout(() => { try { fitView(); paint(); } catch (e) {} }, 0);
})();
