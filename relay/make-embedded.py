#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""relay.py を start-relay.command（Mac）／start-relay.bat（Windows）へ埋め込む生成ツール。

配布一式には relay.py を入れず、ダブルクリックできる
start-relay.command / start-relay.bat の中に中継プログラム本体を埋め込む。
Python と ffmpeg は同梱実行ファイル（python/ と bin/）を使うため、
利用者が Python 3 や ffmpeg をインストールする必要はない。

使い方: python3 make-embedded.py
（このファイルと relay.py は開発用で、配布 ZIP には入れない）
"""

from pathlib import Path

BASE = Path(__file__).resolve().parent

MAC_HEADER = r'''#!/bin/bash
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
# ポートは8765から空きを自動で使います（2つ目は8766）。明示する場合: ./start-relay.command --port 8766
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
'''

MAC_FOOTER = r'''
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
'''

# Windows用ヘッダーは cp932 で書き出す（下の main 参照）。
# 以前は全体 UTF-8 で先頭 chcp 65001 だったが、cmd がコードページ
# 変更でバッチファイルの読み取り位置を誤り、rem／echo 行の途中からを
# コマンドとして実行して文字化けエラーになった（2026-12-25
# インストーラー警告詳細: 「フォルダに同梱した…」
# 「空きを自動で使います（2つ目は8766）…」
# 「ものは同梱されています… is not recognized」）。
# インストーラー／アンインストーラーと同じ cp932 にそろえ、
# --setup ではコードページを変えない。中継本体（Python）の実行直前
# だけ chcp 65001 にし、その後に cmd が読む行は ASCII だけにする
# （Python の日本語出力・カメラ名等を UTF-8 で表示するため）。
WIN_HEADER = r'''@echo off
chcp 932 >nul
rem ============================================================
rem GolfSwingAnalyzer 中継プログラム（Windows）
rem
rem ダブルクリックするだけで起動し、GolfSwingAnalyzer もブラウザで開きます。
rem インストールは不要です。
rem Python と ffmpeg はこのフォルダに同梱した実行ファイルを使います。
rem   python\windows\python.exe
rem   bin\ffmpeg.exe
rem 中継プログラム本体はこのファイルの中に埋め込まれています。
rem 終了するには Ctrl+C を押してください。
rem ポートは8765から空きを自動で使います（2つ目は8766）。明示する場合: start-relay.bat --port 8766
rem 同梱ファイルの確認だけ行う場合: start-relay.bat --setup
rem GolfSwingAnalyzer を開かない場合: start-relay.bat --no-open-gsa
rem ============================================================
setlocal EnableExtensions
cd /d "%~dp0"
set "RELAY_BASE_DIR=%~dp0"
set "RELAY_ARGS=%*"
echo GolfSwingAnalyzer 中継プログラムを起動しています…

rem 同梱 Python を最優先し、無ければシステムの Python を使う。
set "PY_CMD="
if exist "%~dp0python\windows\python.exe" set "PY_CMD="%~dp0python\windows\python.exe""
if defined PY_CMD goto python_found
py -3 -c "import sys; sys.exit(0 if sys.version_info >= (3, 8) else 1)" >nul 2>nul
if not errorlevel 1 set "PY_CMD=py -3"
if defined PY_CMD goto python_found
python -c "import sys; sys.exit(0 if sys.version_info >= (3, 8) else 1)" >nul 2>nul
if not errorlevel 1 set "PY_CMD=python"
:python_found

rem 同梱 ffmpeg を最優先する。
set "FFMPEG_BIN="
if exist "%~dp0bin\ffmpeg.exe" set "FFMPEG_BIN=%~dp0bin\ffmpeg.exe"

if /i "%~1"=="--setup" goto setup_only
goto run_relay

:setup_only
echo 同梱ファイルを確認しています。
if defined PY_CMD echo Python: %PY_CMD%
if defined PY_CMD %PY_CMD% --version
if not defined PY_CMD echo Python が見つかりません。同梱フォルダ（python\）が欠けていないか確認してください。
if defined FFMPEG_BIN echo ffmpeg: %FFMPEG_BIN%
if defined FFMPEG_BIN "%FFMPEG_BIN%" -version 2>nul | findstr /b "ffmpeg version"
if not defined FFMPEG_BIN echo ffmpeg が見つかりません。同梱フォルダ（bin\）が欠けていないか確認してください。
if defined PY_CMD if defined FFMPEG_BIN echo 必要なものは同梱されています。インストールは不要です。
if defined PY_CMD if defined FFMPEG_BIN exit /b 0
echo 不足があります。一式を展開し直してください。
exit /b 1

:run_relay
if defined PY_CMD goto python_ok
echo Python が見つかりません。同梱フォルダ（python\）が欠けていないか確認してください。
echo 一式を展開し直してください。
echo 何かキーを押すと閉じます。
pause >nul
exit /b 1
:python_ok

rem 利用者が --ffmpeg を指定している場合はそちらを優先する。
set "FFMPEG_ARG="
if not defined FFMPEG_BIN goto extract_python
echo %RELAY_ARGS% | findstr /i /c:"--ffmpeg" >nul
if not errorlevel 1 goto extract_python
set "FFMPEG_ARG=--ffmpeg "%FFMPEG_BIN%""

:extract_python
rem このファイルに埋め込まれた Python コードを一時ファイルへ取り出して実行する。
set "RELAY_BAT=%~f0"
set "RELAY_TMP_PY=%TEMP%\gsa-relay-%RANDOM%%RANDOM%.py"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$lines=[IO.File]::ReadAllLines($env:RELAY_BAT,[Text.Encoding]::UTF8); $i=[Array]::IndexOf($lines,'#__RELAY_PYTHON_BELOW__'); if($i -lt 0){exit 1}; [IO.File]::WriteAllLines($env:RELAY_TMP_PY,$lines[($i+1)..($lines.Count-1)],[Text.Encoding]::UTF8)"
if errorlevel 1 goto extract_failed
rem Python の日本語出力を UTF-8 で表示するため、実行直前だけ
rem コードページを変える。これ以降 cmd が読む行は ASCII だけにする
rem （コードページ変更後の読み取りずれで日本語行の途中が
rem   コマンドとして実行されるのを防ぐ。2026-12-25 報告）。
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
echo 埋め込まれた中継プログラムを取り出せませんでした。
echo 何かキーを押すと閉じます。
pause >nul
exit /b 1

#__RELAY_PYTHON_BELOW__
'''


def main():
    code = (BASE / "relay.py").read_text(encoding="utf-8")
    if "PYEOF" in code or "#__RELAY_PYTHON_BELOW__" in code:
        raise SystemExit("埋め込み用マーカーと衝突する文字列が relay.py にあります")

    mac = MAC_HEADER + code.rstrip("\n") + MAC_FOOTER
    mac_path = BASE / "start-relay.command"
    mac_path.write_text(mac, encoding="utf-8", newline="\n")
    mac_path.chmod(0o755)

    # Windows: バッチ部分（ヘッダー）は cp932、埋め込んだ Python
    # コードは UTF-8 の混在で書き出す。取り出し側はファイル全体を
    # UTF-8 として読み、マーカー行より後だけを書き出すため、
    # ヘッダーの日本語が化けても Python コードには影響しない。
    # 全体を UTF-8 にして先頭で chcp 65001 すると、cmd が
    # 読み取り位置を誤って rem／echo 行の途中を実行した
    # （2026-12-25 報告。上の WIN_HEADER のコメント参照）。
    win_header = WIN_HEADER.replace("\n", "\r\n").encode("cp932")
    win_code = (code.rstrip("\n") + "\n").replace("\n", "\r\n") \
        .encode("utf-8")
    win_path = BASE / "start-relay.bat"
    win_path.write_bytes(win_header + win_code)
    print(f"生成しました: {mac_path} ({mac_path.stat().st_size} bytes)")
    print(f"生成しました: {win_path} ({win_path.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
