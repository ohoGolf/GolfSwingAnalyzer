# GolfSwingAnalyzer PC 側中継プログラム（relay）

外部 USB カメラ（UVC）を PC に接続し、Motion JPEG で録画して保存するための
中継プログラムです。GolfSwingAnalyzer（PC のブラウザで開いた単一 HTML）から、
この PC 内だけで動く HTTP API 経由で

- 録画開始・停止の指示
- カメラ一覧・状態（実際の解像度・fps・フレーム数）の取得
- 録画中プレビューの表示
- 最新録画（H.264 MP4）の読み込み

ができるようになります。Windows 用（`start-relay.bat`）と Mac 用（`start-relay.command`）があります
（iPad は関係ありません）。

```
[USBカメラ] --USB--> [PC: start-relay.command/start-relay.bat + 同梱 ffmpeg] --http://127.0.0.1:8765--> [PCブラウザ: GolfSwingAnalyzer]
                            |
                            +--> exe/recordings/ に原本（MJPEG）と変換済み MP4 を保存
```

- **インストールは不要です。** Python と ffmpeg は同梱実行ファイルを使うため、
  Python 3 や ffmpeg を別途インストールする必要はありません。
- 中継プログラム本体は `start-relay.command`（Mac）／`start-relay.bat`（Windows）に
  埋め込まれています。ダブルクリックするだけで起動し、GolfSwingAnalyzer も
  ブラウザで開きます。別ファイルの `relay.py` は不要です。
- 待ち受けは `127.0.0.1`（この PC 内）のみで、外部ネットワークへは送信しません。

> GolfSwingAnalyzer（ブラウザの中の HTML）から直接プログラムを起動することは、
> ブラウザの安全上の制約でできません。そのため、同梱の `start-relay.command`／`start-relay.bat` をダブルクリックすると
> 中継プログラムが起動し、同時に GolfSwingAnalyzer もブラウザで開く形にしています。

---

## 1. ファイル構成

| ファイル | 内容 |
| --- | --- |
| `GolfSwingAnalyzer.YYYY.MM.DD.HH.MMwithRelay.html` | GolfSwingAnalyzer 本体（展開したフォルダーの一番上） |
| `exe/start-relay.command` | Mac 用中継プログラム本体（ダブルクリックで起動、本体埋め込み） |
| `exe/start-relay.bat` | Windows 用中継プログラム本体（ダブルクリックで起動、本体埋め込み） |
| `bin/` | 同梱 ffmpeg（Windows / Mac Apple Silicon / Mac Intel） |
| `python/` | 同梱 Python（Windows / Mac Apple Silicon / Mac Intel） |
| `インストーラー.command`（Mac）／`インストーラー.bat`（Windows） | インストーラー（配置とデスクトップショートカット／アイコン作成） |
| `アンインストーラー.command`（Mac）／`アンインストーラー.bat`（Windows） | アンインストーラー（展開したフォルダーの一番上と配置先の両方にあります） |
| `README.md` | この文書 |
| `THIRD-PARTY-LICENSES.md` | 同梱ソフトウェアの出所とライセンス |
| `recordings/` | 録画の保存先（自動作成されます） |

録画ファイル名は日時入りで、1 回の録画で 2 ファイルができます。

- `relay-YYYYMMDD-HHMMSS-mjpeg.mkv` … Motion JPEG 原本
- `relay-YYYYMMDD-HHMMSS.mp4` … GolfSwingAnalyzer で読める H.264 MP4（変換済み）

原本を AVI ではなく MKV にしているのは、コマ間隔が一定でない
（実コマ間隔がばらつく）録画でも、各コマの時刻をそのまま保持できるためです。
変換時もコマを落とさず・複製もせず、実コマ間隔のまま MP4 化します。
録画が45秒を超える場合は、まず最後の約30秒だけ変換して GolfSwingAnalyzer へ渡し、全体の変換は裏で続けます。最後のスイングは録画の後ろにあるため、全体の変換を待たずに再生・解析できます。全体の変換が終わると設定画面で知らせ、「最新の録画を読み込む」で全体を読み込めます（末尾先行分は `relay-YYYYMMDD-HHMMSS-tail.mp4` として残ります）。

---

## 2. 使い方（インストール不要）

1. この ZIP を展開します。一番上には `exe` フォルダーと、その隣に
   `GolfSwingAnalyzer.YYYY.MM.DD.HH.MMwithRelay.html`、
   インストーラー、アンインストーラーだけができます
   （中継プログラム一式は `exe` の中です）。
2. 外部 USB カメラを PC に接続します。
3. インストールせずに使う場合は、`exe` フォルダーの中の
   `start-relay.command`（Mac）／`start-relay.bat`（Windows）を
   ダブルクリックして中継プログラムを起動します。
   デスクトップに「GSwingAnalyzer」アイコン／
   ショートカットを置きたい場合は、下記のインストーラーを
   ダブルクリックしてください。インストーラーが一式を配置し、
   デスクトップアイコン／ショートカットも作成します。

   Mac では初回だけ同梱ファイルの確認（macOS のセキュリティ確認）のため、
   起動までに少し時間がかかる場合があります。「起動しています…」と
   表示されている間はそのままお待ちください。2回目からは確認を
   省くため、すぐに起動します。
4. GolfSwingAnalyzer がブラウザで自動で開きます。設定の「録画方法」が
   「中継プログラム」になっていることを確認し、「録画設定」を押します。
   USBカメラ直接と同じ全画面の録画設定画面が開き、プレビューが表示されます。自動で開かない場合は、
   手動で GolfSwingAnalyzer を開いてください（配置は下記）。
5. プレビューで映像と実際の解像度・fpsを確認し、カメラと解像度・
   フレームレートを選んで「録画開始」→「録画停止」で録画します。
   設定を変えるとプレビューを開き直します。立ち上がった後の最初の
   録画設定では、最高fps探索と向き判定が自動で実行されます（ボタンが
   点滅して「最高fps探索中」「向き判定やり直し中」と表示されます。
   カメラ再検出の後も同じです）。一回録画した後は、次に立ち上げるまで
   「動画取り込み」で録画開始を促さずそのまま録画します（カメラ・
   解像度・fps・回転を変える場合は設定の「録画設定」を押してください）。
   「閉じる」ではカメラを保持し、映像を止めて画面を閉じます（次回は
   設定・回転を引き継いで再開します。保持中は映像を取得しないため、
   カメラ使用中表示は残りません）。完全に終了する場合は「カメラ終了」
   を押してください（次回は向き・画角を確認できる録画画面から始まり、
   手動回転と向き判定は初期化されます）。アドレス・接続確認・最新の録画の読み込みは
   設定画面の「PC中継録画」欄にあります（録画設定画面自体は直接録画と同じ見た目・項目・並びです）。「最高fpsを探索」「回転」「向き判定をやり直す」も直接録画と同じように使え、回転・向き判定の結果は録画映像にも反映されます（原本は素通し保存し、変換時に回転を適用するため、コマ落ち・重複は起こりません）。
   カメラ「自動（外部USB優先）」では外部USBカメラを優先し、解像度・fps
   「自動」ではカメラの対応モードから高fpsのものを選びます。対応モード
   一覧が取れない場合も高fps候補（1280×720・120fps 等）を先に試し、
   カメラ既定モード（1920×1080・30fps 等の低fpsになる場合があります）は
   最後の手段です。既定モードや希望より低い fps で開いた場合は、
   GolfSwingAnalyzer の画面と中継プログラムの画面に注意が出ます。
   録画中はプレビューとコマ数・実fpsが自動で更新されます。
   停止後は自動で読み込まれ、通常の解析に進みます。

### 配置（`exe` フォルダー）

起動時に GolfSwingAnalyzer を自動で開くため、中継プログラムは
次の場所を順に探します。

1. 中継プログラムと同じフォルダー
2. その親フォルダー
3. その親の親フォルダー

この ZIP を展開すると、`exe` フォルダーと、その隣に
GolfSwingAnalyzer の HTML ができる形になっています。
`exe` フォルダーを作る必要はありません。

```
展開したフォルダー/
  exe/
    bin/
    python/
    start-relay.command（Mac用ZIP）または start-relay.bat（Windows用ZIP）
    ※各ZIPに入っている起動ファイルは、そのOS用の1つだけです
    README.md
    THIRD-PARTY-LICENSES.md
    recordings/（自動作成）
  GolfSwingAnalyzer.YYYY.MM.DD.HH.MMwithRelay.html
  インストーラー.command（Mac）／インストーラー.bat（Windows）
  アンインストーラー.command（Mac）／アンインストーラー.bat（Windows）
```

この配置で `exe/start-relay.command`／`exe/start-relay.bat`
をダブルクリックすると、
中継プログラムが起動し、親フォルダーの GolfSwingAnalyzer が
ブラウザで開きます。同じフォルダーに複数の GolfSwingAnalyzer がある場合は、
更新日時が新しいものが開きます。

GolfSwingAnalyzer の HTML が見つからない場合は、その旨が表示されます。
その場合は上記の配置にするか、手動で GolfSwingAnalyzer を開いてください
（中継プログラム自体はそのまま使えます）。
自動で開きたくない場合は `--no-open-gsa` を付けて起動してください。
開く HTML を明示する場合は `--gsa-html <パス>` を使えます。

Python と ffmpeg は同梱実行ファイルを使うため、
Python 3 や ffmpeg をインストールする必要はありません。
同梱ファイルがそろっているかは、次のコマンドでも確認できます。

- Mac: `./start-relay.command --setup`
- Windows: `start-relay.bat --setup`

### 起動できない場合（エラーコード -43 など）

「いくつかの必要な項目が見つからなかったため、操作を完了できません。
（エラーコード -43）」は、macOS のセキュリティ（Gatekeeper）の表示では
ありません。Finder が、移動・削除・上書きの途中で対象ファイルを見失った
ときの表示です。古い `exe` フォルダーがある場所へ新しい ZIP を重ねて
展開したり、起動中のファイルを削除・移動したりすると出ることがあります。

次の順序でやり直してください。

1. 中継プログラムの画面（ターミナル）と GolfSwingAnalyzer のブラウザ画面を
   閉じます。
2. ダウンロードフォルダーなどに、新しい空のフォルダーを作ります。
3. その空のフォルダーの中で ZIP を展開します。古い `exe` フォルダーの
   上へ重ねて展開しないでください。
4. できた `exe` フォルダーの中の `start-relay.command` を
   ダブルクリックします。GolfSwingAnalyzer は自動で開くので、
   先に HTML を開いて録画を選ばないでください
   （中継プログラムが起動していないと、従来の直接カメラ録画が開きます）。
5. 初回に「開発元を確認できない」と出た場合だけ、
   `start-relay.command` を右クリックして「開く」を選んでください。
   それでも開けない場合は、システム設定 → プライバシーとセキュリティ
   を開き、下の方にある「このまま開く」を押してください。
   これはセキュリティ確認で、エラーコード -43 とは別の表示です。

### 2.1 インストーラー

決まった場所へ配置してデスクトップから起動したい場合は、
展開したフォルダーの一番上にあるインストーラー
（Mac:「インストーラー.command」、Windows:「インストーラー.bat」）を
ダブルクリックしてください。

- **Windows**: 一式（同梱の Python・ffmpeg を含む）が
  `%LOCALAPPDATA%\GolfSwingAnalyzer-relay` へ配置され、
  デスクトップとスタートメニューに「GSwingAnalyzer」
  ショートカット（アイコン付き）が作成されます。
- **Mac**: 一式が `~/Applications/GolfSwingAnalyzer-relay` へ
  配置され、デスクトップに「GSwingAnalyzer」
  アイコン（絵柄付き）が作成されます。

Python・ffmpeg を別途インストールする必要はありません。
新しい版のインストーラーを実行すると、配置先の旧版HTML
（`GolfSwingAnalyzer.*withRelay.html`）と、`exe/` の中で新版に
無いファイルは自動で削除されるため、古い版のファイルが増えて
いくことはありません。録画の保存先（`exe/recordings/`）は
削除も上書きもされず、そのまま残ります（展開したフォルダー側で
録画していた分は、配置先の既存ファイルを上書きせずに移されます）。
Windowsでは、中継プログラムが起動中の場合、安全に終了させてから
配置するか確認が表示されます（起動したままだと配置先のファイルが
使用中で配置に失敗するためです。録画中なら停止・変換してから
終了します）。配置に失敗した場合は、失敗した処理と詳細ログが
表示され、ウインドウは閉じずに残ります。
配置後は同梱ファイルの確認が行われ、そのまま起動することもできます。
インストールが終わったら、展開したZIPと展開したフォルダーは
もう不要なので削除してかまいません（次回の更新では、新しいZIPを
新しい空のフォルダーへ展開して、そのインストーラーを実行して
ください。配置先にあるインストーラーを実行しても更新・掃除は
行われません）。
削除する場合は、配置先またはZIPを展開したフォルダーの一番上にある
アンインストーラー（Mac:「アンインストーラー.command」、
Windows:「アンインストーラー.bat」）をダブルクリックしてください。
Windowsではスタートメニューの「GolfSwingAnalyzer中継
アンインストール」や、Windowsの「インストールされているアプリ」の
「GolfSwingAnalyzer 中継プログラム」からも削除できます。
配置先一式（本体HTML・同梱Python／ffmpeg・録画を含む）と
ショートカット／デスクトップアイコン（Windowsは上記の登録も）が
削除されます。実行時に「録画も含めてすべて削除」か「録画を
ドキュメントの `GolfSwingAnalyzer-recordings` へ移してから削除」かを
選べます。ZIPを展開したフォルダーと、ブラウザーに保存された
GolfSwingAnalyzerの設定は削除されません。

### 2.2 同梱ファイルが欠けた場合

同梱の Python / ffmpeg が欠けている場合は、一式を展開し直してください。

手動で導入する場合は、Python 3 は https://www.python.org/downloads/ 、
ffmpeg は https://ffmpeg.org/download.html から取得してください。
導入後は中継プログラムを再起動してください。

---

## 3. 起動

- **Windows**: インストールせずに使う場合は `exe/start-relay.bat`
  をダブルクリックします。インストーラーで配置した場合は、
  インストーラーが作成したデスクトップの
  「GSwingAnalyzer」ショートカットでも起動できます。
  黒い画面（コンソール）が開き、待ち受けアドレス等が表示されます。
  録画中はこの画面を開いたままにしてください。GolfSwingAnalyzer を閉じると中継プログラムも自動で終了します（録画中なら停止・変換してから終了します）。GolfSwingAnalyzer の設定にある「アプリ終了（GolfSwingAnalyzer＋中継プログラム）」ボタン（録画画面にも「アプリ終了」があります）でも、両方を終了できます。録画中・変換中の場合は安全に止めてから（変換・保存してから）終了します。手動で終了する場合は `Ctrl+C` です。終了後はターミナルウインドウも閉じます（エラーで終了した場合は、内容を読めるよう残ります）。
  Windows のファイアウォール確認が出た場合は「許可」してください
  （待ち受けはこの PC 内のみです）。
- **Mac**: インストールせずに使う場合は `exe/start-relay.command`
  をダブルクリックします。インストーラーで配置した場合は、
  インストーラーが作成したデスクトップの
  「GSwingAnalyzer」アイコンでも起動できます。
  ターミナルが開きます。
  初回に「開発元を確認できない」と出た場合は、ファイルを右クリックして
  「開く」を選んでください。GolfSwingAnalyzer を閉じると中継プログラムも自動で終了します（録画中なら停止・変換してから終了します）。GolfSwingAnalyzer の設定にある「アプリ終了（GolfSwingAnalyzer＋中継プログラム）」ボタン（録画画面にも「アプリ終了」があります）でも、両方を終了できます。録画中・変換中の場合は安全に止めてから（変換・保存してから）終了します。手動で終了する場合は `Ctrl+C` です。終了後はターミナルウインドウも閉じます（エラーで終了した場合は、内容を読めるよう残ります）。
  カメラ使用の許可を求められた場合は許可してください
  （システム設定 → プライバシーとセキュリティ → カメラ で
  ターミナルが許可されている必要があります）。

同梱の Python と ffmpeg を使うため、インストールは不要です。
同梱ファイルが欠けている場合は、その旨が表示されます。

起動できているかは、ブラウザで <http://127.0.0.1:8765/> を開くと確認できます
（現在の状態が表示されます）。

### カメラ許可の画面が出た場合（Mac / Chrome）

GolfSwingAnalyzer を Chrome で開いて録画を選ぶと、次の許可画面が
出る場合があります。

- 「このファイルが次の許可を求めています」
- 「利用可能なカメラの使用 (1)」
- カメラ名（例:「HD USB Camera (32e4:9230)」）とプレビュー
- 「サイトへのアクセス時は許可」「今回のみ許可」「許可しない」

この場合は、使うカメラが選ばれていることを確認し、
「サイトへのアクセス時は許可」を選んでください。
毎回確認したい場合は「今回のみ許可」でも構いません。
「許可しない」を選ぶと、カメラ映像は表示されません。

これは Chrome が、この HTML ファイルへカメラ使用を許可するか
確認する画面です。macOS の「開発元を確認できない」という
セキュリティ確認や、システム設定 → プライバシーとセキュリティ →
カメラでターミナルを許可する設定とは別です。
中継プログラムで録画する場合はカメラを開くのは中継プログラム側なので、
ターミナルへのカメラ許可も必要です。

なお、この許可画面の下に「自動（外部USB優先）」「最高fps探索中」
「録画開始」などの直接録画画面が見えている場合は、
直接録画が開いています。中継録画を使う場合は、先に
`start-relay.command` を起動してから GolfSwingAnalyzer を開き、
録画方法が「中継プログラム」になっていることを確認してください。

### ポートの変更

既定ポートは `8765` です。他のプログラムと重なる場合は変更できます。

- Windows: `start-relay.bat --port 8766`
- Mac: ターミナルから `./start-relay.command --port 8766`

変更した場合は、GolfSwingAnalyzer 側の接続先ポートも同じ値に合わせてください。

その他のオプション: `--ffmpeg <パス>`（ffmpeg の場所を明示）、
`--recordings-dir <フォルダ>`（保存先の変更）、
`--gsa-html <パス>`（起動時に開く GolfSwingAnalyzer の明示）、
`--no-open-gsa`（起動時に GolfSwingAnalyzer を開かない）。

---

## 4. カメラ選択と解像度・fps

### カメラ一覧

`GET /devices` で接続中のカメラ一覧が取れます。

```sh
curl http://127.0.0.1:8765/devices
```

```json
{"ok": true, "devices": [{"id": "0", "name": "FaceTime HD Camera"},
                          {"id": "1", "name": "ELP-USBFHD08S-MFV"}],
 "platform": "macos", "ffmpeg": true}
```

- Windows では DirectShow のデバイス名（同名カメラを区別できる場合は
  Alternative name）が `id` になります。
- Mac では AVFoundation のデバイス番号が `id` になります。
- 内蔵カメラも一覧に出ます。外部 USB カメラを使う場合は、その `id` を
  録画開始時に指定してください。指定しない場合は一覧の先頭が使われます。

### 解像度・fps の希望と、実際に得られた値

録画開始時に `width` / `height` / `fps` で希望モードを指定できます
（例: `1920x1080` の `60fps`、`1280x720` の `120fps`、`640x360` の `260fps`）。
使えるモードはカメラごとに決まっているため、希望どおりにならないことがあります。

- 実際に得られた解像度・公称 fps は `/status` の `width` / `height` / `fps`、
  実測 fps は `actualFps` で確認できます。**録画前に必ずこの値を確認してください。**
- 希望モードでカメラを開けなかった場合は、カメラの対応モードや
  高fps候補を順に試し、それでも開けない場合に限りカメラ既定モードで
  録画を開始します。その場合は `/status` の `fallback` が `true`、
  `warning` に理由（希望・実際・出所）が入り、GolfSwingAnalyzer の
  画面にも「希望モード」と注意が表示されます
  （黙って低い fps になることはありませんが、確認は必要です）。
- 実際に開いたモードの出所は `/status` の `modeSource`
  （希望指定／対応モードから選択／高fps候補／既定フォールバック等）と、
  中継プログラムの画面の「録画開始要求」「試行順」「録画開始」行で
  確認できます。希望が「自動」だったか指定だったかもそこに残ります。

Windows ではカメラの Motion JPEG を再圧縮せずそのまま保存します（`-c:v copy`）。
Mac では AVFoundation 経由で Motion JPEG を素通しできない機種が多いため、
受け取った映像を高画質 Motion JPEG（`-q:v 2`）として保存します
（原本ファイルはその MJPEG です）。

音声は録音しません（映像のみ）。

---

## 5. API

すべて `http://127.0.0.1:8765` 宛てです。CORS
（`Access-Control-Allow-Origin: *`、`OPTIONS` 対応、
`Access-Control-Allow-Private-Network: true`）に対応しているので、
`file://` で開いた GolfSwingAnalyzer からも `fetch` できます。

### GET /status

状態を JSON で返します。

```json
{
  "ok": true,
  "recording": true,
  "converting": false,
  "camera": "ELP-USBFHD08S-MFV",
  "device": "1",
  "width": 1280, "height": 720, "fps": 120,
  "actualFps": 119.87,
  "frames": 1234,
  "startedAt": "2026-12-17T12:00:00+09:00",
  "requested": {"width": 1280, "height": 720, "fps": 120},
  "fallback": false,
  "warning": null,
  "error": null,
  "latest": {"name": "relay-20261217-115500.mp4", "size": 12345678,
             "mtime": 1797476100.0, "mtimeIso": "2026-12-17T11:55:00+09:00"},
  "ffmpeg": true,
  "platform": "macos"
}
```

主な項目:

| 項目 | 意味 |
| --- | --- |
| `recording` | 録画中かどうか |
| `converting` | 停止後の MP4 変換中かどうか |
| `camera` / `device` | 使用中（または直近）のカメラ名と id |
| `width` / `height` / `fps` | 実際に得られた解像度と公称 fps（未確定時は `null`） |
| `actualFps` | 実測 fps（測れるまでは `null`） |
| `frames` | ここまでのフレーム数 |
| `startedAt` | 録画開始時刻（ISO 8601） |
| `requested` | 開始時に指定した希望値 |
| `fallback` / `warning` | 希望モードで開けず既定モードになった等の注意 |
| `modeSource` / `supportedModes` | 実際に開いたモードの出所／カメラ対応モード一覧（取得できた場合） |
| `latest` | 最新の変換済み MP4（`name` / `size` / `mtime`＝epoch 秒）。無ければ `null` |
| `ffmpeg` | ffmpeg が見つかっているか。`false` のときは `hint` に導入案内が入ります |
| `platform` | `windows` / `macos` / `linux` |

停止後も直近の録画の値（カメラ・解像度・フレーム数等）は残ります。

### GET /devices

カメラ一覧を `{"devices": [{"id": ..., "name": ...}, ...]}` で返します。
ffmpeg が無い・カメラが無い場合は `devices` が空で、`error` / `hint` に理由が入ります。

### POST /start

録画を開始します。本文は JSON で、すべて省略可能です。

```sh
curl -X POST -H 'Content-Type: application/json' \
  -d '{"device":"1","width":1280,"height":720,"fps":120}' \
  http://127.0.0.1:8765/start
```

- `device`: `/devices` の `id`（省略時は一覧の先頭）
- `width` と `height`: 両方指定してください（片方だけはエラー）
- `fps`: 数値（`59.94` のような小数も可）

最初のフレームを確認できてから応答します（カメラ起動のため数秒かかることが
あります）。応答は `/status` と同形式＋`file`（原本ファイル名）です。
すでに録画中・変換中の場合は `409`、ffmpeg が無い場合は `503` で
導入案内を返します。

### POST /stop

録画を停止し、H.264 MP4 へ変換してから結果を返します。

```sh
curl -X POST -H 'Content-Type: application/json' -d '{}' \
  http://127.0.0.1:8765/stop
```

- 変換はコマを落とさず・複製もせず、実コマ間隔を保って行います
  （GPU のハードウェアエンコーダ（VideoToolbox／NVENC／Quick Sync／AMF）を優先し、使えなければ libx264 preset veryfast・CRF 16。yuv420p）。
- 変換には録画の長さと解像度に応じた時間がかかります。その間 `/status` の
  `converting` が `true` になります。応答を待つ `fetch` 側で
  タイムアウトを短く設定しないでください。
- 応答には `frames`、`durationSec`、`original`（MJPEG 原本）、
  `latest`（変換済み MP4）が入ります。原本は変換後も残ります。
- 変換に失敗した場合はエラー応答になり、原本だけが残ります
  （`latest` は前回のままです）。

### GET /latest

最新の変換済み MP4 本体を返します
（`Content-Type: video/mp4`、`Content-Disposition: attachment` 付き。
Range リクエストにも対応）。まだ録画が無い場合は `404` です。

### GET /preview

録画中のプレビューを MJPEG ストリーム
（`multipart/x-mixed-replace`）で返します。ブラウザでは画像として表示できます。

```html
<img src="http://127.0.0.1:8765/preview">
```

録画中でない場合は `409` です。録画開始直後は最初のフレームまで
少し待ってから流れ始めます。プレビュー分岐に失敗した場合は
プレビュー無しで録画を続け、その旨が `/status` の `warning` に入ります
（録画自体は止まりません）。

### POST /preview-start・/preview-hold・/preview-stop

録画前プレビューの開始・保持・終了です。`preview-start` は録画せずに
カメラを開いてプレビューだけを出します。`preview-hold` はプレビューを
止めてカメラを保持します（映像は取得せず、カメラ自体は解放されるため
使用中表示は残りません。`/status` の `held` が `true` になります）。
`preview-stop` は保持も含めて完全に解放します。録画中・変換中に
`preview-hold` を呼ぶと `409` です。

---

## 6. GolfSwingAnalyzer との連携手順

想定する流れは次のとおりです（GolfSwingAnalyzer 側の画面実装は別途行います）。

1. 中継プログラムを起動し、USB カメラを PC に接続する。
2. GolfSwingAnalyzer から `GET /status` で接続と `ffmpeg` の有無を確認する。
   つながらない場合は「中継プログラムが起動していない」旨を表示する。
3. `GET /devices` でカメラ一覧を取得し、使うカメラを選ばせる。
   解像度・fps の希望もここで選ばせる。
4. `POST /start` で録画開始。応答と `/status` で実際の
   `width` / `height` / `fps` / `actualFps` を表示し、`fallback` の場合は警告する。
5. 録画中は `<img src="http://127.0.0.1:8765/preview">` でプレビュー表示する。
6. `POST /stop` で停止。変換完了まで応答を待つ
   （その間 `/status` の `converting` で「変換中」を表示できる）。
7. `GET /latest` で MP4 を取得し、ファイル読み込みと同じ流れに渡す。

取得部分の例:

```js
const base = 'http://127.0.0.1:8765';
await fetch(base + '/start', {
  method: 'POST',
  headers: {'Content-Type': 'application/json'},
  body: JSON.stringify({device: '1', width: 1280, height: 720, fps: 120}),
});
// …録画中は /preview を <img> に表示…
const stopped = await (await fetch(base + '/stop', {
  method: 'POST',
  headers: {'Content-Type': 'application/json'},
  body: '{}',
})).json();
const blob = await (await fetch(base + '/latest')).blob();
const file = new File([blob], stopped.latest.name, {type: 'video/mp4'});
// file を GolfSwingAnalyzer の通常の読み込み処理へ渡す
```

---

## 7. 実際のカメラでの動作確認について

この中継プログラムは、実カメラの無い環境で疑似映像を使って
録画→プレビュー→停止→変換→最新取得の一連を検証していますが、
**実際の USB カメラでの動作確認は、お使いの PC で行う必要があります。**
カメラやドライバごとに挙動が違うためです。最初に次を確認してください。

- [ ] `/devices` に外部 USB カメラが出るか
- [ ] 希望の解像度・fps で録画が始まり、`/status` の実際の値が希望どおりか
      （`fallback` になっていないか、`actualFps` が公称に近いか）
- [ ] `/preview` に映像が表示されるか
- [ ] 停止後、`recordings/` に MJPEG 原本と MP4 ができ、MP4 が
      GolfSwingAnalyzer で読めるか（コマ送りでコマ落ち・重複が無いか）
- [ ] 長めの録画（数分）でも止まらないか、ファイルサイズが許容範囲か
- [ ] 録画中にカメラを抜いた場合など、異常時にどうなるか

うまくいかない場合は、コンソールに表示される ffmpeg のログと、
`/status` の `error` / `warning` の内容を控えてください。

---

## 8. トラブルシューティング

| 症状 | 確認すること |
| --- | --- |
| 起動時に「ffmpeg が見つかりません」 | 同梱フォルダ `bin/` が欠けていないか確認し、一式を展開し直す。（2.2） |
| 「Python が見つかりません」 | 同梱フォルダ `python/` が欠けていないか確認し、一式を展開し直す。（2.2） |
| インストーラーの配置先が分からない | Windows は `%LOCALAPPDATA%\GolfSwingAnalyzer-relay`、Mac は `~/Applications/GolfSwingAnalyzer-relay`。録画はその中の `exe/recordings/` |
| `/devices` が空 | カメラの接続、他のアプリ（Zoom、カメラアプリ等）がカメラを使っていないか。Mac はターミナルへのカメラ許可（3 章） |
| `/start` がエラーになる | 解像度・fps がカメラの対応モードか。まずは「自動」で試す（対応モードを読み取って自動で開き直します）。それでも失敗する場合は、システム設定 → プライバシーとセキュリティ → カメラで「ターミナル」が許可されているか、Chrome の直接録画など他のアプリがカメラを使用していないか確認する |
| `fallback: true` になる | 希望モードがそのカメラで開けなかった。解像度か fps を下げて試す。USB ハブ経由の場合は PC 本体へ直接接続も試す |
| `actualFps` が公称よりかなり低い | USB の帯域不足や、明るさ不足でカメラが露光を長くしている可能性。照明を明るくする、解像度を下げる、別の USB ポートを試す |
| プレビューが出ない | 録画中か確認（録画中のみ）。`warning` にプレビュー無しの旨が出ていないか |
| 変換が遅い | 解像度・fps・長さに比例します。録画を短く区切る、解像度を下げる。変換中は `/status` で進捗フレーム数が見えます |
| ポートが使用中と言われる | 古い中継プログラムが起動したままの可能性が高い。そのターミナルで Ctrl+C を押して終了してから起動し直す（起動したままの古い版に GolfSwingAnalyzer がつながり、新しい版の修正が効かないため）。中継プログラムでない場合は `--port` で変更し、GolfSwingAnalyzer 側も合わせる |
| ブラウザからつながらない | 中継プログラムが起動しているか、ブラウザで <http://127.0.0.1:8765/> が開けるか。Chrome / Edge での利用を推奨 |
| Mac で `.command` が開けない | 右クリック→「開く」。それでも駄目な場合はターミナルで `chmod +x start-relay.command` してから実行。同梱実行ファイルが止められる場合は、インストーラー（`インストーラー.command`）で配置し直すと隔離属性が外れる |

---

## 9. 注意・制限

- 待ち受けは `127.0.0.1` のみで、外部ネットワークへは送信しません。
  ただし CORS を全許可しているため、同じ PC のブラウザで開いた
  他の Web ページからも API を呼べる可能性があります。
  GolfSwingAnalyzer を閉じれば中継プログラムも自動で終了します。
- 同時に録画できるのは 1 台・1 本だけです。音声は録音しません。
- カメラ選択「自動」は外部 USB カメラを優先します（内蔵カメラは後回し）。
- 回転・向き判定は直接録画と同じです。カメラを横倒しで設置しても、地面・床からの自動判定や「回転」ボタンで合わせた向きが、変換後の MP4 にも反映されます。録画中は回転が固定されます。
- 録画ファイルは `recordings/` に溜まっていきます。不要な原本・MP4 は
  手動で削除してください（自動削除はしません）。
- 中継プログラムを `Ctrl+C` で終了すると、録画中でも ffmpeg を止めて
  原本ファイルを閉じますが、MP4 変換は行いません（原本は残ります）。
- 変換済み MP4 の画質は CRF 16 相当（高画質寄り）です。ファイルが大きい場合は
  解像度・fps・録画時間を調整してください。
- 同梱の Python と ffmpeg の出所とライセンスは
  `THIRD-PARTY-LICENSES.md` を参照してください。
- GolfSwingAnalyzer（ブラウザの中の HTML）から直接プログラムを起動することは、
  ブラウザの安全上の制約でできません。`start-relay.command`／`start-relay.bat` を
  ダブルクリックすると中継プログラムが起動し、GolfSwingAnalyzer も
  ブラウザで開きます。
