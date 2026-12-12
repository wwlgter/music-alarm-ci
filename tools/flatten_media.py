"""把 media/fig/ 子目录下的配图平铺到 media/ 根目录，并统一加 fig_ 前缀。

原因：Lite Wearable 的 $media: 资源引用只支持文件名（不含路径），
子目录形式 $media:fig/xxx.png 无法被资源编译器正确解析。
平铺后引用形式为 $media:fig_<hash>.png。
"""
import os
import shutil
import sys

PROJ = sys.argv[1] if len(sys.argv) > 1 else '/workspace/GeoPKFit'

for mod in ('entry_rect', 'entry_circle'):
    media = os.path.join(PROJ, mod, 'src/main/resources/base/media')
    figdir = os.path.join(media, 'fig')
    if not os.path.isdir(figdir):
        continue
    moved = 0
    for fn in sorted(os.listdir(figdir)):
        if not fn.endswith('.png'):
            continue
        src = os.path.join(figdir, fn)
        stem = os.path.splitext(fn)[0]
        dst = os.path.join(media, f'fig_{stem}.png')
        if os.path.exists(dst):
            os.remove(src)
            continue
        shutil.move(src, dst)
        moved += 1
    if os.path.isdir(figdir) and not os.listdir(figdir):
        os.rmdir(figdir)
    total = len([f for f in os.listdir(media) if f.startswith('fig_')])
    print(f'{mod}: 移动 {moved} 张，media/fig_*.png 共 {total} 张')
