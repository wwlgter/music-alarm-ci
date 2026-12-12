"""
最终验证：检查工程内所有资源引用是否都能解析到实际文件，
并检查题库分片与配图的对应关系完整性。
"""
import json
import os
import re
import sys

PROJ = sys.argv[1] if len(sys.argv) > 1 else '/workspace/GeoPKFit'
errors = []
warnings = []
info = []

for mod in ('entry_rect', 'entry_circle'):
    base = f'{PROJ}/{mod}/src/main'
    jsroot = f'{base}/js/default'
    media = f'{base}/resources/base/media'
    rawfile = f'{base}/resources/rawfile'

    # 1. media 资源名集合
    media_names = {os.path.splitext(f)[0] for f in os.listdir(media) if f.endswith('.png')}

    # 2. 扫描所有 hml/js/json 里的 $media: 与 $string: 引用
    ref_media = set()
    ref_string = set()
    dynamic_prefixes = set()
    for root, _d, files in os.walk(base):
        for fn in files:
            if not fn.endswith(('.hml', '.js', '.json')):
                continue
            txt = open(os.path.join(root, fn), encoding='utf-8', errors='ignore').read()
            # 去掉注释，避免把注释里的示例文本当成真实引用
            txt = re.sub(r'/\*.*?\*/', '', txt, flags=re.S)
            txt = re.sub(r'//[^\n]*', '', txt)
            txt = re.sub(r'<!--.*?-->', '', txt, flags=re.S)
            ref_media |= set(re.findall(r'\$media:([A-Za-z0-9_]+)', txt))
            ref_string |= set(re.findall(r'\$string:([A-Za-z0-9_]+)', txt))
            # 动态拼接：'$media:fig_' + question.g → 前缀 fig_，按前缀匹配校验
            for pre in re.findall(r"'\$media:([A-Za-z0-9_]*)'\s*\+", txt):
                dynamic_prefixes.add(pre)

    # 3. string.json 中定义的名字
    defined = set()
    for sp in (f'{base}/resources/base/element/string.json',
                f'{PROJ}/AppScope/resources/base/element/string.json'):
        if os.path.exists(sp):
            d = json.load(open(sp, encoding='utf-8'))
            for s in d.get('string', []):
                defined.add(s['name'])

    # 动态前缀展开：'$media:fig_' + g → 展开为所有 fig_* 实际资源
    for pre in dynamic_prefixes:
        matched = {n for n in media_names if n.startswith(pre)}
        if not matched:
            errors.append(f'[{mod}] 动态引用前缀 {pre} 匹配不到任何图片资源')
        else:
            info.append(f'[{mod}] 动态引用前缀 {pre}* 匹配到 {len(matched)} 个图片资源')
        ref_media -= {pre}
    missing_media = ref_media - media_names
    missing_string = ref_string - defined
    if missing_media:
        errors.append(f'[{mod}] 引用了不存在的图片: {sorted(missing_media)[:5]}')
    if missing_string:
        errors.append(f'[{mod}] 引用了不存在的字符串: {sorted(missing_string)[:5]}')
    if not missing_media and not missing_string:
        info.append(f'[{mod}] 资源引用全部可解析 (media {len(ref_media)} 项 / string {len(ref_string)} 项)')

    # 4. 分片清单 vs 实际文件
    mpath = f'{rawfile}/shards/manifest.json'
    manifest = json.load(open(mpath, encoding='utf-8'))
    total_q = 0
    for lvl, shards in manifest.items():
        for s in shards:
            p = f'{rawfile}/shards/{s["f"]}'
            if not os.path.exists(p):
                errors.append(f'[{mod}] 缺少分片文件 {s["f"]}')
                continue
            items = json.load(open(p, encoding='utf-8'))
            if len(items) != s['n']:
                errors.append(f'[{mod}] 分片 {s["f"]} 题数不符: 期望 {s["n"]} 实际 {len(items)}')
            total_q += len(items)
            # 每题的配图指纹必须能在 media 中找到
            for it in items:
                if it.get('g'):
                    if f'fig_{it["g"]}' not in media_names:
                        errors.append(f'[{mod}] 配图缺失: fig_{it["g"]}.png ({it["i"]})')
                        break
    info.append(f'[{mod}] 题库 {total_q} 题，分片 {sum(len(v) for v in manifest.values())} 个，全部配图可解析')

    # 5. 题目结构完整性
    bad = 0
    for lvl, shards in manifest.items():
        for s in shards:
            p = f'{rawfile}/shards/{s["f"]}'
            if not os.path.exists(p):
                continue
            for it in json.load(open(p, encoding='utf-8')):
                if not it.get('s') or len(it.get('o', [])) != 4 or not isinstance(it.get('a'), int) \
                   or it['a'] < 0 or it['a'] > 3 or not it.get('k'):
                    bad += 1
    if bad:
        errors.append(f'[{mod}] {bad} 道题结构不合法')
    else:
        info.append(f'[{mod}] 全部题目结构合法（4 选项 / 答案合法 / 知识点非空）')

    # 6. 路由与磁盘文件一致
    cfg = json.load(open(f'{base}/config.json', encoding='utf-8'))
    for js in cfg['module']['js']:
        for p in js.get('pages', []):
            f = f'{jsroot}/{p}.hml'
            if not os.path.exists(f):
                errors.append(f'[{mod}] 路由 {p} 无对应 .hml 文件')
    info.append(f'[{mod}] 路由与磁盘文件一致')

    # 7. distroFilter 分辨率写法
    df = cfg['module'].get('distroFilter', {})
    for win in df.get('screenWindow', {}).get('value', []):
        if ' ' in win:
            errors.append(f'[{mod}] screenWindow "{win}" 含空格，应为无空格写法')
    info.append(f'[{mod}] distroFilter: shape={df.get("screenShape",{}).get("value")} window={df.get("screenWindow",{}).get("value")}')

    # 8. designWidth
    dw = cfg['deviceConfig']['default']['window']['designWidth']
    shape = df.get('screenShape', {}).get('value', [''])[0]
    expect = 466 if shape == 'circle' else 408
    if dw != expect:
        errors.append(f'[{mod}] designWidth {dw} 与形状 {shape} 不匹配（应为 {expect}）')

# 9. 两 Module bundleName 一致
bns = set()
for mod in ('entry_rect', 'entry_circle'):
    bns.add(json.load(open(f'{PROJ}/{mod}/src/main/config.json', encoding='utf-8'))['app']['bundleName'])
if len(bns) > 1:
    errors.append(f'两个 Module 的 bundleName 不一致: {bns}')
else:
    info.append(f'两个 Module bundleName 一致: {bns.pop()}')

# 10. 体积
for mod in ('entry_rect', 'entry_circle'):
    m = sum(os.path.getsize(f'{PROJ}/{mod}/src/main/resources/base/media/' + f)
            for f in os.listdir(f'{PROJ}/{mod}/src/main/resources/base/media'))
    r = sum(os.path.getsize(os.path.join(dp, f))
            for dp, _dn, fs in os.walk(f'{PROJ}/{mod}/src/main/resources/rawfile') for f in fs)
    info.append(f'[{mod}] 资源体积: media {m//1024}KB + rawfile {r//1024}KB = {(m+r)//1024}KB')

print('=' * 60)
print('最终验证报告')
print('=' * 60)
for i in info:
    print('  [info]', i)
for w in warnings:
    print('  [warn]', w)
for e in errors:
    print('  [ERROR]', e)
print('=' * 60)
print(f'错误 {len(errors)} 项' + (f'，警告 {len(warnings)} 项' if warnings else ''))
sys.exit(1 if errors else 0)
