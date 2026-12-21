#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Windows用・Mac用の中継プログラムZIPを作る生成ツール。

ZIPを展開すると、一番上には exe フォルダーと、その隣に
GolfSwingAnalyzer.YYYY.MM.DD.HH.MMwithRelay.html、
インストーラー.bat / .command、
アンインストーラー.bat / .command だけができる。
「GolfSwingAnalyzer中継を起動」と
「デスクトップにショートカットを作成 /
デスクトップにアイコンを作成」は一番上に置かない
（2026-12-21 依頼。配置先だけでなくZIP展開直後の一番上からも
なくす）。デスクトップのショートカット／アイコン
「GSwingAnalyzer」はインストーラーが作成するので
（2026-12-22 依頼。旧名「GolfSwingAnalyzer中継を起動」の
ショートカット／アイコンはインストーラーとアンインストーラーが掃除する）
機能は失われない。インストールせずに使う場合は
exe/start-relay.bat / exe/start-relay.command を
ダブルクリックする。
インストーラー.bat / .command をダブルクリックすると、一式を
決まった場所（Windows: %LOCALAPPDATA%\\GolfSwingAnalyzer-relay、
Mac: ~/Applications/GolfSwingAnalyzer-relay）へ配置し、
デスクトップ（Windowsはスタートメニューにも）に
ショートカット／アイコンを作成する。アンインストーラー.bat / .command も
最上段と配置先の両方に置き、配置先一式・ショートカット／アイコン・
（Windowsは「インストールされているアプリ」への登録）を削除できる。
録画だけドキュメントへ退避して残す選択もできる。
exe の中が中継プログラム一式で、HTMLは最新distの複製。

先に make-embedded.py で start-relay.command / start-relay.bat を、
make-icon.py で icon/ のアイコン画像を生成しておくこと。
このファイルと relay.py、README-*.md、THIRD-PARTY-LICENSES-*.md は
開発用で、配布ZIPには README.md / THIRD-PARTY-LICENSES.md として入れる。

使い方: python3 make-zips.py
"""

import os
import re
import zipfile
from pathlib import Path

BASE = Path(__file__).resolve().parent



def add_file(zf, src, arcname):
    """実行権限とシンボリックリンクを保ってZIPへ入れる。"""
    info = zipfile.ZipInfo(arcname)
    info.compress_type = zipfile.ZIP_DEFLATED
    if src.is_symlink():
        # python / python3 のシンボリックリンクは使わない（python3.12 を直接呼ぶ）。
        # リンク切れが Finder のエラーコード -43 の原因になる場合があるため入れない。
        return
    mode = src.stat().st_mode
    info.external_attr = mode << 16
    info.date_time = zipfile.ZipInfo.from_file(src).date_time \
        if hasattr(zipfile.ZipInfo, "from_file") else (1980, 1, 1, 0, 0, 0)
    with open(src, "rb") as f, zf.open(info, "w") as out:
        while True:
            chunk = f.read(1024 * 1024)
            if not chunk:
                break
            out.write(chunk)


def add_bytes(zf, data, arcname, mode=0o100644):
    """生成した内容（インストーラー等）をZIPへ入れる。"""
    info = zipfile.ZipInfo(arcname)
    info.compress_type = zipfile.ZIP_DEFLATED
    info.external_attr = mode << 16
    zf.writestr(info, data)


def add_tree(zf, src_dir, arc_prefix):
    for root, dirs, files in os.walk(src_dir):
        dirs.sort()
        for name in sorted(files):
            src = Path(root) / name
            arc = arc_prefix + "/" + str(src.relative_to(BASE))
            add_file(zf, src, arc)


def gsa_html():
    """最新distのHTMLと、配布名（…withRelay.html）を返す。"""
    src = BASE.parent / "dist" / "GolfSwingAnalyzer.html"
    m = re.search(r"20\d\d\.\d\d\.\d\d\.\d\d\.\d\d",
                  src.read_text(encoding="utf-8", errors="ignore"))
    stamp = m.group(0) if m else "latest"
    return src, f"GolfSwingAnalyzer.{stamp}withRelay.html"


def relay_version():
    """relay.py の RELAY_VERSION を返す（ZIP名の末尾に入れる）。"""
    m = re.search(r'RELAY_VERSION = "([^"]+)"',
                  (BASE / "relay.py").read_text(encoding="utf-8"))
    return m.group(1) if m else "latest"


def windows_bat_bytes(text):
    """Windows用バッチを Shift_JIS（cp932）＋CRLF で返す。

    以前は UTF-8＋chcp 65001 だったが、日本語Windowsでは
    robocopy 等の外部コマンドへ渡す日本語を含むパスが化けて
    配置に失敗する場合があり、goto／call のラベル探索も
    文字数とバイト数のずれで壊れることがある。日本語Windowsの
    既定コードページである cp932 で書くのが確実（2026-12-21
    「ファイルを配置できませんでした」報告への対処）。
    なお exe\\start-relay.bat は埋め込んだ Python コードを
    UTF-8 として取り出す作りのため UTF-8 のままで、
    呼び出す側は cmd /c で別プロセスにしてコードページの
    変更を持ち帰らない。
    """
    return text.replace("\n", "\r\n").encode("cp932")


def windows_top_entries():
    """Windows: 一番上にはインストーラーとアンインストーラーだけ置く。

    起動ファイル「GolfSwingAnalyzer中継を起動.bat」と
    「デスクトップにショートカットを作成.bat」は置かない
    （2026-12-21 依頼）。デスクトップショートカットは
    インストーラーが作成し、インストールせずに使う場合は
    exe\\start-relay.bat をダブルクリックする。
    """
    return [
        (windows_bat_bytes(windows_installer()), "インストーラー.bat",
         0o100644),
        (windows_bat_bytes(windows_uninstaller()),
         "アンインストーラー.bat", 0o100644),
    ]


def windows_uninstaller():
    """Windowsアンインストーラー（ZIP最上段と配置先の両方に置く）。

    配置先 %LOCALAPPDATA%\\GolfSwingAnalyzer-relay 一式（録画を含む）、
    デスクトップ／スタートメニューのショートカット、Windowsの
    「インストールされているアプリ」への登録を削除する。
    録画だけドキュメントへ退避して残す選択もできる。
    展開したフォルダー自体は削除しない。
    自分自身が配置先にある場合に備え、%TEMP% へ複製してから実行する
    （実行中のバッチファイル自身を削除すると読み込みが壊れるため）。
    """
    return """@echo off
chcp 932 >nul
rem GolfSwingAnalyzer 中継プログラム アンインストーラー（Windows）
rem 配置先一式、ショートカット、「インストールされているアプリ」への
rem 登録を削除します。録画を残す選択もできます。
rem ZIPを展開したフォルダー自体は削除しません。
setlocal EnableExtensions
if /i not "%~1"=="/from-temp" (
  copy /y "%~f0" "%TEMP%\\GolfSwingAnalyzer-uninstaller.bat" >nul
  if errorlevel 1 (
    echo アンインストーラーを一時フォルダーへ複製できませんでした。
    pause
    exit /b 1
  )
  call "%TEMP%\\GolfSwingAnalyzer-uninstaller.bat" /from-temp %*
  exit /b %ERRORLEVEL%
)
set "INSTALL_DIR=%LOCALAPPDATA%\\GolfSwingAnalyzer-relay"
set "KEEP_DIR=%USERPROFILE%\\Documents\\GolfSwingAnalyzer-recordings"
echo GolfSwingAnalyzer 中継プログラム アンインストーラー（Windows）
echo.
echo 次のものを削除します。
echo   配置先一式: %INSTALL_DIR%
echo     （本体HTML、同梱Python・ffmpeg、中継プログラム、インストーラー、
echo       このアンインストーラー、録画 exe\\recordings を含みます）
echo   デスクトップとスタートメニューのショートカット
echo     「GSwingAnalyzer」（旧名「GolfSwingAnalyzer中継を起動」を含む）
echo     「GolfSwingAnalyzer中継 アンインストール」
echo   Windowsの「インストールされているアプリ」への登録
echo.
echo ZIPを展開したフォルダーと、ブラウザーに保存された
echo GolfSwingAnalyzerの設定は削除されません。
echo.
if not exist "%INSTALL_DIR%" (
  echo 配置先が見つかりません。既に削除されているようです。
  echo ショートカットと登録だけを掃除します。
  goto remove_shortcuts
)
powershell -NoProfile -ExecutionPolicy Bypass -Command "[Console]::OutputEncoding=[Text.Encoding]::GetEncoding(932); try { $s = Invoke-RestMethod -Uri 'http://127.0.0.1:8765/status' -TimeoutSec 2; Write-Host ('relay version: ' + $s.version + ' phase: ' + $s.phase); exit 10 } catch { exit 0 }"
if not errorlevel 10 goto relay_not_running
echo 注意: 中継プログラムが起動中です。起動したままだと配置先を
echo 削除できない場合があります。
set "ANSWER="
set /p "ANSWER=中継プログラムを安全に終了させますか?（録画中なら停止・変換してから終了します） [Y/n] "
if /i "%ANSWER%"=="n" goto relay_not_running
if /i "%ANSWER%"=="no" goto relay_not_running
echo 中継プログラムを終了しています。変換中の場合は終わるまで待ちます。
powershell -NoProfile -ExecutionPolicy Bypass -Command "[Console]::OutputEncoding=[Text.Encoding]::GetEncoding(932); try { Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:8765/shutdown' -Body '{}' -ContentType 'application/json' -TimeoutSec 5 | Out-Null } catch {}; $deadline = (Get-Date).AddSeconds(180); while ((Get-Date) -lt $deadline) { try { Invoke-RestMethod -Uri 'http://127.0.0.1:8765/status' -TimeoutSec 1 | Out-Null; Write-Host -NoNewline '.'; Start-Sleep -Milliseconds 500 } catch { Write-Host ''; exit 0 } }; Write-Host ''; exit 1"
set "SHUTDOWN_RESULT=%ERRORLEVEL%"
if not "%SHUTDOWN_RESULT%"=="0" echo 中継プログラムを終了できませんでした。削除に失敗した場合は「すべて終了」で終了してから再実行してください。
if "%SHUTDOWN_RESULT%"=="0" echo 中継プログラムが終了しました。
echo.
:relay_not_running
echo 削除の方法を選んでください。
echo   1: 録画も含めてすべて削除する
echo   2: 録画を %KEEP_DIR% へ移してから削除する
echo   Enterのみ: 何もせず終了する
set "CHOICE="
set /p "CHOICE=番号を入力してください [1/2] "
if "%CHOICE%"=="1" goto do_remove
if "%CHOICE%"=="2" goto keep_recordings
echo 何も削除しませんでした。
pause
exit /b 1
:keep_recordings
if exist "%INSTALL_DIR%\\exe\\recordings" (
  if not exist "%KEEP_DIR%" mkdir "%KEEP_DIR%"
  robocopy "%INSTALL_DIR%\\exe\\recordings" "%KEEP_DIR%" /E /XC /XN /XO /R:2 /W:1 /NFL /NDL /NJH /NJS /NP >nul
  if errorlevel 8 (
    echo 録画を移せなかったため、何も削除していません。
    pause
    exit /b 1
  )
  echo 録画を移しました: %KEEP_DIR%
  echo （同名ファイルが既にある場合は上書きしていません）
)
:do_remove
cd /d "%TEMP%"
rmdir /s /q "%INSTALL_DIR%"
if exist "%INSTALL_DIR%" (
  echo 配置先を削除できませんでした。中継プログラムが起動中の場合は
  echo 終了してから、もう一度実行してください。
  pause
  exit /b 1
)
:remove_shortcuts
powershell -NoProfile -ExecutionPolicy Bypass -Command "[Console]::OutputEncoding=[Text.Encoding]::GetEncoding(932); foreach ($d in @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs'))) { foreach ($n in @('GSwingAnalyzer.lnk', 'GolfSwingAnalyzer中継を起動.lnk', 'GolfSwingAnalyzer中継 アンインストール.lnk')) { $p = Join-Path $d $n; if (Test-Path $p) { Remove-Item $p -Force } } }"
reg delete "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\GolfSwingAnalyzerRelay" /f >nul 2>nul
echo.
echo アンインストールが完了しました。
pause
exit /b 0
"""


# 配置先の一番上の旧起動ファイル等の削除・残存確認（Windows）。
# cmd の for ワイルドカードは隠し／システム属性のファイルに一致せず、
# 読み取り専用や使用中の場合も静かに残るため、PowerShell の
# Get-ChildItem -Force（隠し含む）＋Remove-Item -Recurse -Force で
# 消し、消した／消せなかった絶対パスを表示する。配置先に加え、
# 紛らわしい %APPDATA%\\GolfSwingAnalyzer-relay の一番上も掃除する
# （2026-12-21 21:58「まだ残っています」再々報告への対処）。
_WIN_OLD_TOP_FILTER = (
    "$_.Name -like '*中継を起動*' -or "
    "$_.Name -like '*ショートカットを作成*' -or "
    "$_.Name -like '*アイコンを作成*'"
)
_WIN_OLD_TOP_DIRS = (
    "$dirs = @($env:INSTALL_DIR); "
    "if ($env:APPDATA) { $dirs += (Join-Path $env:APPDATA "
    "'GolfSwingAnalyzer-relay') }; "
)
WIN_CLEAN_OLD_TOP = (
    'powershell -NoProfile -ExecutionPolicy Bypass -Command '
    '"[Console]::OutputEncoding=[Text.Encoding]::GetEncoding(932); '
    + _WIN_OLD_TOP_DIRS
    + 'foreach ($d in $dirs) { if (Test-Path -LiteralPath $d) { '
    'Get-ChildItem -LiteralPath $d -Force | Where-Object { '
    + _WIN_OLD_TOP_FILTER
    + ' } | ForEach-Object { $p = $_.FullName; '
    "Write-Host ('削除します: ' + $p); "
    'try { Remove-Item -LiteralPath $p -Recurse -Force '
    '-ErrorAction Stop; '
    "Write-Host ('削除しました: ' + $p) } "
    "catch { Write-Host ('警告: 削除できませんでした: ' + $p + "
    "' / ' + $_.Exception.Message) } } } }\""
)
WIN_VERIFY_OLD_TOP = (
    'powershell -NoProfile -ExecutionPolicy Bypass -Command '
    '"[Console]::OutputEncoding=[Text.Encoding]::GetEncoding(932); '
    + _WIN_OLD_TOP_DIRS
    + '$left = @(); foreach ($d in $dirs) { '
    'if (Test-Path -LiteralPath $d) { $left += @('
    'Get-ChildItem -LiteralPath $d -Force | Where-Object { '
    + _WIN_OLD_TOP_FILTER
    + ' }) } }; foreach ($x in $left) { '
    "Write-Host ('残っています: ' + $x.FullName) }; "
    'if ($left.Count -gt 0) { exit 10 }; exit 0"'
)


def windows_installer():
    """Windowsインストーラー（配置＋デスクトップ/スタートメニュー）。

    一式を %LOCALAPPDATA%\\GolfSwingAnalyzer-relay へ配置し
    （exe/ とHTMLとインストーラー／アンインストーラー。更新時は旧版HTMLと、exe/ 内で
    新版に無いファイルを削除するが、録画 recordings は残す）、
    絶対パスで配置先 exe\\start-relay.bat を指すショートカット
    「GSwingAnalyzer」（アイコン付き）を
    デスクトップとスタートメニューに作る。配置先に
    アンインストーラー.bat も置く。Python・ffmpegは同梱のまま。
    """
    return """@echo off
chcp 932 >nul
rem GolfSwingAnalyzer 中継プログラム インストーラー（Windows）
rem 一式を %LOCALAPPDATA%\\GolfSwingAnalyzer-relay へ配置し、
rem デスクトップとスタートメニューにショートカットを作成します。
rem 更新時は旧版HTMLと exe 内の不要ファイルを削除しますが、録画は残します。
rem Python と ffmpeg は同梱されているため、別途インストールは不要です。
rem 中継プログラムが起動中の場合は、安全に終了させてから配置します
rem （起動したままだと配置先の python.exe / ffmpeg.exe が使用中で
rem   配置に失敗するため。2026-12-21 報告への対処）。
rem 失敗した場合は理由と詳細ログを表示し、ウインドウを閉じません。
rem 確認なしで進める場合: インストーラー.bat /y
setlocal EnableExtensions
set "ASSUME_YES=0"
if /i "%~1"=="/y" set "ASSUME_YES=1"
if /i "%~1"=="--yes" set "ASSUME_YES=1"
set "SOURCE_DIR=%~dp0"
if "%SOURCE_DIR:~-1%"=="\\" set "SOURCE_DIR=%SOURCE_DIR:~0,-1%"
set "INSTALL_DIR=%LOCALAPPDATA%\\GolfSwingAnalyzer-relay"
set "LINKNAME=GSwingAnalyzer.lnk"
set "LOG_FILE=%TEMP%\\GolfSwingAnalyzer-installer.log"
set "FAIL_STEP="
set "FAIL_CODE="
echo ============================================================
echo GolfSwingAnalyzer 中継プログラム インストーラー（Windows）
echo インストーラー版: __RELAY_VERSION__
echo このインストーラーの場所: %SOURCE_DIR%
echo 配置先（絶対パス）: %INSTALL_DIR%
echo ============================================================
echo デスクトップとスタートメニューにショートカット「GSwingAnalyzer」を作成します。旧名「GolfSwingAnalyzer中継を起動」のショートカットは削除します。
echo 更新の場合は、旧版HTMLと exe 内の不要ファイルを削除します。録画は削除しません。
echo Python と ffmpeg は同梱されているため、別途インストールは不要です。
if /i "%SOURCE_DIR%"=="%INSTALL_DIR%" echo 注意: 配置先の中のインストーラーを実行しています。新しい版へ更新する場合は、新しいZIPを展開したフォルダーのインストーラー（版表示が新しいもの）を実行してください。
echo.
rem 配置先の一番上の旧起動ファイル等は、インストール確認の前に消す。
rem 確認で中止した場合や途中で失敗した場合でも残らないようにするため
rem （2026-12-21 21:58 再々報告への対処）。ZIP展開フォルダーは触らない。
echo 【配置先の旧ファイル削除】%INSTALL_DIR% の一番上を確認しています。
__WIN_CLEAN_OLD_TOP__
echo.
if not exist "%SOURCE_DIR%\\exe\\start-relay.bat" (
  echo exe\\start-relay.bat が見つかりません。
  echo ZIPを展開したフォルダーの構成（exe フォルダーとこのファイルが並んでいる形）のまま使ってください。
  pause
  exit /b 1
)
if "%ASSUME_YES%"=="1" goto confirmed
set "ANSWER="
set /p "ANSWER=この内容でインストールしますか? [Y/n] "
if /i "%ANSWER%"=="n" goto declined
if /i "%ANSWER%"=="no" goto declined
:confirmed
rem 配置を始める前に、配置先の旧起動ファイル等を先に消しておく。
rem 配置の途中で失敗・終了すると後半の削除まで届かず残るため
rem （2026-12-21 21:48 再報告への対処）。ZIP展開フォルダーは触らない。
__WIN_CLEAN_OLD_TOP__
if /i "%SOURCE_DIR%"=="%INSTALL_DIR%" goto already_placed
rem 削除を始める前に、配置元の一式がそろっているか確認する
rem （欠けた配置元で配置先を掃除して壊さないため）
set "NEW_HTML_NAME="
for %%F in ("%SOURCE_DIR%\\GolfSwingAnalyzer.*withRelay.html") do call :pick_new_html "%%~nxF"
if not defined NEW_HTML_NAME goto source_incomplete
if not exist "%SOURCE_DIR%\\exe\\bin\\ffmpeg.exe" goto source_incomplete
if not exist "%SOURCE_DIR%\\exe\\python\\windows\\python.exe" goto source_incomplete
echo GolfSwingAnalyzer installer log > "%LOG_FILE%"
echo source: %SOURCE_DIR% >> "%LOG_FILE%"
echo install: %INSTALL_DIR% >> "%LOG_FILE%"
rem 中継プログラムが起動中か確認する。起動したままだと配置先の
rem python.exe / ffmpeg.exe が使用中で配置に失敗する
rem （2026-12-21「ファイルを配置できませんでした」報告）。
rem 安全に終了させる場合は、録画中なら停止・変換してから終了する
rem （中継プログラムの「すべて終了」と同じ処理）。
powershell -NoProfile -ExecutionPolicy Bypass -Command "[Console]::OutputEncoding=[Text.Encoding]::GetEncoding(932); try { $s = Invoke-RestMethod -Uri 'http://127.0.0.1:8765/status' -TimeoutSec 2; Write-Host ('relay version: ' + $s.version + ' phase: ' + $s.phase); exit 10 } catch { exit 0 }"
set "RELAY_RUNNING=%ERRORLEVEL%"
if not "%RELAY_RUNNING%"=="10" goto relay_not_running
echo.
echo 中継プログラムが起動中です。このままでは配置先のファイルが
echo 使用中で、配置に失敗する場合があります。
echo 安全に終了させてから配置できます。
echo （録画中なら停止・変換してから終了します）
if "%ASSUME_YES%"=="1" goto stop_relay
set "ANSWER="
set /p "ANSWER=中継プログラムを安全に終了させて、インストールを続けますか? [Y/n] "
if /i "%ANSWER%"=="n" goto relay_still_running
if /i "%ANSWER%"=="no" goto relay_still_running
:stop_relay
echo 中継プログラムを終了しています。変換中の場合は終わるまで待ちます。
powershell -NoProfile -ExecutionPolicy Bypass -Command "[Console]::OutputEncoding=[Text.Encoding]::GetEncoding(932); try { Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:8765/shutdown' -Body '{}' -ContentType 'application/json' -TimeoutSec 5 | Out-Null } catch {}; $deadline = (Get-Date).AddSeconds(180); while ((Get-Date) -lt $deadline) { try { Invoke-RestMethod -Uri 'http://127.0.0.1:8765/status' -TimeoutSec 1 | Out-Null; Write-Host -NoNewline '.'; Start-Sleep -Milliseconds 500 } catch { Write-Host ''; exit 0 } }; Write-Host ''; exit 1"
if errorlevel 1 goto relay_still_running
echo 中継プログラムが終了しました。
:relay_not_running
rem ポートに応答しなくても、配置先の実行ファイルが使用中なら
rem 配置に失敗するため、配置先から起動中のプロセスも確認する
powershell -NoProfile -ExecutionPolicy Bypass -Command "[Console]::OutputEncoding=[Text.Encoding]::GetEncoding(932); $p = Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.ToLower().StartsWith($env:INSTALL_DIR.ToLower()) }; if ($p) { $p | ForEach-Object { Write-Host ('running: ' + $_.Name + ' PID ' + $_.ProcessId) }; exit 10 }; exit 0"
if errorlevel 10 goto install_dir_in_use
if not exist "%INSTALL_DIR%\\exe\\recordings" mkdir "%INSTALL_DIR%\\exe\\recordings"
if not exist "%INSTALL_DIR%\\exe\\recordings" (
  set "FAIL_STEP=配置先フォルダーの作成"
  set "FAIL_CODE=-"
  goto copy_failed
)
rem exe 一式を配置し、新版に無いファイルは削除する。
rem 録画 recordings は名前と配置元・配置先の両パスで除外するため、
rem /PURGE の対象にならず残る（Microsoft の robocopy 例で、
rem /XD に配置先パスを指定すると削除から除外される）。
rem /MIR ではなく /E /PURGE を使い、配置先フォルダーの
rem セキュリティ設定を上書きしない。
rem 配置は時間がかかるため、終わるまで点と進行率（約%%）を表示し続けて
rem 作業が進んでいることが分かるようにする（2026-12-21 依頼）。
rem 点はASCIIの '.' だけを使い、932でも文字化けしない。
rem 進行率は配置先の容量が配置元へ近づく割合からの概算。
echo 配置しています。点が増えている間は作業が進んでいます。
powershell -NoProfile -ExecutionPolicy Bypass -Command "[Console]::OutputEncoding=[Text.Encoding]::GetEncoding(932); $src=$env:SOURCE_DIR+'\\exe'; $dst=$env:INSTALL_DIR+'\\exe'; $total=(Get-ChildItem -LiteralPath $src -Recurse -File | Where-Object { $_.FullName -notlike ($src+'\\recordings\\*') } | Measure-Object Length -Sum).Sum; if (-not $total) { $total=1 }; $initial=0; if (Test-Path -LiteralPath $dst) { $initial=(Get-ChildItem -LiteralPath $dst -Recurse -File | Where-Object { $_.FullName -notlike ($dst+'\\recordings\\*') } | Measure-Object Length -Sum).Sum; if (-not $initial) { $initial=0 } }; $q=[char]34; $a=$q+$src+$q+' '+$q+$dst+$q+' /E /PURGE /XD recordings '+$q+$src+'\\recordings'+$q+' '+$q+$dst+'\\recordings'+$q+' /R:3 /W:1 /NFL /NDL /NJH /NJS /NP /LOG+:'+$q+$env:LOG_FILE+$q; $p=Start-Process -FilePath 'robocopy.exe' -ArgumentList $a -NoNewWindow -PassThru; $dots=''; while (-not $p.HasExited) { $dots=$dots+'.'; $cur=0; if (Test-Path -LiteralPath $dst) { $cur=(Get-ChildItem -LiteralPath $dst -Recurse -File -ErrorAction SilentlyContinue | Where-Object { $_.FullName -notlike ($dst+'\\recordings\\*') } | Measure-Object Length -Sum).Sum; if (-not $cur) { $cur=0 } }; if ($total -gt $initial) { $pct=[int](($cur-$initial)*100/($total-$initial)) } else { $pct=[int]($cur*100/$total) }; if ($pct -gt 99) { $pct=99 }; if ($pct -lt 0) { $pct=0 }; Write-Host -NoNewline ('`r配置中 '+$dots+' 約'+$pct+'%%   '); Start-Sleep -Seconds 1; $p.Refresh() }; Write-Host ('`r配置中 '+$dots+' 100%% 完了   '); exit $p.ExitCode"
set "RC=%ERRORLEVEL%"
if %RC% GEQ 8 (
  set "FAIL_STEP=exe一式の配置"
  set "FAIL_CODE=%RC%"
  goto copy_failed
)
rem 配置元側で録画していた分は、配置先の既存ファイルを上書きせずに移す
rem （/XC /XN /XO で配置先に既にあるものは触らず、新規分だけコピー）
if exist "%SOURCE_DIR%\\exe\\recordings" powershell -NoProfile -ExecutionPolicy Bypass -Command "[Console]::OutputEncoding=[Text.Encoding]::GetEncoding(932); $q=[char]34; $a=$q+$env:SOURCE_DIR+'\\exe\\recordings'+$q+' '+$q+$env:INSTALL_DIR+'\\exe\\recordings'+$q+' /E /XC /XN /XO /R:3 /W:1 /NFL /NDL /NJH /NJS /NP /LOG+:'+$q+$env:LOG_FILE+$q; Write-Host -NoNewline '録画を移しています '; $p=Start-Process -FilePath 'robocopy.exe' -ArgumentList $a -NoNewWindow -PassThru; while (-not $p.HasExited) { Write-Host -NoNewline '.'; Start-Sleep -Milliseconds 500; $p.Refresh() }; Write-Host ' 完了'; exit $p.ExitCode"
set "RC=%ERRORLEVEL%"
if %RC% GEQ 8 (
  set "FAIL_STEP=録画の配置先への移動"
  set "FAIL_CODE=%RC%"
  goto copy_failed
)
rem 旧版HTMLを削除してから新版HTMLを置く（新版と同じ名前は消さない）
for %%F in ("%INSTALL_DIR%\\GolfSwingAnalyzer.*withRelay.html") do if /i not "%%~nxF"=="%NEW_HTML_NAME%" del /q "%%~F" >nul 2>nul
powershell -NoProfile -ExecutionPolicy Bypass -Command "[Console]::OutputEncoding=[Text.Encoding]::GetEncoding(932); $q=[char]34; $a='/c copy /y '+$q+$env:SOURCE_DIR+'\\'+$env:NEW_HTML_NAME+$q+' '+$q+$env:INSTALL_DIR+'\\'+$q+' >nul'; Write-Host -NoNewline '本体HTMLを配置しています '; $p=Start-Process -FilePath 'cmd.exe' -ArgumentList $a -NoNewWindow -PassThru; while (-not $p.HasExited) { Write-Host -NoNewline '.'; Start-Sleep -Milliseconds 500; $p.Refresh() }; Write-Host ' 完了'; exit $p.ExitCode"
set "RC=%ERRORLEVEL%"
if not "%RC%"=="0" (
  set "FAIL_STEP=本体HTMLの配置"
  set "FAIL_CODE=%RC%"
  goto copy_failed
)
if not exist "%INSTALL_DIR%\\%NEW_HTML_NAME%" (
  set "FAIL_STEP=本体HTMLの配置確認"
  set "FAIL_CODE=-"
  goto copy_failed
)
set "OLD_HTML_LEFT=0"
for %%F in ("%INSTALL_DIR%\\GolfSwingAnalyzer.*withRelay.html") do if /i not "%%~nxF"=="%NEW_HTML_NAME%" set "OLD_HTML_LEFT=1"
if "%OLD_HTML_LEFT%"=="1" echo 警告: 旧版HTMLを削除できませんでした。配置先の GolfSwingAnalyzer.*withRelay.html を確認してください。
rem インストーラーとアンインストーラーだけを配置先の一番上へ置く。
rem 起動ファイルとデスクトップ作成ファイルは、配置先にも
rem ZIP展開直後の一番上にも置かない（2026-12-21 依頼）。
for %%F in ("インストーラー.bat" "アンインストーラー.bat") do if exist "%SOURCE_DIR%\\%%~F" copy /y "%SOURCE_DIR%\\%%~F" "%INSTALL_DIR%\\" >nul
echo 配置しました: %INSTALL_DIR%
echo 旧版ファイルは掃除しました。録画は残しています。
echo 展開したZIPとフォルダーは、もう不要なので削除してかまいません。
goto make_shortcuts
:already_placed
echo 既に配置先で実行されているため、配置と掃除を省略します。
echo 新しい版へ更新する場合は、新しいZIPを展開したフォルダーのインストーラーを実行してください。
:make_shortcuts
rem 旧版が配置先に置いた起動ファイルとデスクトップ作成ファイルを消す。
rem 拡張子や形式（.bat / .lnk / フォルダー等）が旧版と違っても残らないよう、
rem 名前の一部でまとめて消し、残っていないか確認する
rem （2026-12-21「まだ配置先の一番上に残っています」報告への対処）。
__WIN_CLEAN_OLD_TOP__
__WIN_VERIFY_OLD_TOP__
set "OLD_TOP_LEFT=0"
if errorlevel 10 set "OLD_TOP_LEFT=1"
echo ============================================================
echo 【配置先の確認】配置先（絶対パス）: %INSTALL_DIR%
echo 配置先の一番上にあるもの:
dir /b /a "%INSTALL_DIR%"
if "%OLD_TOP_LEFT%"=="1" echo 【警告】配置先の一番上に旧版の起動ファイル等が残っています。上の「残っています:」の絶対パスを確認してください。
if "%OLD_TOP_LEFT%"=="0" echo 【確認】配置先の一番上に「GolfSwingAnalyzer中継を起動」と「デスクトップにショートカットを作成」は残っていません。
if /i not "%SOURCE_DIR%"=="%INSTALL_DIR%" echo ZIPを展開したフォルダー（%SOURCE_DIR%）は配置先ではありません。配置先は上の %INSTALL_DIR% です。展開したZIPとフォルダーは削除してかまいません。
echo ============================================================
set "TARGET=%INSTALL_DIR%\\exe\\start-relay.bat"
set "WORKDIR=%INSTALL_DIR%\\exe"
rem アイコンは版入りのファイル名にする。同じパス・同じショートカット名の
rem 上書きでは Windows のアイコンキャッシュが古い絵柄を出し続けるため
rem （2026-12-22「windowsでのアイコンが古いままです」報告への対処）。
set "ICON=%INSTALL_DIR%\\exe\\GSwingAnalyzer-__RELAY_VERSION__.ico"
if not exist "%ICON%" set "ICON=%INSTALL_DIR%\\exe\\start-relay.ico"
echo ショートカットのアイコン: %ICON%
rem 旧名のショートカットを掃除する（2026-12-22 依頼で「GSwingAnalyzer」に変更）
powershell -NoProfile -ExecutionPolicy Bypass -Command "[Console]::OutputEncoding=[Text.Encoding]::GetEncoding(932); foreach ($d in @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs'))) { $p = Join-Path $d 'GolfSwingAnalyzer中継を起動.lnk'; if (Test-Path $p) { Remove-Item $p -Force; Write-Host ('旧名のショートカットを削除しました: ' + $p) } }"
powershell -NoProfile -ExecutionPolicy Bypass -Command "[Console]::OutputEncoding=[Text.Encoding]::GetEncoding(932); $ws = New-Object -ComObject WScript.Shell; $ok = $true; foreach ($d in @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs'))) { $p = Join-Path $d $env:LINKNAME; if (Test-Path $p) { Remove-Item $p -Force }; $s = $ws.CreateShortcut($p); $s.TargetPath = $env:TARGET; $s.WorkingDirectory = $env:WORKDIR; if (Test-Path $env:ICON) { $s.IconLocation = $env:ICON + ',0' }; $s.Description = 'GolfSwingAnalyzer relay (start-relay)'; $s.Save(); if (Test-Path $p) { Write-Host ('shortcut: ' + $p) } else { $ok = $false } }; if ($ok) { exit 0 } else { exit 1 }"
set "SHORTCUT_RESULT=%ERRORLEVEL%"
if not "%SHORTCUT_RESULT%"=="0" echo 警告: ショートカットを作成できませんでした。上の表示が理由です。配置先の exe\\start-relay.bat から起動してください。
if "%SHORTCUT_RESULT%"=="0" echo デスクトップとスタートメニューにショートカットを作成しました。
rem アンインストーラーは配置先の一番上に置かれている
rem （配置元から複製済み）。スタートメニューにも削除用ショートカットを作り、
rem Windowsの「インストールされているアプリ」へ登録する
set "UNINSTALLER=%INSTALL_DIR%\\アンインストーラー.bat"
powershell -NoProfile -ExecutionPolicy Bypass -Command "[Console]::OutputEncoding=[Text.Encoding]::GetEncoding(932); $ws = New-Object -ComObject WScript.Shell; $d = [Environment]::GetFolderPath('Programs'); $p = Join-Path $d 'GolfSwingAnalyzer中継 アンインストール.lnk'; if (Test-Path $p) { Remove-Item $p -Force }; $s = $ws.CreateShortcut($p); $s.TargetPath = $env:UNINSTALLER; $s.WorkingDirectory = $env:INSTALL_DIR; if (Test-Path $env:ICON) { $s.IconLocation = $env:ICON + ',0' }; $s.Description = 'Uninstall GolfSwingAnalyzer relay'; $s.Save(); if (Test-Path $p) { exit 0 } else { exit 1 }"
if errorlevel 1 echo 警告: スタートメニューのアンインストール用ショートカットを作成できませんでした。
rem アイコンキャッシュに古い絵柄が残らないよう、シェルへ変更を通知する
powershell -NoProfile -ExecutionPolicy Bypass -Command "[Console]::OutputEncoding=[Text.Encoding]::GetEncoding(932); try { Add-Type -Namespace GSA -Name Shell -MemberDefinition '[DllImport(\"shell32.dll\")] public static extern void SHChangeNotify(int e, int f, IntPtr a, IntPtr b);'; [GSA.Shell]::SHChangeNotify(0x08000000, 0x2000, [IntPtr]::Zero, [IntPtr]::Zero) } catch { }"
if exist "%SystemRoot%\\System32\\ie4uinit.exe" "%SystemRoot%\\System32\\ie4uinit.exe" -show
reg add "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\GolfSwingAnalyzerRelay" /v DisplayName /t REG_SZ /d "GolfSwingAnalyzer 中継プログラム" /f >nul
reg add "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\GolfSwingAnalyzerRelay" /v DisplayVersion /t REG_SZ /d "__RELAY_VERSION__" /f >nul
reg add "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\GolfSwingAnalyzerRelay" /v InstallLocation /t REG_SZ /d "%INSTALL_DIR%" /f >nul
reg add "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\GolfSwingAnalyzerRelay" /v DisplayIcon /t REG_SZ /d "%ICON%,0" /f >nul
reg add "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\GolfSwingAnalyzerRelay" /v UninstallString /t REG_SZ /d "\\"%INSTALL_DIR%\\アンインストーラー.bat\\"" /f >nul
reg add "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\GolfSwingAnalyzerRelay" /v NoModify /t REG_DWORD /d 1 /f >nul
reg add "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\GolfSwingAnalyzerRelay" /v NoRepair /t REG_DWORD /d 1 /f >nul
echo 削除する場合は、配置先の「アンインストーラー.bat」、スタートメニューの
echo 「GolfSwingAnalyzer中継 アンインストール」、またはWindowsの
echo 「インストールされているアプリ」から行えます。
echo.
echo 同梱ファイル（Python と ffmpeg）を確認します。
rem start-relay.bat は chcp 65001 でコンソールのコードページを変える。
rem コードページはコンソール全体の属性で、別プロセスで呼んでも
rem 戻らないため、戻った直後に 932 へ戻してから表示する
rem （戻さないと以降の日本語表示が文字化けする）。
cmd /c ""%INSTALL_DIR%\\exe\\start-relay.bat" --setup"
set "TOOLS_RESULT=%ERRORLEVEL%"
chcp 932 >nul
echo.
if "%TOOLS_RESULT%"=="0" echo インストールが完了しました。
if not "%TOOLS_RESULT%"=="0" echo 配置は完了しましたが、同梱ファイルの確認で不足がありました。一式を展開し直してください。
echo 次回からはデスクトップの「GSwingAnalyzer」ショートカットをダブルクリックすると起動できます。
echo.
if not "%SHORTCUT_RESULT%"=="0" echo ショートカット作成の警告を確認してください。何かキーを押すと続けます。
if not "%SHORTCUT_RESULT%"=="0" pause >nul
if "%OLD_TOP_LEFT%"=="1" echo 【警告】配置先に旧版の起動ファイル等が残っています。上の表示を確認してください。何かキーを押すと続けます。
if "%OLD_TOP_LEFT%"=="1" pause >nul
rem インストーラーの最後に起動するかどうかは聞かない（2026-12-22 依頼）。
rem 起動はデスクトップの「GSwingAnalyzer」ショートカットから行う。
echo 終了します。
exit /b 0
:declined
echo インストールを行いませんでした（配置先の旧起動ファイル等の削除を除く）。
pause
exit /b 1
:relay_still_running
echo.
echo 中継プログラムが起動中のため、インストールを行いませんでした。
echo 配置は行っていません（配置先の旧起動ファイル等の削除を除く）。
echo GolfSwingAnalyzer の「すべて終了」で中継プログラムを終了してから、
echo このインストーラーをもう一度ダブルクリックしてください。
echo このウインドウは閉じずに残しています。
pause
exit /b 1
:install_dir_in_use
echo.
echo 配置先のファイルが使用中のため、インストールを行いませんでした。
echo 配置は行っていません（配置先の旧起動ファイル等の削除を除く）。
echo 上に表示されたプログラム（中継プログラムの python.exe 等）を
echo 終了してから、このインストーラーをもう一度ダブルクリックしてください。
echo このウインドウは閉じずに残しています。
pause
exit /b 1
:copy_failed
chcp 932 >nul
echo.
echo ファイルを配置できませんでした。
if defined FAIL_STEP echo 失敗した処理: %FAIL_STEP%（終了コード %FAIL_CODE%）
echo 中継プログラムが起動中の場合は、「すべて終了」で終了してから再実行してください。
echo 詳細ログ: %LOG_FILE%
echo ---- 詳細ログ ----
if exist "%LOG_FILE%" type "%LOG_FILE%"
echo ---- ここまで ----
echo このウインドウは閉じずに残しています。上の表示が理由です。
pause
exit /b 1
:source_incomplete
echo 配置元の一式がそろっていません。配置は行っていません（配置先の旧起動ファイル等の削除を除く）。
echo 新しいZIPを新しい空のフォルダーへ展開し直してから実行してください。
pause
exit /b 1
:pick_new_html
rem 配置元に複数ある場合は、名前（版）が一番新しいHTMLを新版とする
if "%~1" GTR "%NEW_HTML_NAME%" set "NEW_HTML_NAME=%~1"
exit /b
""".replace("__RELAY_VERSION__", relay_version()) \
        .replace("__WIN_CLEAN_OLD_TOP__", WIN_CLEAN_OLD_TOP) \
        .replace("__WIN_VERIFY_OLD_TOP__", WIN_VERIFY_OLD_TOP)



# Mac用 .command 共通: 正常終了したらターミナルウインドウも閉じる。
# エラー終了時は理由を読めるよう、Enter待ちしてウインドウを残す。
# ユーザーがキャンセルした場合（GSA_USER_CANCEL=1）はエラー扱いで
# Enter待ち＋ウインドウ残しにせず、正常終了として閉じる。
# 閉じ方の詳細は下の MAC_CLOSE_SNIPPET 内のコメントを参照
# （2026-12-21 22:08 アンインストーラーのウインドウが残る報告への対処）。
# 必ず raw 文字列（r"""）にすること。非 raw だと行末の \ と \" が
# Python に食われ、生成スクリプトの osascript 引数から引用符が消えて
# AppleScript が壊れ、ウインドウが閉じない（2026-12-21 22:18/22:20
# インストーラー／アンインストーラーのスクリーンショットで確認。
# start-relay.command 側は make-embedded.py の raw 文字列のため無事で、
# 中継プログラムのターミナルだけ閉じていた）。
MAC_CLOSE_SNIPPET = r"""# 正常終了したら、このスクリプトを開いたターミナルウインドウも閉じる。
# エラー終了時は理由を読めるよう、Enter待ちしてウインドウを残す。
GSA_TTY="$(tty 2>/dev/null || true)"
case "$GSA_TTY" in /dev/*) ;; *) GSA_TTY="" ;; esac
case "${TERM_PROGRAM:-}" in
    iTerm.app) GSA_TERM_APP="iTerm2" ;;
    Apple_Terminal) GSA_TERM_APP="Terminal" ;;
    *) GSA_TERM_APP="" ;;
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
gsa_lookup_window_id() {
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
gsa_close_terminal() {
    if [ "${GSA_KEEP_TERMINAL:-0}" = "1" ]; then return 0; fi
    if [ -z "${GSA_TTY:-}" ]; then return 0; fi
    gsa_win_id=""
    if [ -n "${GSA_TERM_APP:-}" ]; then
        gsa_win_id="$(gsa_lookup_window_id "$GSA_TERM_APP" "$GSA_TTY")"
    else
        # TERM_PROGRAM が無い場合も、ttyが一致するタブ／セッションが
        # 実在するアプリだけを対象にする（無関係なウインドウは閉じない）。
        for gsa_app in Terminal iTerm2; do
            gsa_win_id="$(gsa_lookup_window_id "$gsa_app" "$GSA_TTY")"
            if [ -n "$gsa_win_id" ]; then
                GSA_TERM_APP="$gsa_app"
                break
            fi
        done
    fi
    case "$gsa_win_id" in
        ''|*[!0-9]*) gsa_win_id="" ;;
    esac
    if [ -z "${GSA_TERM_APP:-}" ]; then return 0; fi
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
    ' sh "$GSA_TTY" "$GSA_TERM_APP" "$gsa_win_id" </dev/null >/dev/null 2>&1 &
}
gsa_pause_on_error() {
    gsa_rc=$?
    if [ "$gsa_rc" -ne 0 ] && [ "${GSA_USER_CANCEL:-0}" = "1" ]; then
        gsa_close_terminal
        return 0
    fi
    if [ "$gsa_rc" -ne 0 ] && [ "${ASSUME_YES:-0}" != "1" ] && [ "${GSA_KEEP_TERMINAL:-0}" != "1" ]; then
        echo ""
        read -r -p "エラーで終了しました。Enter キーを押すと閉じます。"
    fi
}
trap gsa_pause_on_error EXIT
"""

def mac_script(text):
    return text.replace("__GSA_CLOSE_SNIPPET__", MAC_CLOSE_SNIPPET.rstrip("\n"))


def mac_top_entries():
    """Mac: 一番上にはインストーラーとアンインストーラーだけ置く。

    起動ファイル「GolfSwingAnalyzer中継を起動.command」と
    「デスクトップにアイコンを作成.command」は置かない
    （2026-12-21 依頼）。デスクトップアイコンは
    インストーラーが作成し、インストールせずに使う場合は
    exe/start-relay.command をダブルクリックする。
    """
    return [
        (mac_script(mac_installer()).encode("utf-8"), "インストーラー.command",
         0o100755),
        (mac_script(mac_uninstaller()).encode("utf-8"), "アンインストーラー.command",
         0o100755),
    ]


def mac_installer():
    """Macインストーラー（配置＋デスクトップアイコン）。

    一式を ~/Applications/GolfSwingAnalyzer-relay へ配置し
    （exe/ とHTMLとインストーラー／アンインストーラー。更新時は旧版HTMLと、exe/ 内で
    新版に無いファイルを削除するが、録画 recordings は残す）、
    絶対パスで配置先 exe/start-relay.command を開くアイコン
    「GSwingAnalyzer.app」（絵柄付き）を
    デスクトップに作る。配置先にアンインストーラー.command も置く。
    Python・ffmpegは同梱のまま。
    """
    return """#!/bin/bash
__GSA_CLOSE_SNIPPET__
# 配置先から実行された場合、配置の途中で自分自身が上書きされても
# 最後まで読めるよう、一時コピーから実行し直す（bash はスクリプトを
# 少しずつ読むため、上書き・削除されると末尾の終了処理が読めない）。
if [ "${GSA_REEXEC:-0}" != "1" ] && [ -f "$0" ]; then
    GSA_SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd -P)"
    export GSA_SCRIPT_DIR
    gsa_tmp="$(mktemp "${TMPDIR:-/tmp}/gsa-installer.XXXXXX" 2>/dev/null || true)"
    if [ -n "$gsa_tmp" ] && cp "$0" "$gsa_tmp" 2>/dev/null; then
        GSA_REEXEC=1 exec /bin/bash "$gsa_tmp" "$@"
    fi
fi
# GolfSwingAnalyzer 中継プログラム インストーラー（Mac）
# 一式を ~/Applications/GolfSwingAnalyzer-relay へ配置し、
# デスクトップに起動アイコンを作成します。
# 更新時は旧版HTMLと exe 内の不要ファイルを削除しますが、録画は残します。
# Python と ffmpeg は同梱されているため、別途インストールは不要です。
# 確認なしで進める場合: ./インストーラー.command --yes
ASSUME_YES=0
for arg in "$@"; do
    case "$arg" in
        --yes|-y) ASSUME_YES=1 ;;
        *) echo "不明なオプションです: $arg"; exit 1 ;;
    esac
done
confirm() {
    if [ "$ASSUME_YES" -eq 1 ]; then return 0; fi
    printf '%s [Y/n] ' "$1"
    read -r answer || return 1
    case "$answer" in
        ""|[Yy]|[Yy][Ee][Ss]) return 0 ;;
        *) return 1 ;;
    esac
}
# 時間のかかる処理の間、点を表示し続けて作業が進んでいることが
# 分かるようにする（2026-12-21 依頼）。点はASCIIの '.' だけ。
run_with_dots() {
    label="$1"
    shift
    printf '%s ' "$label"
    "$@" &
    pid=$!
    while kill -0 "$pid" 2>/dev/null; do
        printf '.'
        sleep 0.5
    done
    wait "$pid"
    rc=$?
    printf ' 完了\n'
    return $rc
}
# 配置（rsync）は点に加えて進行率（約%）も表示する。
# 進行率は配置先の容量が配置元へ近づく割合からの概算。
run_rsync_with_percent() {
    src_dir="$1"
    dst_dir="$2"
    shift 2
    echo "配置しています。点が増えている間は作業が進んでいます。"
    total_kb=$(du -sk "$src_dir" 2>/dev/null | awk '{print $1}')
    if [ -d "$src_dir/recordings" ]; then
        rec_kb=$(du -sk "$src_dir/recordings" 2>/dev/null | awk '{print $1}')
        total_kb=$((total_kb - rec_kb))
    fi
    initial_kb=0
    if [ -d "$dst_dir" ]; then
        initial_kb=$(du -sk "$dst_dir" 2>/dev/null | awk '{print $1}')
        if [ -d "$dst_dir/recordings" ]; then
            rec_kb=$(du -sk "$dst_dir/recordings" 2>/dev/null | awk '{print $1}')
            initial_kb=$((initial_kb - rec_kb))
        fi
    fi
    "$@" &
    pid=$!
    dots=""
    while kill -0 "$pid" 2>/dev/null; do
        dots="$dots."
        cur_kb=0
        if [ -d "$dst_dir" ]; then
            cur_kb=$(du -sk "$dst_dir" 2>/dev/null | awk '{print $1}')
            if [ -d "$dst_dir/recordings" ]; then
                rec_kb=$(du -sk "$dst_dir/recordings" 2>/dev/null | awk '{print $1}')
                cur_kb=$((cur_kb - rec_kb))
            fi
        fi
        if [ "$total_kb" -gt "$initial_kb" ] 2>/dev/null; then
            pct=$(( (cur_kb - initial_kb) * 100 / (total_kb - initial_kb) ))
        elif [ "$total_kb" -gt 0 ] 2>/dev/null; then
            pct=$(( cur_kb * 100 / total_kb ))
        else
            pct=0
        fi
        if [ "$pct" -gt 99 ]; then pct=99; fi
        if [ "$pct" -lt 0 ]; then pct=0; fi
        printf '\r配置中 %s 約%s%%   ' "$dots" "$pct"
        sleep 1
    done
    wait "$pid"
    rc=$?
    if [ "$rc" -eq 0 ]; then
        printf '\r配置中 %s 100%% 完了   \n' "$dots"
    else
        printf '\n'
    fi
    return $rc
}
# 配置先の一番上に旧版が置いた起動ファイルとデスクトップ作成ファイルを消す。
# 削除は配置の後半だけでなく、インストール確認の直後にも行う。配置の途中で
# 失敗・終了すると後半の削除まで届かず、旧ファイルが残るため
# （2026-12-21 21:48「まだ配置先の一番上に残っています」再報告への対処）。
# 濁点を含まない名前の一部で照合し、.command / .app / エイリアス等
# 形式や濁点の分解形が違っても残らないようにする。
clean_old_top() {
    clean_dir="$1"
    [ -d "$clean_dir" ] || return 0
    # find で拾う（ドットで始まる隠しファイルや、配置先がシンボリック
    # リンクの場合も漏らさない）。読み取り専用の .app 等でも消せるよう
    # 先に書き込み権限を付け、消した／消せなかった絶対パスを表示する。
    find "$clean_dir/" -maxdepth 1 \
        \\( -name '*中継を起動*' -o -name '*にアイコンを作成*' \
           -o -name '*にショートカットを作成*' \\) -print0 2>/dev/null |
    while IFS= read -r -d '' f; do
        echo "削除します: $f"
        if [ ! -L "$f" ]; then
            chmod -R u+w "$f" 2>/dev/null || true
        fi
        if rm -rf "$f" 2>/dev/null; then
            echo "削除しました: $f"
        else
            echo "警告: 削除できませんでした: $f"
        fi
    done
}
# 配置先（と /Applications 側）の旧起動ファイル等が残っていないか確認し、
# 残っていれば絶対パスを表示して 1 を返す。
verify_old_top() {
    verify_left=0
    for verify_dir in "$INSTALL_DIR" "/Applications/GolfSwingAnalyzer-relay"; do
        [ -d "$verify_dir" ] || continue
        while IFS= read -r -d '' f; do
            echo "残っています: $f"
            verify_left=1
        done < <(find "$verify_dir/" -maxdepth 1 \
            \\( -name '*中継を起動*' -o -name '*にアイコンを作成*' \
               -o -name '*にショートカットを作成*' \\) -print0 2>/dev/null)
    done
    return $verify_left
}
SOURCE_DIR="${GSA_SCRIPT_DIR:-$(cd "$(dirname "$0")" && pwd -P)}"
INSTALL_DIR="$HOME/Applications/GolfSwingAnalyzer-relay"
APP="$HOME/Desktop/GSwingAnalyzer.app"
OLD_APP="$HOME/Desktop/GolfSwingAnalyzer中継を起動.app"
INSTALL_REAL="$INSTALL_DIR"
if [ -d "$INSTALL_DIR" ]; then
    INSTALL_REAL="$(cd "$INSTALL_DIR" && pwd -P)"
fi
echo "============================================================"
echo "GolfSwingAnalyzer 中継プログラム インストーラー（Mac）"
echo "インストーラー版: __RELAY_VERSION__"
echo "このインストーラーの場所: $SOURCE_DIR"
echo "配置先（絶対パス）: $INSTALL_DIR"
echo "============================================================"
echo "デスクトップに起動アイコン「GSwingAnalyzer」を作成します。旧名「GolfSwingAnalyzer中継を起動」のアイコンは削除します。"
echo "更新の場合は、旧版HTMLと exe 内の不要ファイルを削除します。録画は削除しません。"
echo "Python と ffmpeg は同梱されているため、別途インストールは不要です。"
if [ "$SOURCE_DIR" = "$INSTALL_DIR" ] || [ "$SOURCE_DIR" = "$INSTALL_REAL" ]; then
    echo "注意: 配置先の中のインストーラーを実行しています。新しい版へ更新する場合は、新しいZIPを展開したフォルダーのインストーラー（版表示が新しいもの）を実行してください。"
fi
echo ""
# 配置先（と、紛らわしい /Applications 側の同名フォルダー）の
# 旧起動ファイル等は、インストール確認の前に消す。確認で中止した
# 場合や途中で失敗した場合でも残らないようにするため
# （2026-12-21 21:58 再々報告への対処）。
# ZIP展開フォルダー自体はここでは触らない。
echo "【配置先の旧ファイル削除】$INSTALL_DIR の一番上を確認しています。"
clean_old_top "$INSTALL_DIR"
if [ "$INSTALL_DIR" != "/Applications/GolfSwingAnalyzer-relay" ]; then
    clean_old_top "/Applications/GolfSwingAnalyzer-relay"
fi
echo ""
if [ ! -f "$SOURCE_DIR/exe/start-relay.command" ]; then
    echo "exe/start-relay.command が見つかりません。"
    echo "ZIPを展開したフォルダーの構成（exe フォルダーとこのファイルが並んでいる形）のまま使ってください。"
    exit 1
fi
if ! confirm "この内容でインストールしますか?"; then
    echo "インストールを行いませんでした（配置先の旧起動ファイル等の削除を除く）。終了します。このターミナルは自動で閉じます。"
    GSA_USER_CANCEL=1
    exit 1
fi
if [ "$SOURCE_DIR" = "$INSTALL_DIR" ] || [ "$SOURCE_DIR" = "$INSTALL_REAL" ]; then
    echo "既に配置先で実行されているため、配置と掃除を省略します。"
    echo "新しい版へ更新する場合は、新しいZIPを展開したフォルダーのインストーラーを実行してください。"
else
    # 削除を始める前に、配置元の一式がそろっているか確認する
    # （欠けた配置元で配置先を掃除して壊さないため）。
    # 配置元にHTMLが複数ある場合は、名前（版）が一番新しいものを新版とする。
    NEW_HTML_NAME=""
    for f in "$SOURCE_DIR"/GolfSwingAnalyzer.*withRelay.html; do
        [ -f "$f" ] || continue
        name="$(basename "$f")"
        if [ -z "$NEW_HTML_NAME" ] || [[ "$name" > "$NEW_HTML_NAME" ]]; then
            NEW_HTML_NAME="$name"
        fi
    done
    if [ -z "$NEW_HTML_NAME" ] \\
        || [ ! -f "$SOURCE_DIR/exe/bin/ffmpeg-macos-arm64" ] \\
        || [ ! -f "$SOURCE_DIR/exe/bin/ffmpeg-macos-amd64" ] \\
        || [ ! -f "$SOURCE_DIR/exe/python/macos-arm64/bin/python3.12" ] \\
        || [ ! -f "$SOURCE_DIR/exe/python/macos-amd64/bin/python3.12" ] \\
        || [ ! -x /usr/bin/rsync ]; then
        echo "配置元の一式がそろっていません。配置は行っていません（配置先の旧起動ファイル等の削除を除く）。"
        echo "新しいZIPを新しい空のフォルダーへ展開し直してから実行してください。"
        exit 1
    fi
    mkdir -p "$INSTALL_DIR/exe/recordings" || {
        echo "配置先フォルダを作成できませんでした: $INSTALL_DIR"
        exit 1
    }
    # exe 一式を配置し、新版に無いファイルは削除する。
    # 録画 recordings は --exclude で除外するため --delete の対象に
    # ならず残る（--delete-excluded は付けない）。
    # 使うのは macOS 標準の /usr/bin/rsync（旧 rsync 2.6.9 系・
    # openrsync とも -a / --delete / --exclude に対応）だけ。
    run_rsync_with_percent "$SOURCE_DIR/exe" "$INSTALL_DIR/exe" /usr/bin/rsync -a --delete --exclude=/recordings/ \\
        "$SOURCE_DIR/exe/" "$INSTALL_DIR/exe/" || {
        echo "ファイルを配置できませんでした。"
        echo "中継プログラムが起動中の場合は終了してから再実行してください。"
        exit 1
    }
    # 配置元側で録画していた分は、配置先の既存ファイルを上書きせずに移す
    if [ -d "$SOURCE_DIR/exe/recordings" ]; then
        run_with_dots "録画を移しています" /usr/bin/rsync -a --ignore-existing \\
            "$SOURCE_DIR/exe/recordings/" "$INSTALL_DIR/exe/recordings/" || {
            echo "録画を配置先へ移せませんでした。"
            exit 1
        }
    fi
    # 旧版HTMLを削除してから新版HTMLを置く（新版と同じ名前は消さない）
    for f in "$INSTALL_DIR"/GolfSwingAnalyzer.*withRelay.html; do
        [ -f "$f" ] || continue
        if [ "$(basename "$f")" != "$NEW_HTML_NAME" ]; then
            rm -f "$f" || echo "警告: 旧版HTMLを削除できませんでした: $f"
        fi
    done
    run_with_dots "本体HTMLを配置しています" cp -f "$SOURCE_DIR/$NEW_HTML_NAME" "$INSTALL_DIR/" || {
        echo "HTMLを配置できませんでした: $NEW_HTML_NAME"
        exit 1
    }
    # インストーラーとアンインストーラーだけを配置先の一番上へ置く。
    # 起動ファイルとデスクトップ作成ファイルは、配置先にも
    # ZIP展開直後の一番上にも置かない（2026-12-21 依頼）。
    for name in "インストーラー.command" "アンインストーラー.command"; do
        [ -f "$SOURCE_DIR/$name" ] && cp -f "$SOURCE_DIR/$name" "$INSTALL_DIR/"
    done
    echo "配置しました: $INSTALL_DIR"
    echo "旧版ファイルは掃除しました。録画は残しています。"
    echo "展開したZIPとフォルダーは、もう不要なので削除してかまいません。"
fi
# 旧版が配置先に置いた起動ファイルとデスクトップ作成ファイルを消す。
# 拡張子や形式（.command / .app フォルダー等）や、濁点の分解形など
# ファイル名の表記が旧版と違っても残らないよう、濁点を含まない
# 名前の一部でまとめて消し、残っていないか確認する
# （2026-12-21「まだ配置先の一番上に残っています」報告への対処）。
clean_old_top "$INSTALL_DIR"
if [ "$INSTALL_DIR" != "/Applications/GolfSwingAnalyzer-relay" ]; then
    clean_old_top "/Applications/GolfSwingAnalyzer-relay"
fi
old_top_left=0
if ! verify_old_top; then
    old_top_left=1
fi
echo "============================================================"
echo "【配置先の確認】配置先（絶対パス）: $INSTALL_DIR"
echo "配置先の一番上にあるもの:"
ls -1A "$INSTALL_DIR" 2>/dev/null | sed 's/^/  /'
if [ "$old_top_left" -eq 1 ]; then
    echo "【警告】配置先の一番上に旧版の起動ファイル等が残っています。上の「残っています:」の絶対パスを確認してください。"
else
    echo "【確認】配置先の一番上に「GolfSwingAnalyzer中継を起動」と「デスクトップにアイコンを作成」は残っていません。"
fi
if [ "$SOURCE_DIR" != "$INSTALL_DIR" ] && [ "$SOURCE_DIR" != "$INSTALL_REAL" ]; then
    echo "ZIPを展開したフォルダー（$SOURCE_DIR）は配置先ではありません。"
    echo "配置先は上の $INSTALL_DIR です。展開したZIPとフォルダーは削除してかまいません。"
fi
echo "============================================================"
chmod +x "$INSTALL_DIR/exe/start-relay.command" \\
         "$INSTALL_DIR/インストーラー.command" \\
         "$INSTALL_DIR/アンインストーラー.command" 2>/dev/null || true
run_with_dots "検疫属性を外しています" xattr -dr com.apple.quarantine "$INSTALL_DIR" 2>/dev/null || true
# デスクトップに起動アイコン（.app）を作成する
TARGET="$INSTALL_DIR/exe/start-relay.command"
# 旧名のアイコンを掃除する（2026-12-22 依頼で「GSwingAnalyzer」に変更。
# 濁点の分解形など名前の表記が違っても残らないよう部分一致でも消す）
if [ -e "$OLD_APP" ] || [ -L "$OLD_APP" ]; then
    chmod -R u+w "$OLD_APP" 2>/dev/null || true
    rm -rf "$OLD_APP" && echo "旧名のアイコンを削除しました: $OLD_APP"
fi
find "$HOME/Desktop/" -maxdepth 1 -name '*中継を起動*' -print0 2>/dev/null |
while IFS= read -r -d '' old_app; do
    chmod -R u+w "$old_app" 2>/dev/null || true
    rm -rf "$old_app" && echo "旧名のアイコンを削除しました: $old_app"
done
mkdir -p "$HOME/Desktop" "$APP/Contents/MacOS" "$APP/Contents/Resources"
ESCAPED=$(printf "%s" "$TARGET" | sed "s/'/'\\\\''/g")
cat > "$APP/Contents/MacOS/GolfSwingAnalyzerRelay" <<EOF
#!/bin/bash
TARGET='$ESCAPED'
if [ ! -f "\\$TARGET" ]; then
    osascript -e 'display dialog "start-relay.command が見つかりません。インストーラー.command をもう一度ダブルクリックして作り直してください。" buttons {"OK"} default button 1 with icon caution with title "GSwingAnalyzer"' >/dev/null 2>&1
    exit 1
fi
xattr -d com.apple.quarantine "\\$TARGET" 2>/dev/null || true
chmod +x "\\$TARGET" 2>/dev/null || true
exec open -a Terminal "\\$TARGET"
EOF
chmod +x "$APP/Contents/MacOS/GolfSwingAnalyzerRelay"
cat > "$APP/Contents/Info.plist" <<'EOF'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>CFBundleName</key>
    <string>GSwingAnalyzer</string>
    <key>CFBundleDisplayName</key>
    <string>GSwingAnalyzer</string>
    <key>CFBundleIdentifier</key>
    <string>com.golfswinganalyzer.relay-launcher</string>
    <key>CFBundleExecutable</key>
    <string>GolfSwingAnalyzerRelay</string>
    <key>CFBundleIconFile</key>
    <string>AppIcon</string>
    <key>CFBundlePackageType</key>
    <string>APPL</string>
    <key>LSMinimumSystemVersion</key>
    <string>10.13</string>
    <key>NSHighResolutionCapable</key>
    <true/>
</dict>
</plist>
EOF
printf 'APPL????' > "$APP/Contents/PkgInfo"
if [ -f "$INSTALL_DIR/exe/start-relay.icns" ]; then
    cp "$INSTALL_DIR/exe/start-relay.icns" "$APP/Contents/Resources/AppIcon.icns"
fi
xattr -dr com.apple.quarantine "$APP" 2>/dev/null || true
touch "$APP"
echo "デスクトップに起動アイコンを作成しました。"
# アンインストーラーは配置先の一番上に置かれている（配置元から複製済み）
echo "削除する場合は、配置先の「アンインストーラー.command」をダブルクリックしてください。"
echo ""
echo "同梱ファイル（Python と ffmpeg）を確認します。"
"$INSTALL_DIR/exe/start-relay.command" --setup
TOOLS_RESULT=$?
echo ""
if [ "$TOOLS_RESULT" -eq 0 ]; then
    echo "インストールが完了しました。"
else
    echo "配置は完了しましたが、同梱ファイルの確認で不足がありました。一式を展開し直してください。"
fi
echo "次回からはデスクトップの「GSwingAnalyzer」アイコンをダブルクリックすると起動できます。"
echo ""
if [ "$old_top_left" -eq 1 ]; then
    echo "【警告】配置先に旧版の起動ファイル等が残っています。上の表示を確認してください。"
    exit 1
fi
# インストーラーの最後に起動するかどうかは聞かない（2026-12-22 依頼）。
# 起動はデスクトップの「GSwingAnalyzer」アイコンから行う。
if [ "$TOOLS_RESULT" -ne 0 ]; then
    exit 1
fi
echo "終了します。このターミナルは自動で閉じます。"
gsa_close_terminal
exit 0
""".replace("__RELAY_VERSION__", relay_version())


def mac_uninstaller():
    """Macアンインストーラー（ZIP最上段と配置先の両方に置く）。

    配置先 ~/Applications/GolfSwingAnalyzer-relay 一式（録画を含む）と
    デスクトップの起動アイコンを削除する。録画だけドキュメントへ
    退避して残す選択もできる。展開したフォルダー自体は削除しない。
    """
    return """#!/bin/bash
__GSA_CLOSE_SNIPPET__
# 配置先から実行された場合、アンインストールで自分自身が削除されても
# 最後まで読めるよう、一時コピーから実行し直す（bash はスクリプトを
# 少しずつ読むため、削除されると末尾の終了処理が読めず、
# ターミナルを閉じる処理まで届かない。2026-12-21 報告）。
if [ "${GSA_REEXEC:-0}" != "1" ] && [ -f "$0" ]; then
    gsa_tmp="$(mktemp "${TMPDIR:-/tmp}/gsa-uninstaller.XXXXXX" 2>/dev/null || true)"
    if [ -n "$gsa_tmp" ] && cp "$0" "$gsa_tmp" 2>/dev/null; then
        GSA_REEXEC=1 exec /bin/bash "$gsa_tmp" "$@"
    fi
fi
# GolfSwingAnalyzer 中継プログラム アンインストーラー（Mac）
# 配置先一式とデスクトップアイコンを削除します。録画を残す選択もできます。
# ZIPを展開したフォルダー自体は削除しません。
INSTALL_DIR="$HOME/Applications/GolfSwingAnalyzer-relay"
APP="$HOME/Desktop/GSwingAnalyzer.app"
OLD_APP="$HOME/Desktop/GolfSwingAnalyzer中継を起動.app"
KEEP_DIR="$HOME/Documents/GolfSwingAnalyzer-recordings"
echo "GolfSwingAnalyzer 中継プログラム アンインストーラー（Mac）"
echo ""
echo "次のものを削除します。"
echo "  配置先一式: $INSTALL_DIR"
echo "    （本体HTML、同梱Python・ffmpeg、中継プログラム、インストーラー、"
echo "      このアンインストーラー、録画 exe/recordings を含みます）"
echo "  デスクトップアイコン: $APP（旧名 $OLD_APP を含む）"
echo ""
echo "ZIPを展開したフォルダーと、ブラウザーに保存された"
echo "GolfSwingAnalyzerの設定は削除されません。"
echo ""
if [ ! -d "$INSTALL_DIR" ] && [ ! -d "$APP" ] && [ ! -e "$OLD_APP" ]; then
    echo "配置先もデスクトップアイコンも見つかりません。既に削除されているようです。"
    echo "終了します。このターミナルは自動で閉じます。"
    gsa_close_terminal
    exit 0
fi
if curl -s -m 1 "http://127.0.0.1:8765/status" >/dev/null 2>&1; then
    echo "注意: 中継プログラムが起動中の可能性があります（ポート8765）。"
    echo "先に「すべて終了」で終了してから実行することをお勧めします。"
    echo ""
fi
echo "削除の方法を選んでください。"
echo "  1: 録画も含めてすべて削除する"
echo "  2: 録画を $KEEP_DIR へ移してから削除する"
echo "  Enterのみ: 何もせず終了する"
printf '番号を入力してください [1/2] '
read -r choice
case "$choice" in
    1) ;;
    2)
        if [ -d "$INSTALL_DIR/exe/recordings" ]; then
            mkdir -p "$KEEP_DIR" || { echo "録画の退避先を作成できませんでした。何も削除していません。"; exit 1; }
            # 既にある同名ファイルは上書きしない
            cp -Rn "$INSTALL_DIR/exe/recordings/." "$KEEP_DIR/" 2>/dev/null
            echo "録画を移しました: $KEEP_DIR"
            echo "（同名ファイルが既にある場合は上書きしていません）"
        fi
        ;;
    *)
        echo "何も削除しませんでした。終了します。このターミナルは自動で閉じます。"
        GSA_USER_CANCEL=1
        exit 1
        ;;
esac
rm -rf "$APP"
rm -rf "$OLD_APP"
find "$HOME/Desktop/" -maxdepth 1 -name '*中継を起動*' -print0 2>/dev/null |
while IFS= read -r -d '' old_app; do
    chmod -R u+w "$old_app" 2>/dev/null || true
    rm -rf "$old_app"
done
cd "$HOME" || exit 1
rm -rf "$INSTALL_DIR"
if [ -d "$INSTALL_DIR" ]; then
    echo "配置先を削除できませんでした。中継プログラムが起動中の場合は"
    echo "終了してから、もう一度実行してください。"
    exit 1
fi
echo ""
echo "アンインストールが完了しました。"
echo "終了します。このターミナルは自動で閉じます。"
gsa_close_terminal
exit 0
"""


def build(os_name, top, entries, top_entries=()):
    # ZIP名は日付先頭で、最後（拡張子の前）に版を入れる
    # （例: 2026-12-21-GolfSwingAnalyzer-relay-windows.2026.12.21.20.21.zip）
    # 日付は中継プログラムの版の日付部分を使う。
    version = relay_version()
    m = re.match(r"(\d{4})\.(\d{2})\.(\d{2})\.", version)
    date_prefix = f"{m.group(1)}-{m.group(2)}-{m.group(3)}-" if m else ""
    zip_path = BASE / f"{date_prefix}GolfSwingAnalyzer-relay-{os_name}.{version}.zip"
    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as zf:
        # exe フォルダーの隣にHTMLとインストーラー／アンインストーラーを置く
        src, arc = gsa_html()
        add_file(zf, src, arc)
        for data, arc, mode in top_entries:
            add_bytes(zf, data, arc, mode)
        for src, arc in entries:
            if src.is_dir() and not src.is_symlink():
                add_tree(zf, src, top)
            else:
                add_file(zf, src, f"{top}/{arc}")
    print(f"生成しました: {zip_path} ({zip_path.stat().st_size} bytes)")


def main():
    build("macos", "exe", [
        (BASE / "start-relay.command", "start-relay.command"),
        (BASE / "icon" / "AppIcon.icns", "start-relay.icns"),
        (BASE / "README-macos.md", "README.md"),
        (BASE / "THIRD-PARTY-LICENSES-macos.md", "THIRD-PARTY-LICENSES.md"),
        (BASE / "bin" / "ffmpeg-macos-arm64", "bin/ffmpeg-macos-arm64"),
        (BASE / "bin" / "ffmpeg-macos-amd64", "bin/ffmpeg-macos-amd64"),
        (BASE / "python" / "macos-arm64", None),
        (BASE / "python" / "macos-amd64", None),
    ], top_entries=mac_top_entries())
    build("windows", "exe", [
        (BASE / "start-relay.bat", "start-relay.bat"),
        (BASE / "icon" / "start-relay.ico",
         f"GSwingAnalyzer-{relay_version()}.ico"),
        (BASE / "README-windows.md", "README.md"),
        (BASE / "THIRD-PARTY-LICENSES-windows.md", "THIRD-PARTY-LICENSES.md"),
        (BASE / "bin" / "ffmpeg.exe", "bin/ffmpeg.exe"),
        (BASE / "bin" / "LICENSE-ffmpeg-windows.txt",
         "bin/LICENSE-ffmpeg-windows.txt"),
        (BASE / "python" / "windows", None),
    ], top_entries=windows_top_entries())


if __name__ == "__main__":
    main()
