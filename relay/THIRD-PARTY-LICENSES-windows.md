# 同梱ソフトウェアの出所とライセンス（Windows用）

この一式には、Python と ffmpeg の実行ファイルを同梱しています。
利用者が Python 3 や ffmpeg を別途インストールする必要はありません。

## Python 3.12.8

- Windows: python.org の埋め込み用パッケージ
  `python-3.12.8-embed-amd64.zip` を `python/windows/` に展開したもの。
  ライセンス文は `python/windows/LICENSE.txt` にあります。
  取得元: https://www.python.org/ftp/python/3.12.8/python-3.12.8-embed-amd64.zip

Python は Python Software Foundation License で配布されています。

## ffmpeg

- Windows: gyan.dev の `ffmpeg-release-essentials.zip`（FFmpeg 9.1）に含まれる
  `bin/ffmpeg.exe` を `bin/ffmpeg.exe` として同梱したもの。
  ライセンス文は `bin/LICENSE-ffmpeg-windows.txt` にあります。
  取得元: https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip
  - https://ffmpeg.martin-riedl.de/redirect/latest/macos/amd64/release/ffmpeg.zip

ffmpeg 本体は LGPL ですが、同梱ビルドは libx264 等を含むため
GPLv3 の条件で配布されます。ソースコードは https://ffmpeg.org/download.html
および各取得元から入手できます。

## 同梱ファイルの SHA-256

| ファイル | SHA-256 |
| --- | --- |
| `bin/ffmpeg.exe` | `ed8f66cb877087a96f5bbb40a2944f0e764f2ad8870d5cb647360d912e62bc07` |
| `python/windows/python.exe` | `1a078825122b059f04b6c1545909f1d3ed0838dd24ab80d1c7fa60ca68ff9af5` |
