#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""GolfSwingAnalyzer アイコン（Windows用 .ico / Mac用 .icns / PNG）を生成する。

絵柄: 赤いグラデーション地に白いシルエットと細い線・点という
スイング軌跡系アプリ風のテイストで、振り出し後方から見た横向きの
アドレスのゴルファー（帽子なし、脚は揃えてシンプル）に、
GolfSwingAnalyzer後方表示の補助線を引いたもの。
  - 3本ライン A（首の線）・B（ライトエルボーライン）・C（シャフトの線）が
    クラブヘッド付け根のリングへ収束し、斜め上へ伸びる
  - 頭のライン: 頭上の横線＋おでこの縦線の十字
  - お尻のライン: 臀部後端の縦線
補助線は白いシルエットの上でも読めるよう淡い黄色の細線＋端の点で描く。
クラブヘッドのソールは地面（細い白線）と平行。

使い方: python3 make-icon.py
生成物: icon/start-relay-icon.png / icon/start-relay.ico /
        icon/AppIcon.icns
（配布ZIPには make-zips.py が入れる。このファイルは開発用）

16〜32pxでは細い補助線が消えてしまうため、そのサイズだけ補助線を
太くし暗い縁取りを付けた小さいサイズ専用版をICO／ICNSに組み込む。
48px以上とPNGは通常版のまま。
"""

import struct
from io import BytesIO
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

BASE = Path(__file__).resolve().parent
OUT = BASE / "icon"
S = 2048  # 描画は大きめに描いて縮小し、縁を滑らかにする


def gradient(size):
    """左上が明るく右下が深い赤の斜めグラデーション。"""
    small = 256
    g = Image.new("RGB", (small, small))
    px = g.load()
    light = (238, 84, 52)    # 明るい赤橙
    mid = (198, 38, 28)      # 赤
    deep = (116, 14, 14)     # 深い赤
    for y in range(small):
        for x in range(small):
            t = (x * 0.55 + y * 0.75) / (small * 1.3)
            if t < 0.5:
                a, b, u = light, mid, t * 2
            else:
                a, b, u = mid, deep, (t - 0.5) * 2
            px[x, y] = tuple(int(a[i] + (b[i] - a[i]) * u) for i in range(3))
    return g.resize((size, size), Image.BICUBIC).convert("RGBA")


def draw_icon(guide_w=0.0095, small=False):
    """アイコンを1024pxで描く。

    small=True は16〜32px専用版: 補助線を太く（guide_wで指定）して
    暗い縁取りを付け、残像・光沢・内側の縁取りを省き、余白を詰めて
    シルエットも少し太くする。頭の十字ラインとお尻のラインが
    小さいサイズでも読めるようにするため。
    """
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    m = int(S * (0.020 if small else 0.045))   # 外側の余白
    r = int(S * 0.20)           # 角の丸み
    mask = Image.new("L", (S, S), 0)
    ImageDraw.Draw(mask).rounded_rectangle([m, m, S - m, S - m], r, fill=255)
    img.paste(gradient(S), (0, 0), mask)

    # 左上の柔らかい光（グラデーションに奥行きを付ける。小さい版では省く）
    glow = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    gd.ellipse([-S * 0.45, -S * 0.55, S * 0.75, S * 0.45],
               fill=(255, 150, 105, 70))
    glow = glow.filter(ImageFilter.GaussianBlur(S * 0.09))
    glow.putalpha(Image.composite(glow.split()[3],
                                  Image.new("L", (S, S), 0), mask))
    if not small:
        img.alpha_composite(glow)

    def P(x, y):
        return (S * x, S * y)

    def make_line(d):
        def line(pts, color, w, round_ends=True):
            pts = [P(*p) for p in pts]
            d.line(pts, fill=color, width=int(S * w), joint="curve")
            if round_ends:
                for p in pts:
                    rr = S * w / 2
                    d.ellipse([p[0] - rr, p[1] - rr, p[0] + rr, p[1] + rr],
                              fill=color)
        return line

    def make_circ(d):
        def circ(c, rad, color):
            x, y = P(*c)
            rr = S * rad
            d.ellipse([x - rr, y - rr, x + rr, y + rr], fill=color)
        return circ

    WHITE = (255, 255, 255, 255)
    GHOST = (255, 255, 255, 42)       # 残像のような淡い影
    GUIDE = (255, 214, 64, 255) if small else (255, 224, 102, 255)
    GUIDE_EDGE = (110, 8, 8, 255)     # 小さい版の補助線の暗い縁取り

    def golfer(d, dx, color):
        """横向きアドレスのシルエット。dxだけ左右にずらして描ける。"""
        line, circ = make_line(d), make_circ(d)
        bw = 1.22 if small else 1.0   # 小さい版はシルエットも少し太く
        def q(x, y):
            return (x + dx, y)
        # 脚（両脚を揃えたシンプルな1本の形。膝は写真ぐらいに軽く曲げる）
        line([q(0.420, 0.550), q(0.438, 0.710), q(0.420, 0.855)], color, 0.058 * bw)
        line([q(0.376, 0.866), q(0.476, 0.866)], color, 0.024 * bw)   # 靴
        # 胴体（写真ぐらいの腰の曲がり・前傾。背中は鉛直から約35度）
        line([q(0.420, 0.550), q(0.545, 0.380)], color, 0.092 * bw)
        circ(q(0.405, 0.545), 0.042 * bw, color)                      # お尻
        # 腕（写真ぐらいに肩からほぼ真下へ垂らし、肘は軽く曲げる）
        line([q(0.545, 0.410), q(0.545, 0.545), q(0.598, 0.648)], color, 0.038 * bw)
        line([q(0.525, 0.425), q(0.525, 0.555), q(0.594, 0.652)], color, 0.032 * bw)
        # 頭（横顔。帽子なし）
        circ(q(0.575, 0.295), 0.058 * (1.08 if small else 1.0), color)
        circ(q(0.628, 0.310), 0.014, color)                      # 鼻
        # クラブ（シャフトと、ソールが地面に平行なヘッド）
        line([q(0.602, 0.650), q(0.735, 0.825)], color, 0.030 if small else 0.017)
        d.polygon([P(*q(0.728, 0.815)), P(*q(0.788, 0.828)),
                   P(*q(0.802, 0.850)), P(*q(0.802, 0.872)),
                   P(*q(0.732, 0.872))], fill=color)
        circ(q(0.602, 0.650), 0.026 * bw, color)                      # 手

    # 残像（淡い影を少し左にずらす）→ 本体の白いシルエット
    # 小さい版では残像が潰れるので省く
    if not small:
        layer = Image.new("RGBA", (S, S), (0, 0, 0, 0))
        golfer(ImageDraw.Draw(layer), -0.022, GHOST)
        img.alpha_composite(layer)
    d = ImageDraw.Draw(img)
    golfer(d, 0.0, WHITE)
    line, circ = make_line(d), make_circ(d)

    # 地面（細い白線。芝のグラデーションなし）とボール
    line([(0.150, 0.872), (0.885, 0.872)],
         (255, 255, 255, 210 if small else 150), 0.020 if small else 0.006)
    circ((0.845, 0.842), 0.042 if small else 0.030, WHITE)

    # --- 補助線（付け根へ収束する3本＋頭＋お尻） ---
    # 通常版は細い線と端の点。小さい版は太くし、白いシルエットの上でも
    # 読めるよう先に暗い縁取りを描いてから黄色を重ねる。
    O = (0.738, 0.825)   # 付け根（原点）
    W = guide_w          # 線の太さ
    ends = [
        (0.469, 0.120),  # A 首の線（首を通って斜め上へ）
        (0.362, 0.280),  # B ライトエルボーライン（右肘を通り斜め上へ）
        (0.281, 0.250),  # C シャフトの線（シャフト沿いに斜め上へ）
    ]
    # 頭のライン: 頭上の横線＋おでこの縦線の十字（小さい版は少し長く）
    head_h = [(0.430, 0.235), (0.700, 0.235)] if small else [(0.450, 0.235), (0.680, 0.235)]
    head_v = [(0.625, 0.140), (0.625, 0.380)] if small else [(0.625, 0.160), (0.625, 0.360)]
    # お尻のライン: 臀部後端の縦線（小さい版は少し長く）
    hip = [(0.360, 0.400), (0.360, 0.700)] if small else [(0.360, 0.420), (0.360, 0.680)]
    guide_lines = [[O, e] for e in ends] + [head_h, head_v, hip]
    if small:
        for pts in guide_lines:
            line(pts, GUIDE_EDGE, W * 1.5)
    for pts in guide_lines:
        line(pts, GUIDE, W)
    dot = max(0.013, W * 0.80) if small else 0.013
    for e in ends:
        if small:
            circ(e, dot * 1.30, GUIDE_EDGE)
        circ(e, dot, GUIDE)            # 端の点
        if not small:
            circ(e, 0.006, WHITE)
    end_dot = max(0.010, W * 0.65) if small else 0.010
    for e in head_h + head_v + hip:
        if small:
            circ(e, end_dot * 1.30, GUIDE_EDGE)
        circ(e, end_dot, GUIDE)
    # 付け根リング
    x, y = P(*O)
    rr = S * (0.048 if small else 0.030)
    if small:
        d.ellipse([x - rr, y - rr, x + rr, y + rr], outline=GUIDE_EDGE,
                  width=int(S * W * 1.5))
    d.ellipse([x - rr, y - rr, x + rr, y + rr], outline=GUIDE,
              width=int(S * (W if small else 0.011)))
    circ(O, 0.014 if small else 0.008, WHITE)

    if not small:
        # 内側の細い縁取り（ガラスのような光沢感）
        d.rounded_rectangle([m + S * 0.006, m + S * 0.006,
                             S - m - S * 0.006, S - m - S * 0.006],
                            r - S * 0.006, outline=(255, 255, 255, 70),
                            width=int(S * 0.005))

    return img.resize((1024, 1024), Image.LANCZOS)


# 小さいサイズ専用版の補助線の太さ（アイコン幅に対する割合）。
# 実寸で約0.6〜0.9px（縁取り込み約0.9〜1.3px）になる太さにする。
SMALL_GUIDE_W = {16: 0.038, 24: 0.033, 32: 0.028, 64: 0.020}


def small_icon(size):
    """size px用の小さいサイズ専用版を、その実寸で返す。"""
    return draw_icon(guide_w=SMALL_GUIDE_W[size], small=True).resize(
        (size, size), Image.LANCZOS)


def save_icns(path, icon, smalls):
    """ICNSを書く。16px(icp4)も含め、小さいサイズは専用版を使う。

    Pillow標準のICNS保存は16pxを入れないため、ここで組み立てる。
    ic11=32px(16pt@2x)、ic12=64px(32pt@2x)も専用版にする。
    """
    entries = [
        (b"icp4", smalls[16]),
        (b"icp5", smalls[32]),
        (b"ic11", smalls[32]),
        (b"ic12", smalls[64]),
        (b"ic07", icon.resize((128, 128), Image.LANCZOS)),
        (b"ic08", icon.resize((256, 256), Image.LANCZOS)),
        (b"ic13", icon.resize((256, 256), Image.LANCZOS)),
        (b"ic09", icon.resize((512, 512), Image.LANCZOS)),
        (b"ic14", icon.resize((512, 512), Image.LANCZOS)),
        (b"ic10", icon),
    ]
    chunks = []
    for typ, im in entries:
        buf = BytesIO()
        im.save(buf, "png")
        data = buf.getvalue()
        chunks.append(typ + struct.pack(">I", len(data) + 8) + data)
    toc = b"".join(typ + struct.pack(">I", len(c)) for (typ, _), c
                   in zip(entries, chunks))
    body = b"TOC " + struct.pack(">I", len(toc) + 8) + toc + b"".join(chunks)
    path.write_bytes(b"icns" + struct.pack(">I", len(body) + 8) + body)


def main():
    OUT.mkdir(exist_ok=True)
    icon = draw_icon()
    smalls = {size: small_icon(size) for size in SMALL_GUIDE_W}
    icon.save(OUT / "start-relay-icon.png")
    # ICO: 16・24・32pxは専用版、48px以上は通常版。
    # Pillowは append_images を渡すと未指定サイズを最後の画像から
    # 作ろうとして失敗するため、全サイズを実寸で渡す。
    frames = [smalls[16], smalls[24], smalls[32]] + [
        icon.resize((s, s), Image.LANCZOS) for s in (48, 64, 128)]
    icon.resize((256, 256), Image.LANCZOS).save(
        OUT / "start-relay.ico",
        sizes=[(16, 16), (24, 24), (32, 32), (48, 48),
               (64, 64), (128, 128), (256, 256)],
        append_images=frames)
    save_icns(OUT / "AppIcon.icns", icon, smalls)
    for name in ("start-relay-icon.png", "start-relay.ico", "AppIcon.icns"):
        p = OUT / name
        print(f"生成しました: {p} ({p.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
