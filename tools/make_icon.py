"""生成「地理PK课堂」应用图标。

规格（官方 FAQ）：穿戴应用图标过大也会导致安装失败，打进 HAP 的图标用 114×114。
另在 `_preview/` 输出 216 / 512 大图，仅供 AppGallery 控制台上传，不进 HAP。
设计：深色底 + 蓝色地球轮廓 + PK 对战箭头，适配手表深色主题与户外强光。
"""
from PIL import Image, ImageDraw
import os

BG = (11, 14, 20, 255)        # #0B0E14 应用深色底
BLUE = (46, 107, 230, 255)     # #2E6BE6 主色
RED = (239, 68, 68, 255)       # #EF4444 对手色
WHITE = (255, 255, 255, 255)
AMBER = (245, 158, 11, 255)    # #F59E0B


def draw_icon(size):
    S = size * 8  # 超采样后缩放，边缘更平滑
    im = Image.new('RGBA', (S, S), BG)
    d = ImageDraw.Draw(im)

    cx, cy = S * 0.5, S * 0.46
    r = S * 0.30

    # 地球：外圈 + 经纬线
    d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=BLUE, width=int(S * 0.035))
    # 赤道
    d.ellipse([cx - r, cy - r * 0.32, cx + r, cy + r * 0.32], outline=BLUE, width=int(S * 0.022))
    # 经线
    d.ellipse([cx - r * 0.42, cy - r, cx + r * 0.42, cy + r], outline=BLUE, width=int(S * 0.022))
    # 上下极线
    d.arc([cx - r, cy - r * 0.72, cx + r, cy + r * 0.72], 0, 360, fill=BLUE, width=int(S * 0.018))
    d.arc([cx - r, cy - r * 0.28, cx + r, cy + r * 1.28], 0, 360, fill=BLUE, width=int(S * 0.018))

    # 对战：左右两个箭头指向中间
    ay = cy
    aw = S * 0.23
    ah = S * 0.095
    gap = r * 0.66
    lw = int(S * 0.030)

    # 左箭头（蓝）指向右
    x1 = cx - gap
    d.polygon([(x1, ay), (x1 - aw, ay - ah), (x1 - aw, ay + ah)], fill=BLUE)
    # 右箭头（红）指向左
    x2 = cx + gap
    d.polygon([(x2, ay), (x2 + aw, ay - ah), (x2 + aw, ay + ah)], fill=RED)

    # 中央 PK 徽标：金色圆角底
    bw, bh = S * 0.34, S * 0.23
    d.rounded_rectangle(
        [cx - bw / 2, ay - bh / 2, cx + bw / 2, ay + bh / 2],
        radius=int(S * 0.038), fill=AMBER
    )
    # "PK" 字形（用几何笔画绘制，避免依赖字体）
    k = int(S * 0.034)
    # P
    px, py = cx - bw * 0.26, ay
    d.line([(px, py - bh * 0.28), (px, py + bh * 0.28)], fill=BG, width=k)
    d.line([(px, py - bh * 0.28), (px + k * 1.5, py - bh * 0.28)], fill=BG, width=k)
    d.line([(px + k * 1.5, py - bh * 0.28), (px + k * 1.5, py)], fill=BG, width=k)
    d.line([(px, py), (px + k * 1.5, py)], fill=BG, width=k)
    # K
    kx = cx + bw * 0.04
    d.line([(kx, py - bh * 0.28), (kx, py + bh * 0.28)], fill=BG, width=k)
    d.line([(kx, py), (kx + k * 1.6, py - bh * 0.28)], fill=BG, width=k)
    d.line([(kx, py), (kx + k * 1.6, py + bh * 0.28)], fill=BG, width=k)

    return im.resize((size, size), Image.LANCZOS)


def main():
    import argparse
    ap = argparse.ArgumentParser(description='生成应用图标')
    ap.add_argument('proj', nargs='?', default='/workspace/GeoPKFit', help='工程根目录')
    ap.add_argument('--size', type=int, default=114,
                    help='打进 HAP 的图标尺寸（官方 FAQ：图标太大会安装失败，默认 114）')
    args = ap.parse_args()
    proj = args.proj
    size = args.size

    # 1. 打进 HAP 的图标：AppScope + 两个 Module，统一尺寸
    icon = draw_icon(size)
    targets = [
        f'{proj}/AppScope/resources/base/media/icon.png',
        f'{proj}/entry_rect/src/main/resources/base/media/icon.png',
        f'{proj}/entry_circle/src/main/resources/base/media/icon.png',
    ]
    for target in targets:
        os.makedirs(os.path.dirname(target), exist_ok=True)
        icon.save(target, optimize=True)

    # 2. 仅供 AppGallery 控制台上传的大图（不打进 HAP）
    out_dir = os.path.join(proj, '_preview')
    os.makedirs(out_dir, exist_ok=True)
    for big in (216, 512):
        draw_icon(big).save(os.path.join(out_dir, f'app_icon_{big}.png'), optimize=True)

    print(f'HAP 内图标：{size}×{size}（{len(targets)} 处）')
    for p in targets:
        im = Image.open(p)
        print(f'  {p}: {im.size} {os.path.getsize(p)}B')
    print('AGC 上传用大图（不进 HAP）：_preview/app_icon_216.png / app_icon_512.png')


if __name__ == '__main__':
    main()
