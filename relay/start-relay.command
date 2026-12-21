#!/bin/bash
# ============================================================
# GolfSwingAnalyzer 中継プログラム（Mac）
#
# ダブルクリックするだけで起動し、GolfSwingAnalyzer もブラウザで開きます。
# インストールは不要です。
# Python と ffmpeg はこのフォルダに同梱した実行ファイルを使います。
#   python/macos-arm64/bin/python3.12 （Apple Silicon）
#   python/macos-amd64/bin/python3.12 （Intel）
#   bin/ffmpeg-macos-arm64 / bin/ffmpeg-macos-amd64
# 中継プログラム本体はこのファイルの中に埋め込まれています。
# 終了するには Ctrl+C を押してください。
# ポートを変える場合: ./start-relay.command --port 8766
# 同梱ファイルの確認だけ行う場合: ./start-relay.command --setup
# GolfSwingAnalyzer を開かない場合: ./start-relay.command --no-open-gsa
# ============================================================
cd "$(dirname "$0")" || exit 1
export RELAY_BASE_DIR="$PWD"
echo "GolfSwingAnalyzer 中継プログラムを起動しています…"

case "$(uname -m)" in
    arm64) ARCH="arm64" ;;
    x86_64) ARCH="amd64" ;;
    *) ARCH="" ;;
esac

# 初回だけ、同梱実行ファイルの確認に時間がかかる場合がある
# （macOS のセキュリティ確認と検疫属性の解除）。
# 確認が済んだら印を残し、次回からは確認を省いてすぐ起動する。
CHECKED_MARK=".relay-start-checked-$ARCH"
# 新しいZIPを同じフォルダへ展開し直した場合、確認済みの印が残っていても
# 同梱ファイルには検疫属性が付き直している。対象を絞れば速いため、
# 印の有無にかかわらず毎回外す（確認の省略は実行確認だけに限る）。
if [ -n "$ARCH" ]; then
    xattr -d com.apple.quarantine \
        start-relay.command \
        "bin/ffmpeg-macos-$ARCH" \
        "python/macos-$ARCH/bin/python3.12" \
        "python/macos-$ARCH/lib/libpython3.12.dylib" 2>/dev/null || true
    xattr -dr com.apple.quarantine \
        "python/macos-$ARCH/lib/python3.12/lib-dynload" 2>/dev/null || true
    chmod +x start-relay.command "bin/ffmpeg-macos-$ARCH" \
        "python/macos-$ARCH/bin/python3.12" 2>/dev/null || true
fi
PYTHON_BIN=""
FFMPEG_BIN=""
if [ -n "$ARCH" ] && [ -f "$CHECKED_MARK" ] \
    && [ -x "python/macos-$ARCH/bin/python3.12" ] \
    && [ -x "bin/ffmpeg-macos-$ARCH" ]; then
    PYTHON_BIN="$PWD/python/macos-$ARCH/bin/python3.12"
    FFMPEG_BIN="$PWD/bin/ffmpeg-macos-$ARCH"
else
    echo "同梱ファイルを確認しています。初回は少し時間がかかる場合があります…"
    # 検疫属性の解除は上（印の有無にかかわらず毎回）で行っている。

    # 同梱 Python を最優先し、無ければシステムの python3 を使う。
    if [ -n "$ARCH" ] && [ -x "python/macos-$ARCH/bin/python3.12" ] && "python/macos-$ARCH/bin/python3.12" --version >/dev/null 2>&1; then
        PYTHON_BIN="$PWD/python/macos-$ARCH/bin/python3.12"
    elif command -v python3 >/dev/null 2>&1 && python3 -c 'import sys; raise SystemExit(0 if sys.version_info >= (3, 8) else 1)' >/dev/null 2>&1; then
        PYTHON_BIN="$(command -v python3)"
    fi

    # 同梱 ffmpeg を最優先し、無ければシステムの ffmpeg を使う。
    if [ -n "$ARCH" ] && [ -x "bin/ffmpeg-macos-$ARCH" ] && "bin/ffmpeg-macos-$ARCH" -version >/dev/null 2>&1; then
        FFMPEG_BIN="$PWD/bin/ffmpeg-macos-$ARCH"
    elif command -v ffmpeg >/dev/null 2>&1; then
        FFMPEG_BIN="$(command -v ffmpeg)"
    fi

    # 同梱物で確認できた場合だけ印を残す（次回から確認を省く）。
    if [ -n "$ARCH" ] \
        && [ "$PYTHON_BIN" = "$PWD/python/macos-$ARCH/bin/python3.12" ] \
        && [ "$FFMPEG_BIN" = "$PWD/bin/ffmpeg-macos-$ARCH" ]; then
        touch "$CHECKED_MARK" 2>/dev/null || true
    fi
fi

if [ "${1:-}" = "--setup" ]; then
    echo "同梱ファイルを確認しています。"
    if [ -n "$PYTHON_BIN" ]; then
        echo "Python: $PYTHON_BIN"
        "$PYTHON_BIN" --version
    else
        echo "Python が見つかりません。同梱フォルダ（python/）が欠けていないか確認してください。"
    fi
    if [ -n "$FFMPEG_BIN" ]; then
        echo "ffmpeg: $FFMPEG_BIN"
        "$FFMPEG_BIN" -version 2>/dev/null | head -n 1
    else
        echo "ffmpeg が見つかりません。同梱フォルダ（bin/）が欠けていないか確認してください。"
    fi
    if [ -n "$PYTHON_BIN" ] && [ -n "$FFMPEG_BIN" ]; then
        echo "必要なものは同梱されています。インストールは不要です。"
        exit 0
    fi
    echo "不足があります。一式を展開し直してください。"
    exit 1
fi

if [ -z "$PYTHON_BIN" ]; then
    echo "Python が見つかりません。同梱フォルダ（python/）が欠けていないか確認してください。"
    echo "一式を展開し直してください。"
    read -r -p "Enter キーを押すと閉じます。"
    exit 1
fi

# 利用者が --ffmpeg を指定している場合はそちらを優先する。
HAS_FFMPEG_ARG=0
for arg in "$@"; do
    if [ "$arg" = "--ffmpeg" ]; then
        HAS_FFMPEG_ARG=1
    fi
done

if [ -n "$FFMPEG_BIN" ] && [ "$HAS_FFMPEG_ARG" -eq 0 ]; then
    set -- --ffmpeg "$FFMPEG_BIN" "$@"
fi

echo "中継プログラム本体を起動します…"
"$PYTHON_BIN" - "$@" <<'PYEOF'
#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
GolfSwingAnalyzer 連携用 PC 側中継プログラム（relay）。

外部 USB カメラ（UVC）を PC に接続し、ffmpeg 子プロセスで
Motion JPEG を受け取って保存する。GolfSwingAnalyzer（PC ブラウザで開いた
単一 HTML）からは localhost の HTTP API で
録画開始・停止・最新録画の読み込みを指示できる。
起動時には、同じフォルダーや親フォルダーにある GolfSwingAnalyzer の
HTML を探してブラウザで開く（--no-open-gsa で開かない）。

- Python 3 標準ライブラリのみ。外部パッケージは使わない。
- カメラ取得と変換は ffmpeg を子プロセスで使う（同梱はしない）。
- 待ち受けは 127.0.0.1 のみ。外部ネットワークへは送信しない。
- Windows（DirectShow）と Mac（AVFoundation）に対応する。

API:
  GET  /status   状態を JSON で返す
  GET  /devices  カメラ一覧を JSON で返す
  POST /start    録画開始  {device?, width?, height?, fps?, rotation?}
                 rotation は 0/90/180/270（時計回り）。原本は素通し保存し、
                 変換時に回転を適用する（コマ落ち・重複を起こさないため）
  POST /stop     録画停止し、H.264 MP4 へ変換してから結果を返す。
                 長い録画ではまず最後の約30秒だけ変換して返し、
                 全体の変換は裏で続ける（最後のスイングを先に再生できる）
  GET  /latest   最新の変換済み MP4 本体（全体）
  GET  /tail     長い録画の最後の約30秒（先行変換分）
  GET  /preview  プレビュー中・録画中の MJPEG プレビュー
  POST /preview-start {device?,width?,height?,fps?,rotation?,strict?,internal?}
                 録画前プレビュー開始。strict は最高fps探索用で、指定モード
                 だけで開き、別モードへ落とさない。internal は内蔵カメラ指定
  POST /preview-stop  録画前プレビュー停止（保持も含めて完全に解放）
  POST /preview-hold  プレビューを止めてカメラを保持する（ffmpeg は止め、
                      セッションと設定だけ残す。直接録画の「閉じる」と同じ意味）
  POST /heartbeat     GolfSwingAnalyzer の生存確認（閉じたら自動終了するため）
  POST /bye           GolfSwingAnalyzer が閉じられる通知
  POST /shutdown      「アプリ終了」。録画中なら停止・変換し、変換中なら
                      終わるのを待ってから中継プログラム自体を終了する
"""

import argparse
import json
import os
import platform
import re
import shutil
import socket
import subprocess
import sys
import threading
import time
import webbrowser
from collections import deque
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse
from urllib.request import urlopen

# ---------------------------------------------------------------------------
# 基本設定
# ---------------------------------------------------------------------------

DEFAULT_PORT = 8765
# 中継プログラムの版。/status と起動表示に出し、古い中継プログラムが
# 起動したままになっていないかを確認できるようにする。
RELAY_VERSION = "2026.12.22.05.56"
# 長い録画の末尾先行変換：録画時間が長くなっても、最後のスイングは
# 録画の後ろにあるため、まず最後の約30秒だけ変換して渡し、全体の
# 変換は裏で続ける。全体が終わるまで待つと、録画が長いほど再生まで
# の待ちが比例して増えてしまうため（2026-12-20 ユーザー依頼）。
TAIL_FIRST_SEC = 30.0
TAIL_FIRST_MIN_SEC = 45.0
# 埋め込み形式（start-relay.command / start-relay.bat）では __file__ が無いため、
# 起動側が渡す RELAY_BASE_DIR（同梱フォルダ）を基準にする。
BASE_DIR = Path(
    os.environ.get("RELAY_BASE_DIR")
    or (Path(__file__).resolve().parent if "__file__" in globals()
        else Path.cwd())
)
DEFAULT_RECORDINGS_DIR = BASE_DIR / "recordings"

# 録画開始時に「最初のフレームが来るか」を待つ上限（秒）。
# カメラによっては起動に数秒かかるため、少し長めに取る。
START_WAIT_SEC = 10.0
# ffmpeg のデバイス一覧取得の上限（秒）。
DEVICE_LIST_TIMEOUT_SEC = 10.0
# 停止時に ffmpeg へ "q" を送ってから終了を待つ上限（秒）。
# 録画はファイルを正しく閉じるため少し長めに待つが、20 秒も応答が
# 無い ffmpeg はほぼ固まっているため、8 秒で次段階へ進む
# （2026-12-21「中継プログラムの終了がかなり遅い」報告への対処）。
STOP_WAIT_SEC = 8.0
# プレビューは録画ではない（止めた分は使わない）ため、終了待ちを
# 積極的に短くする。固まったプレビュー ffmpeg が「アプリ終了」を
# 最大 20+5+5+スレッド待ち 秒も止めていた。
PREVIEW_STOP_WAIT_SEC = 1.0
# 自動終了の判定（画面は 2 秒ごとに生存確認を送る）。
# 生存確認が途絶えてから閉じられたとみなすまでと、終了通知後に
# 再読み込み等で画面が戻るのを待つ猶予。以前は 20 秒＋8 秒だった。
HEARTBEAT_STALE_SEC = 12.0
AUTO_EXIT_GRACE_SEC = 4.0
# 録画開始処理全体（カメラ一覧取得〜モード試行）の上限（秒）。
# ブラウザ側 /start の待ち時間（120秒）より短くし、先に中継側が
# 結果（成功または理由付き失敗）を返せるようにする。
START_TOTAL_LIMIT_SEC = 90.0
# 開始時のモード試行回数の上限（既定モードの最後の試行は除く）。
# 対応外モードは通常すぐ失敗するが、応答しないカメラでは
# 1試行ごとに START_WAIT_SEC ほど待つため、回数でも抑える。
MAX_START_ATTEMPTS = 10


def detect_platform():
    """実行プラットフォームを "windows" / "macos" / "linux" 等で返す。"""
    if sys.platform.startswith("win"):
        return "windows"
    if sys.platform == "darwin":
        return "macos"
    if sys.platform.startswith("linux"):
        return "linux"
    return sys.platform


PLATFORM = detect_platform()


def install_hint(platform_name=None):
    """ffmpeg が見つからない場合の案内（同梱前提）。"""
    return (
        "ffmpeg が見つかりません。同梱フォルダの bin の中に ffmpeg が"
        "あるか確認してください（Windows は bin\\ffmpeg.exe、Mac は"
        "bin/ffmpeg-macos-arm64 または bin/ffmpeg-macos-amd64）。"
        "同梱ファイルが欠けている場合は、一式を展開し直してください。"
    )

def find_ffmpeg(explicit=None):
    """ffmpeg 実行ファイルのパスを探す。見つからなければ None。

    explicit は --ffmpeg 引数または環境変数 RELAY_FFMPEG の値。
    パス区切りを含む場合はその場所を直接確認し、含まない場合は PATH を探す。
    """
    if not explicit and not os.environ.get("RELAY_FFMPEG"):
        # 同梱 ffmpeg を最優先する（インストール済みの ffmpeg に依存しない）。
        bundled_names = {
            "windows": ["ffmpeg.exe"],
            "macos": (["ffmpeg-macos-arm64", "ffmpeg-macos-amd64", "ffmpeg"]
                      if platform.machine() == "arm64" else
                      ["ffmpeg-macos-amd64", "ffmpeg-macos-arm64", "ffmpeg"]),
        }.get(PLATFORM, ["ffmpeg"])
        for name in bundled_names:
            bundled = BASE_DIR / "bin" / name
            if bundled.is_file() and os.access(bundled, os.X_OK):
                return str(bundled)
    candidate = explicit or os.environ.get("RELAY_FFMPEG") or "ffmpeg"
    if os.sep in candidate or (os.altsep and os.altsep in candidate):
        path = Path(candidate).expanduser()
        if path.is_file() and os.access(path, os.X_OK):
            return str(path)
        return None
    return shutil.which(candidate)


def now_iso():
    """現在時刻を ISO 8601 文字列（ローカルタイムゾーン付き）で返す。"""
    return datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")


def log(message):
    """コンソールへ時刻付きでログを出す。"""
    stamp = datetime.now().strftime("%H:%M:%S")
    print(f"[{stamp}] {message}", flush=True)


# ---------------------------------------------------------------------------
# カメラ一覧（ffmpeg のデバイス一覧出力を解析する）
# ---------------------------------------------------------------------------

def parse_devices_windows(text):
    """Windows: ffmpeg -f dshow -list_devices true の出力を解析する。

    旧形式（見出し付き）:
      [dshow @ ...] DirectShow video devices (some may be both ...)
      [dshow @ ...]  "Integrated Camera" (video)
      [dshow @ ...]     Alternative name "@device_pnp_..."
      [dshow @ ...] DirectShow audio devices
      [dshow @ ...]  "Microphone" (audio)

    新形式（同梱 ffmpeg 9.1。見出しは無く、種類が各行に付く）:
      [dshow @ ...] "HD USB Camera" (video)
      [dshow @ ...]   Alternative name "@device_pnp_..."
      [dshow @ ...] "Microphone" (audio)
      [dshow @ ...]   Alternative name "@device_cm_..."

    映像と音声の両方を持つ機器は "(video, audio)" と出て、音声側の
    列挙でもう一度 "(audio)" として出ることがある。映像を含む行だけを
    カメラとして拾い、同じ機器の重複は除く。
    id には、同名カメラが複数あっても区別できる Alternative name を優先し、
    無ければ表示名そのものを使う（どちらも dshow の video= に渡せる）。
    """
    devices = []
    section = None  # 旧形式の見出し: "video" / "audio" / None
    pending = None  # Alternative name 待ちの映像デバイス名
    pending_unknown = False  # 種類が分からない行（Alternative name で判定）

    def add(name, device_id):
        if not any(d["id"] == device_id or d["name"] == name
                   for d in devices):
            devices.append({"id": device_id, "name": name})

    def flush_pending():
        nonlocal pending, pending_unknown
        if pending is not None and not pending_unknown:
            add(pending, pending)
        pending = None
        pending_unknown = False

    for raw_line in text.splitlines():
        line = raw_line.strip()
        # "[dshow @ 0000...]" のような接頭辞を取り除く
        line = re.sub(r"^\[[^\]]*\]\s*", "", line)
        low = line.lower()
        if "directshow video devices" in low:
            flush_pending()
            section = "video"
            continue
        if "directshow audio devices" in low:
            flush_pending()
            section = "audio"
            continue
        m = re.match(r'Alternative name\s+"([^"]+)"', line)
        if m:
            if pending is not None:
                # 種類不明の行は、映像機器の @device_pnp_ のときだけ採用する
                # （音声機器は @device_cm_ になる）。
                if not pending_unknown or m.group(1).startswith(
                        "@device_pnp"):
                    add(pending, m.group(1))
                pending = None
                pending_unknown = False
            continue
        m = re.match(r'"([^"]+)"\s*\(([^)]*)\)\s*$', line)
        if m:
            flush_pending()
            kinds = [k.strip() for k in m.group(2).lower().split(",")]
            if "video" in kinds:
                pending = m.group(1)
            continue
        m = re.match(r'"([^"]+)"\s*$', line)
        if m and not m.group(1).startswith("@device"):
            flush_pending()
            if section == "video":
                pending = m.group(1)
            elif section is None:
                pending = m.group(1)
                pending_unknown = True
    flush_pending()
    return devices


def parse_devices_macos(text):
    """Mac: ffmpeg -f avfoundation -list_devices true の出力を解析する。

    出力例:
      [AVFoundation indev @ ...] AVFoundation video devices:
      [AVFoundation indev @ ...] [0] FaceTime HD Camera
      [AVFoundation indev @ ...] [1] ELP-USBFHD08S-MFV
      [AVFoundation indev @ ...] AVFoundation audio devices:
      [AVFoundation indev @ ...] [0] MacBook Pro Microphone

    id は avfoundation の映像デバイス番号（文字列）。
    """
    devices = []
    section = None
    for raw_line in text.splitlines():
        line = re.sub(r"^\[[^\]]*\]\s*", "", raw_line.strip())
        low = line.lower()
        if "avfoundation video devices" in low:
            section = "video"
            continue
        if "avfoundation audio devices" in low:
            section = "audio"
            continue
        if section != "video":
            continue
        m = re.match(r"\[(\d+)\]\s+(.+)$", line)
        if m:
            devices.append({"id": m.group(1), "name": m.group(2).strip()})
    return devices


def parse_devices_linux(text):
    """Linux（動作確認用）: v4l2 のデバイス一覧出力を解析する。"""
    devices = []
    for raw_line in text.splitlines():
        line = re.sub(r"^\[[^\]]*\]\s*", "", raw_line.strip())
        m = re.search(r"(/dev/video\d+)", line)
        if m and not any(d["id"] == m.group(1) for d in devices):
            name = line.replace(m.group(1), "").strip(" :")
            devices.append({"id": m.group(1), "name": name or m.group(1)})
    return devices


def list_devices(ffmpeg_path):
    """ffmpeg を呼んでカメラ一覧を取得する。(devices, error_message) を返す。"""
    if not ffmpeg_path:
        return [], install_hint()
    if PLATFORM == "windows":
        cmd = [ffmpeg_path, "-hide_banner", "-list_devices", "true",
               "-f", "dshow", "-i", "dummy"]
        parser = parse_devices_windows
    elif PLATFORM == "macos":
        cmd = [ffmpeg_path, "-hide_banner", "-f", "avfoundation",
               "-list_devices", "true", "-i", ""]
        parser = parse_devices_macos
    elif PLATFORM == "linux":
        cmd = [ffmpeg_path, "-hide_banner", "-f", "v4l2",
               "-list_devices", "true", "-i", "dummy"]
        parser = parse_devices_linux
    else:
        return [], f"このプラットフォーム（{PLATFORM}）のカメラ取得には対応していません。"
    try:
        # デバイス一覧は標準エラーへ出て、終了コードは非 0 になるのが通常。
        proc = subprocess.run(
            cmd, capture_output=True, text=True,
            encoding="utf-8", errors="replace",
            timeout=DEVICE_LIST_TIMEOUT_SEC,
        )
        text = (proc.stderr or "") + "\n" + (proc.stdout or "")
    except subprocess.TimeoutExpired:
        return [], "カメラ一覧の取得がタイムアウトしました。"
    except OSError as exc:
        return [], f"ffmpeg を実行できませんでした: {exc}"
    devices = parser(text)
    if not devices and PLATFORM == "linux":
        # 古い ffmpeg で一覧が取れない場合は /dev/video* をそのまま挙げる。
        for path in sorted(Path("/dev").glob("video*")):
            devices.append({"id": str(path), "name": str(path)})
    error = None
    if not devices:
        # 原因が分かるよう、ffmpeg の応答の要点と OS ごとの確認先を添える。
        # 一覧の生出力は中継プログラムの画面（ターミナル）にも出す。
        detail_lines = []
        for raw_line in text.splitlines():
            line = re.sub(r"^\[[^\]]*\]\s*", "", raw_line.strip())
            if line and "dummy" not in line.lower():
                detail_lines.append(line)
        log("カメラ一覧が空でした。ffmpeg の応答: "
            + (" / ".join(detail_lines[-6:]) or "（応答なし）"))
        hint = ""
        if PLATFORM == "windows":
            hint = (
                "Windows の「設定 → プライバシーとセキュリティ → カメラ」で"
                "「カメラへのアクセス」と「デスクトップ アプリがカメラに"
                "アクセスできるようにする」がオンかも確認してください。"
            )
        elif PLATFORM == "macos":
            hint = (
                "Mac の「システム設定 → プライバシーとセキュリティ → カメラ」で"
                "「ターミナル」が許可されているかも確認してください。"
            )
        error = (
            "カメラが見つかりませんでした。USB カメラの接続と、"
            "他のアプリがカメラを使用していないかを確認してください。"
            + hint
            + ("（ffmpeg の応答: " + " / ".join(detail_lines[-3:]) + "）"
               if detail_lines else "（ffmpeg から応答がありませんでした）")
        )
    return devices, error


def parse_supported_modes(text):
    """ffmpeg のエラー出力からカメラ対応モード [(幅, 高さ, fps), ...] を拾う。

    Mac（AVFoundation）では、指定したフレームレートが対応外だと
    次のような行を出して「Input/output error」で終了する。
      Selected framerate (29.970030) is not supported by the device.
      Supported modes
        1920x1080@[60.000000 60.000000]fps
        1280x720@[120.000000 120.000000]fps
    解像度・fps を指定しない場合でも ffmpeg の既定は 29.97fps のため、
    29.97fps に対応しないカメラでは「自動」でもこのエラーになる。
    """
    modes = []
    for m in re.finditer(
            r"(\d{2,5})x(\d{2,5})@\[([0-9.]+)\s+([0-9.]+)\]\s*fps", text):
        width, height = int(m.group(1)), int(m.group(2))
        fps = float(m.group(4))
        if fps <= 0:
            fps = float(m.group(3))
        if fps > 0 and (width, height, fps) not in modes:
            modes.append((width, height, fps))
    return modes


def parse_dshow_options(text):
    """Windows: -list_options true の出力から MJPEG 対応モードを拾う。

    出力例（版により pixel_format= / vcodec= のどちらか）:
      [dshow @ ...]   pixel_format=mjpeg  min s=1280x720 fps=120 max s=1280x720 fps=120
      [dshow @ ...]   vcodec=mjpeg  min s=1920x1080 fps=60 max s=1920x1080 fps=60
      [dshow @ ...]   pixel_format=yuyv422  min s=1920x1080 fps=5 ...
    MJPEG 以外は、再圧縮なし保存（-c:v copy）ができないため除く。
    「自動」のまま開くと DirectShow の既定（1920x1080・30fps 等）に
    落ちて高fpsモードが使われないため、対応モードを明示して開く。
    """
    modes = []
    for line in text.splitlines():
        low = line.lower()
        if "mjpeg" not in low:
            continue
        for m in re.finditer(r"s=(\d{2,5})x(\d{2,5})\s+fps=([0-9.]+)", low):
            width, height, fps = int(m.group(1)), int(m.group(2)), float(m.group(3))
            if fps == int(fps):
                fps = int(fps)
            if width > 0 and height > 0 and fps > 0 \
                    and (width, height, fps) not in modes:
                modes.append((width, height, fps))
    return modes


def sort_modes_for_retry(modes, req_width, req_height, req_fps):
    """再試行する対応モードの優先順。

    希望解像度・希望fpsに近いものを先にし、希望が無ければ
    1280x720 以上の中で fps が高いものを優先する
    （スイング撮影ではコマ数が重要だが、極端に小さい解像度は避ける）。
    """
    def key(mode):
        width, height, fps = mode
        score = 0
        if req_width and req_height:
            score -= abs(width - req_width) + abs(height - req_height)
        if req_fps:
            score -= abs(fps - req_fps) * 10
        big_enough = 1 if width >= 1280 and height >= 720 else 0
        return (big_enough, score, fps, width * height)
    return sorted(modes, key=key, reverse=True)


# 対応モード一覧が取れないとき（Windows で一覧が空、Mac は事前一覧なし）に
# 「自動」のまま既定モードへ落とさず、先に明示して試す高fps候補。
# 既定モード（1920x1080・30fps 等）は常に最後の手段にする。
HIGH_FPS_CANDIDATES = (
    (1280, 720, 120),
    (1920, 1080, 60),
    (1280, 720, 60),
    (640, 360, 260),
)

# 試行モードの出所。status の modeSource とログにそのまま出す。
MODE_SOURCE_LABELS = {
    "requested": "希望指定",
    "supported": "対応モードから選択",
    "candidate": "高fps候補",
    "error-modes": "エラー出力の対応モードから選択",
    "default": "既定フォールバック",
}


def describe_mode(width, height, fps):
    """モードをログ・警告用の文字列にする。"""
    if not width and not height and not fps:
        return "カメラ既定モード"
    res = f"{width}x{height}" if width and height else "解像度自動"
    rate = f"{format_fps(fps)}fps" if fps else "fps自動"
    return f"{res}@{rate}"


def describe_request(width, height, fps):
    """希望モードをログ・警告用の文字列にする（未指定は「自動」と明記）。"""
    if not width and not height and not fps:
        return "自動（解像度・fpsとも指定なし）"
    return describe_mode(width, height, fps)


def mode_matches_request(mode, req_width, req_height, req_fps):
    """モードが希望の指定項目（指定されたものだけ）に合っているか。"""
    width, height, fps = mode
    if req_width and width != req_width:
        return False
    if req_height and height != req_height:
        return False
    if req_fps:
        if not fps or abs(fps - req_fps) > max(1.0, req_fps * 0.02):
            return False
    return True


def candidate_modes(req_width, req_height, req_fps):
    """対応モード一覧が無いときに試す候補（希望に近い順）。"""
    if req_width and req_height and not req_fps:
        # 解像度だけ指定: その解像度で高fpsから試す
        return [(req_width, req_height, 120),
                (req_width, req_height, 60),
                (req_width, req_height, 30)]
    if req_fps and not (req_width and req_height):
        # fps だけ指定: その fps で解像度候補を試す
        return [(1280, 720, req_fps),
                (1920, 1080, req_fps),
                (640, 360, req_fps)]
    return sort_modes_for_retry(
        list(HIGH_FPS_CANDIDATES), req_width, req_height, req_fps)


def build_start_attempts(platform_name, req_width, req_height, req_fps,
                         supported_modes=None):
    """録画開始の試行順を組み立てる。

    各試行は (幅, 高さ, fps, プレビュー有無, 代替モードか, 画素形式, 出所)。
    希望が完全（解像度・fpsとも指定）ならその指定を最優先し、次に
    対応モード／高fps候補（希望に近い順）、カメラ既定モードは最後にする。
    「自動」を未指定のまま最初に試すと既定モード（低fps）で成功してしまい、
    高fpsモードを一切試さないため、自動でも候補を明示して先に試す。
    """
    attempts = []
    seen = set()

    def add(width, height, fps, is_fallback, source):
        key = (width, height, fps)
        if key in seen:
            return
        seen.add(key)
        attempts.append((width, height, fps, True, is_fallback, None, source))

    full_request = bool(req_width and req_height and req_fps)
    if platform_name not in ("windows", "macos"):
        # Linux（動作確認用）は従来どおり希望→既定の順
        add(req_width, req_height, req_fps, False, "requested")
        if req_width or req_height or req_fps:
            add(None, None, None, True, "default")
        return attempts

    if supported_modes:
        if full_request:
            add(req_width, req_height, req_fps, False, "requested")
        for mode in sort_modes_for_retry(
                supported_modes, req_width, req_height, req_fps):
            if len(attempts) >= 6:
                break
            add(mode[0], mode[1], mode[2],
                not mode_matches_request(mode, req_width, req_height,
                                         req_fps),
                "supported")
    else:
        if full_request:
            add(req_width, req_height, req_fps, False, "requested")
            # 希望で開けなかった場合も、既定へ落ちる前に近い候補を試す
            for mode in candidate_modes(req_width, req_height, req_fps)[:3]:
                add(mode[0], mode[1], mode[2], True, "candidate")
        else:
            for mode in candidate_modes(req_width, req_height, req_fps)[:4]:
                add(mode[0], mode[1], mode[2],
                    not mode_matches_request(mode, req_width, req_height,
                                             req_fps),
                    "candidate")
    # カメラ既定モードは最後の手段（低fpsで開くことがあるため警告付き）
    add(None, None, None, True, "default")
    return attempts


def build_mode_warning(req_width, req_height, req_fps,
                       att_width, att_height, att_fps, source,
                       actual_width, actual_height, actual_fps):
    """既定フォールバックや希望より低い fps で開いた場合の警告文。

    希望どおり／自動で高fps候補どおりに開けた場合は None。
    低fpsフォールバックを通常の成功として見せないための文面。
    """
    requested = describe_request(req_width, req_height, req_fps)
    actual = describe_mode(actual_width, actual_height, actual_fps)
    if source == "default":
        return (
            f"高fps候補・対応モードではカメラを開けず、カメラ既定モードで"
            f"録画しています（希望: {requested}／実際: {actual}）。"
            "既定モードは 1920x1080・30fps 等の低fpsになることがあります。"
            "解像度・fps を手動指定するか、カメラの接続・使用状況を確認してください。"
        )
    if req_fps and actual_fps and actual_fps < req_fps * 0.9:
        return (
            f"希望の fps より低いモードで録画しています"
            f"（希望: {requested}／実際: {actual}、"
            f"出所: {MODE_SOURCE_LABELS.get(source, source)}）。"
        )
    if att_fps and att_fps >= 60 and actual_fps \
            and actual_fps < att_fps * 0.9:
        return (
            f"試したモードより低い fps で開いています"
            f"（試行: {describe_mode(att_width, att_height, att_fps)}／"
            f"実際: {actual}、希望: {requested}）。"
        )
    if (req_width or req_height or req_fps) and actual_width \
            and not mode_matches_request(
                (actual_width, actual_height, actual_fps),
                req_width, req_height, req_fps):
        return (
            f"希望のモードではカメラを開けなかったため、別のモードで"
            f"録画しています（希望: {requested}／実際: {actual}、"
            f"出所: {MODE_SOURCE_LABELS.get(source, source)}）。"
        )
    return None


BUILTIN_CAMERA_HINTS = (
    "facetime", "isight", "integrated", "built-in", "builtin",
    "内蔵", "前面カメラ", "front camera",
)
# 内蔵カメラは "Web Camera - FHD" のような一般名で出ることがあり、
# 内蔵らしい語だけでは見分けられない。外部USBカメラらしい名前を
# 優先し、一般名のカメラは後回しにする。
EXTERNAL_CAMERA_HINTS = (
    "usb", "elp", "uvc", "external", "外部",
)
GENERIC_CAMERA_HINTS = (
    "web camera", "webcam", "camera - fhd", "fhd camera",
    "hd camera", "video camera",
)


def choose_default_device(devices):
    """カメラ未指定時の既定カメラ。外部 USB カメラを優先する。

    一覧の先頭は内蔵カメラのことが多く、そのまま先頭を使うと
    外部カメラではなく内蔵カメラを録画してしまう。直接録画の
    「自動（外部USB優先）」と同じ考え方で、外部らしい名前を優先し、
    内蔵らしい名前と一般名（Web Camera - FHD 等）は後回しにする。
    """
    def score(d):
        name = (d.get("name") or "").lower()
        value = 0
        if any(hint in name for hint in EXTERNAL_CAMERA_HINTS):
            value += 10
        if any(hint in name for hint in BUILTIN_CAMERA_HINTS):
            value -= 10
        if any(hint in name for hint in GENERIC_CAMERA_HINTS):
            value -= 5
        return value
    if not devices:
        return None
    return max(devices, key=score)


def choose_internal_device(devices):
    """内蔵カメラ指定時のカメラ。内蔵らしい名前を優先する。

    直接録画のカメラ選択「内蔵カメラ」と同じ見た目・操作にするため。
    内蔵らしい名前が無ければ、外部らしくない一般名のカメラを選ぶ。
    """
    def score(d):
        name = (d.get("name") or "").lower()
        value = 0
        if any(hint in name for hint in BUILTIN_CAMERA_HINTS):
            value += 10
        if any(hint in name for hint in GENERIC_CAMERA_HINTS):
            value += 5
        if any(hint in name for hint in EXTERNAL_CAMERA_HINTS):
            value -= 10
        return value
    if not devices:
        return None
    return max(devices, key=score)


def rotation_filter(rotation):
    """時計回り回転を ffmpeg の映像フィルタ文字列にする。0度は空。

    transpose=1 は90度時計回り、transpose=2 は90度反時計回り
    （＝270度時計回り）。180度は左右・上下反転の組み合わせ。
    """
    return {0: "", 90: "transpose=1", 180: "hflip,vflip",
            270: "transpose=2"}.get(rotation or 0, "")


# ---------------------------------------------------------------------------
# 録画セッション
# ---------------------------------------------------------------------------

class Session:
    """1 回の録画（開始〜停止・変換）に関する状態。"""

    def __init__(self, device_id, device_name, requested, base_name):
        self.device_id = device_id
        self.device_name = device_name
        self.requested = requested  # {"width":..,"height":..,"fps":..}（None 可）
        self.base_name = base_name  # 例: relay-20261217-120133
        self.original_name = base_name + "-mjpeg.mkv"
        self.mp4_name = base_name + ".mp4"
        self.proc = None
        self.started_at = None       # ISO 文字列
        self.started_mono = None     # time.monotonic()
        self.first_frame_mono = None
        self.last_frame_mono = None
        self.frames = 0              # ffmpeg progress の frame=
        self.duration_sec = None     # ffmpeg progress の out_time
        self.width = None            # 実際に得られた解像度・公称 fps
        self.height = None
        self.fps = None
        self.fallback = False        # 希望モードで開けず既定モードで開いたか
        self.mode_source = None      # 開いたモードの出所（MODE_SOURCE_LABELS）
        self.supported_modes = None  # 対応モード一覧（取得できた場合）
        self.warning = None
        self.error = None
        self.stderr_tail = deque(maxlen=200)
        # プレビュー用: ffmpeg の tee 出力（TCP）を Python が受け取る
        self.preview_listener = None
        self.preview_port = None
        self.preview_thread = None
        self.preview_frame = None    # 最新 JPEG フレーム（bytes）
        self.preview_seq = 0
        self.preview_first_mono = None  # プレビュー初フレーム到着時刻
        self.preview_last_mono = None   # プレビュー最新フレーム到着時刻
        self.preview_cond = threading.Condition()
        self.preview_only = False    # 録画前プレビューだけのセッションか
        self.rotation = 0            # 録画開始時に固定した回転（時計回り 0/90/180/270）。変換時に適用する
        self.tail_name = base_name + "-tail.mp4"  # 末尾先行変換分（長い録画だけ）
        self.tail_offset_sec = None  # 末尾先行分が録画全体の何秒目からか
        self.tail_duration_sec = None
        self.full_ready = False      # 全体 MP4 の変換が終わったか
        self.threads = []

    def frame_count(self):
        """録画コマ数。進捗表示とプレビュー到着数の大きい方。

        開始直後は ffmpeg の進捗表示がまだ来ておらず frame=0 でも、
        プレビュー分岐には既にフレームが届いていることがある。
        その状態で「コマ数：0」と表示すると、録画できていないように
        見えるため、到着済みフレーム数を下限として使う。
        """
        return max(self.frames, self.preview_seq)

    def last_frame_age(self):
        """最後のフレームが届いてからの秒数。まだ無ければ None。"""
        last = self.preview_last_mono or self.last_frame_mono
        if last is None:
            return None
        return round(max(0.0, time.monotonic() - last), 1)

    def actual_fps(self):
        """実測 fps（フレーム数と経過時間から）。測れなければ None。

        プレビュー分岐がある場合は、JPEG フレームの到着間隔から測る方が
        ffmpeg の進捗表示（まとめ送りされる）より正確なため優先する。
        """
        if self.preview_seq >= 2 and self.preview_first_mono \
                and self.preview_last_mono:
            span = self.preview_last_mono - self.preview_first_mono
            if span > 0.2:
                return round((self.preview_seq - 1) / span, 2)
        if self.frames >= 2 and self.first_frame_mono and self.last_frame_mono:
            span = self.last_frame_mono - self.first_frame_mono
            if span > 0.05:
                return round((self.frames - 1) / span, 2)
        if self.frames >= 1 and self.started_mono:
            span = (self.last_frame_mono or time.monotonic()) - self.started_mono
            if span > 0.5:
                return round(self.frames / span, 2)
        return None


class Relay:
    """中継プログラム本体。状態管理と ffmpeg 子プロセスの制御を行う。"""

    def __init__(self, ffmpeg_path, recordings_dir):
        self.ffmpeg_path = ffmpeg_path
        self.recordings_dir = Path(recordings_dir)
        self.recordings_dir.mkdir(parents=True, exist_ok=True)
        self.lock = threading.RLock()
        self.operation_lock = threading.Lock()  # start/stop の直列化
        self.phase = "idle"  # idle / previewing / recording / converting
        self.held = False    # 「閉じる」で保持中か（ffmpeg は止まっており、カメラは他アプリでも使える）
        self.session = None  # 現在または直近の Session
        self.converting_frames = None
        self.full_converting = False  # 末尾先行後の全体変換が裏で進行中か
        self.last_tail = None        # 直近の末尾先行分 {name, fullName, offsetSec, durationSec, fullReady}
        self._encoders_cache = None
        self._passthrough_cache = None
        self._windows_modes_cache = {}
        # GolfSwingAnalyzer との生存確認。ブラウザの中の HTML から
        # 中継プログラムを直接起動・終了させることはできないため、
        # 中継プログラムが GolfSwingAnalyzer を開き、画面が開いている間は
        # 生存確認を受け取り、画面が閉じられたら自動で終了する。
        self.clients = {}            # client id -> 最後に生存確認を受けた時刻
        self.clients_seen = False    # 一度でも画面とつながったか
        self.clients_empty_since = None
        self.auto_exit = True        # --no-auto-exit で無効化できる
        self.server = None
        self.shutting_down = False   # 「アプリ終了」による終了処理中か

    # -- 最新 MP4 -----------------------------------------------------------
    def latest_info(self):
        """recordings 内で最も新しい変換済み MP4 の情報。無ければ None。"""
        best = None
        try:
            entries = list(self.recordings_dir.glob("*.mp4"))
        except OSError:
            return None
        for path in entries:
            if path.name.endswith(".converting.mp4") \
                    or path.name.endswith("-tail.mp4"):
                continue  # 末尾先行分は全体ではないので「最新」にしない
            try:
                st = path.stat()
            except OSError:
                continue
            if st.st_size <= 0:
                continue
            if best is None or st.st_mtime > best[1].st_mtime:
                best = (path, st)
        if best is None:
            return None
        path, st = best
        return {
            "name": path.name,
            "size": st.st_size,
            "mtime": st.st_mtime,
            "mtimeIso": datetime.fromtimestamp(st.st_mtime)
                        .astimezone().isoformat(timespec="seconds"),
            "_path": path,
        }

    def tail_info(self):
        """末尾先行変換分の情報。無ければ None。"""
        with self.lock:
            tail = dict(self.last_tail) if self.last_tail else None
        if not tail:
            return None
        path = self.recordings_dir / tail["name"]
        try:
            st = path.stat()
        except OSError:
            return None
        if st.st_size <= 0:
            return None
        return {"name": tail["fullName"], "size": st.st_size,
                "mtime": st.st_mtime, "_path": path}

    @staticmethod
    def _public_file_info(info):
        if not info:
            return None
        return {k: v for k, v in info.items() if not k.startswith("_")}

    # -- 状態 ---------------------------------------------------------------
    def status_dict(self):
        with self.lock:
            s = self.session
            recording = (
                self.phase == "recording"
                and s is not None
                and s.proc is not None
                and s.proc.poll() is None
            )
            previewing = (
                self.phase == "previewing"
                and s is not None
                and s.proc is not None
                and s.proc.poll() is None
            )
            latest = self._public_file_info(self.latest_info())
            rec_bytes = 0
            if recording and s is not None and s.original_name:
                try:
                    rec_bytes = (self.recordings_dir
                                 / s.original_name).stat().st_size
                except OSError:
                    rec_bytes = 0
            status = {
                "ok": True,
                "version": RELAY_VERSION,
                "recording": recording,
                "previewing": previewing,
                "held": bool(self.held and not recording
                             and not previewing),
                "bytes": rec_bytes,
                "converting": self.phase == "converting"
                or self.full_converting,
                "fullConverting": self.full_converting,
                "tail": dict(self.last_tail) if self.last_tail else None,
                "shuttingDown": self.shutting_down,
                "phase": self.phase,
                "camera": (s.device_name or s.device_id) if s else None,
                "device": s.device_id if s else None,
                "width": s.width if s else None,
                "height": s.height if s else None,
                "fps": s.fps if s else None,
                "actualFps": s.actual_fps() if s else None,
                "frames": s.frame_count() if s else 0,
                "previewFrames": s.preview_seq if s else 0,
                "lastFrameAgeSec": s.last_frame_age() if s else None,
                "stalled": bool(
                    recording and s and s.last_frame_age() is not None
                    and s.last_frame_age() > 3.0
                ),
                "startedAt": s.started_at if s else None,
                "requested": s.requested if s else None,
                "rotation": s.rotation if s else 0,
                "modeSource": s.mode_source if s else None,
                "supportedModes": (
                    [[w, h, f] for w, h, f in s.supported_modes]
                    if s and s.supported_modes else None),
                "fallback": bool(s.fallback) if s else False,
                "warning": s.warning if s else None,
                "error": s.error if s else None,
                "original": s.original_name if s else None,
                "previewAvailable": bool(
                    (recording or previewing) and s
                    and s.preview_frame is not None
                ),
                "latest": latest,
                "ffmpeg": bool(self.ffmpeg_path),
                "ffmpegPath": self.ffmpeg_path,
                "platform": PLATFORM,
                "recordingsDir": str(self.recordings_dir),
            }
            if not self.ffmpeg_path:
                status["hint"] = install_hint()
            if self.phase == "converting" or self.full_converting:
                status["convertingFrames"] = self.converting_frames
            if self.last_tail and not self.last_tail.get("fullReady"):
                # 全体変換中は、前の録画の全体 MP4 を「最新の録画」と
                # 誤認しないよう、いまの録画名で末尾先行分を示す
                tail_path = self.recordings_dir / self.last_tail["name"]
                try:
                    tail_size = tail_path.stat().st_size
                except OSError:
                    tail_size = 0
                status["latest"] = {
                    "name": self.last_tail["fullName"],
                    "size": tail_size,
                    "tailFirst": True,
                }
            return status

    # -- ffmpeg コマンド組み立て -------------------------------------------
    def _passthrough_args(self):
        """コマの複製・間引きをしない指定。

        新しい ffmpeg（同梱の 9.1 を含む）では -vsync が廃止され、
        使うと「Error splitting the argument list: Option not found」
        で起動に失敗する。-fps_mode が使えるか一度だけ確認し、
        使えなければ古い -vsync を使う。
        """
        if self._passthrough_cache is not None:
            return list(self._passthrough_cache)
        args = ["-fps_mode", "passthrough"]
        try:
            proc = subprocess.run(
                [self.ffmpeg_path, "-hide_banner", "-h", "full"],
                capture_output=True, text=True, encoding="utf-8",
                errors="replace", timeout=15,
            )
            help_text = (proc.stdout or "") + (proc.stderr or "")
            if help_text and "-fps_mode" not in help_text:
                args = ["-vsync", "passthrough"]
        except (OSError, subprocess.TimeoutExpired):
            pass
        self._passthrough_cache = tuple(args)
        return list(args)


    def _windows_modes(self, device_id):
        """Windows カメラの MJPEG 対応モード一覧（取得できなければ空）。

        空の結果はキャッシュしない。カメラ使用中や一時的な失敗で空に
        なった場合に、同じ中継起動中ずっと高fpsモードを選べなくなるため、
        次回開始時に取り直す。空のときは ffmpeg 応答の抜粋をログに残し、
        パース失敗なのかカメラ側の問題なのか後から判別できるようにする。
        """
        if device_id in self._windows_modes_cache:
            modes = list(self._windows_modes_cache[device_id])
            log("カメラ対応モード（前回取得分）: " + ", ".join(
                f"{w}x{h}@{format_fps(f)}fps" for w, h, f in modes))
            return modes
        modes = []
        raw_text = ""
        error_note = ""
        try:
            proc = subprocess.run(
                [self.ffmpeg_path, "-hide_banner", "-list_options", "true",
                 "-f", "dshow", "-vcodec", "mjpeg",
                 "-i", f"video={device_id}"],
                capture_output=True, text=True,
                encoding="utf-8", errors="replace", timeout=10,
            )
            raw_text = (proc.stderr or "") + "\n" + (proc.stdout or "")
            modes = parse_dshow_options(raw_text)
        except subprocess.TimeoutExpired:
            error_note = "ffmpeg の応答がタイムアウトしました"
        except OSError as exc:
            error_note = f"ffmpeg を実行できませんでした: {exc}"
        if modes:
            log("カメラ対応モード: " + ", ".join(
                f"{w}x{h}@{format_fps(f)}fps" for w, h, f in modes))
            self._windows_modes_cache[device_id] = tuple(modes)
        else:
            detail_lines = []
            for raw_line in raw_text.splitlines():
                line = re.sub(r"^\[[^\]]*\]\s*", "", raw_line.strip())
                if line:
                    detail_lines.append(line)
            excerpt = " / ".join(detail_lines[-6:])[:600]
            log("カメラ対応モード: 空（取得できませんでした。"
                "次回開始時に取り直します）"
                + (f" 理由: {error_note}" if error_note else "")
                + " ffmpeg 応答抜粋: " + (excerpt or "（応答なし）"))
        return modes

    def _input_args(self, device_id, width, height, fps, pixel_format=None):
        """プラットフォーム別の入力引数。"""
        args = []
        if PLATFORM == "windows":
            # DirectShow: カメラの MJPEG モードをそのまま受け取る
            args += ["-f", "dshow", "-vcodec", "mjpeg"]
            if width and height:
                args += ["-video_size", f"{width}x{height}"]
            if fps:
                args += ["-framerate", format_fps(fps)]
            args += ["-i", f"video={device_id}"]
        elif PLATFORM == "macos":
            # AVFoundation: 多くの機種で MJPEG 素通しができないため、
            # 受け取った映像を高画質 MJPEG として保存する（出力側で指定）。
            args += ["-f", "avfoundation"]
            if pixel_format:
                args += ["-pixel_format", pixel_format]
            if width and height:
                args += ["-video_size", f"{width}x{height}"]
            if fps:
                args += ["-framerate", format_fps(fps)]
            args += ["-i", f"{device_id}:none"]
        elif PLATFORM == "linux":
            args += ["-f", "v4l2", "-input_format", "mjpeg"]
            if width and height:
                args += ["-video_size", f"{width}x{height}"]
            if fps:
                args += ["-framerate", format_fps(fps)]
            args += ["-i", device_id]
        else:
            raise RelayError(f"このプラットフォーム（{PLATFORM}）には対応していません。", 501)
        return args

    def _record_command(self, session, width, height, fps, use_preview,
                        pixel_format=None):
        cmd = [self.ffmpeg_path, "-hide_banner", "-loglevel", "info",
               "-nostats", "-stats_period", "0.5", "-progress", "pipe:1", "-y"]
        cmd += self._input_args(session.device_id, width, height, fps,
                                pixel_format)
        cmd += ["-map", "0:v:0", "-an"]
        if PLATFORM == "macos":
            cmd += ["-c:v", "mjpeg", "-q:v", "2"]
        else:
            # Motion JPEG を再圧縮せずそのまま保存する
            cmd += ["-c:v", "copy"]
        # コマの複製・間引きをせず、入力の時刻（実コマ間隔）を保つ
        cmd += self._passthrough_args()
        if session.preview_only and session.preview_port:
            # 録画前プレビュー: ファイルへは書かず、プレビュー用 TCP だけへ出す
            cmd += ["-f", "mjpeg",
                    f"tcp://127.0.0.1:{session.preview_port}"]
        elif use_preview and session.preview_port:
            # tee で原本保存とプレビュー用 MJPEG（127.0.0.1 の TCP）へ分岐。
            # プレビュー側が失敗しても録画を止めない（onfail=ignore）。
            # ファイル名は recordings を作業フォルダにして相対名のみ渡す
            # （Windows の "C:\" のコロン等が tee の書式と衝突しないため）。
            # プレビュー側は fifo 経由で溢れたらプレビュー側だけ捨てる。
            # これが無いと、プレビュー受信が滞ったときに tee 全体が止まり、
            # 録画ファイル側までコマ落ちする（実測で確認）。
            tee_spec = (
                f"[f=matroska]{session.original_name}"
                f"|[f=mjpeg:onfail=ignore:use_fifo=1"
                f":fifo_options=drop_pkts_on_overflow=1]"
                f"tcp://127.0.0.1:{session.preview_port}"
            )
            cmd += ["-f", "tee", tee_spec]
        else:
            cmd += ["-f", "matroska", session.original_name]
        return cmd

    # -- 子プロセスの出力監視 ----------------------------------------------
    def _watch_stdout(self, session, proc):
        """ffmpeg -progress pipe:1 の出力を読み、フレーム数等を更新する。"""
        block = {}
        try:
            for raw in proc.stdout:
                line = raw.decode("utf-8", "replace").strip()
                if "=" not in line:
                    continue
                key, _, value = line.partition("=")
                block[key.strip()] = value.strip()
                if key.strip() == "progress":
                    with self.lock:
                        try:
                            frames = int(block.get("frame", "0"))
                        except ValueError:
                            frames = session.frames
                        if frames > session.frames:
                            now = time.monotonic()
                            if session.first_frame_mono is None:
                                session.first_frame_mono = now
                            session.last_frame_mono = now
                            session.frames = frames
                        out_time_ms = block.get("out_time_ms")
                        if out_time_ms and out_time_ms.lstrip("-").isdigit():
                            session.duration_sec = int(out_time_ms) / 1_000_000.0
                    block = {}
        except (OSError, ValueError):
            pass

    def _watch_stderr(self, session, proc):
        """ffmpeg の標準エラーを読み、実際の解像度・fps を拾う。"""
        stream_re = re.compile(
            r"Stream #\d+:\d+.*Video:.*?\b(\d{2,5})x(\d{2,5})\b"
            r"(?:.*?(\d+(?:\.\d+)?)\s*fps)?"
        )
        try:
            for raw in proc.stderr:
                line = raw.decode("utf-8", "replace").rstrip()
                if not line:
                    continue
                session.stderr_tail.append(line)
                m = stream_re.search(line)
                if m and session.width is None:
                    with self.lock:
                        session.width = int(m.group(1))
                        session.height = int(m.group(2))
                        if m.group(3):
                            session.fps = float(m.group(3))
                            if session.fps == int(session.fps):
                                session.fps = int(session.fps)
                    log(f"カメラ映像: {session.width}x{session.height}"
                        f" fps={session.fps}")
        except (OSError, ValueError):
            pass

    def _watch_preview(self, session):
        """プレビュー用 TCP（MJPEG の連続）を受け取り、最新フレームを保持する。"""
        listener = session.preview_listener
        if listener is None:
            return
        conn = None
        accept_deadline = time.monotonic() + START_WAIT_SEC + 10
        while time.monotonic() < accept_deadline:
            try:
                listener.settimeout(0.5)
                conn, _ = listener.accept()
                break
            except (socket.timeout, TimeoutError):
                # ffmpeg が止まった／受付が閉じられたら待たずに終わる
                # （以前は最大20秒 accept で止まり、終了待ちに響いた）
                if session.preview_listener is not listener:
                    return
                proc = session.proc
                if proc is not None and proc.poll() is not None:
                    return
                continue
            except OSError:
                return
        if conn is None:
            return
        buffer = bytearray()
        try:
            # 受信待ちに時間切れを付けない。カメラ映像が30秒以上止まった
            # だけで受信を打ち切ると、ffmpeg側のプレビュー出力が壊れて
            # 録画前プレビュー自体が終了してしまう。ffmpegを止めれば
            # 接続も閉じて受信は終わる。
            conn.settimeout(None)
            while True:
                chunk = conn.recv(65536)
                if not chunk:
                    break
                buffer.extend(chunk)
                # JPEG の開始（FFD8）〜終了（FFD9）を切り出す
                while True:
                    start = buffer.find(b"\xff\xd8")
                    if start < 0:
                        buffer.clear()
                        break
                    if start > 0:
                        del buffer[:start]
                    end = buffer.find(b"\xff\xd9", 2)
                    if end < 0:
                        break
                    frame = bytes(buffer[:end + 2])
                    del buffer[:end + 2]
                    arrived = time.monotonic()
                    with session.preview_cond:
                        session.preview_frame = frame
                        session.preview_seq += 1
                        if session.preview_first_mono is None:
                            session.preview_first_mono = arrived
                        session.preview_last_mono = arrived
                        session.preview_cond.notify_all()
                    with self.lock:
                        if session.first_frame_mono is None:
                            session.first_frame_mono = time.monotonic()
                if len(buffer) > 32 * 1024 * 1024:
                    # 終端が見つからない異常時は捨てて同期を取り直す
                    buffer.clear()
        except OSError:
            pass
        finally:
            try:
                conn.close()
            except OSError:
                pass

    def _open_preview_listener(self, session):
        listener = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        listener.bind(("127.0.0.1", 0))
        listener.listen(1)
        session.preview_listener = listener
        session.preview_port = listener.getsockname()[1]

    def _close_preview_listener(self, session):
        if session.preview_listener is not None:
            try:
                session.preview_listener.close()
            except OSError:
                pass
            session.preview_listener = None

    # -- 録画開始 -----------------------------------------------------------
    def start(self, params, preview_only=False):
        if not self.ffmpeg_path:
            raise RelayError(install_hint(), 503)
        device_id = params.get("device")
        device_name_req = params.get("deviceName")
        width = params.get("width")
        height = params.get("height")
        fps = params.get("fps")
        rotation = params.get("rotation") or 0
        strict = bool(params.get("strict"))
        internal = bool(params.get("internal"))
        validate_start_params(device_id, width, height, fps, rotation)

        with self.operation_lock:
            if self.shutting_down:
                # 終了処理が始まった後にプレビュー／探索が再開すると
                # 終了がいつまでも終わらないため、新規開始を受け付けない
                raise RelayError("終了処理中のため開始できません。", 409)
            if self.phase == "previewing":
                # 録画前プレビュー中なら止めてから開き直す
                # （設定変更によるプレビュー再開・録画開始の両方）
                self._stop_preview_locked()
            # 開始処理全体の上限。カメラ一覧・対応モード取得の時間も含め、
            # ブラウザ側 /start の待ち時間（120秒）を超えないようにする。
            start_deadline = time.monotonic() + START_TOTAL_LIMIT_SEC
            with self.lock:
                if self.phase == "recording":
                    raise RelayError(
                        "すでに録画中です。先に /stop で停止してください。", 409)
                if self.phase == "converting":
                    raise RelayError("変換中です。完了後に開始してください。", 409)

            devices, devices_error = list_devices(self.ffmpeg_path)
            if devices:
                log("カメラ一覧: " + "、".join(
                    str(d.get("name") or d.get("id")) for d in devices))
            device_name = None
            # Mac のデバイス番号のような id は、接続順で入れ替わることが
            # ある。名前が送られてきていて一覧に一致するカメラがあれば、
            # id より名前を優先して同じカメラを開く。
            if isinstance(device_name_req, str) and device_name_req.strip():
                for d in devices:
                    if d["name"] == device_name_req.strip():
                        device_id = d["id"]
                        device_name = d["name"]
                        break
            if device_name is None and device_id is None:
                if not devices:
                    raise RelayError(
                        devices_error or "カメラが見つかりませんでした。", 503)
                # 指定が無ければ外部 USB カメラを優先する
                # （一覧の先頭は内蔵カメラのことが多いため）。
                # 内蔵カメラ指定の場合は内蔵らしいカメラを選ぶ。
                chosen = (choose_internal_device(devices) if internal
                          else choose_default_device(devices))
                device_id = chosen["id"]
                device_name = chosen["name"]
            elif device_name is None:
                for d in devices:
                    if d["id"] == device_id or d["name"] == device_id:
                        device_id = d["id"]
                        device_name = d["name"]
                        break

            base_name = self._unique_base_name()
            requested = {"width": width, "height": height, "fps": fps,
                         "rotation": rotation}
            session = Session(device_id, device_name, requested, base_name)
            session.preview_only = preview_only
            session.rotation = rotation
            with self.lock:
                # 開始待ちの間も /status で分かるようにする
                self.session = session
                self.phase = "starting"

            # 試行順: 希望指定（完全な場合）→ 対応モード／高fps候補
            # （希望に近い順）→ カメラ既定モード（最後の手段）。
            # 「自動」を未指定のまま開くと、Windows は DirectShow 既定
            # （1920x1080・30fps 等）、Mac は ffmpeg 既定 29.97fps で
            # 成功してしまい、高fpsモードを一切試さない。そのため自動でも
            # 候補を明示して先に試し、既定は最後に回す。失敗時のエラー
            # 出力に対応モードが並んでいれば、それを次の試行として
            # 既定モードより前に割り込ませる。
            # 試行は (幅, 高さ, fps, プレビュー有無, 代替モードか,
            # 画素形式, 出所)。出所は status とログに残す。
            log(f"{'プレビュー開始要求' if preview_only else '録画開始要求'}: camera={device_name or device_id} "
                f"希望モード={describe_request(width, height, fps)} "
                f"回転={rotation}°" + ("（指定モードのみ）" if strict else ""))
            supported_modes = None
            if PLATFORM == "windows":
                supported_modes = self._windows_modes(device_id) or None
                session.supported_modes = supported_modes
            elif PLATFORM == "macos":
                log("カメラ対応モード: 事前一覧なし"
                    "（高fps候補から試し、失敗時のエラー出力から"
                    "対応モードを読み取ります）")
            if strict and width and height and fps:
                # 最高fps探索では、指定モードで開けるかどうかだけを測る。
                # 別モードへ落として成功にすると、その候補の実測にならない。
                attempts = [(width, height, fps, True, False, None,
                             "requested")]
            else:
                attempts = build_start_attempts(
                    PLATFORM, width, height, fps, supported_modes)
            log("試行順: " + " → ".join(
                f"{describe_mode(a[0], a[1], a[2])}"
                f"（{MODE_SOURCE_LABELS.get(a[6], a[6])}）"
                for a in attempts))
            tried = set()
            last_error = None
            index = 0

            def attempt_key(att):
                return (att[0], att[1], att[2], att[3], att[5])

            def insert_attempts(new_attempts, before_default=False):
                """追加試行を次（または既定モードの直前）に割り込ませる。

                末尾へ追加すると既定モードの後ろになり、低fpsの既定で
                成功して候補を試さないまま終わるため、位置が重要。
                """
                pos = index
                if before_default:
                    for i in range(index, len(attempts)):
                        if attempts[i][6] == "default":
                            pos = i
                            break
                    else:
                        pos = len(attempts)
                known = {attempt_key(a) for a in attempts} | tried
                fresh = [a for a in new_attempts
                         if attempt_key(a) not in known]
                for att in reversed(fresh):
                    attempts.insert(pos, att)

            while index < len(attempts):
                if self.shutting_down:
                    # 終了が求められたら、残りのモード試行を打ち切る
                    # （開始・探索の途中で「アプリ終了」した場合に、
                    #   試行が終わるまで終了が待たされないようにする）
                    with self.lock:
                        self.phase = "idle"
                    raise RelayError("終了のため開始を中断しました。", 409)
                (att_width, att_height, att_fps, use_preview,
                 is_fallback, pixel_format, source) = attempts[index]
                if preview_only:
                    use_preview = True  # プレビューは TCP 出力が必須
                index += 1
                key = (att_width, att_height, att_fps, use_preview,
                       pixel_format)
                if key in tried:
                    continue
                if tried and time.monotonic() >= start_deadline:
                    log("録画開始の上限時間（90秒）に達したため、"
                        "残りのモード試行を打ち切ります。")
                    break
                if len(tried) >= MAX_START_ATTEMPTS and source != "default":
                    # 試行回数の上限。最後の既定モードだけは残す。
                    continue
                tried.add(key)
                log(f"カメラを開く試行 {len(tried)}: "
                    f"{describe_mode(att_width, att_height, att_fps)}"
                    f"（出所: {MODE_SOURCE_LABELS.get(source, source)}"
                    + (f"、画素形式: {pixel_format}" if pixel_format else "")
                    + ("" if use_preview else "、プレビューなし") + "）")
                ok, error = self._try_start_once(
                    session, att_width, att_height, att_fps, use_preview,
                    pixel_format, deadline=start_deadline)
                if ok:
                    session.mode_source = MODE_SOURCE_LABELS.get(
                        source, source)
                    session.warning = build_mode_warning(
                        width, height, fps,
                        att_width, att_height, att_fps, source,
                        session.width, session.height, session.fps)
                    session.fallback = bool(
                        is_fallback or session.warning)
                    with self.lock:
                        self.session = session
                        self.held = False
                        self.phase = "previewing" if preview_only else "recording"
                    log(f"{'プレビュー開始' if preview_only else '録画開始'}: {session.original_name} "
                        f"camera={device_name or device_id} "
                        f"希望={describe_request(width, height, fps)} "
                        f"実際={describe_mode(session.width, session.height, session.fps)} "
                        f"出所={session.mode_source}")
                    if session.warning:
                        log("注意: " + session.warning)
                    result = self.status_dict()
                    if not preview_only:
                        result["file"] = session.original_name
                    return result
                last_error = error
                if strict:
                    break
                tail_text = "\n".join(session.stderr_tail)
                tail = tail_text.lower()
                # プレビュー分岐（tee/TCP）が原因らしい場合は、
                # プレビュー無しで次にすぐもう一度試す（録画を優先する）。
                if use_preview and not preview_only and ("tee" in tail or "tcp" in tail):
                    insert_attempts([(att_width, att_height, att_fps,
                                      False, is_fallback, pixel_format,
                                      source)])
                    continue
                # 対応モードがエラー出力に並んでいれば、そのモードで
                # 既定モードより先に開き直す。残りの試行に同じモードが
                # 既にある場合は重複させず、対応モードの優先順に
                # 前へ並べ替える（出所もエラー出力由来に付け替える）。
                modes = parse_supported_modes(tail_text)
                if modes:
                    session.supported_modes = modes
                    log("カメラ対応モード（エラー出力から）: " + ", ".join(
                        f"{w}x{h}@{format_fps(f)}fps" for w, h, f in modes))
                    ordered = []
                    for m_width, m_height, m_fps in sort_modes_for_retry(
                            modes, width, height, fps)[:6]:
                        m_key = (m_width, m_height, m_fps, use_preview,
                                 pixel_format)
                        if m_key in tried:
                            continue
                        for i in range(index, len(attempts)):
                            if attempt_key(attempts[i]) == m_key:
                                attempts.pop(i)
                                break
                        ordered.append((
                            m_width, m_height, m_fps, use_preview,
                            not mode_matches_request(
                                (m_width, m_height, m_fps),
                                width, height, fps),
                            pixel_format, "error-modes"))
                    if ordered:
                        for att in reversed(ordered):
                            attempts.insert(index, att)
                        continue
                    # 対応モードは全て試行済み。他の保険（画素形式等）へ進む
                if PLATFORM == "macos" and att_fps is None:
                    # 既定モードでも開けず対応モード一覧も取れない場合の
                    # 保険として、よくあるフレームレートを明示して試す。
                    insert_attempts([
                        (att_width, att_height, cand_fps,
                         use_preview, True, pixel_format, "candidate")
                        for cand_fps in (60, 30, 120, 25, 24)])
                elif PLATFORM == "macos" and pixel_format is None:
                    # 画素形式が合わない場合の保険。次のモード候補より
                    # 前に割り込ませると、試行回数の上限で本命の候補を
                    # 飛ばして既定モードに落ちることがあるため、
                    # 既定モードの直前に入れる。
                    insert_attempts([
                        (att_width, att_height, att_fps,
                         use_preview, True, cand_format, source)
                        for cand_format in ("uyvy422", "yuyv422", "nv12",
                                            "yuv420p")],
                        before_default=True)
                elif PLATFORM == "windows":
                    # 対応モード一覧があって全滅した場合の保険候補。
                    # 既定モードの直前に入れ、既定より先に試す。
                    insert_attempts([
                        (cand_w, cand_h, cand_fps,
                         use_preview, True, pixel_format, "candidate")
                        for cand_w, cand_h, cand_fps in
                        candidate_modes(width, height, fps)
                        + [(640, 480, 30)]
                    ], before_default=True)

            self._cleanup_failed_session(session)
            with self.lock:
                self.phase = "idle"
                session.error = last_error
            hint = ""
            if PLATFORM == "macos":
                hint = (
                    "Mac では、システム設定 → プライバシーとセキュリティ → "
                    "カメラで「ターミナル」が許可されているか、Chrome の直接録画など"
                    "他のアプリがカメラを使用していないかも確認してください。"
                )
            raise RelayError(
                "カメラを開けませんでした。解像度・fps がカメラの対応モードか、"
                "他のアプリがカメラを使用していないか確認してください。"
                + hint
                + (f"（ffmpeg: {last_error}）" if last_error else ""),
                502,
            )

    def _try_start_once(self, session, width, height, fps, use_preview,
                        pixel_format=None, deadline=None):
        """ffmpeg を 1 回起動し、最初のフレームまで確認する。(成功, エラー)

        deadline（開始処理全体の上限）が渡されたら、フレーム待ちも
        終了待ちもその時刻を超えないよう切り詰める。
        """

        def wait_budget(limit):
            if deadline is None:
                return limit
            return max(0.1, min(limit, deadline - time.monotonic()))
        # 前回試行の残りを初期化する
        session.frames = 0
        session.width = session.height = session.fps = None
        session.first_frame_mono = session.last_frame_mono = None
        session.duration_sec = None
        session.preview_frame = None
        session.preview_seq = 0
        session.preview_first_mono = session.preview_last_mono = None
        session.stderr_tail.clear()
        original_path = self.recordings_dir / session.original_name
        try:
            if original_path.exists():
                original_path.unlink()
        except OSError:
            pass

        if use_preview:
            try:
                self._open_preview_listener(session)
            except OSError:
                use_preview = False
                session.preview_port = None

        cmd = self._record_command(session, width, height, fps, use_preview,
                                   pixel_format)
        log("ffmpeg 起動: " + " ".join(cmd[1:]))
        popen_kwargs = dict(
            cwd=str(self.recordings_dir),
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )
        if PLATFORM == "windows":
            # 余分なコンソール窓を出さず、Ctrl+C は親側で処理する
            popen_kwargs["creationflags"] = (
                getattr(subprocess, "CREATE_NO_WINDOW", 0)
                | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
            )
        else:
            popen_kwargs["start_new_session"] = True
        try:
            proc = subprocess.Popen(cmd, **popen_kwargs)
        except OSError as exc:
            self._close_preview_listener(session)
            return False, str(exc)

        session.proc = proc
        session.started_at = now_iso()
        session.started_mono = time.monotonic()
        session.threads = [
            threading.Thread(target=self._watch_stdout, args=(session, proc),
                             daemon=True),
            threading.Thread(target=self._watch_stderr, args=(session, proc),
                             daemon=True),
        ]
        if use_preview:
            session.threads.append(
                threading.Thread(target=self._watch_preview, args=(session,),
                                 daemon=True))
        for t in session.threads:
            t.start()

        wait_deadline = time.monotonic() + START_WAIT_SEC
        if deadline is not None:
            wait_deadline = min(wait_deadline, deadline)
        first_count = None
        first_count_mono = None
        while time.monotonic() < wait_deadline:
            if proc.poll() is not None:
                break
            with self.lock:
                count = session.frame_count()
            if count > 0 and first_count is None:
                first_count = count
                first_count_mono = time.monotonic()
            # 1コマだけ届いて止まる場合を「録画開始成功」にしない。
            # 数コマ以上届き、少し待っても増え続けることを確認する。
            if count >= 5 and first_count_mono is not None \
                    and time.monotonic() - first_count_mono >= 0.3 \
                    and count > first_count:
                return True, None
            if count >= 30:
                return True, None
            if self.shutting_down and session.preview_only:
                # プレビュー開始の途中で終了が求められたら待たない
                # （録画開始は、録れている分を止めて変換するため
                #   確認が終わるまで中断しない）
                break
            time.sleep(0.05)

        if proc.poll() is None:
            # プロセスは生きているが、待ってもフレームが来ない。
            # このまま「録画開始成功」にすると、停止するまで何も録れて
            # いないことに気付けないため、この試行は失敗として止め、
            # 次の対応モード等で開き直す。
            try:
                proc.terminate()
                proc.wait(timeout=wait_budget(2))
            except (OSError, subprocess.TimeoutExpired):
                try:
                    proc.kill()
                    proc.wait(timeout=wait_budget(2))
                except (OSError, subprocess.TimeoutExpired):
                    pass
            self._close_preview_listener(session)
            join_deadline = time.monotonic() + wait_budget(1.0)
            for t in session.threads:
                remaining = join_deadline - time.monotonic()
                if remaining <= 0:
                    break
                t.join(timeout=remaining)
            self._close_preview_listener(session)
            session.proc = None
            got = session.frame_count()
            return False, (
                (f"カメラから{got}コマ届いたあと、フレームが止まりました。"
                 if got else
                 f"{int(START_WAIT_SEC)}秒待ってもカメラから最初のフレームが"
                 "届きませんでした。")
                + "他のアプリがカメラを使用していないか、"
                "カメラの許可を確認してください"
            )

        # 開始直後に終了した = このモードでは開けなかった
        self._close_preview_listener(session)
        join_deadline = time.monotonic() + wait_budget(1.0)
        for t in session.threads:
            remaining = join_deadline - time.monotonic()
            if remaining <= 0:
                break
            t.join(timeout=remaining)
        self._close_preview_listener(session)
        tail = [ln for ln in session.stderr_tail if ln.strip()]
        # 最後の行だけでは原因が分からないことがあるため、
        # フレームレート・対応モード・許可に関する行も添える。
        detail = [ln for ln in tail if any(
            word in ln.lower() for word in (
                "selected framerate", "supported modes", "not supported",
                "permission", "configuration of video device failed"))]
        error = tail[-1] if tail else f"ffmpeg 終了コード {proc.returncode}"
        extra = [ln for ln in detail if ln != error][-4:]
        if extra:
            error = " / ".join(extra + [error])
        session.proc = None
        return False, error

    def _cleanup_failed_session(self, session):
        self._close_preview_listener(session)
        path = self.recordings_dir / session.original_name
        try:
            if path.exists() and path.stat().st_size == 0:
                path.unlink()
        except OSError:
            pass

    def _unique_base_name(self):
        stamp = datetime.now().strftime("relay-%Y%m%d-%H%M%S")
        base = stamp
        n = 2
        while ((self.recordings_dir / (base + "-mjpeg.mkv")).exists()
               or (self.recordings_dir / (base + ".mp4")).exists()):
            base = f"{stamp}-{n}"
            n += 1
        return base

    # -- 録画前プレビュー停止 -------------------------------------------------
    def _stop_preview_locked(self):
        """operation_lock 保持中にプレビューだけを止める。"""
        with self.lock:
            session = self.session
            if self.phase != "previewing" or session is None:
                return
            self.phase = "idle"
        self._stop_ffmpeg(session, preview=True)
        self._close_preview_listener(session)
        log("プレビュー停止")

    def hold_preview(self):
        """プレビューを止めてカメラを保持する。

        直接録画の「閉じる」（カメラ保持・映像停止・次回再開）と同じ
        意味にするため、ffmpeg は止めてカメラ自体は解放し、セッション
        と設定だけ残す。保持中もカメラ映像は取得しないので、カメラ
        使用中表示は残らず、他アプリでもカメラを使える。録画中・
        変換中は保持へ移れない。
        """
        with self.operation_lock:
            with self.lock:
                if self.phase in ("recording", "converting"):
                    raise RelayError(
                        "録画中・変換中は保持へ移れません。", 409)
                had_session = self.session is not None
            self._stop_preview_locked()
            with self.lock:
                self.held = had_session
            log("プレビュー停止（カメラ保持）")
            return self.status_dict()

    def stop_preview(self):
        with self.operation_lock:
            self._stop_preview_locked()
            with self.lock:
                self.held = False
            return self.status_dict()

    # -- 録画停止・変換 -----------------------------------------------------
    def stop(self, tail_first=True):
        with self.operation_lock:
            with self.lock:
                if self.phase == "idle" or self.session is None:
                    raise RelayError("録画中ではありません。", 409)
                if self.phase == "converting":
                    raise RelayError("すでに変換中です。", 409)
                session = self.session
                self.phase = "converting"
                self.converting_frames = None
            try:
                self._stop_ffmpeg(session)
                dur = self._session_duration(session)
                # 終了時（tail_first=False）は末尾先行変換を省き、全体を
                # 1回だけ変換する。終了後に末尾分を先に再生することは
                # なく、先行変換の分だけ終了が遅くなるため。
                if tail_first and dur and dur > TAIL_FIRST_MIN_SEC:
                    # 長い録画：まず最後の約30秒だけ変換して返し、
                    # 全体の変換は裏で続ける。最後のスイングは後ろに
                    # あるため、全体の変換を待たずに再生・解析できる。
                    try:
                        result = self._convert(session,
                                               tail_sec=TAIL_FIRST_SEC)
                    except RelayError:
                        log("末尾先行変換に失敗したため、"
                            "全体を変換してから返します。")
                        result = None
                    if result is not None:
                        with self.lock:
                            self.phase = "idle"
                            session.error = None
                            self.full_converting = True
                            self.converting_frames = None
                        thread = threading.Thread(
                            target=self._convert_full_background,
                            args=(session,), daemon=True,
                            name="gsa-full-convert")
                        thread.start()
                        result["tailFirst"] = True
                        result["converting"] = True
                        result["fullConverting"] = True
                        return result
                result = self._convert(session)
                with self.lock:
                    self.phase = "idle"
                    session.error = None
                return result
            except RelayError:
                with self.lock:
                    # 変換に失敗しても原本は残る。次回開始は可能にする。
                    self.phase = "idle"
                raise
            finally:
                with self.lock:
                    self.converting_frames = None
                self._close_preview_listener(session)

    def _stop_ffmpeg(self, session, preview=False):
        proc = session.proc
        if proc is None:
            return
        # プレビューは録画ではないため短く、録画はファイルを正しく
        # 閉じる時間を残しつつ、固まった場合の上限を短くする。
        q_wait = PREVIEW_STOP_WAIT_SEC if preview else STOP_WAIT_SEC
        term_wait = 1.0 if preview else 3.0
        kill_wait = 1.0 if preview else 3.0
        if proc.poll() is None:
            # "q" を送ると ffmpeg はファイルを正しく閉じて終了する
            try:
                if proc.stdin:
                    proc.stdin.write(b"q\n")
                    proc.stdin.flush()
            except OSError:
                pass
            try:
                proc.wait(timeout=q_wait)
            except subprocess.TimeoutExpired:
                proc.terminate()
                try:
                    proc.wait(timeout=term_wait)
                except subprocess.TimeoutExpired:
                    proc.kill()
                    try:
                        proc.wait(timeout=kill_wait)
                    except subprocess.TimeoutExpired:
                        # kill でも終わらない場合はここで待ち続けず、
                        # 終了処理を先へ進める（プロセスは OS が回収する）。
                        log("ffmpeg の終了を確認できませんでしたが、"
                            "終了処理を続けます。")
        # 監視スレッドは ffmpeg 終了で終わる。直列に各2秒待つと
        # 最大6秒かかるため、全体で1秒（録画は2秒）までに抑える。
        # プレビュー受信待ちのスレッドも起こせるよう、先に受付を閉じる
        self._close_preview_listener(session)
        join_deadline = time.monotonic() + (0.5 if preview else 1.0)
        for t in session.threads:
            remaining = join_deadline - time.monotonic()
            if remaining <= 0:
                break
            t.join(timeout=remaining)
        session.proc = None
        log(f"録画停止: {session.original_name} frames={session.frames}")

    def _available_encoders(self):
        if self._encoders_cache is not None:
            return self._encoders_cache
        encoders = set()
        try:
            proc = subprocess.run(
                [self.ffmpeg_path, "-hide_banner", "-encoders"],
                capture_output=True, text=True, encoding="utf-8",
                errors="replace", timeout=15,
            )
            for line in (proc.stdout or "").splitlines():
                parts = line.split()
                if len(parts) >= 2 and parts[0][0] in "VAS":
                    encoders.add(parts[1])
        except (OSError, subprocess.TimeoutExpired):
            pass
        self._encoders_cache = encoders
        return encoders

    def _session_duration(self, session):
        """録画の長さ（秒）の見積もり。変換前の判断用。"""
        if session.duration_sec:
            return session.duration_sec
        fps = session.actual_fps() or session.fps
        frames = session.frame_count()
        if fps and frames:
            return frames / fps
        if session.started_mono:
            return max(0.0, time.monotonic() - session.started_mono)
        return None

    def _convert_full_background(self, session):
        """末尾先行変換の後、全体 MP4 を裏で変換する。"""
        try:
            self._convert(session)
            log(f"全体変換完了: {session.mp4_name}")
        except Exception as exc:
            log(f"全体変換に失敗しました: {exc}"
                "（末尾先行分と MJPEG 原本は残ります）")
            with self.lock:
                if not session.error:
                    session.error = str(exc)
        finally:
            with self.lock:
                self.full_converting = False
                self.converting_frames = None
                if self.last_tail and \
                        self.last_tail.get("fullName") == session.mp4_name:
                    self.last_tail["fullReady"] = session.full_ready

    def _convert(self, session, tail_sec=None):
        original_path = self.recordings_dir / session.original_name
        if not original_path.is_file() or original_path.stat().st_size == 0:
            session.error = "録画ファイルが作成されていませんでした。"
            raise RelayError(session.error, 500)

        encoders = self._available_encoders()
        # H.264 エンコーダの候補（速い順）。録画終了後の待ち時間を
        # 短くするため、GPU のハードウェアエンコーダを先に試す。
        # 画質は従来の libx264 CRF 16 と同等以上を狙う設定にする。
        # GPU が無い・ドライバが古い等で初期化に失敗したら、次の候補へ
        # 落ちる（失敗は変換開始直後に出るため、待ちはほとんど増えない）。
        # libx264 が無い ffmpeg ビルドでも変換できるよう代替も用意する。
        candidates = []
        if "h264_videotoolbox" in encoders:
            candidates.append(
                ["-c:v", "h264_videotoolbox", "-q:v", "70",
                 "-profile:v", "high"])
        if "h264_nvenc" in encoders:
            candidates.append(
                ["-c:v", "h264_nvenc", "-preset", "p1", "-cq", "16",
                 "-b:v", "0", "-profile:v", "high"])
        if "h264_qsv" in encoders:
            candidates.append(
                ["-c:v", "h264_qsv", "-preset", "veryfast",
                 "-global_quality", "16", "-profile:v", "high"])
        if "h264_amf" in encoders:
            candidates.append(
                ["-c:v", "h264_amf", "-quality", "speed", "-rc", "cqp",
                 "-qp_i", "16", "-qp_p", "16", "-qp_b", "16"])
        if not encoders or "libx264" in encoders:
            # preset fast → veryfast で変換は約半分の時間になる
            # （1280x720・120fps・10秒の実測 26.8秒→13.6秒。
            # ファイルも小さくなった）。CRF 16 は従来どおり。
            candidates.append(
                ["-c:v", "libx264", "-preset", "veryfast", "-crf", "16"])
        if "libopenh264" in encoders:
            candidates.append(["-c:v", "libopenh264", "-b:v", "20M"])
        if "h264_mf" in encoders:
            candidates.append(["-c:v", "h264_mf", "-b:v", "20M"])
        if not candidates:
            session.error = (
                "この ffmpeg には H.264 エンコーダ（libx264 等）が"
                "含まれていません。" + install_hint()
            )
            raise RelayError(session.error, 500)

        out_name = session.tail_name if tail_sec else session.mp4_name
        temp_name = session.base_name + (
            ".tail.converting.mp4" if tail_sec else ".converting.mp4")
        temp_path = self.recordings_dir / temp_name
        recorded_frames = session.frames
        # 回転は変換時に適用する。原本は Motion JPEG 素通しのまま残し、
        # 録画中の再圧縮によるコマ落ちを起こさない。回転後の寸法が
        # 奇数になる場合も含め、yuv420p 用に偶数寸法へ切り詰める。
        filters = []
        rot_filter = rotation_filter(session.rotation)
        if rot_filter:
            filters.append(rot_filter)
        out_w, out_h = session.width, session.height
        if session.rotation in (90, 270):
            out_w, out_h = out_h, out_w
        if out_w and out_h and (out_w % 2 or out_h % 2):
            filters.append("scale=trunc(iw/2)*2:trunc(ih/2)*2")
        scale_args = ["-vf", ",".join(filters)] if filters else []
        last_error = None
        for codec_args in candidates:
            # 末尾先行変換では入力側で末尾から探す（-sseof）。Motion
            # JPEG は全コマがキーフレームのため、末尾の区間だけを
            # 正確に取り出せる。全体変換は従来どおり先頭から。
            seek_args = (["-sseof", f"-{tail_sec:g}"] if tail_sec else [])
            cmd = [self.ffmpeg_path, "-hide_banner", "-loglevel", "info",
                   "-nostats", "-stats_period", "0.5",
                   "-progress", "pipe:1", "-y"] + seek_args + [
                   "-i", session.original_name,
                   "-map", "0:v:0", "-an"] + scale_args + codec_args + [
                   "-pix_fmt", "yuv420p"] + self._passthrough_args() + [
                   # コマを落とさず複製もせず、実コマ間隔のまま変換する。
                   # +faststart は付けない。変換後にファイル全体を
                   # 書き直す分だけ待ちが増えるためで、GolfSwingAnalyzer は
                   # ファイル全体を受け取ってから読むので不要。
                   temp_name]
            log(("末尾先行変換開始: " if tail_sec else "変換開始: ")
                + " ".join(cmd[1:]))
            ok, error, frames, out_dur = self._run_conversion(
                cmd, session, update_duration=not tail_sec)
            if ok and temp_path.is_file() and temp_path.stat().st_size > 0:
                final_path = self.recordings_dir / out_name
                os.replace(temp_path, final_path)
                if tail_sec:
                    total_dur = self._session_duration(session)
                    session.tail_duration_sec = out_dur or tail_sec
                    session.tail_offset_sec = (
                        max(0.0, total_dur - session.tail_duration_sec)
                        if total_dur else None)
                    with self.lock:
                        self.last_tail = {
                            "name": session.tail_name,
                            "fullName": session.mp4_name,
                            "offsetSec": session.tail_offset_sec,
                            "durationSec": session.tail_duration_sec,
                            "fullReady": False,
                        }
                else:
                    session.full_ready = True
                    with self.lock:
                        if self.last_tail and self.last_tail.get(
                                "fullName") == session.mp4_name:
                            self.last_tail["fullReady"] = True
                if not tail_sec and frames and recorded_frames \
                        and frames != recorded_frames:
                    # コマ数が合わない場合は黙って上書きせず警告に残す
                    # （ダウンスイングのコマ落ちを見逃さないため）。
                    note = (f"変換後のコマ数（{frames}）が録画時のコマ数"
                            f"（{recorded_frames}）と一致しませんでした。")
                    session.warning = (
                        f"{session.warning} {note}" if session.warning
                        else note)
                if frames and not tail_sec:
                    session.frames = frames
                latest = self._public_file_info(self.latest_info())
                if tail_sec:
                    # 全体変換が終わるまでは、前の録画の全体 MP4 を
                    # 「最新の録画」と誤認しないよう末尾先行分を示す
                    latest = {"name": session.mp4_name,
                              "size": final_path.stat().st_size,
                              "tailFirst": True}
                original_stat = original_path.stat()
                log(f"{'末尾先行変換完了' if tail_sec else '変換完了'}: "
                    f"{out_name} frames={frames} 回転={session.rotation}°")
                return {
                    "ok": True,
                    "recording": False,
                    "converting": False,
                    "camera": session.device_name or session.device_id,
                    "width": session.width,
                    "height": session.height,
                    "fps": session.fps,
                    "actualFps": session.actual_fps(),
                    "rotation": session.rotation,
                    "frames": session.frames,
                    "durationSec": session.duration_sec,
                    "startedAt": session.started_at,
                    "original": {
                        "name": session.original_name,
                        "size": original_stat.st_size,
                        "mtime": original_stat.st_mtime,
                    },
                    "latest": latest,
                    "tailFirst": bool(tail_sec),
                    "tail": (dict(self.last_tail)
                             if tail_sec and self.last_tail else None),
                    "fullConverting": bool(tail_sec),
                    "warning": session.warning,
                }
            last_error = error
            try:
                if temp_path.exists():
                    temp_path.unlink()
            except OSError:
                pass
            # ハードウェアエンコーダの初期化失敗（GPU 無し・ドライバ
            # 不適合など）は変換開始直後に出て、まだ1コマも変換されて
            # いない。その場合は次の候補で変換し直す。途中まで変換が
            # 進んだ失敗は入力側の問題の可能性が高く、別エンコーダでも
            # 直らないうえ待ちが倍になるため、ここで打ち切る。
            if frames > 0 and error and "Unknown encoder" not in error \
                    and "encoder" not in error.lower():
                break
            if codec_args is not candidates[-1]:
                log("このエンコーダでは変換できなかったため、"
                    "次の候補で変換し直します。")

        session.error = (
            "MP4 への変換に失敗しました。MJPEG 原本は "
            f"{session.original_name} として残っています。"
            + (f"（ffmpeg: {last_error}）" if last_error else "")
        )
        raise RelayError(session.error, 500)

    def _run_conversion(self, cmd, session, update_duration=True):
        """変換 ffmpeg を実行する。(成功, エラー文字列, フレーム数, 出力秒数)"""
        stderr_lines = deque(maxlen=200)
        frames = 0
        out_dur = None

        def read_stderr(proc):
            try:
                for raw in proc.stderr:
                    line = raw.decode("utf-8", "replace").rstrip()
                    if line:
                        stderr_lines.append(line)
            except (OSError, ValueError):
                pass

        try:
            proc = subprocess.Popen(
                cmd, cwd=str(self.recordings_dir),
                stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
            )
        except OSError as exc:
            return False, str(exc), 0, None
        thread = threading.Thread(target=read_stderr, args=(proc,), daemon=True)
        thread.start()
        block = {}
        try:
            for raw in proc.stdout:
                line = raw.decode("utf-8", "replace").strip()
                if "=" not in line:
                    continue
                key, _, value = line.partition("=")
                block[key.strip()] = value.strip()
                if key.strip() == "progress":
                    try:
                        frames = int(block.get("frame", frames))
                    except ValueError:
                        pass
                    with self.lock:
                        self.converting_frames = frames
                    out_time_ms = block.get("out_time_ms")
                    if out_time_ms and out_time_ms.lstrip("-").isdigit():
                        out_dur = int(out_time_ms) / 1_000_000.0
                        if update_duration:
                            session.duration_sec = out_dur
                    block = {}
        except (OSError, ValueError):
            pass
        proc.wait()
        # 変換 ffmpeg 終了後は stderr も閉じるため、長く待たない
        thread.join(timeout=0.5)
        if proc.returncode == 0:
            return True, None, frames, out_dur
        tail = [ln for ln in stderr_lines if ln.strip()]
        return (False,
                tail[-1] if tail else f"終了コード {proc.returncode}",
                frames, out_dur)

    def note_heartbeat(self, client):
        with self.lock:
            self.clients[str(client or "page")] = time.monotonic()
            self.clients_seen = True
            self.clients_empty_since = None
        return {"ok": True, "autoExit": self.auto_exit}

    def note_bye(self, client):
        with self.lock:
            self.clients.pop(str(client or "page"), None)
            if self.clients_seen and not self.clients and self.clients_empty_since is None:
                self.clients_empty_since = time.monotonic()
        return {"ok": True}

    def prewarm(self):
        """変換に必要な ffmpeg の確認を、録画終了後ではなく起動直後に
        済ませておく（エンコーダ一覧と -fps_mode 可否の取得は、
        初回の変換時に行うとその分だけ待ちが増えるため）。"""
        try:
            if self.ffmpeg_path:
                self._available_encoders()
                self._passthrough_args()
        except Exception:
            pass

    def request_shutdown(self):
        """「アプリ終了」：録画中なら停止・変換し、変換中なら終わるのを
        待ってから、中継プログラム自体を終了する。応答はすぐ返し、
        終了処理は別スレッドで行う（画面側は /status が応答しなく
        なることで終了を確認できる）。"""
        with self.lock:
            if self.shutting_down:
                return {"ok": True, "shuttingDown": True,
                        "phase": self.phase}
            self.shutting_down = True
            phase = self.phase
        thread = threading.Thread(target=self._shutdown_sequence,
                                  daemon=True, name="gsa-shutdown")
        thread.start()
        return {"ok": True, "shuttingDown": True, "phase": phase}

    def _shutdown_sequence(self):
        time.sleep(0.1)   # /shutdown の応答が画面へ届く猶予
        while True:
            with self.lock:
                phase = self.phase
                full_converting = self.full_converting
            if phase == "converting" or \
                    (full_converting and phase not in
                     ("recording", "starting", "previewing")):
                # 変換中（末尾先行後の全体変換を含む）は終わるまで
                # 待つ（変換済み MP4 を残すため）。変換自体は止めない。
                time.sleep(0.1)
                continue
            if phase in ("recording", "starting"):
                log("「アプリ終了」のため、録画を停止・変換して"
                    "中継プログラムを終了します。")
                try:
                    self.stop(tail_first=False)
                except Exception as exc:
                    log(f"終了前の停止・変換でエラー: {exc}"
                        "（原本は残ります）")
            elif phase == "previewing":
                try:
                    self.stop_preview()
                except Exception:
                    pass
                continue  # 全体変換が残っていれば上で待つ
            if full_converting:
                continue
            break
        log("「アプリ終了」のため、中継プログラムを終了します。")
        if self.server is not None:
            self.server.shutdown()

    def watchdog(self):
        """GolfSwingAnalyzer が閉じられたら中継プログラムも終了する。

        画面は開いている間 2 秒ごとに生存確認を送り、閉じるときに
        終了通知を送る。通知が届かないまま落ちた場合も、12 秒
        生存確認が途絶えたら閉じられたものとみなす。再読み込みで
        一瞬画面が無くなる場合に備え、4 秒待ってから終了する。
        録画中なら停止・変換してから、変換中なら終わってから終了する。
        一度も画面とつながっていない場合は終了しない（手動利用のため）。
        """
        while True:
            time.sleep(0.25)
            if not self.auto_exit:
                continue
            now = time.monotonic()
            with self.lock:
                stale = [c for c, t in self.clients.items()
                         if now - t > HEARTBEAT_STALE_SEC]
                for c in stale:
                    del self.clients[c]
                if self.clients:
                    self.clients_empty_since = None
                    continue
                if not self.clients_seen:
                    continue
                if self.clients_empty_since is None:
                    self.clients_empty_since = now
                    continue
                if now - self.clients_empty_since < AUTO_EXIT_GRACE_SEC:
                    continue
                phase = self.phase
                full_converting = self.full_converting
            if phase == "converting" or full_converting:
                continue  # 全体変換が終わるまで終了しない
            with self.lock:
                self.shutting_down = True
            if phase in ("recording", "starting"):
                log("GolfSwingAnalyzer が閉じられたため、録画を停止・変換して"
                    "中継プログラムを終了します。")
                try:
                    self.stop(tail_first=False)
                except Exception as exc:
                    log(f"終了前の停止・変換でエラー: {exc}")
            elif phase == "previewing":
                try:
                    self.stop_preview()
                except Exception:
                    pass
                log("GolfSwingAnalyzer が閉じられたため、"
                    "中継プログラムを終了します。")
            else:
                log("GolfSwingAnalyzer が閉じられたため、"
                    "中継プログラムを終了します。")
            if self.server is not None:
                self.server.shutdown()
            return

    def shutdown(self):
        """プログラム終了時、録画中なら ffmpeg を止めて原本を閉じる。"""
        with self.lock:
            session = self.session
            phase = self.phase
        if phase in ("recording", "starting", "previewing") and session is not None:
            log("終了のため録画を停止します（変換は行いません。原本が残ります）。")
            self._stop_ffmpeg(session, preview=(phase == "previewing"))
            self._close_preview_listener(session)


class RelayError(Exception):
    """HTTP ステータス付きのエラー。"""

    def __init__(self, message, status=500):
        super().__init__(message)
        self.message = message
        self.status = status


def format_fps(fps):
    if float(fps) == int(float(fps)):
        return str(int(float(fps)))
    return ("%f" % float(fps)).rstrip("0").rstrip(".")


def validate_start_params(device_id, width, height, fps, rotation=0):
    if device_id is not None:
        if not isinstance(device_id, str) or not device_id.strip():
            raise RelayError("device は空でない文字列で指定してください。", 400)
        if len(device_id) > 512 or any(ord(c) < 32 for c in device_id):
            raise RelayError("device の指定が不正です。", 400)
    for name, value in (("width", width), ("height", height)):
        if value is not None:
            if isinstance(value, bool) or not isinstance(value, int):
                raise RelayError(f"{name} は整数で指定してください。", 400)
            if not (16 <= value <= 7680):
                raise RelayError(f"{name} は 16〜7680 の範囲で指定してください。", 400)
    if (width is None) != (height is None):
        raise RelayError("width と height は両方指定してください。", 400)
    if fps is not None:
        if isinstance(fps, bool) or not isinstance(fps, (int, float)):
            raise RelayError("fps は数値で指定してください。", 400)
        if not (0 < float(fps) <= 1000):
            raise RelayError("fps は 0 より大きく 1000 以下で指定してください。", 400)
    if rotation not in (0, 90, 180, 270):
        raise RelayError("rotation は 0・90・180・270 のいずれかで指定してください。", 400)


# ---------------------------------------------------------------------------
# HTTP サーバ
# ---------------------------------------------------------------------------

ROOT_PAGE = """<!DOCTYPE html>
<html lang="ja"><head><meta charset="utf-8">
<title>GolfSwingAnalyzer 中継プログラム</title>
<style>body{font-family:sans-serif;margin:2em;line-height:1.6}
pre{background:#f4f4f4;padding:1em;overflow:auto}</style></head>
<body>
<h1>GolfSwingAnalyzer 中継プログラム</h1>
<p>このページが見えていれば中継プログラムは起動しています。
録画の操作は GolfSwingAnalyzer 側から行います。</p>
<p><a href="/status">/status</a> / <a href="/devices">/devices</a> /
<a href="/latest">/latest（最新の変換済み MP4）</a></p>
<h2>現在の状態</h2>
<pre id="status">読み込み中…</pre>
<script>
async function update(){
  try{
    const r = await fetch('/status');
    document.getElementById('status').textContent =
      JSON.stringify(await r.json(), null, 2);
  }catch(e){
    document.getElementById('status').textContent = '取得できません: ' + e;
  }
}
update(); setInterval(update, 2000);
</script>
</body></html>
"""


def make_handler(relay):
    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"
        server_version = "GolfSwingAnalyzerRelay/1.0"

        # -- 共通 ---------------------------------------------------------
        def log_message(self, fmt, *args):
            log(f"{self.command} {self.path} - {fmt % args}")

        def _cors_headers(self):
            # GolfSwingAnalyzer は file:// や別オリジンから開かれるため、
            # CORS と Private Network Access の両方を許可する。
            # 待ち受け自体は 127.0.0.1 のみに限定している。
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Allow-Methods",
                             "GET, POST, OPTIONS, HEAD")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
            self.send_header("Access-Control-Allow-Private-Network", "true")
            self.send_header("Access-Control-Max-Age", "86400")

        def _send_json(self, obj, status=200, head_only=False):
            body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self._cors_headers()
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            if not head_only:
                self.wfile.write(body)

        def _send_error_json(self, message, status):
            self._send_json({"ok": False, "error": message}, status=status)

        def _read_json_body(self):
            length = self.headers.get("Content-Length")
            if not length:
                return {}
            try:
                n = int(length)
            except ValueError:
                raise RelayError("Content-Length が不正です。", 400)
            if n < 0 or n > 65536:
                raise RelayError("リクエスト本文が大きすぎます。", 413)
            raw = self.rfile.read(n) if n else b""
            if not raw.strip():
                return {}
            try:
                obj = json.loads(raw.decode("utf-8"))
            except (ValueError, UnicodeDecodeError):
                raise RelayError("JSON として読み取れませんでした。", 400)
            if not isinstance(obj, dict):
                raise RelayError("JSON オブジェクトで指定してください。", 400)
            return obj

        # -- 各メソッド -----------------------------------------------------
        def do_OPTIONS(self):
            self.send_response(204)
            self._cors_headers()
            self.send_header("Content-Length", "0")
            self.end_headers()

        def do_GET(self):
            self._handle_get(head_only=False)

        def do_HEAD(self):
            self._handle_get(head_only=True)

        def _handle_get(self, head_only):
            path = urlparse(self.path).path
            try:
                if path == "/":
                    body = ROOT_PAGE.encode("utf-8")
                    self.send_response(200)
                    self._cors_headers()
                    self.send_header("Content-Type",
                                     "text/html; charset=utf-8")
                    self.send_header("Content-Length", str(len(body)))
                    self.send_header("Cache-Control", "no-store")
                    self.end_headers()
                    if not head_only:
                        self.wfile.write(body)
                elif path == "/status":
                    self._send_json(relay.status_dict(), head_only=head_only)
                elif path == "/devices":
                    devices, error = list_devices(relay.ffmpeg_path)
                    obj = {"ok": relay.ffmpeg_path is not None,
                           "devices": devices,
                           "platform": PLATFORM,
                           "ffmpeg": bool(relay.ffmpeg_path)}
                    if error:
                        obj["error"] = error
                    if not relay.ffmpeg_path:
                        obj["hint"] = install_hint()
                    self._send_json(obj, head_only=head_only)
                elif path == "/latest":
                    self._send_latest(head_only)
                elif path == "/tail":
                    self._send_tail(head_only)
                elif path == "/preview":
                    if head_only:
                        self._send_error_json(
                            "プレビューは GET で取得してください。", 405)
                    else:
                        self._send_preview()
                elif path == "/favicon.ico":
                    self.send_response(204)
                    self._cors_headers()
                    self.send_header("Content-Length", "0")
                    self.end_headers()
                else:
                    self._send_error_json("そのような API はありません。", 404)
            except RelayError as exc:
                self._send_error_json(exc.message, exc.status)
            except (BrokenPipeError, ConnectionResetError):
                pass

        def do_POST(self):
            path = urlparse(self.path).path
            try:
                if path == "/start":
                    params = self._read_json_body()
                    result = relay.start(params)
                    self._send_json(result)
                elif path == "/preview-start":
                    params = self._read_json_body()
                    result = relay.start(params, preview_only=True)
                    self._send_json(result)
                elif path == "/preview-hold":
                    self._read_json_body()
                    result = relay.hold_preview()
                    self._send_json(result)
                elif path == "/preview-stop":
                    self._read_json_body()
                    result = relay.stop_preview()
                    self._send_json(result)
                elif path == "/heartbeat":
                    params = self._read_json_body()
                    self._send_json(relay.note_heartbeat(params.get("client")))
                elif path == "/bye":
                    params = self._read_json_body()
                    self._send_json(relay.note_bye(params.get("client")))
                elif path == "/stop":
                    # 本文があれば読み捨てる（空でもよい）
                    self._read_json_body()
                    result = relay.stop()
                    self._send_json(result)
                elif path == "/shutdown":
                    # 「アプリ終了」：録画中・変換中でも安全に止めてから
                    # 中継プログラム自体を終了する
                    self._read_json_body()
                    result = relay.request_shutdown()
                    self._send_json(result)
                else:
                    self._send_error_json("そのような API はありません。", 404)
            except RelayError as exc:
                self._send_error_json(exc.message, exc.status)
            except (BrokenPipeError, ConnectionResetError):
                pass

        # -- /latest --------------------------------------------------------
        def _send_tail(self, head_only):
            info = relay.tail_info()
            if not info:
                self._send_error_json(
                    "末尾先行分の録画がまだありません。", 404)
                return
            self._send_file(info, head_only)

        def _send_latest(self, head_only):
            info = relay.latest_info()
            if not info:
                self._send_error_json(
                    "変換済みの録画がまだありません。"
                    "先に録画して /stop で停止・変換してください。", 404)
                return
            self._send_file(info, head_only)

        def _send_file(self, info, head_only):
            path = info["_path"]
            size = info["size"]
            start, end = 0, size - 1
            status = 200
            range_header = self.headers.get("Range")
            if range_header:
                m = re.match(r"bytes=(\d*)-(\d*)$", range_header.strip())
                if m and (m.group(1) or m.group(2)):
                    if m.group(1) == "":
                        suffix = int(m.group(2))
                        if suffix <= 0:
                            self._send_range_error(size)
                            return
                        start = max(0, size - suffix)
                    else:
                        start = int(m.group(1))
                        if m.group(2):
                            end = min(int(m.group(2)), size - 1)
                    if start > end or start >= size:
                        self._send_range_error(size)
                        return
                    status = 206
            length = end - start + 1
            self.send_response(status)
            self._cors_headers()
            self.send_header("Content-Type", "video/mp4")
            self.send_header(
                "Content-Disposition",
                f'attachment; filename="{info["name"]}"')
            self.send_header("Accept-Ranges", "bytes")
            if status == 206:
                self.send_header("Content-Range",
                                 f"bytes {start}-{end}/{size}")
            self.send_header("Content-Length", str(length))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            if head_only:
                return
            with open(path, "rb") as f:
                f.seek(start)
                remaining = length
                while remaining > 0:
                    chunk = f.read(min(1024 * 1024, remaining))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    remaining -= len(chunk)

        def _send_range_error(self, size):
            body = json.dumps(
                {"ok": False, "error": "指定された範囲が不正です。"},
                ensure_ascii=False).encode("utf-8")
            self.send_response(416)
            self._cors_headers()
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Range", f"bytes */{size}")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        # -- /preview -------------------------------------------------------
        def _send_preview(self):
            # 録画開始・設定変更・最高fps探索ではカメラを開き直すため、
            # 映像の送り元セッションが替わる。そのたびに接続を切ると
            # 画面側は切れた古い接続のままになり、録画中モニターできなく
            # なる。そのため接続は保ったまま新しいセッションの映像へ
            # 切り替える（開き直しの間は最後の画が画面に残る）。
            def current():
                with relay.lock:
                    return relay.phase, relay.session

            def active(session):
                return (session is not None and session.proc is not None
                        and session.proc.poll() is None)

            phase, session = current()
            if phase not in ("recording", "previewing", "starting") \
                    or not active(session) and phase != "starting":
                self._send_error_json(
                    "プレビューは表示中・録画中のみ表示できます。"
                    "先にプレビューまたは録画を開始してください。", 409)
                return
            # 最初のフレームが来るまで待つ（開始処理中ならその完了まで）
            deadline = time.monotonic() + 130.0
            while True:
                phase, session = current()
                if phase in ("recording", "previewing") and active(session) \
                        and session.preview_frame is not None:
                    break
                if phase not in ("recording", "previewing", "starting") \
                        or time.monotonic() >= deadline:
                    self._send_error_json(
                        "プレビューフレームをまだ受信できていません。", 503)
                    return
                if session is not None:
                    with session.preview_cond:
                        session.preview_cond.wait(timeout=0.5)
                else:
                    time.sleep(0.2)

            boundary = "relayframe"
            self.send_response(200)
            self._cors_headers()
            self.send_header(
                "Content-Type",
                f"multipart/x-mixed-replace; boundary={boundary}")
            self.send_header("Cache-Control", "no-cache, no-store")
            self.send_header("Connection", "close")
            self.end_headers()
            self.close_connection = True

            last_seq = -1
            idle_since = None
            try:
                while True:
                    phase, cur = current()
                    if phase == "converting":
                        break
                    if phase in ("recording", "previewing") and active(cur):
                        idle_since = None
                        if cur is not session:
                            # 開き直しで送り元が替わった。新しい映像へ移る
                            session = cur
                            last_seq = -1
                    elif phase == "starting":
                        # カメラを開き直している間は接続を保って待つ
                        idle_since = None
                        if cur is not None and cur is not session:
                            session = cur
                            last_seq = -1
                        time.sleep(0.2)
                        continue
                    else:
                        # 停止・保持。直後に開き直す場合（録画開始の途中）も
                        # あるため、少しだけ待ってから切る。画面側が表示を
                        # 終えていれば書き込み失敗で終わる。
                        if idle_since is None:
                            idle_since = time.monotonic()
                        if time.monotonic() - idle_since > 15.0:
                            break
                        time.sleep(0.2)
                        continue
                    with session.preview_cond:
                        if session.preview_seq == last_seq:
                            # 新しいフレームを待つ（5 秒で同一フレームを
                            # 再送して接続維持を兼ねる）
                            session.preview_cond.wait(timeout=5.0)
                        frame = session.preview_frame
                        seq = session.preview_seq
                    if frame is None:
                        continue
                    last_seq = seq
                    header = (
                        f"--{boundary}\r\n"
                        "Content-Type: image/jpeg\r\n"
                        f"Content-Length: {len(frame)}\r\n\r\n"
                    ).encode("ascii")
                    self.wfile.write(header)
                    self.wfile.write(frame)
                    self.wfile.write(b"\r\n")
                    self.wfile.flush()
            except (BrokenPipeError, ConnectionResetError, OSError):
                pass

    return Handler


def find_gsa_html(explicit=None):
    """GolfSwingAnalyzer の HTML を探して Path を返す。無ければ None。

    探す場所（近い順）:
      1. --gsa-html で明示されたファイル
      2. 中継プログラムと同じフォルダー
      3. その親フォルダー
         （GolfSwingAnalyzer と同じフォルダーで ZIP を展開し、
           exe フォルダーの中に中継プログラム一式がある配置）
      4. その親の親フォルダー
         （exe フォルダーの中に展開したフォルダーごと置いた配置）
    ファイル名は GolfSwingAnalyzer で始まる .html で、同じ場所に複数ある場合は
    更新日時が新しいものを選ぶ。
    """
    if explicit:
        path = Path(explicit).expanduser()
        return path if path.is_file() else None
    searched = []
    for folder in (BASE_DIR, BASE_DIR.parent, BASE_DIR.parent.parent):
        if folder in searched:
            continue
        searched.append(folder)
        try:
            candidates = [
                p for p in folder.glob("GolfSwingAnalyzer*.html")
                if p.is_file()
            ]
        except OSError:
            continue
        if candidates:
            return max(candidates, key=lambda p: p.stat().st_mtime)
    return None


def open_gsa_html(explicit=None):
    """GolfSwingAnalyzer をブラウザで開く。見つからなければ案内を表示する。"""
    path = find_gsa_html(explicit)
    if path is None:
        print("GolfSwingAnalyzer の HTML が見つかりませんでした。")
        print("  次のどちらかの配置にすると、起動時に自動で開きます。")
        print("  ・GolfSwingAnalyzer の HTML と同じフォルダーで"
              "中継プログラムの ZIP を展開する（exe フォルダーができます）")
        print("  ・または GolfSwingAnalyzer の HTML と同じフォルダーに"
              "中継プログラム一式を置く")
        print("  このまま手動で GolfSwingAnalyzer を開いても使えます。",
              flush=True)
        return False
    print(f"GolfSwingAnalyzer を開きます: {path}", flush=True)
    try:
        return bool(webbrowser.open(path.resolve().as_uri()))
    except Exception as exc:  # ブラウザを開けなくても中継は続ける
        print(f"ブラウザを開けませんでした: {exc}")
        print("手動で GolfSwingAnalyzer を開いてください。", flush=True)
        return False


def main(argv=None):
    parser = argparse.ArgumentParser(
        description="GolfSwingAnalyzer 連携用 PC 側中継プログラム")
    parser.add_argument("--port", type=int,
                        default=int(os.environ.get("RELAY_PORT", DEFAULT_PORT)),
                        help=f"待ち受けポート（既定 {DEFAULT_PORT}）")
    parser.add_argument("--ffmpeg", default=None,
                        help="ffmpeg 実行ファイルのパス（既定は PATH から探す）")
    parser.add_argument("--recordings-dir", default=str(DEFAULT_RECORDINGS_DIR),
                        help="録画の保存先フォルダ（既定は中継プログラムと同じフォルダーの recordings。配布ZIPでは exe/recordings）")
    parser.add_argument("--gsa-html", default=None,
                        help="起動時に開く GolfSwingAnalyzer の HTML のパス"
                             "（既定は同じフォルダー・親フォルダー等から探す）")
    parser.add_argument("--no-open-gsa", action="store_true",
                        help="起動時に GolfSwingAnalyzer を開かない")
    parser.add_argument("--no-auto-exit", action="store_true",
                        help="GolfSwingAnalyzer が閉じられても自動で終了しない")
    args = parser.parse_args(argv)

    if not (1 <= args.port <= 65535):
        parser.error("--port は 1〜65535 の範囲で指定してください。")

    ffmpeg_path = find_ffmpeg(args.ffmpeg)
    relay = Relay(ffmpeg_path, args.recordings_dir)
    relay.auto_exit = not args.no_auto_exit

    print("=" * 60)
    print(f"GolfSwingAnalyzer 中継プログラム（版 {RELAY_VERSION}）")
    print(f"  プラットフォーム: {PLATFORM}")
    print(f"  待ち受け: http://127.0.0.1:{args.port} （この PC 内のみ）")
    print(f"  保存先: {relay.recordings_dir}")
    if ffmpeg_path:
        print(f"  ffmpeg: {ffmpeg_path}")
    else:
        print("  ffmpeg: 見つかりません")
        print("  " + install_hint())
        print("  ※ ffmpeg が無くても /status には応答しますが、"
              "録画はできません。")
    print("  GolfSwingAnalyzer を閉じると、この中継プログラムも"
          "自動で終了します。")
    print("  手動で終了するには Ctrl+C を押してください。")
    print("=" * 60, flush=True)

    try:
        server = ThreadingHTTPServer(("127.0.0.1", args.port),
                                     make_handler(relay))
    except OSError as exc:
        print(f"ポート {args.port} で待ち受けできませんでした: {exc}")
        # 古い中継プログラムが起動したままだと、GolfSwingAnalyzer は
        # そちらにつながり、新しい版の修正が効かないままになる。
        # 応答する相手が中継プログラムかどうかを確認して案内する。
        existing_version = None
        is_relay = False
        try:
            with urlopen(f"http://127.0.0.1:{args.port}/status",
                         timeout=3) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            if isinstance(data, dict) and "recording" in data:
                is_relay = True
                existing_version = data.get("version")
        except Exception:
            pass
        if is_relay:
            print("すでに別の中継プログラムが起動しています"
                  + (f"（版 {existing_version}）" if existing_version
                     else "（版表示の無い古い版の可能性があります）")
                  + "。")
            print("GolfSwingAnalyzer はそちらにつながるため、この新しい版は"
                  "使われません。先に、起動したままの中継プログラムの"
                  "ターミナルで Ctrl+C を押して終了してから、"
                  "もう一度起動してください。")
        else:
            print("別の中継プログラムが起動していないか確認するか、"
                  "--port で別のポートを指定してください。")
        return 1
    server.daemon_threads = True
    relay.server = server
    watchdog = threading.Thread(target=relay.watchdog, daemon=True,
                                name="gsa-watchdog")
    watchdog.start()
    # 変換に必要な ffmpeg の確認は起動直後に済ませ、録画終了後の
    # 待ちに含めない
    prewarm = threading.Thread(target=relay.prewarm, daemon=True,
                               name="gsa-prewarm")
    prewarm.start()
    if not args.no_open_gsa:
        # 待ち受け開始後に開くことで、開いた画面の立ち上がり判定が
        # 中継プログラムを見つけられるようにする。
        timer = threading.Timer(0.5, open_gsa_html, args=(args.gsa_html,))
        timer.daemon = True
        timer.start()
    try:
        # 既定の 0.5 秒間隔だと shutdown() の反映が最大 0.5 秒遅れる
        server.serve_forever(poll_interval=0.05)
    except KeyboardInterrupt:
        print("\n終了します。")
    finally:
        relay.shutdown()
        server.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
PYEOF
RELAY_EXIT=$?
# 正常終了（すべて終了・自動終了・Ctrl+C）したら、ダブルクリックで開いた
# ターミナルウインドウも閉じる。エラー終了時は内容を読めるよう残す。
# 閉じ方はインストーラー／アンインストーラーと共通
# （2026-12-21 22:08 報告への対処。詳細は下のコメント）。
if [ "$RELAY_EXIT" -eq 0 ]; then
    echo "中継プログラムは終了しました。このターミナルは自動で閉じます。"
    RELAY_TTY="$(tty 2>/dev/null || true)"
    case "$RELAY_TTY" in /dev/*) ;; *) RELAY_TTY="" ;; esac
    case "${TERM_PROGRAM:-}" in
        iTerm.app) RELAY_TERM_APP="iTerm2" ;;
        Apple_Terminal) RELAY_TERM_APP="Terminal" ;;
        *) RELAY_TERM_APP="" ;;
    esac
# 自分のttyを持つタブ／セッションから、シェルが生きている間に
# ウインドウIDを取得しておき、終了後はそのIDで閉じる。
# Terminalでは tty はウインドウではなくタブの属性のため、
# 従来の「every window whose tty is ...」は一致せず、
# エラーを捨てていたため無言で閉じなかった
# （2026-12-21 22:08 アンインストーラー報告。シェルは正常終了し
#   [プロセスが完了しました] になってもウインドウが残った）。
# プロセス完了後にttyが変わっても、取得済みIDなら閉じられる。
# 閉じる指示はシェル終了（セッション保存）を見越して遅らせ、
# 数回に分けて再試行する。閉じられたら（IDが無くなったら）止める。
relay_lookup_window_id() {
    # $1: アプリ名（Terminal / iTerm2）、$2: tty。IDを標準出力へ。
    # アプリが起動していない場合は tell で起動させないよう何もしない。
    pgrep -x "$1" >/dev/null 2>&1 || return 0
    if [ "$1" = "iTerm2" ]; then
        /usr/bin/osascript \
            -e 'tell application "iTerm2"' \
            -e 'repeat with w in windows' \
            -e 'try' \
            -e 'repeat with t in tabs of w' \
            -e 'repeat with s in sessions of t' \
            -e "if tty of s is \"$2\" then return id of w" \
            -e 'end repeat' \
            -e 'end repeat' \
            -e 'end try' \
            -e 'end repeat' \
            -e 'end tell' 2>/dev/null
    else
        /usr/bin/osascript \
            -e 'tell application "Terminal"' \
            -e 'repeat with w in windows' \
            -e 'try' \
            -e 'repeat with t in tabs of w' \
            -e "if tty of t is \"$2\" then return id of w" \
            -e 'end repeat' \
            -e 'end try' \
            -e 'end repeat' \
            -e 'end tell' 2>/dev/null
    fi
}
relay_close_terminal() {
    if [ "${GSA_KEEP_TERMINAL:-0}" = "1" ]; then return 0; fi
    if [ -z "${RELAY_TTY:-}" ]; then return 0; fi
    relay_win_id=""
    if [ -n "${RELAY_TERM_APP:-}" ]; then
        relay_win_id="$(relay_lookup_window_id "$RELAY_TERM_APP" "$RELAY_TTY")"
    else
        # TERM_PROGRAM が無い場合も、ttyが一致するタブ／セッションが
        # 実在するアプリだけを対象にする（無関係なウインドウは閉じない）。
        for relay_app in Terminal iTerm2; do
            relay_win_id="$(relay_lookup_window_id "$relay_app" "$RELAY_TTY")"
            if [ -n "$relay_win_id" ]; then
                RELAY_TERM_APP="$relay_app"
                break
            fi
        done
    fi
    case "$relay_win_id" in
        ''|*[!0-9]*) relay_win_id="" ;;
    esac
    if [ -z "${RELAY_TERM_APP:-}" ]; then return 0; fi
    nohup /bin/sh -c '
        tty_path="$1"
        term_app="$2"
        win_id="$3"
        for delay in 1 2 3 5 8; do
            sleep "$delay"
            pgrep -x "$term_app" >/dev/null 2>&1 || exit 0
            if [ -n "$win_id" ]; then
                result="$(/usr/bin/osascript \
                    -e "tell application \"$term_app\"" \
                    -e "if exists window id $win_id then" \
                    -e "close window id $win_id" \
                    -e "return \"closed\"" \
                    -e "end if" \
                    -e "return \"gone\"" \
                    -e "end tell" 2>/dev/null)"
                # 閉じられた／既に無い場合は、ID再利用の心配を避けて止める
                if [ "$result" = "closed" ] || [ "$result" = "gone" ]; then
                    exit 0
                fi
            fi
            if [ "$term_app" = "iTerm2" ]; then
                result="$(/usr/bin/osascript \
                    -e "tell application \"iTerm2\"" \
                    -e "repeat with w in windows" \
                    -e "try" \
                    -e "repeat with t in tabs of w" \
                    -e "repeat with s in sessions of t" \
                    -e "if tty of s is \"$tty_path\" then" \
                    -e "close w" \
                    -e "return \"closed\"" \
                    -e "end if" \
                    -e "end repeat" \
                    -e "end repeat" \
                    -e "end try" \
                    -e "end repeat" \
                    -e "return \"gone\"" \
                    -e "end tell" 2>/dev/null)"
                if [ "$result" = "closed" ]; then exit 0; fi
            else
                result="$(/usr/bin/osascript \
                    -e "tell application \"Terminal\"" \
                    -e "repeat with w in windows" \
                    -e "try" \
                    -e "repeat with t in tabs of w" \
                    -e "if tty of t is \"$tty_path\" then" \
                    -e "close w" \
                    -e "return \"closed\"" \
                    -e "end if" \
                    -e "end repeat" \
                    -e "end try" \
                    -e "end repeat" \
                    -e "return \"gone\"" \
                    -e "end tell" 2>/dev/null)"
                if [ "$result" = "closed" ]; then exit 0; fi
            fi
        done
    ' sh "$RELAY_TTY" "$RELAY_TERM_APP" "$relay_win_id" </dev/null >/dev/null 2>&1 &
}
    relay_close_terminal
else
    echo ""
    echo "中継プログラムがエラーで終了しました（終了コード $RELAY_EXIT）。"
    if [ "${GSA_KEEP_TERMINAL:-0}" != "1" ]; then
        read -r -p "Enter キーを押すと閉じます。"
    fi
fi
exit "$RELAY_EXIT"
