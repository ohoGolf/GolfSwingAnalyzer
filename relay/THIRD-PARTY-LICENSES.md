# 同梱ソフトウェアの出所とライセンス

この一式には、Python と ffmpeg の実行ファイルを同梱しています。
利用者が Python 3 や ffmpeg を別途インストールする必要はありません。

## Python 3.12.8

- Windows: python.org の埋め込み用パッケージ
  `python-3.12.8-embed-amd64.zip` を `python/windows/` に展開したもの。
  ライセンス文は `python/windows/LICENSE.txt` にあります。
  取得元: https://www.python.org/ftp/python/3.12.8/python-3.12.8-embed-amd64.zip
- Mac: python-build-standalone の
  `cpython-3.12.8+20241206-aarch64-apple-darwin-install_only.tar.gz` と
  `cpython-3.12.8+20241206-x86_64-apple-darwin-install_only.tar.gz` を
  `python/macos-arm64/` と `python/macos-amd64/` に展開したもの
  （容量を抑えるため、テスト・idle・tkinter・ヘッダ等は除いています）。
  ライセンス文は各フォルダの `lib/python3.12/LICENSE.txt` にあります。
  取得元: https://github.com/astral-sh/python-build-standalone/releases/download/20241206/

Python は Python Software Foundation License で配布されています。

## ffmpeg

- Windows: gyan.dev の `ffmpeg-release-essentials.zip`（FFmpeg 9.1）に含まれる
  `bin/ffmpeg.exe` を `bin/ffmpeg.exe` として同梱したもの。
  ライセンス文は `bin/LICENSE-ffmpeg-windows.txt` にあります。
  取得元: https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip
- Mac: Martin Riedl の FFmpeg Build Server の静的ビルドを
  `bin/ffmpeg-macos-arm64`（Apple Silicon）と
  `bin/ffmpeg-macos-amd64`（Intel）として同梱したもの。
  取得元:
  - https://ffmpeg.martin-riedl.de/redirect/latest/macos/arm64/release/ffmpeg.zip
  - https://ffmpeg.martin-riedl.de/redirect/latest/macos/amd64/release/ffmpeg.zip

ffmpeg 本体は LGPL ですが、同梱ビルドは libx264 等を含むため
GPLv3 の条件で配布されます。ソースコードは https://ffmpeg.org/download.html
および各取得元から入手できます。

## 同梱ファイルの SHA-256

| ファイル | SHA-256 |
| --- | --- |
| `bin/ffmpeg.exe` | `ed8f66cb877087a96f5bbb40a2944f0e764f2ad8870d5cb647360d912e62bc07` |
| `bin/ffmpeg-macos-arm64` | `bc18dd239c4e699e080f0d92d3707004a160da54e12f8d4946e4145080143d40` |
| `bin/ffmpeg-macos-amd64` | `1d6e304464619a50c36dfc9a6a2f08bc124cef7f7901fa66158b9d5df1da9be2` |
| `python/windows/python.exe` | `1a078825122b059f04b6c1545909f1d3ed0838dd24ab80d1c7fa60ca68ff9af5` |
