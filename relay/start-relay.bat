@echo off
chcp 932 >nul
rem ============================================================
rem GolfSwingAnalyzer ���p�v���O�����iWindows�j
rem
rem �_�u���N���b�N���邾���ŋN�����AGolfSwingAnalyzer ���u���E�U�ŊJ���܂��B
rem �C���X�g�[���͕s�v�ł��B
rem Python �� ffmpeg �͂��̃t�H���_�ɓ����������s�t�@�C�����g���܂��B
rem   python\windows\python.exe
rem   bin\ffmpeg.exe
rem ���p�v���O�����{�̂͂��̃t�@�C���̒��ɖ��ߍ��܂�Ă��܂��B
rem �I������ɂ� Ctrl+C �������Ă��������B
rem �|�[�g��8765����󂫂������Ŏg���܂��i2�ڂ�8766�j�B��������ꍇ: start-relay.bat --port 8766
rem �����t�@�C���̊m�F�����s���ꍇ: start-relay.bat --setup
rem GolfSwingAnalyzer ���J���Ȃ��ꍇ: start-relay.bat --no-open-gsa
rem ============================================================
setlocal EnableExtensions
cd /d "%~dp0"
set "RELAY_BASE_DIR=%~dp0"
set "RELAY_ARGS=%*"
echo GolfSwingAnalyzer ���p�v���O�������N�����Ă��܂��c

rem ���� Python ���ŗD�悵�A������΃V�X�e���� Python ���g���B
set "PY_CMD="
if exist "%~dp0python\windows\python.exe" set "PY_CMD="%~dp0python\windows\python.exe""
if defined PY_CMD goto python_found
py -3 -c "import sys; sys.exit(0 if sys.version_info >= (3, 8) else 1)" >nul 2>nul
if not errorlevel 1 set "PY_CMD=py -3"
if defined PY_CMD goto python_found
python -c "import sys; sys.exit(0 if sys.version_info >= (3, 8) else 1)" >nul 2>nul
if not errorlevel 1 set "PY_CMD=python"
:python_found

rem ���� ffmpeg ���ŗD�悷��B
set "FFMPEG_BIN="
if exist "%~dp0bin\ffmpeg.exe" set "FFMPEG_BIN=%~dp0bin\ffmpeg.exe"

if /i "%~1"=="--setup" goto setup_only
goto run_relay

:setup_only
echo �����t�@�C�����m�F���Ă��܂��B
if defined PY_CMD echo Python: %PY_CMD%
if defined PY_CMD %PY_CMD% --version
if not defined PY_CMD echo Python ��������܂���B�����t�H���_�ipython\�j�������Ă��Ȃ����m�F���Ă��������B
if defined FFMPEG_BIN echo ffmpeg: %FFMPEG_BIN%
if defined FFMPEG_BIN "%FFMPEG_BIN%" -version 2>nul | findstr /b "ffmpeg version"
if not defined FFMPEG_BIN echo ffmpeg ��������܂���B�����t�H���_�ibin\�j�������Ă��Ȃ����m�F���Ă��������B
if defined PY_CMD if defined FFMPEG_BIN echo �K�v�Ȃ��͓̂�������Ă��܂��B�C���X�g�[���͕s�v�ł��B
if defined PY_CMD if defined FFMPEG_BIN exit /b 0
echo �s��������܂��B�ꎮ��W�J�������Ă��������B
exit /b 1

:run_relay
if defined PY_CMD goto python_ok
echo Python ��������܂���B�����t�H���_�ipython\�j�������Ă��Ȃ����m�F���Ă��������B
echo �ꎮ��W�J�������Ă��������B
echo �����L�[�������ƕ��܂��B
pause >nul
exit /b 1
:python_ok

rem ���p�҂� --ffmpeg ���w�肵�Ă���ꍇ�͂������D�悷��B
set "FFMPEG_ARG="
if not defined FFMPEG_BIN goto extract_python
echo %RELAY_ARGS% | findstr /i /c:"--ffmpeg" >nul
if not errorlevel 1 goto extract_python
set "FFMPEG_ARG=--ffmpeg "%FFMPEG_BIN%""

:extract_python
rem ���̃t�@�C���ɖ��ߍ��܂ꂽ Python �R�[�h���ꎞ�t�@�C���֎��o���Ď��s����B
set "RELAY_BAT=%~f0"
set "RELAY_TMP_PY=%TEMP%\gsa-relay-%RANDOM%%RANDOM%.py"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$lines=[IO.File]::ReadAllLines($env:RELAY_BAT,[Text.Encoding]::UTF8); $i=[Array]::IndexOf($lines,'#__RELAY_PYTHON_BELOW__'); if($i -lt 0){exit 1}; [IO.File]::WriteAllLines($env:RELAY_TMP_PY,$lines[($i+1)..($lines.Count-1)],[Text.Encoding]::UTF8)"
if errorlevel 1 goto extract_failed
rem Python �̓��{��o�͂� UTF-8 �ŕ\�����邽�߁A���s���O����
rem �R�[�h�y�[�W��ς���B����ȍ~ cmd ���ǂލs�� ASCII �����ɂ���
rem �i�R�[�h�y�[�W�ύX��̓ǂݎ�肸��œ��{��s�̓r����
rem   �R�}���h�Ƃ��Ď��s�����̂�h���B2026-12-25 �񍐁j�B
chcp 65001 >nul
%PY_CMD% "%RELAY_TMP_PY%" %FFMPEG_ARG% %RELAY_ARGS%
set "RELAY_EXIT=%ERRORLEVEL%"
del "%RELAY_TMP_PY%" >nul 2>nul
rem Normal exit: close without waiting for a key (2026-12-20 report).
rem Error exit: wait for a key so the message can be read.
rem ASCII only below this point (see the chcp note above).
if "%RELAY_EXIT%"=="0" exit /b 0
echo.
echo The relay program ended with an error.
if not "%RELAY_NOPAUSE%"=="1" echo Press any key to close.
if not "%RELAY_NOPAUSE%"=="1" pause >nul
exit /b %RELAY_EXIT%

:extract_failed
echo ���ߍ��܂ꂽ���p�v���O���������o���܂���ł����B
echo �����L�[�������ƕ��܂��B
pause >nul
exit /b 1

#__RELAY_PYTHON_BELOW__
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
  GET  /GolfSwingAnalyzer.html  画面本体（2台目以降はこのURLで開く。
                 台ごとにオリジンが分かれ、既存タブ再利用で1台目に
                 つながる事故を防ぐ）
  GET  /status   状態を JSON で返す
  GET  /devices  カメラ一覧を JSON で返す
  POST /start    録画開始  {device?, width?, height?, fps?, rotation?,
                 outputMode?}
                 rotation は 0/90/180/270（時計回り）。原本は素通し保存し、
                 変換時に回転を適用する（コマ落ち・重複を起こさないため）。
                 outputMode は "mp4"（既定。停止時に H.264 MP4 へ変換）か
                 "mjpeg"（変換せず、原本 MKV の JPEG フレームをそのまま
                 渡す）。録画開始時にセッションへ固定する
  POST /stop     録画停止して結果を返す。mp4 方式は H.264 MP4 へ変換して
                 から返し、長い録画ではまず最後の約30秒だけ変換して返して
                 全体の変換は裏で続ける（最後のスイングを先に再生できる）。
                 mjpeg 方式は変換せず原本 MKV のフレーム索引（EBML 解析）を
                 構築・検証して返す。索引に失敗したら MP4 変換へ落とし、
                 応答の outputMode には実際に使えた方式を入れる
  GET  /latest   最新の変換済み MP4 本体（全体）
  GET  /tail     長い録画の最後の約30秒（先行変換分）
  GET  /frames/meta
  POST /frames/discard 本体が破棄した古いフレームを中継側でも破棄する
                 最新の MJPEG 録画（台ごとに分離）のメタ情報 JSON
                 {name, frameCount, width, height, rotation, colorOrigin,
                 fps, actualFps, durationSec, totalBytes, ptsMs[], sizes[]}
                 ptsMs は先頭フレームを 0 とした各フレームの時刻（ミリ秒）、
                 totalBytes は JPEG フレーム総バイト数（sizes の合計）。
                 対象ファイルは中継側で決め、name パラメータは受け付けない
  GET  /frames/bundle?from=<i>&to=<j>
                 from 以上 to 未満のフレームを、各フレーム
                 「uint32LE 長さ + uint32LE ptsMs + JPEG バイト列」で
                 連結して返す（application/octet-stream）
  GET  /frames/{i}.jpg
                 i 番目の JPEG フレーム単体（image/jpeg）
  GET  /preview  プレビュー中・録画中の MJPEG プレビュー
  POST /preview-start {device?,width?,height?,fps?,rotation?,strict?,internal?}
                 録画前プレビュー開始。strict は最高fps探索用で、指定モード
                 だけで開き、別モードへ落とさない。internal は内蔵カメラ指定
  POST /preview-stop  録画前プレビュー停止（保持も含めて完全に解放）
  POST /preview-hold  プレビューを止めてカメラを保持する（ffmpeg は止め、
                      セッションと設定だけ残す。直接録画の「閉じる」と同じ意味）
  POST /heartbeat     GolfSwingAnalyzer の生存確認（閉じたら自動終了するため）
  POST /bye           GolfSwingAnalyzer が閉じられる通知
  POST /shutdown      「アプリ終了」。録画中なら停止し（mp4 方式は変換、
                      mjpeg 方式は変換せず索引まで）、変換中なら終わるのを
                      待ってから中継プログラム自体を終了する
"""

import argparse
import gc
import mmap
import json
import os
import platform
import re
import shutil
import socket
import struct
import subprocess
import sys
import threading
import time
import webbrowser
from collections import deque
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse
from urllib.request import urlopen

# ---------------------------------------------------------------------------
# 基本設定
# ---------------------------------------------------------------------------

DEFAULT_PORT = 8765
# 2つのGolfSwingAnalyzer同時使用（2026-12-24 ユーザー依頼：正面・後方を
# 同時に撮影・解析）。起動ごとに空きポートを自動で割り当てる
# （1つ目8765、2つ目8766、…）。画面側の設定保存・録画ファイル・
# 「最新の録画」を台ごとに分け、片方の「アプリ終了」で他方は
# 終了しない。
# 2台目以降の画面は、この中継プログラム自身が
# http://127.0.0.1:<ポート>/GolfSwingAnalyzer.html で配信して開く。
# 同じファイルURL＋ハッシュ（#gsaRelayPort=8766）で開くと、ブラウザが
# 既存タブを再利用してハッシュが効かず、2つの画面とも1台目（8765）に
# つながって同じ映像になり、2台目の中継が孤立した（2026-12-24 実機
# 報告。8766側ログに /status 以外の接続が一切無かった）。台ごとに
# URL（オリジン）が分かれればタブ再利用は起きず、画面側も接続先
# ポートから何台目かを確定できる。1台目は従来どおりファイルで開き、
# 保存済み設定と単体・オフライン利用をそのまま保つ
PORT_RANGE = range(DEFAULT_PORT, DEFAULT_PORT + 10)
# 中継プログラムの版。/status と起動表示に出し、古い中継プログラムが
# 起動したままになっていないかを確認できるようにする。
RELAY_VERSION = "2026.12.25.13.40"
# 長い録画の末尾先行変換：録画時間が長くなっても、最後のスイングは
# 録画の後ろにあるため、まず最後の約30秒だけ変換して渡し、全体の
# 変換は裏で続ける。全体が終わるまで待つと、録画が長いほど再生まで
# の待ちが比例して増えてしまうため（2026-12-20 ユーザー依頼）。
TAIL_FIRST_SEC = 30.0
# 末尾30秒だけ先行変換する下限。これより短い録画は全体変換でも30秒分
# 以下なので、変換量は録画長によらず約30秒分に収まる（従来45秒では
# 44秒の録画の方が46秒の録画より変換待ちが長かった。2026-12-24）
TAIL_FIRST_MIN_SEC = 31.0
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
# 再読み込み等で画面が戻るのを待つ猶予。画面を閉じた場合は終了通知
# （/bye）で即座に分かるため、途絶判定は通知が届かない場合の保険。
# 直接録画の解析で画面が忙しい・タブが裏に回ってタイマーが間引かれる
# と生存確認が遅れるため、短すぎると開いている画面を閉じられたと
# 誤判定して中継が落ちる（2026-12-24「USB-カメラ直接から中継モードに
# すると、中継は落ちています」報告）。そのため長めに取る。
HEARTBEAT_STALE_SEC = 60.0
AUTO_EXIT_GRACE_SEC = 4.0
# 録画開始処理全体（カメラ一覧取得〜モード試行）の上限（秒）。
# ブラウザ側 /start の待ち時間（120秒）より短くし、先に中継側が
# 結果（成功または理由付き失敗）を返せるようにする。
START_TOTAL_LIMIT_SEC = 90.0
# 開始時のモード試行回数の上限（既定モードの最後の試行は除く）。
# 対応外モードは通常すぐ失敗するが、応答しないカメラでは
# 1試行ごとに START_WAIT_SEC ほど待つため、回数でも抑える。
MAX_START_ATTEMPTS = 10
# 「アプリ終了」を受けてから、変換の進捗が無いまま終了処理が
# 進まない場合に強制終了するまでの上限（秒）。開始試行・プレビュー
# 停止・破棄分の切り詰め等が operation_lock の向こうで詰まると、
# 終了処理スレッドが無期限に待ち、画面は「終了処理中」のまま
# 70秒以上応答が続いた（2026-12-25 Windows 実機報告）。変換が
# 進んでいる間は進捗で延長し、進捗が止まった場合だけ強制終了する。
SHUTDOWN_FORCE_SEC = 25.0
SHUTDOWN_PROGRESS_STALE_SEC = 15.0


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


def run_capture_cancellable(cmd, timeout, cancel_check=None, cwd=None):
    """出力を捕捉して実行し、終了要求で即座に打ち切れるようにする。

    subprocess.run(timeout=...) は、Windows で ffmpeg が応答しないと
    タイムアウト後の後始末（パイプの読み切り）でも待たされる場合が
    ある。短い間隔で様子を見て、cancel_check が真になったら
    プロセスを kill して InterruptedError を出す。戻り値は
    (returncode, stdout_bytes, stderr_bytes)。
    """
    kwargs = dict(cwd=cwd, stdin=subprocess.DEVNULL,
                  stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if PLATFORM == "windows":
        kwargs["creationflags"] = getattr(
            subprocess, "CREATE_NO_WINDOW", 0)
    proc = subprocess.Popen(cmd, **kwargs)
    deadline = time.monotonic() + timeout
    while True:
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            try:
                proc.kill()
            except OSError:
                pass
            try:
                proc.communicate(timeout=2)
            except Exception:
                pass
            raise subprocess.TimeoutExpired(cmd, timeout)
        try:
            out, err = proc.communicate(timeout=min(0.2, remaining))
            return proc.returncode, out or b"", err or b""
        except subprocess.TimeoutExpired:
            if cancel_check is not None and cancel_check():
                try:
                    proc.kill()
                except OSError:
                    pass
                try:
                    proc.communicate(timeout=2)
                except Exception:
                    pass
                raise InterruptedError("終了のため中断しました")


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
        # 同じ型のカメラが2台あると名前が同じになる（正面・後方用）。
        # Alternative name（id）が違えば別カメラとして両方残す。
        # id まで同じものだけを重複として除く
        if not any(d["id"] == device_id for d in devices):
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


_UID_RE = re.compile(r"\[uid:([^\]]+)\]")


def extract_camera_uid(name):
    """カメラ名末尾の [uid:...] から安定した識別子を取り出す。

    Mac（AVFoundation）では名前が
    「HD USB Camera [uid:0x114000032e49230]」のように出ることがある。
    一覧の番号（id）は接続順・使用状況で入れ替わり得るため、uid が
    取れるカメラは uid を安定識別子として扱う（2026-12-24 実機報告：
    別々のカメラを選んでも同じ映像になった）。
    """
    m = _UID_RE.search(str(name or ""))
    return m.group(1).strip() if m and m.group(1).strip() else None


def device_uid(device):
    """デバイス辞書の uid（明示フィールド優先、無ければ名前から）。"""
    if not isinstance(device, dict):
        return None
    uid = device.get("uid")
    if uid:
        return str(uid)
    return extract_camera_uid(device.get("name"))


def device_key(device):
    """使用中判定・自動選択の除外に使う安定キー。

    uid が取れるカメラは uid、取れないカメラは id（Windows の
    Alternative name は同名カメラでも安定している）。列挙順が
    入れ替わっても同じカメラは同じキーになる。
    """
    uid = device_uid(device)
    if uid:
        return "uid:" + uid
    return str(device.get("id")) if isinstance(device, dict) else str(device)


def parse_devices_macos(text):
    """Mac: ffmpeg -f avfoundation -list_devices true の出力を解析する。

    出力例:
      [AVFoundation indev @ ...] AVFoundation video devices:
      [AVFoundation indev @ ...] [0] FaceTime HD Camera
      [AVFoundation indev @ ...] [1] ELP-USBFHD08S-MFV
      [AVFoundation indev @ ...] AVFoundation audio devices:
      [AVFoundation indev @ ...] [0] MacBook Pro Microphone

    id は avfoundation の映像デバイス番号（文字列）。番号は接続順で
    入れ替わり得るため、名前末尾の [uid:...] があれば uid として
    分離して保持し、照合は uid を番号より優先する。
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
            name = m.group(2).strip()
            device = {"id": m.group(1), "name": name}
            uid = extract_camera_uid(name)
            if uid:
                device["uid"] = uid
            devices.append(device)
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


def list_devices(ffmpeg_path, cancel_check=None):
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
        _rc, out_b, err_b = run_capture_cancellable(
            cmd, DEVICE_LIST_TIMEOUT_SEC, cancel_check=cancel_check)
        text = (err_b.decode("utf-8", "replace") + "\n"
                + out_b.decode("utf-8", "replace"))
    except InterruptedError:
        return [], "終了のためカメラ一覧の取得を中断しました。"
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


def call_list_devices(ffmpeg_path, cancel_check=None):
    """list_devices を呼ぶ（旧形式の差し替えにも耐える）。"""
    try:
        return list_devices(ffmpeg_path, cancel_check=cancel_check)
    except TypeError:
        return list_devices(ffmpeg_path)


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


def choose_default_device(devices, exclude_ids=()):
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
    pool = [d for d in devices
            if device_key(d) not in exclude_ids]
    if not pool:
        return None
    return max(pool, key=score)


def choose_internal_device(devices, exclude_ids=()):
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
    pool = [d for d in devices
            if device_key(d) not in exclude_ids]
    if not pool:
        return None
    return max(pool, key=score)


def parse_stream_color_info(line):
    """ffmpeg のストリーム行から画素形式と色タグを拾う。無ければ None。

    例: "Stream #0:0: Video: uyvy422, uyvy422, 1280x720, 60 fps"
        -> "uyvy422（色タグなし）"
        "Stream #0:0: Video: mjpeg (Baseline), yuvj420p(pc, bt470bg/unknown/unknown), 1280x720"
        -> "yuvj420p(pc, bt470bg/unknown/unknown)"
        "Stream #0:0: Video: h264 (High), yuv420p(tv, bt709/bt709/bt709), ..."
        -> "yuv420p(tv, bt709/bt709/bt709)"
    """
    m = re.search(r"Video:\s*[^,]+,\s*([A-Za-z0-9_]+)(\([^)]*\))?\s*,",
                  line or "")
    if not m:
        return None
    pix_fmt, tags = m.group(1), m.group(2) or ""
    return pix_fmt + tags if tags else f"{pix_fmt}（色タグなし）"


def rotation_filter(rotation):
    """時計回り回転を ffmpeg の映像フィルタ文字列にする。0度は空。

    transpose=1 は90度時計回り、transpose=2 は90度反時計回り
    （＝270度時計回り）。180度は左右・上下反転の組み合わせ。
    """
    return {0: "", 90: "transpose=1", 180: "hflip,vflip",
            270: "transpose=2"}.get(rotation or 0, "")

# ---------------------------------------------------------------------------
# MJPEG 原本 MKV のフレーム索引（EBML 解析）
#
# mjpeg 方式では MP4 変換をせず、原本 MKV の中の JPEG フレームをそのまま
# 画面へ渡す。そのため各フレームの時刻（pts）・ファイル内位置・サイズの
# 索引を EBML を直接読んで構築する。ペイロード（JPEG 本体）はシークで
# 読み飛ばし、ファイル全体をメモリへ載せない。
# ---------------------------------------------------------------------------

class MjpegIndexError(ValueError):
    """MJPEG 原本 MKV の索引を構築・検証できなかった。"""


class _EbmlStop(Exception):
    """非厳密モードで、以降の解析を打ち切って既読分を使う合図。"""


_EBML_HEADER = 0x1A45DFA3
_EBML_SEGMENT = 0x18538067
_EBML_SEEK_HEAD = 0x114D9B74
_EBML_INFO = 0x1549A966
_EBML_TRACKS = 0x1654AE6B
_EBML_CLUSTER = 0x1F43B675
_EBML_CUES = 0x1C53BB6B
_EBML_TAGS = 0x1254C367
_EBML_CHAPTERS = 0x1043A770
_EBML_ATTACHMENTS = 0x1941A469
_EBML_VOID = 0xEC
_EBML_CRC32 = 0xBF
_EBML_TIMESTAMP_SCALE = 0x2AD7B1
_EBML_DURATION = 0x4489
_EBML_TRACK_ENTRY = 0xAE
_EBML_TRACK_NUMBER = 0xD7
_EBML_TRACK_TYPE = 0x83
_EBML_CODEC_ID = 0x86
_EBML_DEFAULT_DURATION = 0x23E383
_EBML_VIDEO = 0xE0
_EBML_PIXEL_WIDTH = 0xB0
_EBML_PIXEL_HEIGHT = 0xBA
_EBML_CLUSTER_TIMESTAMP = 0xE7
_EBML_SIMPLE_BLOCK = 0xA3
_EBML_BLOCK_GROUP = 0xA0
_EBML_BLOCK = 0xA1

# Segment 直下（レベル1）の要素。未知サイズの Cluster 等は、次のレベル1
# 要素が現れたところで終わる（ライブ録画の MKV は Segment / Cluster が
# 未知サイズのまま書かれ、閉じるときにサイズと Cues が確定する）。
_EBML_LEVEL1_IDS = frozenset({
    _EBML_SEEK_HEAD, _EBML_INFO, _EBML_TRACKS, _EBML_CLUSTER, _EBML_CUES,
    _EBML_TAGS, _EBML_CHAPTERS, _EBML_ATTACHMENTS,
})
_EBML_CLUSTER_TERMINATORS = _EBML_LEVEL1_IDS | {
    _EBML_SEGMENT, _EBML_HEADER}
_EBML_BLOCKGROUP_TERMINATORS = _EBML_CLUSTER_TERMINATORS | {
    _EBML_SIMPLE_BLOCK, _EBML_BLOCK_GROUP, _EBML_CLUSTER_TIMESTAMP}


def _median(values):
    if not values:
        return None
    ordered = sorted(values)
    mid = len(ordered) // 2
    if len(ordered) % 2:
        return ordered[mid]
    return (ordered[mid - 1] + ordered[mid]) / 2.0


def _frame_count_warning(expected, actual):
    """録画時のコマ数と索引のコマ数が違う場合の警告文。合えば None。"""
    if expected and actual != expected:
        return (f"索引のコマ数（{actual}）が録画時のコマ数"
                f"（{expected}）と一致しませんでした。")
    return None


def _jpeg_dimensions(data):
    """JPEG 先頭バイト列の SOF から (幅, 高さ) を読む。読めなければ None。"""
    if len(data) < 4 or data[:2] != b"\xff\xd8":
        return None
    pos = 2
    while pos + 4 <= len(data):
        if data[pos] != 0xFF:
            nxt = data.find(b"\xff", pos)
            if nxt < 0:
                return None
            pos = nxt
            continue
        marker = data[pos + 1]
        pos += 2
        if marker == 0xFF:
            pos -= 1  # 埋め草の FF。次のバイトをマーカーとして読み直す
            continue
        if marker in (0xD8, 0x01) or 0xD0 <= marker <= 0xD7:
            continue  # 長さを持たないマーカー
        if marker == 0xDA:
            return None  # SOF より先に走査開始へ来た
        if pos + 2 > len(data):
            return None
        seg_len = int.from_bytes(data[pos:pos + 2], "big")
        if seg_len < 2:
            return None
        if marker in (0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7,
                      0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF):
            if pos + 7 > len(data):
                return None
            height = int.from_bytes(data[pos + 3:pos + 5], "big")
            width = int.from_bytes(data[pos + 5:pos + 7], "big")
            if width > 0 and height > 0:
                return width, height
            return None
        pos += seg_len
    return None


def build_mjpeg_index(path, expected_frames=None, strict=True):
    """MJPEG 原本 MKV を解析し、フレーム索引を返す。

    戻り値は {name, path, size, mtime, frames: [(ptsMs, 位置, サイズ)],
    ptsMs, sizes, frameCount, width, height, codec, totalBytes,
    actualFps, durationSec, firstPtsMs, warnings, ...}。
    ptsMs は先頭フレームを 0 としたミリ秒。totalBytes は JPEG フレーム
    総バイト数（sizes の合計）。

    strict=True（録画停止時）は、構造の破損・pts の逆行・JPEG でない
    フレーム等を MjpegIndexError にする（呼び出し側が MP4 変換へ落とす）。
    strict=False（再起動後の読み込み等）は、末尾の切り捨て等を警告に
    残して読めた範囲のフレームを返す。コマ数の不一致とフレーム間隔の
    ギャップは、どちらの場合も警告に残す（変換しても直らないため）。
    """
    path = Path(path)
    st = path.stat()
    file_size = st.st_size
    if file_size <= 0:
        raise MjpegIndexError(f"{path.name} が空です。")
    warnings = []
    state = {
        "timestamp_scale": 1_000_000,  # 既定 1,000,000ns = 1ms
        "info_duration_units": None,
        "tracks": [],   # TrackEntry ごとの dict
        "blocks": [],   # (トラック番号, 生pts, レース番号, 位置, サイズ, キーフレーム)
    }

    with open(path, "rb") as f:
        # 索引構築はコマごとに小さな読みを何度も行う。seek+read の
        # 繰り返しは録画が長いほど効くため、mmap で読む（実データは
        # 必要なページだけがOSに読み込まれ、プロセスのメモリには
        # フレーム本体を保持しない）。mmap できない環境では従来方式
        try:
            mm = mmap.mmap(f.fileno(), 0, access=mmap.ACCESS_READ)
        except (OSError, ValueError):
            mm = None
        if mm is not None:
            def read_at(pos, count):
                return mm[pos:pos + count]
        else:
            def read_at(pos, count):
                f.seek(pos)
                return f.read(count)

        def read_vint(buf, pos, keep_marker, max_len, what):
            """EBML の可変長整数を読む。(値, 長さ, 未知サイズか) を返す。"""
            if pos >= len(buf):
                raise MjpegIndexError(f"{what} が途中で終わっています。")
            first = buf[pos]
            if first == 0:
                raise MjpegIndexError(f"{what} の先頭バイトが 0 です。")
            length = 1
            mask = 0x80
            while not first & mask:
                length += 1
                mask >>= 1
                if length > max_len:
                    raise MjpegIndexError(
                        f"{what} が長すぎます（{max_len} バイト超）。")
            if pos + length > len(buf):
                raise MjpegIndexError(f"{what} が途中で終わっています。")
            raw = int.from_bytes(buf[pos:pos + length], "big")
            if keep_marker:
                return raw, length, False
            value = raw & ((1 << (7 * length)) - 1)
            return value, length, value == (1 << (7 * length)) - 1

        def element_header(pos, end):
            """要素ヘッダを読む。(ID, サイズ/None=未知, 本体位置, 終端/None)。"""
            buf = read_at(pos, min(16, end - pos))
            if len(buf) < 2:
                raise MjpegIndexError(
                    f"要素ヘッダが途中で終わっています（位置 {pos}）。")
            eid, len1, _ = read_vint(buf, 0, True, 4, "要素ID")
            size, len2, unknown = read_vint(buf, len1, False, 8, "要素サイズ")
            payload = pos + len1 + len2
            if unknown:
                return eid, None, payload, None
            elem_end = payload + size
            if elem_end > end or elem_end > file_size:
                raise MjpegIndexError(
                    f"要素 0x{eid:X}（位置 {pos}）がファイル末尾を"
                    "超えています。録画が途中で切れている可能性があります。")
            return eid, size, payload, elem_end

        def read_uint(payload, size, what):
            if size > 8:
                raise MjpegIndexError(f"{what} が長すぎます（{size} バイト）。")
            if size == 0:
                return 0
            return int.from_bytes(read_at(payload, size), "big")

        def parse_block(payload, size, cluster_ts):
            """SimpleBlock / Block の本体を解析し、フレームを state へ足す。

            レーシング（1ブロックに複数フレーム）にも対応する。レースした
            フレームの pts はブロック時刻にフレーム間隔を足して後で決める。
            """
            if size < 4:
                raise MjpegIndexError("ブロックが短すぎます。")
            buf = read_at(payload, min(size, 16))
            track_num, used, unknown = read_vint(
                buf, 0, False, 8, "ブロックのトラック番号")
            if unknown:
                raise MjpegIndexError("ブロックのトラック番号が不正です。")
            if used + 3 > size:
                raise MjpegIndexError("ブロックヘッダが途中で終わっています。")
            rel_ts = struct.unpack_from(">h", buf, used)[0]
            flags = buf[used + 2]
            header = used + 3
            lacing = (flags >> 1) & 0x03
            keyframe = bool(flags & 0x80)
            if not lacing:
                frames = [(payload + header, size - header)]
            else:
                buf = read_at(payload, min(size, 8192))
                if header >= len(buf):
                    raise MjpegIndexError(
                        "レーシング情報が途中で終わっています。")
                count = buf[header] + 1
                pos = header + 1
                sizes = []
                if lacing == 1:      # Xiph レーシング
                    for _ in range(count - 1):
                        lace_size = 0
                        while True:
                            if pos >= len(buf):
                                if len(buf) < size and len(buf) < (1 << 20):
                                    buf = read_at(
                                        payload, min(size, 1 << 20))
                                if pos >= len(buf):
                                    raise MjpegIndexError(
                                        "Xiph レーシングのサイズが"
                                        "途中で終わっています。")
                            byte = buf[pos]
                            pos += 1
                            lace_size += byte
                            if byte < 255:
                                break
                        sizes.append(lace_size)
                elif lacing == 2:    # 固定サイズレーシング
                    remain = size - pos
                    if remain % count:
                        raise MjpegIndexError(
                            "固定サイズレーシングのサイズが割り切れません。")
                    sizes = [remain // count] * count
                else:                # EBML レーシング
                    first, used, unknown = read_vint(
                        buf, pos, False, 8, "EBML レーシングの先頭サイズ")
                    if unknown:
                        raise MjpegIndexError(
                            "EBML レーシングの先頭サイズが不正です。")
                    pos += used
                    sizes = [first]
                    prev = first
                    for _ in range(count - 2):
                        diff_raw, used, unknown = read_vint(
                            buf, pos, False, 8, "EBML レーシングの差分")
                        if unknown:
                            raise MjpegIndexError(
                                "EBML レーシングの差分が不正です。")
                        pos += used
                        prev += diff_raw - ((1 << (7 * used - 1)) - 1)
                        sizes.append(prev)
                if lacing != 2:
                    sizes.append(size - pos - sum(sizes))
                if any(s <= 0 for s in sizes) or sum(sizes) != size - pos:
                    raise MjpegIndexError(
                        "レーシングのフレームサイズ合計がブロックと"
                        "一致しません。")
                frames = []
                offset = payload + pos
                for lace_size in sizes:
                    frames.append((offset, lace_size))
                    offset += lace_size
            for lace_index, (offset, frame_size) in enumerate(frames):
                if frame_size <= 0 or offset + frame_size > file_size:
                    raise MjpegIndexError(
                        "フレームがファイル末尾を超えています。")
                state["blocks"].append(
                    (track_num, cluster_ts + rel_ts, lace_index,
                     offset, frame_size, keyframe))

        def parse_children(pos, end, context, terminators=frozenset(),
                           track=None, cluster_state=None):
            """要素の並びを解析し、止まった位置を返す。

            terminators は未知サイズの親要素を終わらせる要素IDの集合
            （その要素自体は消費しない）。
            """
            while pos < end:
                if terminators:
                    # 終端要素かどうかを ID だけ先読みする
                    try:
                        peek = read_at(pos, min(4, end - pos))
                        peek_id, _, _ = read_vint(
                            peek, 0, True, 4, "要素ID")
                    except MjpegIndexError:
                        peek_id = None
                    if peek_id in terminators:
                        return pos
                try:
                    eid, size, payload, elem_end = element_header(pos, end)
                except MjpegIndexError as exc:
                    if strict:
                        raise
                    warnings.append(str(exc))
                    raise _EbmlStop()
                try:
                    next_pos = dispatch(
                        eid, size, payload, elem_end, end, context,
                        track, cluster_state)
                except MjpegIndexError as exc:
                    if strict or elem_end is None:
                        if not strict:
                            warnings.append(str(exc))
                            raise _EbmlStop()
                        raise
                    # サイズが分かる要素の中の破損は、その要素だけ飛ばす
                    warnings.append(str(exc))
                    next_pos = elem_end
                if next_pos <= pos:
                    # 進まない解析は無限ループになるため打ち切る
                    msg = f"EBML 解析が進みませんでした（位置 {pos}）。"
                    if strict:
                        raise MjpegIndexError(msg)
                    warnings.append(msg)
                    raise _EbmlStop()
                pos = next_pos
            return pos

        def descend(size, payload, elem_end, end, context,
                    terminators, track=None, cluster_state=None):
            if elem_end is not None:
                parse_children(payload, elem_end, context,
                               track=track, cluster_state=cluster_state)
                return elem_end
            # 未知サイズ: 終端要素かファイル末尾まで読む
            return parse_children(payload, end, context,
                                  terminators=terminators,
                                  track=track, cluster_state=cluster_state)

        def dispatch(eid, size, payload, elem_end, end, context,
                     track, cluster_state):
            """1要素を処理し、次の要素の位置を返す。"""
            if eid in (_EBML_VOID, _EBML_CRC32):
                if elem_end is None:
                    raise MjpegIndexError(
                        f"要素 0x{eid:X} のサイズが未知です。")
                return elem_end
            if context in ("root", "segment"):
                if eid == _EBML_SEGMENT:
                    return descend(size, payload, elem_end, end, "segment",
                                   frozenset())
                if eid == _EBML_INFO:
                    return descend(size, payload, elem_end, end, "info",
                                   _EBML_CLUSTER_TERMINATORS)
                if eid == _EBML_TRACKS:
                    return descend(size, payload, elem_end, end, "tracks",
                                   _EBML_CLUSTER_TERMINATORS)
                if eid == _EBML_CLUSTER:
                    return descend(size, payload, elem_end, end, "cluster",
                                   _EBML_CLUSTER_TERMINATORS,
                                   cluster_state={"ts": 0})
                if eid in (_EBML_SIMPLE_BLOCK, _EBML_BLOCK_GROUP):
                    # Cluster の外のブロック（通常は無い）。時刻0として扱う
                    cluster_state = {"ts": 0}
                    if eid == _EBML_SIMPLE_BLOCK:
                        if elem_end is None:
                            raise MjpegIndexError(
                                "SimpleBlock のサイズが未知です。")
                        parse_block(payload, size, 0)
                        return elem_end
                    return descend(size, payload, elem_end, end,
                                   "blockgroup",
                                   _EBML_BLOCKGROUP_TERMINATORS,
                                   cluster_state=cluster_state)
                # SeekHead / Cues / Tags / EBMLヘッダ / 未知要素は読み飛ばす
                if elem_end is None:
                    raise MjpegIndexError(
                        f"要素 0x{eid:X} のサイズが未知のため"
                        "読み飛ばせません。")
                return elem_end
            if context == "info":
                if eid == _EBML_TIMESTAMP_SCALE and elem_end is not None:
                    scale = read_uint(payload, size, "TimestampScale")
                    if scale > 0:
                        state["timestamp_scale"] = scale
                elif eid == _EBML_DURATION and elem_end is not None:
                    if size == 4:
                        state["info_duration_units"] = struct.unpack(
                            ">f", read_at(payload, 4))[0]
                    elif size == 8:
                        state["info_duration_units"] = struct.unpack(
                            ">d", read_at(payload, 8))[0]
                if elem_end is None:
                    raise MjpegIndexError(
                        f"Info 内の要素 0x{eid:X} のサイズが未知です。")
                return elem_end
            if context == "tracks":
                if eid == _EBML_TRACK_ENTRY:
                    entry = {"number": None, "type": None, "codec": None,
                             "default_duration_ns": None,
                             "width": None, "height": None}
                    state["tracks"].append(entry)
                    return descend(size, payload, elem_end, end,
                                   "trackentry",
                                   _EBML_CLUSTER_TERMINATORS, track=entry)
                if elem_end is None:
                    raise MjpegIndexError(
                        f"Tracks 内の要素 0x{eid:X} のサイズが未知です。")
                return elem_end
            if context == "trackentry":
                if eid == _EBML_VIDEO:
                    return descend(size, payload, elem_end, end, "video",
                                   _EBML_CLUSTER_TERMINATORS, track=track)
                if elem_end is None:
                    raise MjpegIndexError(
                        f"TrackEntry 内の要素 0x{eid:X} のサイズが未知です。")
                if track is not None:
                    if eid == _EBML_TRACK_NUMBER:
                        track["number"] = read_uint(
                            payload, size, "TrackNumber")
                    elif eid == _EBML_TRACK_TYPE:
                        track["type"] = read_uint(payload, size, "TrackType")
                    elif eid == _EBML_CODEC_ID:
                        track["codec"] = read_at(payload, size).decode(
                            "ascii", "replace").strip("\x00").strip()
                    elif eid == _EBML_DEFAULT_DURATION:
                        track["default_duration_ns"] = read_uint(
                            payload, size, "DefaultDuration")
                return elem_end
            if context == "video":
                if elem_end is None:
                    raise MjpegIndexError(
                        f"Video 内の要素 0x{eid:X} のサイズが未知です。")
                if track is not None:
                    if eid == _EBML_PIXEL_WIDTH:
                        track["width"] = read_uint(
                            payload, size, "PixelWidth")
                    elif eid == _EBML_PIXEL_HEIGHT:
                        track["height"] = read_uint(
                            payload, size, "PixelHeight")
                return elem_end
            if context == "cluster":
                if eid == _EBML_CLUSTER_TIMESTAMP:
                    if elem_end is None:
                        raise MjpegIndexError(
                            "Cluster Timestamp のサイズが未知です。")
                    if cluster_state is not None:
                        cluster_state["ts"] = read_uint(
                            payload, size, "Cluster Timestamp")
                    return elem_end
                if eid == _EBML_SIMPLE_BLOCK:
                    if elem_end is None:
                        raise MjpegIndexError(
                            "SimpleBlock のサイズが未知です。")
                    parse_block(payload, size,
                                cluster_state["ts"] if cluster_state else 0)
                    return elem_end
                if eid == _EBML_BLOCK_GROUP:
                    return descend(size, payload, elem_end, end,
                                   "blockgroup",
                                   _EBML_BLOCKGROUP_TERMINATORS,
                                   cluster_state=cluster_state)
                if elem_end is None:
                    raise MjpegIndexError(
                        f"Cluster 内の要素 0x{eid:X} のサイズが未知です。")
                return elem_end
            if context == "blockgroup":
                if eid == _EBML_BLOCK:
                    if elem_end is None:
                        raise MjpegIndexError("Block のサイズが未知です。")
                    parse_block(payload, size,
                                cluster_state["ts"] if cluster_state else 0)
                    return elem_end
                if elem_end is None:
                    raise MjpegIndexError(
                        f"BlockGroup 内の要素 0x{eid:X} のサイズが未知です。")
                return elem_end
            if elem_end is None:
                raise MjpegIndexError(
                    f"要素 0x{eid:X} のサイズが未知のため読み飛ばせません。")
            return elem_end

        try:
            parse_children(0, file_size, "root")
        except _EbmlStop:
            pass

        blocks = state["blocks"]
        if not blocks:
            raise MjpegIndexError(
                f"{path.name} の中にフレームが見つかりませんでした。")

        # 対象トラックを選ぶ: V_MJPEG → 映像トラック → 最もブロックの多いもの
        tracks_by_number = {}
        for i, entry in enumerate(state["tracks"]):
            number = entry["number"] if entry["number"] is not None else i + 1
            tracks_by_number.setdefault(number, entry)
        blocks_by_track = {}
        for block in blocks:
            blocks_by_track.setdefault(block[0], []).append(block)

        def track_rank(number):
            entry = tracks_by_number.get(number) or {}
            return (
                0 if entry.get("codec") == "V_MJPEG" else
                1 if entry.get("type") == 1 else 2,
                -len(blocks_by_track[number]),
            )

        chosen_number = min(blocks_by_track, key=track_rank)
        chosen = tracks_by_number.get(chosen_number) or {}
        codec = chosen.get("codec")
        if codec and codec != "V_MJPEG":
            raise MjpegIndexError(
                f"映像コーデックが MJPEG ではありません（{codec}）。")
        if len(blocks_by_track) > 1:
            warnings.append(
                f"複数トラック（{len(blocks_by_track)}）のうち"
                f"トラック{chosen_number}のフレームだけを使います。")
        chosen_blocks = blocks_by_track[chosen_number]

        scale = state["timestamp_scale"] or 1_000_000
        # レースしたフレームの時刻間隔（DefaultDuration 優先、無ければ
        # ブロック間隔の中央値）
        default_duration_ns = chosen.get("default_duration_ns")
        if default_duration_ns:
            lace_interval_units = default_duration_ns / scale
        else:
            block_starts = [b[1] for b in chosen_blocks if b[2] == 0]
            diffs = [b - a for a, b in zip(block_starts, block_starts[1:])
                     if b > a]
            lace_interval_units = _median(diffs) or 0
        raw_frames = []  # (生pts, 位置, サイズ, キーフレーム)
        for _num, raw_ts, lace_index, offset, frame_size, keyframe \
                in chosen_blocks:
            raw_frames.append(
                (raw_ts + lace_index * lace_interval_units,
                 offset, frame_size, keyframe))

        # pts の単調性
        decreasing = [(i, raw_frames[i - 1][0], raw_frames[i][0])
                      for i in range(1, len(raw_frames))
                      if raw_frames[i][0] < raw_frames[i - 1][0]]
        if decreasing:
            i, prev_ts, ts = decreasing[0]
            msg = (f"フレームの時刻が逆行しています"
                   f"（{i}番目: {prev_ts} → {ts}、全{len(decreasing)}箇所）。")
            if strict:
                raise MjpegIndexError(msg)
            warnings.append(msg)
        duplicates = sum(
            1 for i in range(1, len(raw_frames))
            if raw_frames[i][0] == raw_frames[i - 1][0])
        if duplicates:
            warnings.append(
                f"同じ時刻のフレームが {duplicates} 箇所あります。")
        non_keyframes = sum(1 for fr in raw_frames if not fr[3])
        if non_keyframes:
            warnings.append(
                f"キーフレームでないフレームが {non_keyframes} コマ"
                "あります（MJPEG では通常ありません）。")

        # 各フレームが JPEG か（先頭 FFD8 / 末尾 FFD9）を確認する。
        # 本体は読まず、先頭・末尾の2バイトだけをシークして見る。
        bad_soi = []
        bad_eoi = 0
        for i, (_ts, offset, frame_size, _key) in enumerate(raw_frames):
            if frame_size < 4 or read_at(offset, 2) != b"\xff\xd8":
                bad_soi.append(i)
            elif read_at(offset + frame_size - 2, 2) != b"\xff\xd9":
                bad_eoi += 1
        if bad_soi:
            msg = (f"JPEG でないフレームがあります"
                   f"（{bad_soi[0]}番目など全{len(bad_soi)}コマ）。")
            if strict:
                raise MjpegIndexError(msg)
            warnings.append(msg)
        if bad_eoi:
            warnings.append(
                f"JPEG の終端（FFD9）で終わっていないフレームが"
                f" {bad_eoi} コマあります。")

        # 寸法: PixelWidth/Height、無ければ先頭 JPEG の SOF から
        width = chosen.get("width") or None
        height = chosen.get("height") or None
        if not width or not height:
            first_offset, first_size = raw_frames[0][1], raw_frames[0][2]
            dims = _jpeg_dimensions(
                read_at(first_offset, min(first_size, 1 << 20)))
            if dims:
                width, height = dims
        if not width or not height:
            warnings.append("映像の寸法を MKV から取得できませんでした。")
            width = width or None
            height = height or None
        if mm is not None:
            mm.close()  # Windowsで原本を置換・削除できるよう明示的に閉じる

    # ptsMs へ変換（先頭フレームを 0 とする。逆行で負になる場合は
    # 最小値を 0 とする）
    first_raw = raw_frames[0][0]
    min_raw = min(fr[0] for fr in raw_frames)
    base_raw = first_raw if min_raw >= first_raw else min_raw
    frames = []
    for raw_ts, offset, frame_size, _key in raw_frames:
        pts_ms = int(round((raw_ts - base_raw) * scale / 1_000_000.0))
        frames.append((pts_ms, offset, frame_size))
    pts_ms_list = [fr[0] for fr in frames]
    sizes = [fr[2] for fr in frames]

    intervals = [b - a for a, b in zip(pts_ms_list, pts_ms_list[1:])
                 if b > a]
    median_interval = _median(intervals)
    if median_interval:
        threshold = max(median_interval * 1.5, median_interval + 3)
        gaps = [b - a for a, b in zip(pts_ms_list, pts_ms_list[1:])
                if b - a > threshold]
        if gaps:
            warnings.append(
                f"フレーム間隔の大きなギャップが {len(gaps)} 箇所あります"
                f"（最大 {max(gaps)}ms、通常約 {median_interval:g}ms）。"
                "コマ落ちの可能性があります。")
    count_warning = _frame_count_warning(expected_frames, len(frames))
    if count_warning:
        warnings.append(count_warning)

    span_ms = pts_ms_list[-1] - pts_ms_list[0] if len(frames) > 1 else 0
    actual_fps = (round((len(frames) - 1) / (span_ms / 1000.0), 2)
                  if span_ms > 0 else None)
    if len(frames) > 1:
        last_interval = median_interval or (
            default_duration_ns / 1_000_000.0 if default_duration_ns else 0)
        duration_sec = round((span_ms + last_interval) / 1000.0, 3)
    elif default_duration_ns:
        duration_sec = round(default_duration_ns / 1_000_000_000.0, 3)
    else:
        duration_sec = 0.0
    info_duration_sec = None
    if state["info_duration_units"]:
        info_duration_sec = round(
            state["info_duration_units"] * scale / 1_000_000_000.0, 3)

    return {
        "name": path.name,
        "path": str(path),
        "size": file_size,
        "mtime": st.st_mtime,
        "frames": frames,
        "ptsMs": pts_ms_list,
        "sizes": sizes,
        "frameCount": len(frames),
        "width": width,
        "height": height,
        "codec": codec,
        "defaultDurationNs": default_duration_ns,
        "timestampScale": scale,
        "totalBytes": sum(sizes),
        "actualFps": actual_fps,
        "durationSec": duration_sec,
        "infoDurationSec": info_duration_sec,
        "firstPtsMs": int(round(first_raw * scale / 1_000_000.0)),
        "warnings": warnings,
    }



# ---------------------------------------------------------------------------
# 録画セッション
# ---------------------------------------------------------------------------

class Session:
    """1 回の録画（開始〜停止・変換）に関する状態。"""

    def __init__(self, device_id, device_name, requested, base_name,
                 device_uid_value=None, output_mode="mp4"):
        self.device_id = device_id
        self.device_name = device_name
        # Mac の uid 等、列挙順で変わらない識別子（取れない場合は None）。
        # /status で画面へ返し、選択したカメラと開いたカメラが一致するか
        # 画面側でも確かめられるようにする
        self.device_uid = (device_uid_value
                           or extract_camera_uid(device_name))
        # Windows で同名カメラが複数ある場合の、同名内での通し番号
        # （0始まり）。ffmpeg へはまず「名前＋-video_device_number」
        # で開くために使う（2026-12-25 実機報告への対処。詳細は
        # _dshow_device_specs）。
        self.device_number = None
        # Windows で実際に使うカメラ指定の候補番号（0=名前＋同名内
        # 番号、1以降=Alternative name 等の代替指定）。名前＋番号で
        # 「カメラが見つかりません」になった環境では、対応モード
        # 取得／開始試行の段階で代替指定へ切り替える（2026-12-25
        # 「リストには出るが選択しても画像が得られない」報告）。
        self.device_spec_index = 0
        self.device_spec_label = None
        # もう一方が同名カメラを使用中か。その場合、「名前のみ」
        # 指定は同名の先頭（相手のカメラ）を開くおそれがあるため
        # 候補に入れない。Alternative name はカメラごとに一意な
        # デバイスパスなので、相手使用中でも切り替えてよい
        # （2026-12-25 再報告: 切り替え自体を止めていたため、
        # 2台同時使用では名前＋番号で開けない環境で画像が
        # 得られないままになっていた）。
        self.peer_same_name_busy = False
        # 同名カメラの総数。「名前のみ」指定は同名が1台だけの
        # ときに限る（複数あると列挙順ずれで別カメラを開き得る）
        self.same_name_count = 1
        self.requested = requested  # {"width":..,"height":..,"fps":..}（None 可）
        self.base_name = base_name  # 例: relay-20261217-120133
        self.original_name = base_name + "-mjpeg.mkv"
        self.mp4_name = base_name + ".mp4"
        # 出力方式（録画開始時に固定）。"mp4" は停止時に MP4 変換、
        # "mjpeg" は変換せず原本 MKV の JPEG フレームをそのまま渡す。
        # output_mode_actual は停止時に実際に使えた方式（mjpeg の索引に
        # 失敗して MP4 変換へ落ちた場合は "mp4"）。未確定は None。
        self.output_mode = output_mode
        self.output_mode_actual = None
        self.mjpeg_index_error = None  # mjpeg 索引失敗→MP4変換へ落ちた理由
        self.index_warnings = []       # mjpeg 索引の警告（ギャップ等）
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
        # 色情報（2026-12-23「青が抜ける／紫がかる」報告の切り分け用）。
        # color_info は ffmpeg 入力ストリーム表示から拾った画素形式・色タグ、
        # color_origin は保存した MJPEG の YCbCr の解釈（MP4 変換時の入力
        # 色空間）。Mac で取得時に bt601 へ変換した場合は "bt601"、変換を
        # 省いた場合はカメラ映像の想定 "bt709"、Windows のカメラ JPEG
        # 素通しは "bt601"。color_conversion は画面・ログ表示用の説明。
        self.color_info = None
        self.color_origin = "bt601"
        self.color_conversion = None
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

    def __init__(self, ffmpeg_path, recordings_dir, port=DEFAULT_PORT):
        self.port = port
        self.instance = (port - DEFAULT_PORT + 1
                         if port in PORT_RANGE else 1)
        # 録画ファイル名の台識別子。1台目は従来名のまま、2台目以降は
        # relay-g2-… のように分けて、同時開始でも衝突せず、
        # 「最新の録画」も台ごとに分けられるようにする
        if port == DEFAULT_PORT:
            self.file_tag = ""
        elif port in PORT_RANGE:
            self.file_tag = f"g{self.instance}-"
        else:
            self.file_tag = f"p{port}-"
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
        # Windows でカメラごとに実際に開けた指定のラベル
        # （名前＋番号で開けない環境では Alternative name 等）。
        # 候補番号で覚えると、候補構成（相手使用中で「名前のみ」が
        # 消える等）が変わったときに別の指定を指してしまうため、
        # ラベルで覚える。キーは (id, 名前, 同名内番号)
        self._windows_device_spec_cache = {}
        # GolfSwingAnalyzer との生存確認。ブラウザの中の HTML から
        # 中継プログラムを直接起動・終了させることはできないため、
        # 中継プログラムが GolfSwingAnalyzer を開き、画面が開いている間は
        # 生存確認を受け取り、画面が閉じられたら自動で終了する。
        self.clients = {}            # client id -> 最後に生存確認を受けた時刻
        self.client_instances = {}   # client id -> 画面が名乗った何台目か（切り分け用）
        self.clients_seen = False    # 一度でも画面とつながったか
        self.clients_empty_since = None
        self.last_activity_mono = None  # 画面からの最後のAPI活動（生存確認以外も含む）
        self.auto_exit = True        # --no-auto-exit で無効化できる
        self.server = None
        self.shutting_down = False   # 「アプリ終了」による終了処理中か
        self.shutdown_started_mono = None  # 終了要求を受けた時刻
        self.shutdown_completed_mono = None  # サーバ終了へ進んだ時刻
        self.shutdown_wait_reason = None   # 終了処理が待っている理由
        self.conversion_proc = None        # 変換中 ffmpeg（強制終了用）
        self.conversion_progress_mono = None  # 変換進捗の最終更新
        self._exit_process = os._exit      # テストで差し替え可能にする
        self.preview_cancel = False  # 「カメラ再検出」でプレビュー開始の試行を中断するか
        self.start_calls = 0         # 開始処理（プレビュー・録画）の実行中件数
        self.started_at_epoch = time.time()  # 起動時刻（孤立した中継の判定用）
        self.gsa_html_path = None    # 2台目以降の画面として配信する HTML
        # MJPEG フレーム索引のメモリキャッシュ（キー: name+size+mtime）。
        # 再起動後は要求時に索引を構築してここへ入れる。
        self._frames_index_cache = {}
        self._frames_index_lock = threading.Lock()
        # 直近に完了した録画 {kind, base, name}。latestKind の判定で、
        # 末尾先行変換の全体変換が後から終わって MP4 の更新時刻が
        # 新しくなっても、最新録画の方式を取り違えないために使う。
        self._last_completed = None

    def peer_busy_device_ids(self):
        """他の中継プログラム（別ポート）が使用中のカメラの安定キー集合。

        2台同時使用で、自動選択がもう一方の撮影中のカメラを選んだり、
        同じカメラを明示指定して相手の撮影を壊したりしないために使う。
        プレビュー中・録画中・開始試行中だけを使用中とし、保持中
        （ffmpeg 停止済み）・変換中はカメラが空いているものとする。
        Mac の一覧番号は中継ごとに列挙順が違い得るため、番号ではなく
        uid（旧版中継ではカメラ名末尾の [uid:...]）で照合する。
        uid が取れないカメラは従来どおり id で照合する。
        """
        busy = set()
        for peer in self.peer_busy_details():
            if peer.get("uid"):
                busy.add("uid:" + str(peer["uid"]))
            elif peer.get("device") is not None:
                busy.add(str(peer["device"]))
        return busy

    def peer_busy_details(self):
        """他の中継が使用中のカメラの詳細（名前・id・状態）の一覧。

        id だけでは区別できない場合（Windows で Alternative name が
        取れず id＝名前になっている等）に、同名カメラを開いて相手の
        録画を壊さないよう、名前でも照合できるようにする
        （2026-12-25 実機報告：片方を録画中にもう一方でカメラ設定
        すると録画中がカメラ設定になる）。
        """
        peers = []
        for port in PORT_RANGE:
            if port == self.port:
                continue
            try:
                with urlopen(f"http://127.0.0.1:{port}/status",
                             timeout=0.4) as resp:
                    data = json.loads(resp.read().decode("utf-8"))
            except Exception:
                continue
            if not isinstance(data, dict):
                continue
            if (data.get("recording") or data.get("previewing")
                    or data.get("phase") == "starting"):
                peers.append({
                    "port": port,
                    "device": data.get("device"),
                    "camera": data.get("camera"),
                    "uid": (data.get("deviceUid")
                            or extract_camera_uid(data.get("camera"))),
                    "phase": data.get("phase"),
                    "recording": bool(data.get("recording")),
                })
        return peers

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
            # 2台同時使用では、もう一方の録画を「最新の録画」として
            # 読み込まないよう、自分の台のファイルだけを対象にする
            if self.file_tag:
                if not path.name.startswith(f"relay-{self.file_tag}"):
                    continue
            elif re.match(r"relay-(?:g\d+|p\d+)-", path.name):
                continue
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

    # -- 最新 MJPEG 録画・フレーム索引 --------------------------------------
    def _own_recording_name(self, name):
        """この台の録画ファイル名か（latest_info と同じ台分離規則）。"""
        if self.file_tag:
            return name.startswith(f"relay-{self.file_tag}")
        return not re.match(r"relay-(?:g\d+|p\d+)-", name)

    def latest_mjpeg_info(self):
        """recordings 内で最も新しい MJPEG 原本（*-mjpeg.mkv）の情報。

        台分離は latest_info と同じ規則。録画中・停止処理中のセッションの
        原本はまだ確定していないため対象にしない（前回の録画を返す）。
        無ければ None。
        """
        with self.lock:
            session = self.session
            phase = self.phase
        exclude = None
        if session is not None and not session.preview_only \
                and phase in ("recording", "starting", "converting"):
            exclude = session.original_name
        best = None
        try:
            entries = list(self.recordings_dir.glob("*-mjpeg.mkv"))
        except OSError:
            return None
        for path in entries:
            if path.name == exclude or not self._own_recording_name(
                    path.name):
                continue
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

    @staticmethod
    def _recording_base(name):
        """録画ファイル名から共通の基底名を取り出す。"""
        for suffix in ("-mjpeg.mkv", "-tail.mp4", ".mp4"):
            if name and name.endswith(suffix):
                return name[:-len(suffix)]
        return name

    @staticmethod
    def _base_chronology(base):
        """relay-YYYYMMDD-HHMMSS[-n] 形式の基底名の新旧比較キー。"""
        m = re.match(
            r"relay-(?:g\d+-|p\d+-)?(\d{8})-(\d{6})(?:-(\d+))?$",
            base or "")
        if not m:
            return None
        return (m.group(1), m.group(2), int(m.group(3) or 1))

    def latest_kind(self, latest_mp4=None, latest_mjpeg=None):
        """最新の完了録画が "mp4" / "mjpeg" のどちらか。無ければ None。

        どちらの方式でも原本 *-mjpeg.mkv は残るため、ファイルの有無だけ
        では決まらない。判定順:
        1. この起動中に完了した直近録画（_last_completed）が最新候補の
           どちらかと一致すればその方式（末尾先行の全体変換が後から
           終わって MP4 の更新時刻が新しくなっても取り違えない）。
        2. 最新 MP4 と最新原本が同じ録画（同じ基底名）なら mp4。
        3. 基底名の日付時刻（録画開始時刻）が新しい方。
        4. 基底名で比べられなければ更新時刻が新しい方。
        """
        if latest_mp4 is None:
            latest_mp4 = self.latest_info()
        if latest_mjpeg is None:
            latest_mjpeg = self.latest_mjpeg_info()
        if not latest_mp4 and not latest_mjpeg:
            return None
        if not latest_mjpeg:
            return "mp4"
        if not latest_mp4:
            return "mjpeg"
        mp4_base = self._recording_base(latest_mp4["name"])
        mjpeg_base = self._recording_base(latest_mjpeg["name"])
        with self.lock:
            last = dict(self._last_completed) \
                if self._last_completed else None
            tail = dict(self.last_tail) if self.last_tail else None
        if last and last.get("base") in (mp4_base, mjpeg_base):
            return last.get("kind")
        if tail and not tail.get("fullReady") \
                and self._recording_base(tail.get("fullName")) == mjpeg_base:
            return "mp4"  # 末尾先行変換中（全体 MP4 はまだ無い）
        if mp4_base == mjpeg_base:
            return "mp4"
        mp4_chrono = self._base_chronology(mp4_base)
        mjpeg_chrono = self._base_chronology(mjpeg_base)
        if mp4_chrono and mjpeg_chrono and mp4_chrono != mjpeg_chrono:
            return "mjpeg" if mjpeg_chrono > mp4_chrono else "mp4"
        return "mjpeg" if latest_mjpeg["mtime"] > latest_mp4["mtime"] \
            else "mp4"

    # 原本 MKV だけでは回転・色情報・公称 fps が分からないため、録画開始時
    # と停止時に小さな JSON（<基底名>-mjpeg.json）を原本の隣へ残す。
    # 中継プログラムを再起動した後の /frames/meta でも正しい回転・色を
    # 返せるようにするため。無くても（旧録画・手で置いた MKV）索引自体は
    # 構築でき、その場合は回転0・bt601 の既定値＋警告になる。
    def _sidecar_path(self, base_name):
        return self.recordings_dir / (base_name + "-mjpeg.json")

    def _write_sidecar(self, session, extra=None):
        """録画メタのサイドカーを書く（失敗しても録画・停止は止めない）。"""
        data = {
            "name": session.original_name,
            "baseName": session.base_name,
            "outputMode": session.output_mode,
            "outputModeActual": session.output_mode_actual,
            "rotation": session.rotation,
            "colorOrigin": session.color_origin,
            "colorConversion": session.color_conversion,
            "width": session.width,
            "height": session.height,
            "fps": session.fps,
            "actualFps": session.actual_fps(),
            "frames": session.frames or None,
            "durationSec": session.duration_sec,
            "startedAt": session.started_at,
            "camera": session.device_name or session.device_id,
        }
        if extra:
            data.update(extra)
        path = self._sidecar_path(session.base_name)
        tmp_path = self.recordings_dir / ("." + session.base_name + ".tmp")
        try:
            tmp_path.write_text(
                json.dumps(data, ensure_ascii=False), encoding="utf-8")
            os.replace(tmp_path, path)
        except OSError as exc:
            log(f"録画メタ（{path.name}）を書けませんでした: {exc}"
                "（録画自体は残ります）")
            try:
                tmp_path.unlink()
            except OSError:
                pass

    def _read_sidecar(self, mkv_name):
        """原本名に対応するサイドカーを読む。無ければ None。"""
        base = self._recording_base(mkv_name)
        if not base or "/" in base or "\\" in base:
            return None
        try:
            data = json.loads(
                self._sidecar_path(base).read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return None
        return data if isinstance(data, dict) else None

    def _cache_mjpeg_index(self, key, index):
        """索引をキャッシュする（最新分だけ保持し、古い索引は解放する）。

        索引は全コマ分の (pts, 位置, サイズ) を持つため、古い録画の分を
        溜めると録画のたびにメモリが増える。使うのは常に最新録画だけ
        なので、入れ替え時に他を捨てて実際に解放する
        （2026-12-24「中継側で破棄しなければメモリは解放できません」）。
        呼び出し側で _frames_index_lock を保持していること。"""
        self._frames_index_cache.clear()
        self._frames_index_cache[key] = index

    def _get_mjpeg_index(self, info, strict=False, expected_frames=None):
        """索引を取得する（メモリキャッシュ name+size+mtime、無ければ構築）。"""
        key = (info["name"], info["size"], info["mtime"])
        with self._frames_index_lock:
            cached = self._frames_index_cache.get(key)
            if cached is not None:
                return cached
            index = build_mjpeg_index(
                info["_path"], expected_frames=expected_frames,
                strict=strict)
            self._cache_mjpeg_index(key, index)
            return index

    def _latest_mjpeg_index(self):
        """最新 MJPEG 録画の (情報, 索引)。無ければ RelayError(404/500)。"""
        info = self.latest_mjpeg_info()
        if info is None:
            raise RelayError(
                "MJPEG 方式の録画がまだありません。"
                "先に録画して /stop で停止してください。", 404)
        try:
            index = self._get_mjpeg_index(info)
        except MjpegIndexError as exc:
            raise RelayError(
                f"最新録画（{info['name']}）のフレーム索引を"
                f"構築できませんでした: {exc}", 500)
        except OSError as exc:
            raise RelayError(
                f"最新録画（{info['name']}）を読めませんでした: {exc}",
                500)
        return info, index

    def frames_meta(self):
        """GET /frames/meta の応答 dict。"""
        info, index = self._latest_mjpeg_index()
        with self.lock:
            session = self.session
        sidecar = self._read_sidecar(info["name"]) or {}
        own_session = session if session is not None \
            and session.original_name == info["name"] else None
        warnings = list(index["warnings"])

        def pick(*values):
            for value in values:
                if value is not None:
                    return value
            return None

        rotation = pick(
            own_session.rotation if own_session else None,
            sidecar.get("rotation"))
        color_origin = pick(
            own_session.color_origin if own_session else None,
            sidecar.get("colorOrigin"))
        if rotation is None or color_origin is None:
            warnings.append(
                "回転・色情報の記録が無いため、回転0°・bt601 として"
                "返しています。")
            rotation = rotation if rotation is not None else 0
            color_origin = color_origin or "bt601"
        expected = pick(
            own_session.frames if own_session and own_session.frames
            else None,
            sidecar.get("frames"))
        count_warning = _frame_count_warning(
            expected, index["frameCount"])
        if count_warning and count_warning not in warnings:
            warnings.append(count_warning)
        actual_fps = pick(
            index["actualFps"],
            own_session.actual_fps() if own_session else None,
            sidecar.get("actualFps"))
        fps = pick(
            own_session.fps if own_session else None,
            sidecar.get("fps"),
            round(1_000_000_000 / index["defaultDurationNs"], 3)
            if index["defaultDurationNs"] else None,
            actual_fps)
        return {
            "ok": True,
            "name": info["name"],
            "outputMode": "mjpeg",
            "frameCount": index["frameCount"],
            "width": pick(index["width"],
                          own_session.width if own_session else None,
                          sidecar.get("width")),
            "height": pick(index["height"],
                           own_session.height if own_session else None,
                           sidecar.get("height")),
            "rotation": rotation,
            "colorOrigin": color_origin,
            "fps": fps,
            "actualFps": actual_fps,
            "durationSec": index["durationSec"],
            "totalBytes": index["totalBytes"],
            "fileSize": info["size"],
            "ptsMs": index["ptsMs"],
            "sizes": index["sizes"],
            "warnings": warnings,
        }

    def frames_bundle_range(self, query):
        """GET /frames/bundle の範囲を決める。(索引, from, to) を返す。

        from 省略時は 0、to 省略時は末尾まで。負の値と from>to は 400、
        コマ数を超える指定は末尾へクランプする（範囲外だけの指定は
        空の応答になる）。name 等のパラメータは受け付けない（無視する。
        対象は常に最新の MJPEG 録画だけ）。
        """
        def parse_int(name):
            values = query.get(name)
            if not values:
                return None
            text = values[0]
            if not re.fullmatch(r"-?\d+", text or ""):
                raise RelayError(
                    f"{name} は整数で指定してください。", 400)
            return int(text)

        start = parse_int("from")
        stop = parse_int("to")
        if start is not None and start < 0:
            raise RelayError("from は 0 以上で指定してください。", 400)
        if stop is not None and stop < 0:
            raise RelayError("to は 0 以上で指定してください。", 400)
        if start is not None and stop is not None and start > stop:
            raise RelayError("from は to 以下で指定してください。", 400)
        _info, index = self._latest_mjpeg_index()
        count = index["frameCount"]
        start = min(start if start is not None else 0, count)
        stop = min(stop if stop is not None else count, count)
        if stop < start:
            stop = start
        return index, start, stop

    def frames_frame(self, frame_index):
        """GET /frames/{i}.jpg の (索引, i) を返す。範囲外は 404。"""
        _info, index = self._latest_mjpeg_index()
        if not 0 <= frame_index < index["frameCount"]:
            raise RelayError(
                f"フレーム {frame_index} はありません"
                f"（全 {index['frameCount']} コマ）。", 404)
        return index, frame_index

    def discard_frames(self, params):
        """POST /frames/discard: 本体が破棄した古いフレームを中継でも破棄する。

        本体は末尾先行取得（最後の約20秒）とメモリ上限（約40%）で保持
        範囲を決める。保持しなかった分を中継側の原本MKVに残し続けると
        ディスクも索引（全コマ分）も解放されないため（2026-12-24
        ユーザー依頼「録画を破棄した分は中継側でも保持する必要はない」
        「中継側で破棄しなければメモリは解放できません」）、原本を
        保持範囲だけに切り詰め（ffmpeg stream copy。MJPEGは全コマが
        キーフレームなのでコマ単位で正確に切れる）、古い索引キャッシュ
        とプレビュー保持分を捨てて実際に解放する。
        対象は最新のMJPEG録画だけ。名前・コマ数が一致しない場合や
        録画・変換中の場合は何もしない（新しい録画を誤って切らない）。
        MP4変換後表示の経路では呼ばれない（全体変換・原本保持は従来どおり）。
        """
        params = params or {}
        name = params.get("name")
        frame_count = params.get("frameCount")
        keep_from = params.get("keepFromIndex")
        if not isinstance(name, str) or not name \
                or not isinstance(frame_count, int) \
                or not isinstance(keep_from, int):
            raise RelayError(
                "name / frameCount / keepFromIndex を指定してください。",
                400)
        if keep_from <= 0:
            return {"ok": True, "discardedFrames": 0,
                    "discardedBytes": 0, "frameCount": frame_count}
        with self.operation_lock:
            if self.shutting_down:
                raise RelayError(
                    "終了処理中のため破棄しません（原本は残ります）。",
                    409)
            with self.lock:
                phase = self.phase
                session = self.session
            if phase in ("recording", "starting", "converting") \
                    or self.full_converting:
                raise RelayError(
                    "録画・変換中は破棄できません。", 409)
            info, index = self._latest_mjpeg_index()
            if info["name"] != name \
                    or index["frameCount"] != frame_count:
                raise RelayError(
                    "破棄対象が最新の録画と一致しません"
                    f"（指定 {name} / {frame_count}コマ、"
                    f"最新 {info['name']} / "
                    f"{index['frameCount']}コマ）。", 409)
            if keep_from >= frame_count:
                raise RelayError(
                    "保持開始位置がコマ数を超えています。", 400)
            if not self.ffmpeg_path:
                raise RelayError(install_hint(), 503)
            original_path = Path(info["_path"])
            old_size = original_path.stat().st_size
            keep_pts_ms = index["ptsMs"][keep_from]
            # ptsMs は丸められているため、保持先頭コマを落とさないよう
            # 0.5ms 手前から切る（コマ間隔は最速でも約3.8msあるので
            # 前のコマは入らない。切り詰め後のコマ数で検証する）
            seek_sec = max(0.0, (keep_pts_ms - 0.5) / 1000.0)
            base = self._recording_base(name) or "recording"
            temp_path = self.recordings_dir / (
                "." + base + ".discard-trim.mkv")
            cmd = [self.ffmpeg_path, "-hide_banner", "-loglevel",
                   "error", "-y",
                   "-ss", f"{seek_sec:.4f}",
                   "-i", original_path.name,
                   "-map", "0:v:0", "-an", "-c", "copy",
                   temp_path.name]
            try:
                returncode, _out_b, stderr_b = run_capture_cancellable(
                    cmd, timeout=300, cwd=str(self.recordings_dir),
                    cancel_check=lambda: self.shutting_down)
            except InterruptedError:
                try:
                    temp_path.unlink()
                except OSError:
                    pass
                raise RelayError(
                    "終了のため破棄分の切り詰めを中断しました"
                    "（原本は残ります）。", 409)
            except (OSError, subprocess.TimeoutExpired) as exc:
                try:
                    temp_path.unlink()
                except OSError:
                    pass
                raise RelayError(
                    f"破棄分の切り詰めに失敗しました: {exc}", 500)
            if returncode != 0 or not temp_path.is_file() \
                    or temp_path.stat().st_size == 0:
                detail = (stderr_b or b"").decode(
                    "utf-8", "replace").strip().splitlines()
                try:
                    temp_path.unlink()
                except OSError:
                    pass
                raise RelayError(
                    "破棄分の切り詰めに失敗しました"
                    + (f"（ffmpeg: {detail[-1]}）" if detail else ""),
                    500)
            # 置き換える前に、切り詰め後のコマ数が保持分と一致するか
            # 索引で検証する（ずれていたら原本を残して失敗にする。
            # ダウンスイング〜インパクトの実コマを落とさないため）
            try:
                new_index = build_mjpeg_index(
                    temp_path, strict=True)
            except (MjpegIndexError, OSError) as exc:
                try:
                    temp_path.unlink()
                except OSError:
                    pass
                raise RelayError(
                    f"切り詰め後の索引を検証できませんでした: {exc}",
                    500)
            expected = frame_count - keep_from
            if new_index["frameCount"] != expected:
                try:
                    temp_path.unlink()
                except OSError:
                    pass
                raise RelayError(
                    "切り詰め後のコマ数が保持分と一致しませんでした"
                    f"（{new_index['frameCount']} / {expected}コマ）。"
                    "原本は残しています。", 500)
            # 古い索引（全コマ分）を先に捨ててから置き換える
            with self._frames_index_lock:
                self._frames_index_cache.clear()
            os.replace(temp_path, original_path)
            st = original_path.stat()
            new_index["name"] = name
            new_index["path"] = str(original_path)
            new_index["size"] = st.st_size
            new_index["mtime"] = st.st_mtime
            with self._frames_index_lock:
                self._cache_mjpeg_index(
                    (name, st.st_size, st.st_mtime), new_index)
            discarded_bytes = max(0, old_size - st.st_size)
            with self.lock:
                if session is not None \
                        and session.original_name == name:
                    session.frames = new_index["frameCount"]
                    session.duration_sec = new_index["durationSec"]
                    session.index_warnings = list(
                        new_index["warnings"])
                    session.preview_frame = None  # 保持分を解放
            if session is not None \
                    and session.original_name == name:
                self._write_sidecar(session, {
                    "frameCount": new_index["frameCount"],
                    "totalBytes": new_index["totalBytes"],
                    "actualFps": new_index["actualFps"]
                    or session.actual_fps(),
                    "durationSec": new_index["durationSec"],
                    "warnings": new_index["warnings"],
                    "discardedFrames": keep_from,
                })
            gc.collect()  # 古い索引・一時オブジェクトを実際に解放する
            log(f"MJPEG破棄: {name} の古い{keep_from}コマ"
                f"（{discarded_bytes}バイト）を中継側でも破棄し、"
                f"保持は{new_index['frameCount']}コマ"
                f"（約{new_index['durationSec']:.1f}秒）になりました。")
            return {
                "ok": True,
                "name": name,
                "discardedFrames": keep_from,
                "discardedBytes": discarded_bytes,
                "frameCount": new_index["frameCount"],
                "durationSec": new_index["durationSec"],
                "totalBytes": new_index["totalBytes"],
            }

    def _note_completed(self, kind, session):
        """完了した録画を記録する（古い録画の背景変換で上書きしない）。"""
        with self.lock:
            last = self._last_completed
            if last and last.get("base") != session.base_name:
                last_chrono = self._base_chronology(last.get("base"))
                new_chrono = self._base_chronology(session.base_name)
                if last_chrono and new_chrono \
                        and last_chrono > new_chrono:
                    return
            self._last_completed = {
                "kind": kind, "base": session.base_name,
                "name": session.original_name if kind == "mjpeg"
                else session.mp4_name}

    def _finalize_mjpeg(self, session, strict=True):
        """mjpeg 方式の停止処理: 索引を構築・検証し、結果 dict を返す。

        索引に失敗したら MjpegIndexError / OSError を投げる
        （呼び出し側が MP4 変換へ落とすか、終了時はそのまま終わる）。
        """
        original_path = self.recordings_dir / session.original_name
        if not original_path.is_file() or original_path.stat().st_size == 0:
            raise MjpegIndexError("録画ファイルが作成されていませんでした。")
        expected = session.frames or session.frame_count() or None
        started = time.monotonic()
        index = build_mjpeg_index(
            original_path, expected_frames=expected, strict=strict)
        elapsed = time.monotonic() - started
        st = original_path.stat()
        info = {"name": session.original_name, "size": st.st_size,
                "mtime": st.st_mtime, "_path": original_path}
        with self._frames_index_lock:
            self._cache_mjpeg_index(
                (info["name"], info["size"], info["mtime"]), index)
        session.output_mode_actual = "mjpeg"
        session.index_warnings = list(index["warnings"])
        if index["frameCount"]:
            session.frames = index["frameCount"]
        session.duration_sec = index["durationSec"]
        if session.width is None:
            session.width = index["width"]
        if session.height is None:
            session.height = index["height"]
        self._note_completed("mjpeg", session)
        self._write_sidecar(session, {
            "frameCount": index["frameCount"],
            "totalBytes": index["totalBytes"],
            "actualFps": index["actualFps"] or session.actual_fps(),
            "durationSec": index["durationSec"],
            "warnings": index["warnings"],
        })
        for warning in index["warnings"]:
            log(f"MJPEG 索引の警告（{session.original_name}）: {warning}")
        log(f"MJPEG 索引完了: {session.original_name} "
            f"frames={index['frameCount']} "
            f"totalBytes={index['totalBytes']} "
            f"回転={session.rotation}°（{elapsed:.2f}秒、MP4変換なし）")
        return {
            "ok": True,
            "recording": False,
            "converting": False,
            "outputMode": "mjpeg",
            "outputModeRequested": session.output_mode,
            "outputModeFallback": False,
            "camera": session.device_name or session.device_id,
            "width": session.width,
            "height": session.height,
            "fps": session.fps,
            "actualFps": index["actualFps"] or session.actual_fps(),
            "rotation": session.rotation,
            "colorOrigin": session.color_origin,
            "frames": index["frameCount"],
            "frameCount": index["frameCount"],
            "durationSec": index["durationSec"],
            "totalBytes": index["totalBytes"],
            "startedAt": session.started_at,
            "original": {
                "name": session.original_name,
                "size": st.st_size,
                "mtime": st.st_mtime,
            },
            "latest": {
                "name": session.original_name,
                "size": st.st_size,
                "mtime": st.st_mtime,
                "kind": "mjpeg",
            },
            "latestKind": "mjpeg",
            "tailFirst": False,
            "tail": None,
            "fullConverting": False,
            "warnings": index["warnings"],
            "warning": session.warning,
        }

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
            latest_mp4_info = self.latest_info()
            latest_mjpeg_info = self.latest_mjpeg_info()
            latest = self._public_file_info(latest_mp4_info)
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
                "port": self.port,
                "instance": self.instance,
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
                "shutdownElapsedSec": (
                    round(time.monotonic() - self.shutdown_started_mono, 1)
                    if self.shutting_down
                    and self.shutdown_started_mono is not None else None),
                "shutdownWait": self.shutdown_wait_reason,
                "startCalls": self.start_calls,
                "phase": self.phase,
                "camera": (s.device_name or s.device_id) if s else None,
                "device": s.device_id if s else None,
                "deviceUid": s.device_uid if s else None,
                "deviceNumber": s.device_number if s else None,
                "deviceSpec": s.device_spec_label if s else None,
                # 接続中の画面数。画面が1つもつながっていない中継は
                # 空き（重複した画面の移り先・孤立した中継の判定に使う）
                "clients": sum(
                    1 for t in self.clients.values()
                    if time.monotonic() - t <= HEARTBEAT_STALE_SEC),
                "relayStartedAt": self.started_at_epoch,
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
                "colorInfo": s.color_info if s else None,
                "colorConversion": s.color_conversion if s else None,
                "warning": s.warning if s else None,
                "error": s.error if s else None,
                "original": s.original_name if s else None,
                "previewAvailable": bool(
                    (recording or previewing) and s
                    and s.preview_frame is not None
                ),
                "latest": latest,
                # 出力方式: 録画中は開始時に固定した方式、停止後は実際に
                # 使えた方式（mjpeg 索引失敗→MP4変換なら "mp4"）。
                # セッションが無い間は既定の "mp4"。
                "outputMode": (
                    (s.output_mode_actual or s.output_mode) if s else "mp4"),
                "outputModeRequested": s.output_mode if s else "mp4",
                "capabilities": {"mjpegFrames": True},
                # 最新の完了録画の方式と、最新 MJPEG 原本（台分離）。
                # latest は従来どおり最新 MP4（末尾先行時はその表示）。
                "latestKind": self.latest_kind(
                    latest_mp4_info or {}, latest_mjpeg_info or {}),
                "latestMjpeg": self._public_file_info(latest_mjpeg_info),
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


    @staticmethod
    def _dshow_device_specs(device_id, device_name=None,
                            device_number=None,
                            allow_fallback=True,
                            same_name_count=None):
        """Windows DirectShow で開くカメラ指定の候補 [(説明, 引数), ...]。

        第1候補は ffmpeg 公式の「名前＋-video_device_number
        （同名内の通し番号）」。同名カメラが複数あっても選んだ
        カメラを開くための指定（2026-12-25 朝の対処）。

        ただし同日、その指定ではカメラリストに表示されていても
        選択して画像が得られず、ログにカメラが見つからないと
        出る実機報告があった。名前の文字コード（ffmpeg の一覧
        出力の読み取り）や環境・ffmpeg 版によって名前指定が
        一致しない場合があるため、第1候補で「見つかりません」
        になったときだけ、以前の指定である Alternative name
        （@device_pnp_...。2026-12-20 実機で映像取得を確認済み）
        へ切り替えられるよう候補として用意する。名前のみの指定は
        同名の先頭カメラを開くため、同名内番号 0 の場合だけ
        最後の候補に入れる（2台目を選んだときに1台目を開かない）。

        allow_fallback=False（もう一方が同名カメラを使用中）の
        ときは「名前のみ」指定を出さない。同名の先頭（相手の
        カメラ）を開いて録画を壊すおそれがあるため。同名が
        複数ある場合も、列挙順がずれると別カメラを開き得るため
        「名前のみ」は同名1台だけのときに限る。
        Alternative name はカメラごとに一意なデバイスパスで、
        選択したカメラそのものを指すため、相手使用中でも
        候補に入れる（2026-12-25 再報告への対処。以前は代替
        指定全体を止めていたため、2台同時使用では名前＋番号で
        開けない環境で「見つかりません」のままだった）。
        名前に区切り文字（: =）が含まれる場合は名前指定が
        壊れるため、Alternative name を第1候補にする。
        """
        name = (device_name or "").strip()
        number = device_number if device_number is not None else 0
        specs = []
        if name and ":" not in name and "=" not in name:
            specs.append((
                f"名前＋同名内番号{number}",
                ["-video_device_number", str(number),
                 "-i", f"video={name}"]))
            if device_id and str(device_id) != name:
                specs.append((
                    "Alternative name",
                    ["-i", f"video={device_id}"]))
            if allow_fallback and number == 0 and (
                    same_name_count is None or same_name_count <= 1):
                specs.append((
                    "名前のみ", ["-i", f"video={name}"]))
        else:
            specs.append((
                "Alternative name" if device_id
                and str(device_id).startswith("@") else "id",
                ["-i", f"video={device_id}"]))
        # 同じ引数の候補は除く（id＝名前の場合など）
        unique = []
        for label, args in specs:
            if args not in [a for _l, a in unique]:
                unique.append((label, args))
        return unique

    @classmethod
    def _dshow_device_args(cls, device_id, device_name=None,
                           device_number=None, spec_index=0,
                           allow_fallback=True, same_name_count=None):
        """候補番号 spec_index のカメラ指定引数（範囲外は最後）。"""
        specs = cls._dshow_device_specs(
            device_id, device_name, device_number,
            allow_fallback=allow_fallback,
            same_name_count=same_name_count)
        index = max(0, min(int(spec_index or 0), len(specs) - 1))
        return list(specs[index][1])

    @staticmethod
    def _windows_cache_key(device_id, device_name=None,
                           device_number=None):
        return (str(device_id), str(device_name or ""),
                device_number if device_number is not None else 0)

    def _windows_modes(self, device_id, device_name=None,
                       device_number=None, session=None,
                       deadline=None):
        """Windows カメラの MJPEG 対応モード一覧（取得できなければ空）。

        空の結果はキャッシュしない。カメラ使用中や一時的な失敗で空に
        なった場合に、同じ中継起動中ずっと高fpsモードを選べなくなるため、
        次回開始時に取り直す。空のときは ffmpeg 応答の抜粋をログに残し、
        パース失敗なのかカメラ側の問題なのか後から判別できるようにする。

        カメラ指定の候補（_dshow_device_specs）を順に試し、対応
        モードが取れた（＝その指定でカメラが見つかった）候補を
        session.device_spec_index に覚えて、開始試行でも同じ
        指定で開く。第1候補（名前＋同名内番号）で「見つかり
        ません」になっても、ここで Alternative name 等へ
        切り替えて開けるようにする（2026-12-25 実機報告）。
        カメラは見つかったが MJPEG モードが並ばない場合は、
        別の指定で開き直すと別カメラを開くおそれがあるため
        その指定で確定し、空を返す。
        """
        allow_fallback = not (
            session is not None and session.peer_same_name_busy)
        same_name_count = (
            session.same_name_count if session is not None else None)
        specs = self._dshow_device_specs(
            device_id, device_name, device_number,
            allow_fallback=allow_fallback,
            same_name_count=same_name_count)
        cache_key = self._windows_cache_key(
            device_id, device_name, device_number)
        cached_label = self._windows_device_spec_cache.get(cache_key)
        cached_index = next(
            (i for i, (label, _a) in enumerate(specs)
             if label == cached_label), 0)
        if cache_key in self._windows_modes_cache:
            modes = list(self._windows_modes_cache[cache_key])
            if session is not None:
                session.device_spec_index = cached_index
                session.device_spec_label = specs[cached_index][0]
            log("カメラ対応モード（前回取得分）: " + ", ".join(
                f"{w}x{h}@{format_fps(f)}fps" for w, h, f in modes)
                + f"（カメラ指定: {specs[cached_index][0]}）")
            return modes
        modes = []
        raw_text = ""
        error_note = ""
        # 前回開けた指定があればそこから試す（開けない指定を
        # 毎回先に試して時間を消費しない）。失敗したら残りの
        # 候補も順に試す
        probe_order = [cached_index] + [
            i for i in range(len(specs)) if i != cached_index]
        first_failed_label = None
        found_any = False
        for probe_pos, spec_index in enumerate(probe_order):
            label, device_args = specs[spec_index]
            raw_text = ""
            error_note = ""
            if self.shutting_down:
                error_note = "終了のため対応モード取得を中断しました"
                break
            try:
                _rc, out_b, err_b = run_capture_cancellable(
                    [self.ffmpeg_path, "-hide_banner",
                     "-list_options", "true",
                     "-f", "dshow", "-vcodec", "mjpeg"]
                    + device_args,
                    timeout=(max(2.0, min(6.0, deadline - time.monotonic()))
                             if deadline is not None else 6),
                    cancel_check=lambda: self.shutting_down)
                raw_text = (err_b.decode("utf-8", "replace") + "\n"
                            + out_b.decode("utf-8", "replace"))
                modes = parse_dshow_options(raw_text)
            except InterruptedError:
                error_note = "終了のため対応モード取得を中断しました"
                break
            except subprocess.TimeoutExpired:
                error_note = "ffmpeg の応答がタイムアウトしました"
            except OSError as exc:
                error_note = f"ffmpeg を実行できませんでした: {exc}"
            low = raw_text.lower()
            not_found_text = any(phrase in low for phrase in (
                "could not find", "cannot find", "can't find",
                "no such device", "device not found",
                "no video device"))
            found = bool(modes) or (
                not not_found_text
                and ("directshow video device options" in low
                     or "pixel_format=" in low
                     or "vcodec=" in low))
            if found:
                found_any = True
                if session is not None:
                    session.device_spec_index = spec_index
                    session.device_spec_label = label
                self._windows_device_spec_cache[cache_key] = label
                if first_failed_label is not None:
                    log(f"カメラ指定「{first_failed_label}」では"
                        f"見つからなかったため「{label}」で開きます")
                break
            if first_failed_label is None:
                first_failed_label = label
            if probe_pos + 1 < len(probe_order):
                detail_lines = []
                for raw_line in raw_text.splitlines():
                    line = re.sub(r"^\[[^\]]*\]\s*", "",
                                  raw_line.strip())
                    if line:
                        detail_lines.append(line)
                log(f"カメラ指定「{label}」では対応モードを取得"
                    "できませんでした。次の指定で試します"
                    + (f" 理由: {error_note}" if error_note else "")
                    + " ffmpeg 応答抜粋: "
                    + (" / ".join(detail_lines[-3:])[:400]
                       or "（応答なし）"))
                modes = []
        if modes:
            log("カメラ対応モード: " + ", ".join(
                f"{w}x{h}@{format_fps(f)}fps" for w, h, f in modes))
            self._windows_modes_cache[cache_key] = tuple(modes)
        else:
            if not found_any:
                # 全指定で取得できなかった記憶は残さない
                # （次回は先頭候補から試し直す）
                self._windows_device_spec_cache.pop(cache_key, None)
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

    def _input_args(self, device_id, width, height, fps, pixel_format=None,
                    device_name=None, device_number=None,
                    device_spec_index=0, allow_fallback=True,
                    same_name_count=None):
        """プラットフォーム別の入力引数。"""
        args = []
        if PLATFORM == "windows":
            # DirectShow: カメラの MJPEG モードをそのまま受け取る
            args += ["-f", "dshow", "-vcodec", "mjpeg"]
            if width and height:
                args += ["-video_size", f"{width}x{height}"]
            if fps:
                args += ["-framerate", format_fps(fps)]
            args += self._dshow_device_args(
                device_id, device_name, device_number,
                spec_index=device_spec_index,
                allow_fallback=allow_fallback,
                same_name_count=same_name_count)
        elif PLATFORM == "macos":
            # AVFoundation: 多くの機種で MJPEG 素通しができないため、
            # 受け取った映像を高画質 MJPEG として保存する（出力側で指定）。
            # 画素形式は ffmpeg の既定（uyvy422）に任せず明示する。既定が
            # 将来変わったり機種で交渉結果が変わったりすると、色の解釈が
            # 黙って変わるため。開けない場合は従来どおり他の画素形式で
            # 試し直す（start 側の保険候補）。
            args += ["-f", "avfoundation",
                     "-pixel_format", pixel_format or "uyvy422"]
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
        cmd += self._input_args(
            session.device_id, width, height, fps,
            pixel_format,
            device_name=session.device_name,
            device_number=session.device_number,
            device_spec_index=session.device_spec_index,
            allow_fallback=not session.peer_same_name_busy,
            same_name_count=session.same_name_count)
        cmd += ["-map", "0:v:0", "-an"]
        if PLATFORM == "macos":
            # 色空間の明示変換（2026-12-23 試行）。AVFoundation の映像は
            # ffmpeg へ色タグ無しで渡る（avfoundation 入力は色情報を
            # 付けない）ため、従来は YCbCr 値をそのまま JPEG（bt601・
            # フルレンジとして表示される）へ入れていた。HD カメラ映像は
            # bt709・リミテッドレンジが標準のため、その想定で bt601・
            # フルレンジへ明示変換してから MJPEG 化する。合成映像の実測
            # では、従来は赤255→233・緑に赤18/青9が混入する等のずれが
            # あり、この変換でほぼ元の色に戻った。ただし色空間・レンジの
            # 誤解釈では中立色（白・灰）は色づかないため、画面全体が
            # 紫がかる症状そのものはカメラ側ホワイトバランス等の可能性
            # も残る（入力色情報をログ・情報行に残して切り分ける）。
            # 変換は同寸法の scale 1回だけ（rgb24 等は使わない）が、
            # 実測で MJPEG 化全体が約3割遅くなるため、高fps・大画面の
            # 録画ではコマ落ちを避けて変換を省き、MP4 変換時（録画後）に
            # bt709 として正しく変換する。プレビューだけのときは録画
            # コマが無いため常に変換する。
            pixel_rate = (width * height * fps
                          if width and height and fps else None)
            convert_now = bool(session.preview_only) or (
                pixel_rate is not None and pixel_rate <= 90_000_000)
            if convert_now:
                cmd += ["-vf",
                        "scale=in_color_matrix=bt709:in_range=tv"
                        ":out_color_matrix=bt601:out_range=pc"
                        ":flags=fast_bilinear,format=yuvj420p"]
                session.color_origin = "bt601"
                session.color_conversion = (
                    "bt709想定→JPEG（bt601）へ変換")
            else:
                session.color_origin = "bt709"
                session.color_conversion = (
                    "高fps保護のため取得時は変換せず、"
                    "MP4変換時にbt709として変換")
            cmd += ["-c:v", "mjpeg", "-q:v", "2"]
        else:
            # Motion JPEG を再圧縮せずそのまま保存する。カメラの JPEG は
            # bt601・フルレンジとして表示される形式のため、MP4 変換時の
            # 入力色空間も bt601 とする。
            session.color_origin = "bt601"
            session.color_conversion = "カメラJPEGそのまま（bt601）"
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
        """ffmpeg の標準エラーを読み、実際の解像度・fps・色情報を拾う。

        入力ストリーム行（例: "Stream #0:0: Video: uyvy422, uyvy422,
        1280x720, 60 fps" や "Video: mjpeg, yuvj420p(pc, bt470bg/...)"）
        から画素形式と色タグを拾い、ログと /status（画面の情報行）に
        残す。色がおかしいときに、入力が何形式・何タグで来ていたかを
        実機で切り分けられるようにするため。出力ストリーム行と混ざら
        ないよう Input/Output の見出しで区別する。
        """
        stream_re = re.compile(
            r"Stream #\d+:\d+.*Video:.*?\b(\d{2,5})x(\d{2,5})\b"
            r"(?:.*?(\d+(?:\.\d+)?)\s*fps)?"
        )
        section = None
        try:
            for raw in proc.stderr:
                line = raw.decode("utf-8", "replace").rstrip()
                if not line:
                    continue
                session.stderr_tail.append(line)
                if line.startswith("Input #"):
                    section = "input"
                elif line.startswith("Output #"):
                    section = "output"
                if section == "input" and session.color_info is None:
                    info = parse_stream_color_info(line)
                    if info:
                        with self.lock:
                            session.color_info = info
                        log(f"カメラ映像の色情報（入力）: {info}"
                            f"／{session.color_conversion or ''}")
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

    def cancel_preview_start(self):
        """プレビュー開始のモード試行を中断する（カメラ再検出用）。

        存在しない・開けないカメラを選ぶと、モード試行が長く続き、
        その間「カメラ再検出」も押せなくなっていた。再検出では
        まずこの中断を伝え、試行を止めてから一覧を取り直す。
        録画開始（preview_only でない開始）は中断しない。
        """
        self.preview_cancel = True
        log("カメラ再検出のため、プレビュー開始の試行を中断します。")
        return {"ok": True, "cancelled": True}

    # -- 録画開始 -----------------------------------------------------------
    def start(self, params, preview_only=False):
        # 終了処理が、開始試行の途中（phase がまだ starting になる前）でも
        # 開始中であることを見分けられるよう件数を数える
        with self.lock:
            self.start_calls += 1
        try:
            return self._start_impl(params, preview_only=preview_only)
        finally:
            with self.lock:
                self.start_calls -= 1

    def _start_impl(self, params, preview_only=False):
        # outputMode はカメラを開く前に検証する（不正指定は 400）。
        # 省略時は従来どおり mp4。録画開始時にセッションへ固定し、
        # 録画途中で変わることはない。
        output_mode = normalize_output_mode(params.get("outputMode"))
        if not self.ffmpeg_path:
            raise RelayError(install_hint(), 503)
        device_id = params.get("device")
        device_name_req = params.get("deviceName")
        device_uid_req = params.get("deviceUid")
        width = params.get("width")
        height = params.get("height")
        fps = params.get("fps")
        rotation = params.get("rotation") or 0
        strict = bool(params.get("strict"))
        internal = bool(params.get("internal"))
        validate_start_params(device_id, width, height, fps, rotation)
        if device_uid_req is not None and (
                not isinstance(device_uid_req, str)
                or len(device_uid_req) > 128
                or any(ord(c) < 32 for c in device_uid_req)):
            raise RelayError("deviceUid の指定が不正です。", 400)

        with self.operation_lock:
            if preview_only:
                self.preview_cancel = False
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
            start_begin = time.monotonic()
            start_deadline = start_begin + START_TOTAL_LIMIT_SEC
            with self.lock:
                if self.phase == "recording":
                    raise RelayError(
                        "すでに録画中です。先に /stop で停止してください。", 409)
                if self.phase == "converting":
                    raise RelayError("変換中です。完了後に開始してください。", 409)

            devices, devices_error = call_list_devices(
                self.ffmpeg_path,
                cancel_check=lambda: self.shutting_down)
            if devices:
                log("カメラ一覧: " + "、".join(
                    str(d.get("name") or d.get("id")) for d in devices))
            # 2台同時使用：もう一方の中継プログラムが使用中のカメラは
            # 自動選択から外し、明示指定でも開かない（相手の撮影を
            # 壊さないため）
            peer_details = self.peer_busy_details()
            peer_busy = set()
            for peer in peer_details:
                if peer.get("uid"):
                    peer_busy.add("uid:" + str(peer["uid"]))
                elif peer.get("device") is not None:
                    peer_busy.add(str(peer["device"]))
            name_req = (device_name_req.strip()
                        if isinstance(device_name_req, str)
                        and device_name_req.strip() else "")
            # 選択したカメラの解決順（2026-12-24 実機報告への対処）：
            # Mac の一覧番号（id）は、/devices 取得時と開始時で列挙順が
            # 入れ替わると別のカメラを指す。以前は id を最優先していた
            # ため、選んだカメラと違うカメラ（もう一方と同じ映像）を
            # 黙って開くことがあった。そのため
            #   1. uid（deviceUid、または旧保存設定の名前末尾 [uid:...]）
            #   2. 一意な名前（同名が1台だけの場合）
            #   3. id（同名複数台の区別は Windows Alternative name 等）
            # の順で照合し、現在の列挙での番号へ変換して開く。
            uid_req = ((device_uid_req.strip()
                        if isinstance(device_uid_req, str)
                        and device_uid_req.strip() else None)
                       or extract_camera_uid(name_req))
            chosen = None
            resolve_note = ""
            if uid_req:
                for d in devices:
                    if device_uid(d) == uid_req:
                        chosen = d
                        break
                if chosen is not None and device_id is not None \
                        and str(chosen["id"]) != str(device_id):
                    resolve_note = (
                        f"カメラ一覧の番号が入れ替わっていたため、"
                        f"uid で照合して現在の番号 {chosen['id']} で開きます"
                        f"（要求番号 {device_id}）")
                # uid で指定されたカメラが一覧に無い場合は、番号が指す
                # 別カメラへ黙って落とさず、下の「見つかりません」で返す
            if chosen is None and not uid_req and name_req:
                matches = [d for d in devices if d["name"] == name_req]
                if len(matches) == 1:
                    chosen = matches[0]
                    if device_id is not None \
                            and str(chosen["id"]) != str(device_id):
                        resolve_note = (
                            f"カメラ一覧の番号が入れ替わっていたため、"
                            f"名前で照合して現在の番号 {chosen['id']} で"
                            f"開きます（要求番号 {device_id}）")
                elif len(matches) > 1 and device_id is not None:
                    # 同じ型のカメラが2台あると名前が同じため、同名の
                    # 中では id で区別する（名前優先だと常に先頭になる）
                    for d in matches:
                        if str(d["id"]) == str(device_id):
                            chosen = d
                            break
                if chosen is None and matches and device_id is None:
                    # 名前だけの指定で同名が複数ある場合は空いている
                    # 方を選ぶ。id が指定されているのに同名の中に
                    # 無い場合は、意図と違うカメラを黙って開かない
                    # よう、ここでは選ばず下の照合／404に回す
                    free = [d for d in matches
                            if device_key(d) not in peer_busy]
                    chosen = (free or matches)[0]
            if chosen is None and not uid_req and device_id is not None:
                for d in devices:
                    if str(d["id"]) == str(device_id):
                        chosen = d
                        break
                if chosen is None:
                    # 旧形式：id の位置に名前が入っている場合
                    for d in devices:
                        if d["name"] == device_id:
                            chosen = d
                            break
            if chosen is None and device_id is None and not name_req \
                    and not uid_req:
                if not devices:
                    raise RelayError(
                        devices_error or "カメラが見つかりませんでした。", 503)
                # 指定が無ければ外部 USB カメラを優先する
                # （一覧の先頭は内蔵カメラのことが多いため）。
                # 内蔵カメラ指定の場合は内蔵らしいカメラを選ぶ。
                # どちらも、もう一方で使用中のカメラは避ける
                chosen = (choose_internal_device(devices, peer_busy)
                          if internal
                          else choose_default_device(devices, peer_busy))
                if chosen is None:
                    raise RelayError(
                        "カメラはもう一方のGolfSwingAnalyzerで使用中です。"
                        "別のカメラを接続するか、もう一方の録画画面で"
                        "「カメラ終了」を押してからお試しください。", 409)
            if chosen is None:
                # 指定されたカメラが現在の一覧に無い場合は、開く試行を
                # 繰り返さずすぐ理由を返す。以前は存在しないカメラでも
                # モード試行を長く続け、その間何もできなくなっていた。
                # 保存された選択がブラウザ側に残るため、アンインストール
                # しても直らない。画面側はこの応答で自動に戻し、
                # 「カメラ再検出」で一覧を取り直せるようにする。
                wanted = name_req or device_id
                if not devices:
                    raise RelayError(
                        devices_error or "カメラが見つかりませんでした。",
                        503)
                raise RelayError(
                    f"選択したカメラ「{wanted}」は現在見つかりません。"
                    "接続を確認して「カメラ再検出」を押してください。"
                    "カメラ選択は「自動」に戻します。",
                    404)
            device_id = chosen["id"]
            device_name = chosen["name"]
            chosen_uid = device_uid(chosen)
            # 選択と実際に開くカメラが食い違う場合は成功扱いにしない
            if uid_req and chosen_uid != uid_req:
                raise RelayError(
                    f"選択したカメラ「{name_req or uid_req}」と、"
                    f"開こうとしたカメラ「{device_name}」が一致しません。"
                    "「カメラ再検出」で一覧を取り直してから、"
                    "もう一度選んでください。", 409)
            if resolve_note:
                log(resolve_note + f"：{device_name}")
            if device_key(chosen) in peer_busy:
                raise RelayError(
                    f"選択したカメラ「{device_name or device_id}」は、"
                    "もう一方のGolfSwingAnalyzerで使用中です。"
                    "正面用・後方用で別々のカメラを選んでください。", 409)
            # id で区別できない同名カメラ（Windows で Alternative
            # name が取れず id＝名前の場合など）は、もう一方が同名
            # カメラを使用中だと、開く先が相手のカメラと区別できず
            # 相手の録画を壊すおそれがある。その場合は開かずに理由を
            # 返す（黙って同じカメラを開かない）。
            for peer in peer_details:
                peer_name = peer.get("camera")
                if not peer_name or peer_name != device_name:
                    continue
                chosen_ambiguous = str(device_id) == str(device_name)
                peer_ambiguous = (peer.get("device") is not None
                                  and str(peer["device"])
                                  == str(peer_name))
                if chosen_ambiguous or peer_ambiguous:
                    raise RelayError(
                        f"選択したカメラ「{device_name}」は、もう一方の"
                        "GolfSwingAnalyzerで使用中の同名カメラと"
                        "区別できません。相手の録画を壊さないため"
                        "開きませんでした。もう一方の録画画面で"
                        "「カメラ終了」を押してからお試しください。",
                        409)
            base_name = self._unique_base_name()
            requested = {"width": width, "height": height, "fps": fps,
                         "rotation": rotation}
            session = Session(device_id, device_name, requested, base_name,
                              device_uid_value=chosen_uid,
                              output_mode=output_mode)
            if PLATFORM == "windows":
                # 同名カメラの中での通し番号（今回の一覧での順序）。
                # ffmpeg へはまず名前＋この番号で開く
                # （_dshow_device_specs）。見つからなければ
                # Alternative name へ切り替える（カメラごとに
                # 一意なので、もう一方が同名カメラ使用中でも
                # 相手のカメラは開かない。「名前のみ」だけは
                # 相手使用中は候補に入れない）。
                same_name = [d for d in devices
                             if d.get("name") == device_name]
                for idx, d in enumerate(same_name):
                    if str(d.get("id")) == str(device_id):
                        session.device_number = idx
                        break
                if session.device_number is None:
                    session.device_number = 0
                session.same_name_count = len(same_name)
                session.peer_same_name_busy = any(
                    peer.get("camera") == device_name
                    for peer in peer_details)
                peer_note = ""
                if session.peer_same_name_busy:
                    peer_desc = "、".join(
                        f"中継{peer.get('port')}（{peer.get('phase')}）"
                        for peer in peer_details
                        if peer.get("camera") == device_name)
                    peer_note = (
                        f"（もう一方{peer_desc}が同名カメラ使用中。"
                        "「名前のみ」指定は使わず、開けなければ"
                        "Alternative name へ切り替えます）")
                spec_labels = [
                    label for label, _a in self._dshow_device_specs(
                        device_id, device_name, session.device_number,
                        allow_fallback=(
                            not session.peer_same_name_busy),
                        same_name_count=session.same_name_count)]
                log(f"Windowsカメラ指定: 名前={device_name} "
                    f"同名内番号={session.device_number} "
                    f"（同名{len(same_name)}台中）id={device_id} "
                    f"候補={' → '.join(spec_labels)}" + peer_note)
                if str(device_id) == str(device_name) \
                        and len(same_name) > 1:
                    log("注意: Alternative name が取得できていない"
                        "ため、同名カメラの区別は名前＋同名内番号"
                        "だけです（一覧の生出力の形式が変わって"
                        "いる可能性があります）")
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
                f"回転={rotation}° 出力方式={output_mode}"
                + ("（指定モードのみ）" if strict else ""))
            supported_modes = None
            if PLATFORM == "windows":
                supported_modes = self._windows_modes(
                    device_id, device_name,
                    session.device_number, session=session,
                    deadline=start_deadline) or None
                session.supported_modes = supported_modes
            elif PLATFORM == "macos":
                log("カメラ対応モード: 事前一覧なし"
                    "（高fps候補から試し、失敗時のエラー出力から"
                    "対応モードを読み取ります）")
            # 対応モードが取れた指定は、その指定でカメラが
            # 見つかっている証明になる。一覧取り直しで指定を
            # 先頭へ戻すと、この証明済み指定を失うため覚えておく
            # （2026-12-25 ログ報告への対処）。
            proven_spec_label = (
                session.device_spec_label if supported_modes else None)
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
            # 一覧取り直し＋開き直しの回数。直接録画から切り替えた
            # 直後は OS 側のカメラ解放が数秒かかる場合があり、
            # 1回だけでは間に合わないことがあるため、少し待って
            # 最大3回まで取り直す（開始全体の上限時間内）。
            relist_retries = 0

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
                if preview_only and self.preview_cancel:
                    with self.lock:
                        self.phase = "idle"
                    raise RelayError(
                        "カメラ再検出のため、プレビュー開始を中断しました。",
                        409)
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
                    if PLATFORM == "windows":
                        specs_now = self._dshow_device_specs(
                            session.device_id, session.device_name,
                            session.device_number,
                            allow_fallback=(
                                not session.peer_same_name_busy),
                            same_name_count=session.same_name_count)
                        idx_now = max(0, min(
                            session.device_spec_index,
                            len(specs_now) - 1))
                        session.device_spec_label = specs_now[idx_now][0]
                        self._windows_device_spec_cache[
                            self._windows_cache_key(
                                session.device_id,
                                session.device_name,
                                session.device_number)] = (
                                    session.device_spec_label)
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
                    if not preview_only:
                        # 再起動後も回転・色・出力方式が分かるよう、
                        # 原本の隣へ録画メタを残す（停止時に更新する）。
                        # コマ数・長さはまだ確定していないため入れない
                        # （録画途中で落ちた場合に誤った照合をしないため）。
                        self._write_sidecar(
                            session, {"frames": None, "durationSec": None})
                    result = self.status_dict()
                    if not preview_only:
                        result["file"] = session.original_name
                    return result
                last_error = error
                if preview_only and self.preview_cancel:
                    with self.lock:
                        self.phase = "idle"
                    raise RelayError(
                        "カメラ再検出のため、プレビュー開始を中断しました。",
                        409)
                if self.shutting_down:
                    with self.lock:
                        self.phase = "idle"
                    raise RelayError("終了のため開始を中断しました。", 409)
                tail_low = "\n".join(session.stderr_tail).lower()
                # 対応モードが取れている場合は、その指定でカメラは
                # 見つかっている。希望モードで開けないのはモード
                # 不一致の可能性が高いため、カメラ指定の切り替え・
                # 一覧取り直し・「見つからない」打ち切りを先に
                # 行わず、まず対応モードの試行へ進む
                # （2026-12-25 ログ: 1920x1080@60 希望に対し
                # 対応モードは 960x720@15 等で、希望モード失敗の
                # 時点で打ち切られ対応モードを試さなかった）。
                # 対応モードでも見つからない場合にだけ、指定
                # 切り替え・取り直しを許可する。strict（最高fps
                # 探索）は指定モードだけを測るため対象外。
                defer_spec_recovery = bool(
                    supported_modes and not strict
                    and source not in ("supported", "error-modes"))
                # カメラ指定そのものが一致していない失敗か。
                # 一覧には出るのに名前＋同名内番号では見つからない
                # 環境（2026-12-25 実機報告）では、解像度・fps を
                # 変えても開けないため、まずカメラ指定の代替候補
                # （Alternative name 等）へ切り替えて同じモードで
                # 開き直す。Alternative name はカメラごとに一意
                # なので、もう一方が同名カメラ使用中でも切り替える
                # （「名前のみ」だけは相手使用中は候補に入らない）。
                device_not_found = (
                    (("could not find" in tail_low
                      or "cannot find" in tail_low
                      or "can't find" in tail_low)
                     and "device" in tail_low)
                    or "no such device" in tail_low
                    or "device not found" in tail_low
                    or "no video device" in tail_low
                    or ("video_device_number" in tail_low
                        and "not found" in tail_low))
                # 指定切り替えは「見つかりません」の文言一致だけに
                # 頼らない。ffmpeg の文言は版・環境で変わり、
                # 「Error opening input: I/O error」だけ／開けたが
                # フレームが来ない形でも指定不一致があり得る
                # （2026-12-25 再報告で切り替えに到達しない経路と
                # して洗い出した）。一方、モード違いの失敗で指定
                # 切り替えと一覧取り直しを繰り返すと、別モードの
                # 試行に到達できなくなるため、切り替えはカメラ
                # 自体を開けていない兆候（見つからない／I/O
                # エラー／入力を開けない／フレームが来ない）の
                # ときに限る。
                device_level_failure = (
                    device_not_found
                    or "i/o error" in tail_low
                    or "input/output error" in tail_low
                    or "could not run graph" in tail_low
                    or "cannot open" in tail_low
                    or "could not open" in tail_low
                    or "error opening input" in tail_low
                    or "failed to open" in tail_low
                    or (error and ("届きませんでした" in error
                                   or "フレームが止まりました"
                                   in error)))
                # 対応モード一覧がエラー出力に並んでいる場合は
                # カメラ自体は見つかっておりモード違いなので
                # 切り替えず、モード試行に回す。使用中・権限・
                # モード設定失敗・プレビュー分岐の失敗も、指定を
                # 変えても直らないため切り替えない。候補は最大
                # 3つで有界であり、Alternative name は一意、
                # 「名前のみ」は同名1台だけに限っているため、
                # 別カメラを開くことはない。最高fps探索（strict）
                # でも、打ち切る前に候補を尽くす。
                if PLATFORM == "windows":
                    specs = self._dshow_device_specs(
                        session.device_id, session.device_name,
                        session.device_number,
                        allow_fallback=(
                            not session.peer_same_name_busy),
                        same_name_count=session.same_name_count)
                    # プレビュー分岐の失敗で指定を変えても直らないが、
                    # ffmpeg の出力行には通常時も tee／tcp:// が
                    # 現れるため、その文字列だけで切り替えを止めない
                    # （止めるとプレビュー開始では常に切り替え不能に
                    # なる）。出力側の失敗らしい文言だけを止める。
                    spec_switch_blocked = (
                        bool(parse_supported_modes(
                            "\n".join(session.stderr_tail)))
                        or any(phrase in tail_low for phrase in (
                            "in use", "being used",
                            "access is denied", "permission denied",
                            "could not set", "not supported",
                            "unsupported",
                            "error opening output",
                            "could not open output",
                            "connection refused")))
                    if (device_level_failure
                            and not defer_spec_recovery
                            and not spec_switch_blocked
                            and session.device_spec_index + 1
                            < len(specs)):
                        prev_label = specs[
                            session.device_spec_index][0]
                        session.device_spec_index += 1
                        session.device_spec_label = specs[
                            session.device_spec_index][0]
                        self._windows_device_spec_cache[
                            self._windows_cache_key(
                                session.device_id,
                                session.device_name,
                                session.device_number)] = (
                                    session.device_spec_label)
                        log("カメラ指定「" + prev_label + "」では"
                            + ("見つからなかった" if device_not_found
                               else "開けなかった")
                            + "ため「" + session.device_spec_label
                            + "」で開き直します"
                            + (f"（理由: {error}）" if error else ""))
                        # 切り替え試行が開始上限で捨てられないよう、
                        # ブラウザ側の待ち時間（120秒）を超えない
                        # 範囲で上限を延ばす
                        start_deadline = min(
                            start_deadline + 20.0,
                            start_begin + 110.0)
                        tried.discard(key)
                        attempts.insert(index, (
                            att_width, att_height, att_fps,
                            use_preview, is_fallback, pixel_format,
                            source))
                        continue
                if not defer_spec_recovery and (device_not_found or (
                        ("i/o error" in tail_low
                         or "input/output error" in tail_low)
                        and any(word in tail_low for word in (
                            "device", "camera", "dshow",
                            "avfoundation")))
                        or device_level_failure) \
                        and not parse_supported_modes(
                        "\n".join(session.stderr_tail)):
                    # 一覧取得から開くまでの間に列挙順が入れ替わった
                    # （Mac の番号・Windows の同名内番号）、または
                    # 直接録画から切り替えた直後で OS 側の解放が
                    # 間に合っていない可能性がある。一覧を取り直して
                    # 選択カメラの現在の番号・同名内番号へ直し、
                    # 少し待って同じモードで開き直す。解放に数秒
                    # かかる場合があるため最大3回まで取り直し、
                    # そのたびにカメラ指定の候補も先頭から試す
                    # （最後の候補だけを繰り返すと、解放後に
                    # 開けるはずの指定を試さないまま終わる）。
                    # 取り直した一覧に選択カメラが無ければ、
                    # 別カメラへ黙って落とさず下の打ち切りへ進む。
                    if relist_retries < 3:
                        relist_retries += 1
                        fresh, _fresh_error = call_list_devices(
                            self.ffmpeg_path,
                            cancel_check=lambda: self.shutting_down)
                        match = None
                        for d in fresh:
                            if session.device_uid and \
                                    device_uid(d) == session.device_uid:
                                match = d
                                break
                        if match is None:
                            for d in fresh:
                                if str(d.get("id")) == str(
                                        session.device_id):
                                    match = d
                                    break
                        if match is not None:
                            peer_now = self.peer_busy_details()
                            if any(
                                    (peer.get("uid")
                                     and session.device_uid
                                     and str(peer["uid"])
                                     == str(session.device_uid))
                                    or (peer.get("device") is not None
                                        and str(peer["device"])
                                        == str(match.get("id")))
                                    for peer in peer_now):
                                log("開き直し前に確認したところ、"
                                    "選択したカメラはもう一方で"
                                    "使用中のため開き直しません")
                            else:
                                if str(match.get("id")) != str(
                                        session.device_id):
                                    log("カメラ一覧を取り直した"
                                        "ところ番号が変わっていた"
                                        f"ため {session.device_id} → "
                                        f"{match.get('id')} で"
                                        "開き直します")
                                    session.device_id = match.get("id")
                                if PLATFORM == "windows":
                                    same_name = [
                                        d for d in fresh
                                        if d.get("name")
                                        == session.device_name]
                                    for idx, d in enumerate(
                                            same_name):
                                        if str(d.get("id")) == str(
                                                session.device_id):
                                            session.device_number = idx
                                            break
                                    session.same_name_count = len(
                                        same_name)
                                    session.peer_same_name_busy = any(
                                        peer.get("camera")
                                        == session.device_name
                                        for peer in peer_now)
                                # 指定候補を先頭から試し直す。
                                # 前回までの失敗は列挙順・解放遅れ
                                # の可能性があるため、開けた指定の
                                # 記憶もいったん外す。ただし対応
                                # モード取得で証明された指定は失わ
                                # ない（その指定でカメラが見つかって
                                # いるため、先頭へ戻すと開けない
                                # 指定を繰り返す）。
                                if PLATFORM == "windows":
                                    specs_now = (
                                        self._dshow_device_specs(
                                            session.device_id,
                                            session.device_name,
                                            session.device_number,
                                            allow_fallback=(
                                                not session
                                                .peer_same_name_busy),
                                            same_name_count=session
                                            .same_name_count))
                                    proven_index = next(
                                        (i for i, (label, _a) in
                                         enumerate(specs_now)
                                         if label
                                         == proven_spec_label),
                                        None)
                                    if proven_index is not None:
                                        session.device_spec_index = (
                                            proven_index)
                                        session.device_spec_label = (
                                            proven_spec_label)
                                    else:
                                        session.device_spec_index = 0
                                        session.device_spec_label = None
                                        self._windows_device_spec_cache.pop(
                                            self._windows_cache_key(
                                                session.device_id,
                                                session.device_name,
                                                session.device_number),
                                            None)
                                start_deadline = min(
                                    start_deadline + 15.0,
                                    start_begin + 110.0)
                                log("カメラ一覧を取り直して"
                                    f"開き直します（{relist_retries}"
                                    "回目）")
                                time.sleep(0.6 * relist_retries)
                                tried.discard(key)
                                attempts.insert(index, (
                                    att_width, att_height, att_fps,
                                    use_preview, is_fallback,
                                    pixel_format, source))
                                continue
                if any(word in tail_low for word in (
                        "could not find", "no such device",
                        "device not found", "not found",
                        "i/o error", "input/output error")) and any(
                        word in tail_low for word in (
                        "device", "camera", "dshow", "avfoundation")):
                    # 一覧にあっても実際には開けない（存在しない）カメラでは、
                    # 解像度・fps を変えても開けないため、試行を繰り返さない。
                    # ただし対応モード一覧が取れている場合はモード違いの
                    # 可能性があるため、そちらは従来どおり試す。
                    remaining_supported = any(
                        a[6] in ("supported", "error-modes")
                        for a in attempts[index:])
                    if not defer_spec_recovery \
                            and not remaining_supported \
                            and not parse_supported_modes(
                                "\n".join(session.stderr_tail)):
                        log("カメラが見つからないため、"
                            "残りのモード試行を打ち切ります。")
                        break
                    if defer_spec_recovery:
                        log("希望モードでは開けませんでしたが、"
                            "対応モードが取得できているため、"
                            "カメラ指定は変えず対応モードで"
                            "開き直します。")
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
                        # 既定は uyvy422 明示のため、保険はそれ以外
                        for cand_format in ("yuyv422", "nv12",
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

            if PLATFORM == "windows":
                # 全試行が失敗したら開けた指定の記憶を残さない
                # （次回開始が最後の候補から始まって先頭候補を
                # 飛ばすことがないように）。ただし対応モードの
                # キャッシュが残る場合は、そのモードを取得できた
                # 指定の記憶も残す（消すと次回、対応モードは
                # キャッシュ命中なのに開けない先頭指定へ戻る）。
                cache_key = self._windows_cache_key(
                    session.device_id, session.device_name,
                    session.device_number)
                if cache_key not in self._windows_modes_cache:
                    self._windows_device_spec_cache.pop(cache_key, None)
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
        session.color_info = None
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
            if (self.shutting_down or self.preview_cancel) \
                    and (session.preview_only or count == 0):
                # 開始の途中で終了が求められたら待たない。録画開始で
                # 既にコマが届いている場合は、録れている分を止めて
                # 変換できるよう確認が終わるまで中断しない。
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
        stamp = datetime.now().strftime(
            f"relay-{self.file_tag}%Y%m%d-%H%M%S")
        base = stamp
        n = 2
        while ((self.recordings_dir / (base + "-mjpeg.mkv")).exists()
               or (self.recordings_dir / (base + ".mp4")).exists()
               or (self.recordings_dir / (base + "-mjpeg.json")).exists()):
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
    def stop(self, tail_first=True, mp4_fallback=True):
        """録画を停止する。

        mp4 方式は MP4 へ変換してから返す（長い録画は末尾先行）。
        mjpeg 方式は変換せず原本 MKV のフレーム索引を構築・検証して
        返す。索引に失敗したら MP4 変換へ落とし、その旨を応答の
        warning / outputModeFallback とログに残す（outputMode は
        実際に使えた方式）。終了時（mp4_fallback=False）は変換へ
        落とさず、索引まで済ませて速く終了できるようにする。
        """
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
                if session.output_mode == "mjpeg":
                    try:
                        # 終了時は末尾の切り捨て等があっても読めた範囲で
                        # 索引を確定させる（次回起動後に読み込めるため）。
                        # 通常停止時は厳密に検証し、失敗したら MP4 変換へ。
                        result = self._finalize_mjpeg(
                            session, strict=mp4_fallback)
                    except (MjpegIndexError, OSError) as exc:
                        session.mjpeg_index_error = str(exc)
                        note = ("MJPEG フレーム索引を構築・検証できな"
                                f"かったため（{exc}）、"
                                + ("MP4 変換へ切り替えます。"
                                   if mp4_fallback else
                                   "変換は行わず原本だけを残します。"))
                        log(note + f"（{session.original_name}）")
                        session.warning = (
                            f"{session.warning} {note}"
                            if session.warning else note)
                        if not mp4_fallback:
                            raise RelayError(note, 500)
                        # 以下、従来の MP4 変換（長い録画は末尾先行）へ
                    else:
                        with self.lock:
                            self.phase = "idle"
                            session.error = None
                        return result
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
                session.preview_frame = None  # 最新プレビュー保持分を解放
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
        # 色変換と色タグ付け（2026-12-23 試行）。保存した MJPEG の
        # YCbCr 解釈（session.color_origin: Mac 取得時変換済み／
        # Windows カメラ JPEG は bt601・フルレンジ、Mac 高fps保護で
        # 変換を省いた場合は bt709・フルレンジ）から、ブラウザ表示で
        # 標準の bt709・リミテッドレンジへ明示変換し、色タグ
        # （primaries/transfer/matrix/range）も付ける。従来はタグ無し
        # （実測では yuvj420p・pc・bt470bg として残っていた）で、
        # プレーヤーによって解釈が変わる余地があった。変換は録画後
        # なのでコマ落ちには影響しない。回転フィルタの後に置く。
        in_matrix = session.color_origin or "bt601"
        if out_w and out_h and (out_w % 2 or out_h % 2):
            filters.append(
                "scale=w=trunc(iw/2)*2:h=trunc(ih/2)*2"
                f":in_color_matrix={in_matrix}:in_range=pc"
                ":out_color_matrix=bt709:out_range=tv")
        else:
            filters.append(
                f"scale=in_color_matrix={in_matrix}:in_range=pc"
                ":out_color_matrix=bt709:out_range=tv")
        filters.append("format=yuv420p")
        filters.append(
            "setparams=range=tv:color_primaries=bt709"
            ":color_trc=bt709:colorspace=bt709")
        scale_args = ["-vf", ",".join(filters)]
        # GOP は約1秒（-g を fps 連動）。既定（libx264 は最大250コマ等）
        # だと高fps録画でキーフレーム間隔が数秒になり、初回再生・
        # コマ送りのシークで待たされる。-g は全エンコーダ候補
        # （VideoToolbox / NVENC / QSV / AMF / libx264 / libopenh264 /
        # h264_mf）で使える共通指定。fps が分からなければ付けない。
        gop_fps = session.fps or session.actual_fps()
        gop_args = []
        if gop_fps and 0 < float(gop_fps) <= 1000:
            gop_args = ["-g", str(max(1, int(round(float(gop_fps)))))]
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
                   "-map", "0:v:0", "-an"] + scale_args + codec_args \
                   + gop_args + [
                   "-pix_fmt", "yuv420p",
                   "-color_primaries", "bt709", "-color_trc", "bt709",
                   "-colorspace", "bt709", "-color_range", "tv"] \
                   + self._passthrough_args() + [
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
                session.output_mode_actual = "mp4"
                self._note_completed("mp4", session)
                self._write_sidecar(session)
                log(f"{'末尾先行変換完了' if tail_sec else '変換完了'}: "
                    f"{out_name} frames={frames} 回転={session.rotation}°")
                return {
                    "ok": True,
                    "recording": False,
                    "converting": False,
                    # 実際に使えた方式。mjpeg 指定で索引に失敗して
                    # MP4 変換へ落ちた場合は outputMode="mp4"、
                    # outputModeFallback=True、理由は warning と
                    # mjpegIndexError に残る。
                    "outputMode": "mp4",
                    "outputModeRequested": session.output_mode,
                    "outputModeFallback": bool(
                        session.output_mode == "mjpeg"
                        and session.mjpeg_index_error),
                    "mjpegIndexError": session.mjpeg_index_error,
                    "latestKind": "mp4",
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
            section = None
            try:
                for raw in proc.stderr:
                    line = raw.decode("utf-8", "replace").rstrip()
                    if not line:
                        continue
                    stderr_lines.append(line)
                    if line.startswith("Input #"):
                        section = "input"
                    elif line.startswith("Output #"):
                        section = "output"
                    elif section in ("input", "output"):
                        info = parse_stream_color_info(line)
                        if info:
                            log("MP4変換の色情報（"
                                + ("入力" if section == "input" else "出力")
                                + f"）: {info}")
                            section = None  # 各1行だけ残す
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
        with self.lock:
            self.conversion_proc = proc
            self.conversion_progress_mono = time.monotonic()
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
                        self.conversion_progress_mono = time.monotonic()
                    out_time_ms = block.get("out_time_ms")
                    if out_time_ms and out_time_ms.lstrip("-").isdigit():
                        out_dur = int(out_time_ms) / 1_000_000.0
                        if update_duration:
                            session.duration_sec = out_dur
                    block = {}
        except (OSError, ValueError):
            pass
        proc.wait()
        with self.lock:
            if self.conversion_proc is proc:
                self.conversion_proc = None
        # 変換 ffmpeg 終了後は stderr も閉じるため、長く待たない
        thread.join(timeout=0.5)
        if proc.returncode == 0:
            return True, None, frames, out_dur
        tail = [ln for ln in stderr_lines if ln.strip()]
        return (False,
                tail[-1] if tail else f"終了コード {proc.returncode}",
                frames, out_dur)

    def note_activity(self):
        """画面からのAPI活動を記録する（自動終了の誤判定防止）。

        生存確認がタイマー間引き等で遅れていても、画面が中継のAPIを
        使っている間は閉じられたものとみなさない。"""
        with self.lock:
            self.last_activity_mono = time.monotonic()
            if self.clients_seen:
                self.clients_empty_since = None

    def note_heartbeat(self, client, instance=None):
        key = str(client or "page")
        mismatch = False
        with self.lock:
            first = key not in self.clients
            self.clients[key] = time.monotonic()
            self.clients_seen = True
            self.clients_empty_since = None
            if isinstance(instance, int) and 1 <= instance <= 20:
                self.client_instances[key] = instance
                mismatch = instance != self.instance
        if first:
            # どの台の画面がつながったかをログに残す（次回の切り分け用。
            # 2026-12-24 は2台目の中継に画面が一度もつながらず、
            # ログに /status しか無かったことで判明した）
            label = (f"{instance}台目" if isinstance(instance, int)
                     else "台番号不明")
            log(f"画面が接続しました: {label}の画面"
                f"（この中継は{self.instance}台目・ポート{self.port}）"
                + ("　※画面と中継の台番号が違います。画面側で接続先を"
                   "直します" if mismatch else ""))
        return {"ok": True, "autoExit": self.auto_exit,
                "instance": self.instance, "port": self.port,
                "mismatch": mismatch}

    def note_bye(self, client):
        with self.lock:
            self.clients.pop(str(client or "page"), None)
            self.client_instances.pop(str(client or "page"), None)
            if not self.clients:
                # 画面が閉じられたことが分かっている場合は、API活動の
                # 記録で自動終了を遅らせない（従来どおり猶予後に終了）
                self.last_activity_mono = None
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

    def _shutdown_wait_reason(self):
        with self.lock:
            phase = self.phase
            full = self.full_converting
            starts = self.start_calls
            frames = self.converting_frames
        if phase == "converting" or full:
            return ("全体変換の完了" if full and phase != "converting"
                    else "変換の完了") + (
                        f"（{frames}コマ変換済み）"
                        if frames is not None else "")
        if phase == "starting" or starts > 0:
            return "カメラ開始処理の中断"
        if phase == "recording":
            return "録画の停止・保存"
        if phase == "previewing":
            return "プレビューの停止"
        return "終了処理"

    def _begin_shutdown(self, source):
        """終了処理を開始する。既に開始済みなら False。

        変換が進んでいる間は待つが、進捗が無いまま
        SHUTDOWN_FORCE_SEC を超えたら強制終了する見張りも
        ここで始める（開始処理・破棄・プレビュー停止等が
        operation_lock の向こうで詰まっても無期限に残らない）。
        """
        with self.lock:
            if self.shutting_down:
                return False
            self.shutting_down = True
            self.shutdown_started_mono = time.monotonic()
            phase = self.phase
            full = self.full_converting
            starts = self.start_calls
        self.shutdown_wait_reason = self._shutdown_wait_reason()
        log(f"終了要求を受けました（{source}）: phase={phase} "
            f"開始処理={starts}件 全体変換中={full} "
            f"待機理由={self.shutdown_wait_reason}")
        timer = threading.Thread(target=self._shutdown_force_watch,
                                 daemon=True, name="gsa-shutdown-force")
        timer.start()
        return True

    def _shutdown_force_watch(self):
        """終了処理が進捗なく詰まったら、理由を残して強制終了する。"""
        while True:
            time.sleep(0.5)
            with self.lock:
                started = self.shutdown_started_mono
                phase = self.phase
                full = self.full_converting
                progress = self.conversion_progress_mono
                frames = self.converting_frames
                starts = self.start_calls
            if started is None:
                return
            now = time.monotonic()
            elapsed = now - started
            with self.lock:
                completed = self.shutdown_completed_mono
            if completed is not None:
                # サーバ終了へ進んだ後は、後始末（原本を閉じる等）が
                # 詰まった場合だけ強制終了する
                if now - completed < SHUTDOWN_FORCE_SEC:
                    continue
            elif elapsed < SHUTDOWN_FORCE_SEC:
                continue
            converting = phase == "converting" or full
            if converting and progress is not None \
                    and now - progress <= SHUTDOWN_PROGRESS_STALE_SEC:
                continue  # 変換が進んでいる間は待つ（画面に進捗表示）
            reason = self._shutdown_wait_reason()
            log(f"終了処理が{elapsed:.0f}秒進まないため強制終了します"
                f"（待機理由={reason} phase={phase} "
                f"開始処理={starts}件 全体変換中={full} "
                f"変換済み={frames}コマ。原本は残ります）")
            with self.lock:
                session = self.session
                conv_proc = self.conversion_proc
            for proc in (conv_proc,
                         session.proc if session is not None else None):
                if proc is not None and proc.poll() is None:
                    try:
                        proc.terminate()
                    except OSError:
                        pass
            time.sleep(1.0)
            for proc in (conv_proc,
                         session.proc if session is not None else None):
                if proc is not None and proc.poll() is None:
                    try:
                        proc.kill()
                    except OSError:
                        pass
            if self.server is not None:
                threading.Thread(target=self.server.shutdown,
                                 daemon=True).start()
            time.sleep(1.0)
            self._exit_process(0)
            return

    def request_shutdown(self):
        """「アプリ終了」：録画中なら停止し（mp4方式は変換、mjpeg方式は
        変換せず索引まで）、変換中なら終わるのを
        待ってから、中継プログラム自体を終了する。応答はすぐ返し、
        終了処理は別スレッドで行う（画面側は /status が応答しなく
        なることで終了を確認できる）。"""
        if not self._begin_shutdown("アプリ終了"):
            with self.lock:
                return {"ok": True, "shuttingDown": True,
                        "phase": self.phase,
                        "shutdownWait": self.shutdown_wait_reason}
        with self.lock:
            phase = self.phase
        thread = threading.Thread(target=self._shutdown_sequence,
                                  daemon=True, name="gsa-shutdown")
        thread.start()
        return {"ok": True, "shuttingDown": True, "phase": phase,
                "shutdownWait": self.shutdown_wait_reason}

    def _stop_preview_bounded(self):
        """プレビュー停止。operation_lock が詰まっていても待たない。

        破棄分の切り詰め等が operation_lock を持ったまま長く
        かかると、通常の stop_preview() はその向こうで無期限に
        待ち、終了処理が進まなかった。ロックを短時間で取れなければ
        プレビュー ffmpeg だけを直接止める（プレビューは録画では
        ないため、直接止めても録画データは失われない）。
        """
        if self.operation_lock.acquire(timeout=3.0):
            try:
                self._stop_preview_locked()
                with self.lock:
                    self.held = False
                return
            finally:
                self.operation_lock.release()
        log("プレビュー停止のロックが取れないため、"
            "プレビュー ffmpeg だけを直接止めます。")
        with self.lock:
            session = self.session
            if self.phase == "previewing":
                self.phase = "idle"
            self.held = False
        if session is not None:
            self._stop_ffmpeg(session, preview=True)
            self._close_preview_listener(session)

    def _shutdown_sequence(self):
        time.sleep(0.1)   # /shutdown の応答が画面へ届く猶予
        last_log_key = None
        last_log_mono = 0.0
        while True:
            with self.lock:
                phase = self.phase
                full_converting = self.full_converting
                start_calls = self.start_calls
            reason = self._shutdown_wait_reason()
            self.shutdown_wait_reason = reason
            now = time.monotonic()
            # 変換済みコマ数が変わるたびにログを出さない
            log_key = (phase, full_converting, start_calls > 0)
            if log_key != last_log_key or now - last_log_mono >= 5.0:
                started = self.shutdown_started_mono or now
                log(f"終了処理中: {reason}を待っています"
                    f"（経過{now - started:.0f}秒 phase={phase} "
                    f"開始処理={start_calls}件 "
                    f"全体変換中={full_converting}）")
                last_log_key = log_key
                last_log_mono = now
            if phase == "converting" or \
                    (full_converting and phase not in
                     ("recording", "starting", "previewing")):
                # 変換中（末尾先行後の全体変換を含む）は終わるまで
                # 待つ（変換済み MP4 を残すため）。進捗が止まった
                # 場合は強制終了の見張りが終わらせる。
                time.sleep(0.1)
                continue
            if phase in ("recording", "starting"):
                # プレビュー開始試行中（starting）でもここへ来る。
                # 開始側は shutting_down を見て試行を打ち切るため、
                # stop() は操作ロックが空いてから進み、開いた直後の
                # プレビュー／録画も止めて変換する。開始処理が
                # 詰まった場合は強制終了の見張りが上限を付ける。
                log("終了のため、録画を停止して"
                    "（mp4方式は変換、mjpeg方式は変換せず索引まで）"
                    "中継プログラムを終了します。")
                try:
                    self.stop(tail_first=False, mp4_fallback=False)
                except Exception as exc:
                    log(f"終了前の停止・変換でエラー: {exc}"
                        "（原本は残ります）")
                    # 開始処理がまだ終わっていない場合は、打ち切りを
                    # 待ってから状態を取り直す（即座に繰り返して
                    # ログを埋めない）
                    if self.start_calls > 0:
                        time.sleep(0.5)
                continue  # 状態を取り直してから終了を決める
            if phase == "previewing":
                try:
                    self._stop_preview_bounded()
                except Exception:
                    pass
                continue  # 全体変換が残っていれば上で待つ
            if start_calls > 0:
                # 開始処理の途中（まだ phase が starting になる前）。
                # 開始側が shutting_down で打ち切るのを待つ。
                # 詰まった場合は強制終了の見張りが上限を付ける。
                time.sleep(0.1)
                continue
            if full_converting:
                continue
            break
        self.shutdown_wait_reason = None
        with self.lock:
            self.shutdown_completed_mono = time.monotonic()
        log("中継プログラムを終了します。")
        if self.server is not None:
            self.server.shutdown()

    def watchdog(self):
        """GolfSwingAnalyzer が閉じられたら中継プログラムも終了する。

        画面は開いている間 2 秒ごとに生存確認を送り、閉じるときに
        終了通知（/bye）を送る。通知が届かないまま落ちた場合も、
        生存確認が途絶えたら閉じられたものとみなす。再読み込みで
        一瞬画面が無くなる場合に備え、猶予を置いてから終了する。
        録画中なら停止してから（mp4方式は変換、mjpeg方式は索引まで）、
        変換中なら終わってから終了する。
        一度も画面とつながっていない場合は終了しない（手動利用のため）。

        以前は変換中・全体変換中・開始処理中だと、終了処理自体を
        始めずにここで待ち続けていたため、画面が /bye を送って
        終了した後も中継が残る場合があった（2026-12-25 実機報告）。
        現在は猶予が過ぎたら同じ終了処理（進捗が止まれば強制終了）
        へ渡す。
        """
        while True:
            time.sleep(0.25)
            if not self.auto_exit:
                continue
            if self.shutting_down:
                return  # 終了処理（と強制終了の見張り）に任せる
            now = time.monotonic()
            with self.lock:
                stale = [c for c, t in self.clients.items()
                         if now - t > HEARTBEAT_STALE_SEC]
                for c in stale:
                    del self.clients[c]
                    self.client_instances.pop(c, None)
                if self.clients:
                    self.clients_empty_since = None
                    continue
                if not self.clients_seen:
                    continue
                if (self.last_activity_mono is not None
                        and now - self.last_activity_mono
                        <= HEARTBEAT_STALE_SEC):
                    # 生存確認は途絶えていても画面がAPIを使っている
                    self.clients_empty_since = None
                    continue
                if self.clients_empty_since is None:
                    self.clients_empty_since = now
                    continue
                if now - self.clients_empty_since < AUTO_EXIT_GRACE_SEC:
                    continue
            log("GolfSwingAnalyzer が閉じられたため、"
                "中継プログラムを終了します。")
            if self._begin_shutdown("画面が閉じられたため自動終了"):
                thread = threading.Thread(
                    target=self._shutdown_sequence, daemon=True,
                    name="gsa-shutdown")
                thread.start()
            return

    def shutdown(self):
        """プログラム終了時、録画中なら ffmpeg を止めて原本を閉じる。

        mjpeg 方式では変換せずフレーム索引まで済ませる（速く終わり、
        次回起動後に /frames/meta 等で読み込める）。mp4 方式は従来どおり
        変換せず原本だけ残す。
        """
        with self.lock:
            session = self.session
            phase = self.phase
        if phase in ("recording", "starting", "previewing") and session is not None:
            log("終了のため録画を停止します（変換は行いません。原本が残ります）。")
            self._stop_ffmpeg(session, preview=(phase == "previewing"))
            self._close_preview_listener(session)
            if phase != "previewing" and not session.preview_only \
                    and session.output_mode == "mjpeg":
                try:
                    self._finalize_mjpeg(session, strict=False)
                except (MjpegIndexError, OSError) as exc:
                    log(f"終了時の MJPEG 索引に失敗しました: {exc}"
                        "（原本は残ります。次回起動時に索引を再構築します）")
                with self.lock:
                    self.phase = "idle"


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


def normalize_output_mode(value):
    """POST /start の outputMode を検証する。省略（None）は "mp4"。"""
    if value is None:
        return "mp4"
    if value not in ("mp4", "mjpeg"):
        raise RelayError(
            'outputMode は "mp4" か "mjpeg" で指定してください。', 400)
    return value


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
<p><a href="/GolfSwingAnalyzer.html">GolfSwingAnalyzer を開く</a> /
<a href="/status">/status</a> / <a href="/devices">/devices</a> /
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
            # 終了待ちの /status 確認や生存確認でログが埋まると、
            # 終了できない理由の行が読めなくなるため出さない
            path = urlparse(self.path).path
            if path in ("/status", "/heartbeat"):
                return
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
            # /frames/bundle の範囲・コマ数を画面側 JS から読めるようにする
            self.send_header(
                "Access-Control-Expose-Headers",
                "Content-Length, X-Frame-Count, X-Frame-From, X-Frame-To")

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
            if path not in ("/", "/favicon.ico"):
                relay.note_activity()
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
                elif path == "/GolfSwingAnalyzer.html":
                    # 2台目以降の画面は中継自身が配信する。同じ
                    # ファイルURL＋ハッシュで開くとブラウザが既存タブを
                    # 再利用し、2つの画面とも1台目につながってしまう
                    # ため（2026-12-24 実機報告）。台ごとにオリジン
                    # （ポート）が分かれるので、画面側は接続先ポート
                    # から何台目かを確定できる
                    html_path = relay.gsa_html_path
                    if html_path is None or not Path(html_path).is_file():
                        self._send_error_json(
                            "GolfSwingAnalyzer の HTML が見つかりません。"
                            "中継プログラムと同じフォルダー（またはその"
                            "親フォルダー）に HTML を置いてください。", 404)
                    else:
                        data = Path(html_path).read_bytes()
                        self.send_response(200)
                        self._cors_headers()
                        self.send_header(
                            "Content-Type", "text/html; charset=utf-8")
                        self.send_header("Content-Length", str(len(data)))
                        self.send_header("Cache-Control", "no-store")
                        self.end_headers()
                        if not head_only:
                            self.wfile.write(data)
                elif path == "/status":
                    self._send_json(relay.status_dict(), head_only=head_only)
                elif path == "/devices":
                    devices, error = call_list_devices(
                        relay.ffmpeg_path,
                        cancel_check=lambda: relay.shutting_down)
                    peer_busy = relay.peer_busy_device_ids()
                    for d in devices:
                        if device_key(d) in peer_busy:
                            d["inUseByOther"] = True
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
                elif path == "/frames/meta":
                    self._send_json(relay.frames_meta(),
                                    head_only=head_only)
                elif path == "/frames/bundle":
                    query = parse_qs(urlparse(self.path).query)
                    index, start, stop = relay.frames_bundle_range(query)
                    self._send_frames_bundle(index, start, stop, head_only)
                elif re.fullmatch(r"/frames/\d+\.jpg", path):
                    frame_index = int(path[len("/frames/"):-len(".jpg")])
                    index, frame_index = relay.frames_frame(frame_index)
                    self._send_frame_jpeg(index, frame_index, head_only)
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
            if path not in ("/bye", "/shutdown"):
                relay.note_activity()
            try:
                if path == "/start":
                    params = self._read_json_body()
                    result = relay.start(params)
                    self._send_json(result)
                elif path == "/preview-start":
                    params = self._read_json_body()
                    result = relay.start(params, preview_only=True)
                    self._send_json(result)
                elif path == "/preview-cancel":
                    self._read_json_body()
                    result = relay.cancel_preview_start()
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
                    self._send_json(relay.note_heartbeat(
                        params.get("client"), params.get("instance")))
                elif path == "/bye":
                    params = self._read_json_body()
                    self._send_json(relay.note_bye(params.get("client")))
                elif path == "/frames/discard":
                    params = self._read_json_body()
                    result = relay.discard_frames(params)
                    self._send_json(result)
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

        # -- /frames ------------------------------------------------------
        def _open_indexed_file(self, index):
            """索引に対応する原本を開く。索引後に変わっていたらエラー。"""
            path = Path(index["path"])
            try:
                f = open(path, "rb")
            except OSError as exc:
                raise RelayError(
                    f"最新録画（{index['name']}）を読めませんでした: {exc}",
                    500)
            try:
                if os.fstat(f.fileno()).st_size != index["size"]:
                    raise RelayError(
                        f"最新録画（{index['name']}）が索引作成後に"
                        "変わりました。もう一度取得してください。", 409)
            except RelayError:
                f.close()
                raise
            return f

        def _send_frames_bundle(self, index, start, stop, head_only):
            """from 以上 to 未満を uint32LE 長さ+ptsMs+JPEG で連結して送る。"""
            frames = index["frames"][start:stop]
            length = sum(8 + size for _pts, _off, size in frames)
            f = self._open_indexed_file(index)
            try:
                self.send_response(200)
                self._cors_headers()
                self.send_header("Content-Type", "application/octet-stream")
                self.send_header("Content-Length", str(length))
                self.send_header("X-Frame-Count",
                                 str(index["frameCount"]))
                self.send_header("X-Frame-From", str(start))
                self.send_header("X-Frame-To", str(stop))
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                if head_only:
                    return
                for pts_ms, offset, size in frames:
                    self.wfile.write(struct.pack("<II", size, pts_ms))
                    f.seek(offset)
                    remaining = size
                    while remaining > 0:
                        chunk = f.read(min(1024 * 1024, remaining))
                        if not chunk:
                            # ヘッダ送信後なのでエラー応答は返せない。
                            # Content-Length 不足で接続を閉じ、画面側に
                            # 取得失敗として伝える。
                            log("フレームの読み込みが途中で終わりました"
                                f"（{index['name']}）。")
                            return
                        self.wfile.write(chunk)
                        remaining -= len(chunk)
            finally:
                f.close()

        def _send_frame_jpeg(self, index, frame_index, head_only):
            _pts_ms, offset, size = index["frames"][frame_index]
            f = self._open_indexed_file(index)
            try:
                self.send_response(200)
                self._cors_headers()
                self.send_header("Content-Type", "image/jpeg")
                self.send_header("Content-Length", str(size))
                self.send_header("X-Frame-Count",
                                 str(index["frameCount"]))
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                if head_only:
                    return
                f.seek(offset)
                remaining = size
                while remaining > 0:
                    chunk = f.read(min(1024 * 1024, remaining))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    remaining -= len(chunk)
            finally:
                f.close()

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


class RelayHTTPServer(ThreadingHTTPServer):
    """中継プログラムの待ち受けサーバー。

    Windows では HTTPServer 既定の SO_REUSEADDR（allow_reuse_address=1）
    だと、同じ 127.0.0.1:8765 へ2つの中継プログラムが同時に
    待ち受けできてしまう。2台目を起動しても空きポート（8766）へ
    進まず両方とも「1台目・8765」になり、2つの画面が同じ中継へ
    つながって同じカメラ映像になり、終了通知も片方にしか届かず
    もう片方が残った（2026-12-25 実機報告。両ターミナルとも
    待ち受け 8765・1台目だった）。
    Windows では再利用を切り、SO_EXCLUSIVEADDRUSE で排他的に
    待ち受ける。Mac/Linux では SO_REUSEADDR でも稼働中の待ち受けへ
    重ねて bind はできず、終了直後の再起動を妨げないため従来どおり。
    """

    daemon_threads = True
    allow_reuse_address = os.name != "nt"

    def server_bind(self):
        if os.name == "nt" and hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            try:
                self.socket.setsockopt(socket.SOL_SOCKET,
                                       socket.SO_EXCLUSIVEADDRUSE, 1)
            except OSError:
                pass
        super().server_bind()


def relay_already_on_port(port):
    """そのポートで中継プログラムが応答していれば True。

    排他待ち受けに加えた二重の守り。旧版の中継（Windows で
    SO_REUSEADDR のまま待ち受けているもの）が残っている場合でも、
    新しい起動が同じポートへ重ならず次の空きポートへ進める。
    応答が無い・中継でない場合は False（そのまま bind を試み、
    使用中なら bind 失敗で次の候補へ進む）。
    """
    try:
        with urlopen(f"http://127.0.0.1:{port}/status", timeout=1) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        return isinstance(data, dict) and "recording" in data
    except Exception:
        return False


def open_gsa_html(explicit=None, port=DEFAULT_PORT, instance=1):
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
    if instance > 1 or PLATFORM == "windows":
        # 2台目以降は中継自身が配信するURLで開く。同じファイルURL＋
        # ハッシュ（#gsaRelayPort=8766）だとブラウザが既存タブを
        # 再利用してハッシュが効かず、2つの画面とも1台目（8765）に
        # つながって同じ映像になり、2台目の中継が孤立した
        # （2026-12-24 実機報告）。台ごとにURL（オリジン）が分かれ
        # ればタブ再利用は起きず、画面側も接続先ポートから何台目か
        # を確定できる。
        # Windows では1台目も配信URLで開く（2026-12-25 実機報告：
        # 別のカメラを選んでも同じ映像／ESCで終了しても中継が残る）。
        # ファイルURLの画面からは中継（127.0.0.1）への通信が
        # ブラウザのローカルネットワーク制限で届かない場合があり、
        # その場合画面は中継につながれず直接録画へ落ち、終了通知も
        # 届かず中継が残る。配信URLなら画面と中継が同じオリジンに
        # なり、通信・終了通知が確実に届く。
        url = (f"http://127.0.0.1:{port}/GolfSwingAnalyzer.html"
               f"#gsaRelayPort={port}&gsaInstance={instance}")
        print(f"GolfSwingAnalyzer を開きます: {url}（{instance}台目）",
              flush=True)
    else:
        # 1台目は従来どおりファイルで開く（保存済み設定・単体利用を
        # そのまま保つ）。ポートと何台目かはハッシュでも渡す
        url = (path.resolve().as_uri()
               + f"#gsaRelayPort={port}&gsaInstance={instance}")
        print(f"GolfSwingAnalyzer を開きます: {path}", flush=True)
    try:
        return bool(webbrowser.open(url))
    except Exception as exc:  # ブラウザを開けなくても中継は続ける
        print(f"ブラウザを開けませんでした: {exc}")
        print("手動で GolfSwingAnalyzer を開いてください。", flush=True)
        return False


def main(argv=None):
    parser = argparse.ArgumentParser(
        description="GolfSwingAnalyzer 連携用 PC 側中継プログラム")
    parser.add_argument("--port", type=int, default=None,
                        help=f"待ち受けポート（既定は {DEFAULT_PORT} から"
                             "空きを自動で割り当て。2つ目を起動すると"
                             f"{DEFAULT_PORT + 1} になり、正面・後方の"
                             "同時撮影に使えます）")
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

    env_port = os.environ.get("RELAY_PORT")
    explicit_port = args.port
    if explicit_port is None and env_port:
        try:
            explicit_port = int(env_port)
        except ValueError:
            parser.error("RELAY_PORT は数値で指定してください。")
    if explicit_port is not None and not (1 <= explicit_port <= 65535):
        parser.error("--port は 1〜65535 の範囲で指定してください。")

    ffmpeg_path = find_ffmpeg(args.ffmpeg)
    # ポート指定が無ければ 8765 から空きを探す。すでに1つ起動して
    # いる状態でもう1つ起動すると 8766 になり、2つの
    # GolfSwingAnalyzer（正面・後方）を同時に使える
    candidates = ([explicit_port] if explicit_port is not None
                  else list(PORT_RANGE))
    relay = None
    server = None
    bind_error = None
    for port in candidates:
        if explicit_port is None and relay_already_on_port(port):
            # すでに中継プログラムがいるポートへは重ねない
            # （Windows の旧版待ち受け等）。次の空きポートへ進む
            bind_error = OSError(f"ポート {port} は使用中です")
            continue
        relay = Relay(ffmpeg_path, args.recordings_dir, port=port)
        relay.auto_exit = not args.no_auto_exit
        try:
            server = RelayHTTPServer(("127.0.0.1", port),
                                     make_handler(relay))
            break
        except OSError as exc:
            bind_error = exc
            server = None
    if server is None:
        if explicit_port is not None:
            print(f"ポート {explicit_port} で待ち受けできませんでした: "
                  f"{bind_error}")
            # 古い中継プログラムが起動したままだと、GolfSwingAnalyzer は
            # そちらにつながり、新しい版の修正が効かないままになる。
            # 応答する相手が中継プログラムかどうかを確認して案内する。
            existing_version = None
            is_relay = False
            try:
                with urlopen(
                        f"http://127.0.0.1:{explicit_port}/status",
                        timeout=3) as resp:
                    data = json.loads(resp.read().decode("utf-8"))
                if isinstance(data, dict) and "recording" in data:
                    is_relay = True
                    existing_version = data.get("version")
            except Exception:
                pass
            if is_relay:
                print("すでに別の中継プログラムがそのポートで起動して"
                      "います"
                      + (f"（版 {existing_version}）" if existing_version
                         else "（版表示の無い古い版の可能性があります）")
                      + "。")
                print("正面・後方の同時撮影で2つ目を起動する場合は、"
                      "--port を指定せずに通常どおり起動してください"
                      f"（空きポート {DEFAULT_PORT + 1} 以降を自動で"
                      "割り当てます）。")
            else:
                print("別の中継プログラムが起動していないか確認するか、"
                      "--port で別のポートを指定してください。")
        else:
            print(f"ポート {PORT_RANGE.start}〜{PORT_RANGE.stop - 1} が"
                  f"すべて使用中のため起動できませんでした: {bind_error}")
            print("起動したままの中継プログラムを終了してから、"
                  "もう一度起動してください。")
        return 1

    print("=" * 60)
    print(f"GolfSwingAnalyzer 中継プログラム（版 {RELAY_VERSION}）"
          + (f"　{relay.instance}台目" if relay.instance > 1 else ""))
    print(f"  プラットフォーム: {PLATFORM}")
    print(f"  待ち受け: http://127.0.0.1:{relay.port} （この PC 内のみ）")
    if relay.instance > 1:
        print(f"  {relay.instance}台目として起動しました。"
              "正面・後方の同時撮影に使えます。")
        print("  この台の画面では、もう一方と別のカメラを選んで"
              "ください。")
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

    server.daemon_threads = True
    relay.server = server
    # 2台目以降の画面として配信する HTML（/GolfSwingAnalyzer.html）
    relay.gsa_html_path = find_gsa_html(args.gsa_html)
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
        timer = threading.Timer(
            0.5, open_gsa_html,
            args=(args.gsa_html, relay.port, relay.instance))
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
