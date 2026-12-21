/* ================= ソース一式と単体HTMLのダウンロード（設定内の項目は2026-12-16に削除。以下の部品は再追加に備えて残すが、ボタンは無い） =================
   ビルド時に埋め込まれた機能ブロック（js/*.js、build.py、README.txt）を zip にしてダウンロードする。
   テンプレート（template/index.template.html、約21MB）は容量が大きいため埋め込まず、
   ダウンロード時にこのページ自身を取得し、アプリ本体・埋め込みソース・
   バージョンスタンプを取り除いて再構成し、zip に含める。
   zip は無圧縮（store）形式の最小実装。単体HTMLは、このページ自身を取得して保存する。 */
function gsaSources(){
  const out = [];
  for (const el of document.querySelectorAll('script.gsa-src')) {
    try {
      const bin = atob(el.textContent.trim());
      const u8 = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      out.push({ name: el.getAttribute('data-name'), data: u8 });
    } catch (e) {}
  }
  return out;
}
const CRC_TABLE = (() => { const t = new Int32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); t[n] = c; } return t; })();
function crc32(u8){ let c = -1; for (let i = 0; i < u8.length; i++) c = (c >>> 8) ^ CRC_TABLE[(c ^ u8[i]) & 255]; return (c ^ -1) >>> 0; }
function makeZip(files){
  const enc = new TextEncoder();
  const parts = [], central = [];
  let off = 0;
  const d = new Date();
  const dosT = ((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)) & 0xFFFF;
  const dosD = (((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()) & 0xFFFF;
  for (const f of files) {
    const name = enc.encode(f.name), crc = crc32(f.data), size = f.data.length;
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true);
    lh.setUint16(8, 0, true); lh.setUint16(10, dosT, true); lh.setUint16(12, dosD, true);
    lh.setUint32(14, crc, true); lh.setUint32(18, size, true); lh.setUint32(22, size, true);
    lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
    parts.push(new Uint8Array(lh.buffer), name, f.data);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true);
    ch.setUint16(10, 0, true); ch.setUint16(12, dosT, true); ch.setUint16(14, dosD, true);
    ch.setUint32(16, crc, true); ch.setUint32(20, size, true); ch.setUint32(24, size, true);
    ch.setUint16(28, name.length, true); ch.setUint32(42, off, true);
    central.push(new Uint8Array(ch.buffer), name);
    off += 30 + name.length + size;
  }
  let cenSize = 0; for (const c of central) cenSize += c.length;
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, cenSize, true); end.setUint32(16, off, true);
  return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: 'application/zip' });
}
function saveBlob(blob, name){
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
// 取得したページ自身のHTMLからテンプレートを再構成する（ビルドの逆変換）。
// アプリ本体は埋め込みソースから正確に組み立て直して照合するので、
// 一致しない場合は null を返し、壊れたテンプレートをzipに入れない。
function reconstructTemplate(html, files){
  const LT = '<';   // scriptタグやコメントの文字列を直接書くとHTML解析を壊すため分割する
  const jsFiles = files.filter(f => f.name.startsWith('js/')).sort((a, b) => a.name < b.name ? -1 : 1);
  if (!jsFiles.length) return null;
  const dec = new TextDecoder();
  const chunks = jsFiles.map(f => dec.decode(f.data)).join('');
  const appScript = LT + "script>\n(() => {\n'use strict';\n" + chunks + '\n})();\n\n' + LT + '/script>';
  if (html.split(appScript).length !== 2) return null;
  let tpl = html.replace(appScript, LT + '!-- GSA_APP_SCRIPT -->');
  tpl = tpl.replace(/<script type="text\/plain" class="gsa-src" data-name="[^"]+">[A-Za-z0-9+/=]+<\/script>\n?/g, '');
  if (tpl.includes('class="gsa-src"')) return null;
  const stampRe = /(id="buildTs">)\d{4}\.\d{2}\.\d{2}\.\d{2}\.\d{2}(<)/;
  if (!stampRe.test(tpl)) return null;
  const buildTs = '__GSA_BUILD_' + 'TS__';   // そのまま書くとビルド時のスタンプ置換に巻き込まれるため分割する
  tpl = tpl.replace(stampRe, '$1' + buildTs + '$2');
  if (tpl.split('GSA_APP_' + 'SCRIPT').length !== 2) return null;
  if (tpl.split(buildTs).length !== 2) return null;
  return tpl;
}
