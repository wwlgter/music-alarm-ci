"""把双 Module 构建出的 .app 拆成两个单 HAP 的 .app，供 sign-app-to-hap.js 分别签名。

背景：sign-app-to-hap.js 只取 .app 里第一个 .hap 签名。
我们的工程有 entry_rect + entry_circle 两个 Module，
若直接签会丢掉另一个形状的版本。

用法：python3 tools/split_app.py <input.app> <out_dir>
输出：<out_dir>/musicalarm_rect.app / <out_dir>/musicalarm_circle.app
"""
import os
import sys
import zipfile


def main():
    if len(sys.argv) != 3:
        print('用法: python3 tools/split_app.py <input.app> <out_dir>')
        return 2
    src, out_dir = sys.argv[1], sys.argv[2]
    os.makedirs(out_dir, exist_ok=True)

    with zipfile.ZipFile(src, 'r') as z:
        haps = [(i, z.read(i.filename)) for i in z.infolist()
                if i.filename.endswith('.hap')]

    if not haps:
        print('未找到 .hap')
        return 1
    print(f'找到 {len(haps)} 个 HAP')

    results = []
    for idx, (info, data) in enumerate(haps):
        name = info.filename.lower()
        if 'circle' in name:
            label = 'circle'
        elif 'rect' in name:
            label = 'rect'
        else:
            label = f'hap{idx}'
        dst = os.path.join(out_dir, f'musicalarm_{label}.app')
        with zipfile.ZipFile(dst, 'w', zipfile.ZIP_DEFLATED) as zout:
            ni = zipfile.ZipInfo(info.filename, date_time=info.date_time)
            ni.compress_type = zipfile.ZIP_DEFLATED
            ni.external_attr = info.external_attr
            ni.create_system = info.create_system
            zout.writestr(ni, data)
        results.append((label, dst))
        print(f'  {label}: {dst} ({len(data)} B)')
    return 0


if __name__ == '__main__':
    sys.exit(main())
