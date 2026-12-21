#!/usr/bin/env python3
"""Build the standalone GolfSwingAnalyzer HTML from the editable source files."""
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parent
TEMPLATE = ROOT / "template" / "index.template.html"
JS_DIR = ROOT / "js"
OUTPUT = ROOT / "dist" / "GolfSwingAnalyzer.html"
FILES = [
    "01-core-ui-video.js",
    "02-pose.js",
    "03-swing-detection.js",
    "04-impact-shaft-silhouette.js",
    "05-guide-lines.js",
    "06-crop-stabilization.js",
    "07-preview.js",
    "08-export.js",
    "09-analysis-flow.js",
    "10-ui-events.js",
    "11-persistence-recovery.js",
    "12-ipad-recovery.js",
    "13-recording.js",
    "14-downloads.js",
]
MARKER = "<!-- GSA_APP_SCRIPT -->"


def main():
    template = TEMPLATE.read_text(encoding="utf-8")
    if template.count(MARKER) != 1:
        raise SystemExit(f"Template must contain exactly one {MARKER} marker")
    missing = [name for name in FILES if not (JS_DIR / name).is_file()]
    if missing:
        raise SystemExit("Missing JavaScript source file(s): " + ", ".join(missing))
    chunks = [(JS_DIR / name).read_text(encoding="utf-8") for name in FILES]
    app_script = "<script>" + "\n(() => {\n'use strict';\n" + "".join(chunks) + "\n})();\n\n</script>"
    result = template.replace(MARKER, app_script, 1)
    # バージョンスタンプ：ビルド時刻（JST、yyyy.mm.dd.hh.mm）をテンプレートに焼き込む（起動時刻ではない）
    from datetime import datetime, timezone, timedelta
    stamp = datetime.now(timezone(timedelta(hours=9))).strftime("%Y.%m.%d.%H.%M")
    if result.count("__GSA_BUILD_TS__") != 1:
        raise SystemExit("Template must contain exactly one __GSA_BUILD_TS__ placeholder")
    result = result.replace("__GSA_BUILD_TS__", stamp)
    # 機能ブロックのソース一式を、アプリ内から zip でダウンロードできるように埋め込む（Base64、約660KB増）
    # テンプレート（約21MB）は埋め込まず、ダウンロード時にページ自身から再構成する（js/14-downloads.js）
    import base64
    src_names = ["js/" + n for n in FILES] + ["build.py", "README.txt"]
    blocks = []
    for name in src_names:
        data = (ROOT / name).read_bytes()
        blocks.append('<script type="text/plain" class="gsa-src" data-name="' + name + '">' + base64.b64encode(data).decode("ascii") + "</script>")
    idx = result.rfind("</body>")
    if idx < 0:
        raise SystemExit("Template has no </body>")
    result = result[:idx] + "\n".join(blocks) + "\n" + result[idx:]
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(result, encoding="utf-8", newline="")
    print(f"Built: {OUTPUT}")
    print(f"Size: {OUTPUT.stat().st_size:,} bytes")


if __name__ == "__main__":
    main()
