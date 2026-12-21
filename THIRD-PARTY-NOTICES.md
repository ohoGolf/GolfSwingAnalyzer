# 第三者部品の表示（THIRD-PARTY NOTICES）

本プロジェクト自体は MIT License（`LICENSE` 参照）ですが、以下の第三者部品は
それぞれのライセンスのままです。MIT License は第三者部品には適用されません。

## 本体HTML（template/index.template.html）に埋め込まれた部品

| 部品 | 版 | ライセンス | 備考 |
| --- | --- | --- | --- |
| MediaPipe Pose（旧Solutions版、本体JS＋WASM・姿勢推定モデル等のアセット） | 0.5.1675469404（@mediapipe/pose 0.5系） | Apache License 2.0 | 埋め込みJS冒頭に `Copyright The Closure Library Authors. SPDX-License-Identifier: Apache-2.0` の表示があり、そのまま保持しています。ライセンス文: https://www.apache.org/licenses/LICENSE-2.0 |
| mp4box.js（MP4/MOV解析） | 0.5.2 | BSD-3-Clause（GPAC） | 仕様書（`docs/2026-12-21-GolfSwingAnalyzer-SPECIFICATION.md` 第3章）に版とライセンスを記録しています。 |
| Mp4Muxer（mp4-muxer、書き出し用MP4生成） | 埋め込みコピーに版表記なし | MIT License | 入手元 https://github.com/Vanilagy/mp4-muxer （MIT License）。埋め込みコピー自体には版・ライセンス表示が含まれていなかったため、ここに表示を補います。 |

## 中継プログラム配布物（ReleasesのZIP）にのみ同梱される部品

リポジトリには同梱バイナリを含めていません。ReleasesのZIPに同梱される
Python・ffmpeg の出所、版、ライセンス、SHA-256 は
`relay/THIRD-PARTY-LICENSES.md`（OS別版あり）に記載しています。要点:

- Python 3.12.8: Python Software Foundation License
- ffmpeg（同梱ビルド）: libx264 等を含むため GPLv3 の条件で配布されます。
  ソースコードの入手先は `relay/THIRD-PARTY-LICENSES.md` に記載しています。
