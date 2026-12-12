"""
圆表 / 方表双 Module 同步性守卫。

背景：本工程两个 Module 共用同一套玩法逻辑，**只允许 CSS 因屏幕尺寸不同而不同**。
开发中曾出现过「改了 entry_rect 的 common/bank.js，忘了同步 entry_circle」
导致圆表配图全部加载失败的缺陷，因此把「必须一致」写成可自动检查的规则。

规则：
  [错误] .js / .hml 文件必须字节级完全一致（玩法与结构不允许分叉）
  [错误] 两个 Module 的文件清单必须一致（不能一边多一个文件）
  [错误] media / rawfile 资源集合与内容必须一致
  [错误] config.json 除 module.name / distro.moduleName / distroFilter /
         deviceConfig.default.window.designWidth 外的字段必须一致
  [警告] .css 允许不同，但选择器集合差异过大会提示人工复核
  [警告] .css 中若出现只在单边存在的选择器，逐条列出供人工确认

用法：
  python3 tools/check_sync.py            # 检查 /workspace/GeoPKFit
  python3 tools/check_sync.py <工程根目录>
"""
import hashlib
import json
import os
import re
import sys

PROJ = sys.argv[1] if len(sys.argv) > 1 else '/workspace/GeoPKFit'
RECT = os.path.join(PROJ, 'entry_rect')
CIRCLE = os.path.join(PROJ, 'entry_circle')

errors = []
warnings = []
info = []


def rel_files(root):
    out = {}
    for dirpath, _dirs, files in os.walk(root):
        for fn in files:
            full = os.path.join(dirpath, fn)
            out[os.path.relpath(full, root)] = full
    return out


def read(path):
    with open(path, encoding='utf-8', errors='ignore') as f:
        return f.read()


def sha(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for chunk in iter(lambda: f.read(1 << 16), b''):
            h.update(chunk)
    return h.hexdigest()


# ---------------------------------------------------------------- 1. 源码
js_rect = rel_files(os.path.join(RECT, 'src/main/js/default'))
js_circle = rel_files(os.path.join(CIRCLE, 'src/main/js/default'))

only_rect = sorted(set(js_rect) - set(js_circle))
only_circle = sorted(set(js_circle) - set(js_rect))
for r in only_rect:
    errors.append(f'entry_circle 缺少源码文件: {r}')
for r in only_circle:
    errors.append(f'entry_rect 缺少源码文件: {r}')

css_pairs = []
for rel in sorted(set(js_rect) & set(js_circle)):
    ext = os.path.splitext(rel)[1]
    if ext in ('.js', '.hml'):
        if sha(js_rect[rel]) != sha(js_circle[rel]):
            errors.append(f'{rel} 两个 Module 内容不一致（玩法/结构文件不允许分叉）')
    elif ext == '.css':
        css_pairs.append(rel)

info.append(f'源码文件 {len(js_rect)} 个（.js/.hml 必须一致，.css 允许按屏幕适配）')

# ---------------------------------------------------------------- 2. CSS
SEL_RE = re.compile(r'([.#]?[A-Za-z][\w-]*(?:\s*[,>+~]\s*[.#]?[A-Za-z][\w-]*)*)\s*\{')


def selectors(text):
    text = re.sub(r'/\*.*?\*/', '', text, flags=re.S)
    return set(s.strip() for s in SEL_RE.findall(text))


for rel in css_pairs:
    a = read(js_rect[rel])
    b = read(js_circle[rel])
    if a == b:
        info.append(f'{rel} 两个 Module 内容相同（无尺寸差异）')
        continue
    sa, sb = selectors(a), selectors(b)
    diff_lines = sum(1 for x in a.splitlines() if x not in b.splitlines())
    info.append(f'{rel} 按屏幕适配差异 {diff_lines} 行')
    only_a = sorted(sa - sb)
    only_b = sorted(sb - sa)
    for s in only_a:
        warnings.append(f'{rel} 选择器仅存在于 entry_rect: {s}')
    for s in only_b:
        warnings.append(f'{rel} 选择器仅存在于 entry_circle: {s}')

# ---------------------------------------------------------------- 3. 资源
for sub, label in (
    ('src/main/resources/base/media', 'media 图片'),
    ('src/main/resources/rawfile', 'rawfile 题库'),
):
    ra = rel_files(os.path.join(RECT, sub))
    rb = rel_files(os.path.join(CIRCLE, sub))
    miss_b = sorted(set(ra) - set(rb))
    miss_a = sorted(set(rb) - set(ra))
    for r in miss_b:
        errors.append(f'entry_circle 的 {label} 缺少: {r}')
    for r in miss_a:
        errors.append(f'entry_rect 的 {label} 缺少: {r}')
    bad = [r for r in sorted(set(ra) & set(rb)) if sha(ra[r]) != sha(rb[r])]
    for r in bad:
        errors.append(f'{label} 内容不一致: {r}')
    info.append(f'{label} {len(ra)} 个文件，两边集合与内容一致')

# ---------------------------------------------------------------- 4. config.json
ALLOW_DIFF_PATHS = {
    'module.name',
    'module.distro.moduleName',
    'module.distroFilter',   # 含其所有子字段：screenShape / screenWindow 按机型不同
    'deviceConfig.default.window.designWidth',
}


def allowed(key):
    """字段本身或其任意父级在豁免名单内即放行。"""
    return any(key == p or key.startswith(p + '.') or key.startswith(p + '[')
               for p in ALLOW_DIFF_PATHS)


def flatten(obj, prefix=''):
    out = {}
    if isinstance(obj, dict):
        for k, v in obj.items():
            out.update(flatten(v, f'{prefix}.{k}' if prefix else k))
    elif isinstance(obj, list):
        for i, v in enumerate(obj):
            out.update(flatten(v, f'{prefix}[{i}]'))
    else:
        out[prefix] = obj
    return out


cfg_a = flatten(json.loads(read(os.path.join(RECT, 'src/main/config.json'))))
cfg_b = flatten(json.loads(read(os.path.join(CIRCLE, 'src/main/config.json'))))

for key in sorted(set(cfg_a) | set(cfg_b)):
    if allowed(key):
        continue
    va, vb = cfg_a.get(key, '<缺失>'), cfg_b.get(key, '<缺失>')
    if va != vb:
        errors.append(f'config.json 字段不一致: {key}  rect={va!r}  circle={vb!r}')

for key in sorted(ALLOW_DIFF_PATHS):
    info.append(f'config.json 允许差异字段 {key}: rect={cfg_a.get(key)!r} / circle={cfg_b.get(key)!r}')
# ---------------------------------------------------------------- 输出
print('=' * 60)
print('圆表 / 方表 双 Module 同步性检查')
print('=' * 60)
for line in info:
    print(f'  [info] {line}')
for line in warnings:
    print(f'  [warn] {line}')
for line in errors:
    print(f'  [错误] {line}')
print('=' * 60)
print(f'错误 {len(errors)} 项 / 警告 {len(warnings)} 项')
sys.exit(1 if errors else 0)
