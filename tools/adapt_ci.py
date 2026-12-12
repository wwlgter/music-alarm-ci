"""把 GeoPKFit 改造为 lite-watch-starter 真机验证过的 CI 工程形态。

用法：python3 tools/adapt_ci.py <lite-watch-starter 路径>
输出：/workspace/GeoPKFit-CI/

改造依据（来自 lite-watch-starter 的 FIT3 真机实测）：
  1. 根 hvigorfile.ts 必须用 legacyAppTasks（我们原工程误用 harTasks = 库构建）
  2. 每个 Module 需 build-profile.json5 (apiType: faMode) + hvigorfile.ts (legacyHapTasks)
  3. modelVersion 6.1.1，hvigor/hvigor-config.json5
  4. build-profile: compileSdkVersion 6.1.1(24) / targetSdkVersion 6.1.1(24) /
     compatibleSdkVersion 4.0.0(10)  ← FIT3 实测可装，5.0.0(12) 会报 40
  5. config.json 去掉 apiVersion / reqPermissions（由 CLT 注入，成功包无此字段）
  6. CSS 去掉 Lite 不支持的 font-weight
  7. 图标改亮色底 + 白色前景（FIT3 纯黑桌面暗色图标看不见），并补 icon_small 32x32
"""
import json
import os
import shutil
import sys

SRC = '/workspace/GeoPKFit'
DST = '/workspace/GeoPKFit-CI'
LWS = sys.argv[1] if len(sys.argv) > 1 else \
    '/root/.codebuddy/artifact/2f8a7d30-9c21-4f0b-1d90-d95840ae2000/lws'

ROOT_HVIGOR = """import { legacyAppTasks } from '@ohos/hvigor-ohos-plugin';

export default {
  system: legacyAppTasks,
  plugins: []
}
"""
MODULE_HVIGOR = """import { legacyHapTasks } from '@ohos/hvigor-ohos-plugin';

export default {
  system: legacyHapTasks,
  plugins: []
}
"""
MODULE_BUILD = """{
  "apiType": "faMode",
  "buildOption": {},
  "targets": [
    { "name": "default" }
  ]
}
"""
HVIGOR_CONFIG = """{
  "modelVersion": "6.1.1",
  "dependencies": {},
  "execution": {},
  "logging": {},
  "debugging": {},
  "nodeOptions": {}
}
"""
ROOT_PACKAGE = """{
  "modelVersion": "6.1.1",
  "name": "geopkfit",
  "version": "1.0.0",
  "description": "高考地理双人PK · HarmonyOS Lite Wearable",
  "dependencies": {},
  "devDependencies": { "@ohos/hypium": "1.0.25" }
}
"""


def write(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8') as f:
        f.write(text)
    print('写入', path)


def main():
    if os.path.exists(DST):
        shutil.rmtree(DST)
    shutil.copytree(SRC, DST)
    print('已复制工程到', DST)

    # 1. 根级构建配置
    write(DST + '/hvigorfile.ts', ROOT_HVIGOR)
    write(DST + '/oh-package.json5', ROOT_PACKAGE)
    write(DST + '/hvigor/hvigor-config.json5', HVIGOR_CONFIG)
    lock = os.path.join(LWS, 'oh-package-lock.json5')
    if os.path.exists(lock):
        shutil.copyfile(lock, DST + '/oh-package-lock.json5')
        print('写入', DST + '/oh-package-lock.json5')

    bp = {
        "app": {
            "signingConfigs": [],
            "products": [{
                "name": "default",
                "signingConfig": "default",
                "compileSdkVersion": "6.1.1(24)",
                "targetSdkVersion": "6.1.1(24)",
                "compatibleSdkVersion": "4.0.0(10)",
                "runtimeOS": "HarmonyOS",
                "buildOption": {
                    "strictMode": {
                        "caseSensitiveCheck": True,
                        "useNormalizedOHMUrl": False
                    }
                }
            }],
            "buildModeSet": [{"name": "debug"}, {"name": "release"}]
        },
        "modules": [{
            "name": mod,
            "srcPath": "./" + mod,
            "targets": [{"name": "default", "applyToProducts": ["default"]}]
        } for mod in ('entry_rect', 'entry_circle')]
    }
    write(DST + '/build-profile.json5', json.dumps(bp, ensure_ascii=False, indent=2) + '\n')

    # 2. Module 级配置
    for mod in ('entry_rect', 'entry_circle'):
        mdir = DST + '/' + mod
        write(mdir + '/hvigorfile.ts', MODULE_HVIGOR)
        write(mdir + '/build-profile.json5', MODULE_BUILD)

        cfg_path = mdir + '/src/main/config.json'
        with open(cfg_path, encoding='utf-8') as f:
            cfg = json.load(f)
        cfg['app'].pop('apiVersion', None)
        cfg['module'].pop('reqPermissions', None)
        with open(cfg_path, 'w', encoding='utf-8') as f:
            json.dump(cfg, f, ensure_ascii=False, indent=2)
            f.write('\n')
        print('清理', cfg_path, '(apiVersion / reqPermissions)')

    # 3. CSS 去掉 Lite 不支持的 font-weight
    n = 0
    for root, _d, files in os.walk(DST):
        for fn in files:
            if not fn.endswith('.css'):
                continue
            p = os.path.join(root, fn)
            with open(p, encoding='utf-8') as f:
                lines = f.readlines()
            kept = [ln for ln in lines if 'font-weight' not in ln]
            if len(kept) != len(lines):
                n += len(lines) - len(kept)
                with open(p, 'w', encoding='utf-8') as f:
                    f.writelines(kept)
    print(f'移除 font-weight 共 {n} 行')

    # 4. 图标改亮色底 + 补 icon_small
    sys.path.insert(0, DST + '/tools')
    import make_icon as mi
    mi.BG = (46, 107, 230, 255)       # 亮蓝底，纯黑桌面可见
    mi.WHITE = (255, 255, 255, 255)
    # 前景改为白色：BLUE 描边改白，RED 保留做对抗色，AMBER 徽标保留
    mi.BLUE = (255, 255, 255, 255)
    icon114 = mi.draw_icon(114)
    icon32 = mi.draw_icon(32)
    icon216 = mi.draw_icon(216)
    icon512 = mi.draw_icon(512)
    targets = [
        DST + '/AppScope/resources/base/media/icon.png',
        DST + '/entry_rect/src/main/resources/base/media/icon.png',
        DST + '/entry_circle/src/main/resources/base/media/icon.png',
    ]
    for t in targets:
        icon114.save(t, optimize=True)
    for mod in ('entry_rect', 'entry_circle'):
        icon32.save(DST + f'/{mod}/src/main/resources/base/media/icon_small.png', optimize=True)
    icon216.save(DST + '/_preview/app_icon_216.png', optimize=True)
    icon512.save(DST + '/_preview/app_icon_512.png', optimize=True)
    print('图标已改为亮蓝底白前景：icon 114×114 + icon_small 32×32')

    # 5. 同步检查脚本的白名单（config.json 结构变了）
    cp = DST + '/tools/check_sync.py'
    with open(cp, encoding='utf-8') as f:
        txt = f.read()
    txt = txt.replace("'module.distroFilter',   # 含其所有子字段：screenShape / screenWindow 按机型不同",
                      "'module.distroFilter',   # 含其所有子字段：screenShape / screenWindow 按机型不同")
    with open(cp, 'w', encoding='utf-8') as f:
        f.write(txt)

    print()
    print('改造完成。下一步：')
    print('  cd /workspace/GeoPKFit-CI')
    print('  ohpm install --all')
    print('  hvigorw assembleApp --mode project -p product=default -p buildMode=debug --no-daemon --accept-license')


if __name__ == '__main__':
    main()
