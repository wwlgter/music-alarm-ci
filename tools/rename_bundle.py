"""
上架前替换 bundleName（应用包名）。

为什么需要它：
  AppGallery 上架要求包名为「自有域名反写」格式，且**提交后不可修改**。
  工程当前用的是占位包名 com.geopk.watch，正式提审前必须换成你自己的。
  双 Module 架构下包名出现在 3 个文件里，手改极易漏改导致安装失败。

会同步修改：
  AppScope/app.json5
  entry_rect/src/main/config.json
  entry_circle/src/main/config.json
并可选同步 vendor（--vendor）。

用法：
  python3 tools/rename_bundle.py com.yourcompany.geopk              # 直接改
  python3 tools/rename_bundle.py com.yourcompany.geopk --dry-run    # 只预览
  python3 tools/rename_bundle.py com.yourcompany.geopk --vendor yourcompany
"""
import argparse
import os
import re
import sys

PROJ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

TARGETS = [
    'AppScope/app.json5',
    'entry_rect/src/main/config.json',
    'entry_circle/src/main/config.json',
]

BUNDLE_RE = re.compile(r'("bundleName"\s*:\s*")([^"]+)(")')
VENDOR_RE = re.compile(r'("vendor"\s*:\s*")([^"]+)(")')

# 明显不能用于上架的包名
FORBIDDEN_PREFIX = ('com.example', 'com.huawei', 'com.test', 'com.demo')


def validate(bundle):
    errs = []
    if not re.fullmatch(r'[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2,}', bundle):
        errs.append('必须为反向域名格式，至少 3 段，全小写，仅含字母/数字/下划线，'
                    '且每段以字母开头，例如 com.yourcompany.geopk')
    for p in FORBIDDEN_PREFIX:
        if bundle.startswith(p):
            errs.append(f'不能使用 {p}.* 作为上架包名（AppGallery 会驳回）')
    if len(bundle) > 64:
        errs.append('包名长度建议不超过 64 字符')
    if bundle.endswith('.'):
        errs.append('包名不能以点结尾')
    return errs


def main():
    ap = argparse.ArgumentParser(description='同步替换双 Module 工程的 bundleName')
    ap.add_argument('bundle', help='新的包名，如 com.yourcompany.geopk')
    ap.add_argument('--vendor', help='同时替换 vendor 字段（可选）')
    ap.add_argument('--dry-run', action='store_true', help='只显示将要发生的修改，不落盘')
    args = ap.parse_args()

    errs = validate(args.bundle)
    if errs:
        print('包名校验未通过：')
        for e in errs:
            print(f'  ✗ {e}')
        sys.exit(1)

    changed_any = False
    for rel in TARGETS:
        path = os.path.join(PROJ, rel)
        if not os.path.exists(path):
            print(f'  ✗ 文件不存在: {rel}')
            sys.exit(1)
        with open(path, encoding='utf-8') as f:
            src = f.read()

        m = BUNDLE_RE.search(src)
        old = m.group(2) if m else None
        new_src = BUNDLE_RE.sub(lambda mo: mo.group(1) + args.bundle + mo.group(3), src)

        vendor_old = None
        if args.vendor:
            mv = VENDOR_RE.search(new_src)
            vendor_old = mv.group(2) if mv else None
            new_src = VENDOR_RE.sub(lambda mo: mo.group(1) + args.vendor + mo.group(3), new_src)

        if new_src == src:
            print(f'  = {rel}: 无需修改')
            continue
        changed_any = True
        detail = f'bundleName {old} → {args.bundle}'
        if args.vendor and vendor_old:
            detail += f'；vendor {vendor_old} → {args.vendor}'
        print(f'  {"预览" if args.dry_run else "已改"} {rel}: {detail}')
        if not args.dry_run:
            with open(path, 'w', encoding='utf-8') as f:
                f.write(new_src)

    print()
    if args.dry_run:
        print('（dry-run，未写入任何文件）')
        return

    # 改完必须复查：两个 Module 包名必须一致
    names = set()
    for rel in TARGETS:
        with open(os.path.join(PROJ, rel), encoding='utf-8') as f:
            m = BUNDLE_RE.search(f.read())
            names.add(m.group(2) if m else '<缺失>')
    if names == {args.bundle}:
        print(f'✓ 3 处 bundleName 已统一为 {args.bundle}')
    else:
        print(f'✗ bundleName 未统一，当前值: {sorted(names)}')
        sys.exit(1)

    print()
    print('后续必做：')
    print('  1. python3 tools/check_sync.py          # 确认双 Module 仍一致')
    print('  2. python3 tools/verify_project.py      # 确认资源引用未被破坏')
    print('  3. README.md / _preview/上架材料清单.md 里提到的旧包名请一并更新')
    print('  4. 在 DevEco Studio 重新编译并跑一遍两个模拟器')
    print('  ⚠ 包名一旦提交到 AppGallery 即不可修改，请确认无误后再提审')


if __name__ == '__main__':
    main()
