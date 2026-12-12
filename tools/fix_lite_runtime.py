"""按 FIT3 真机实测规范修复 Lite 运行时 API（仅作用于 GeoPKFit-CI）。

修复三处会导致题库完全加载失败/配图全挂的问题：
  1. require('@system.fileio') + path 参数  →  import '@system.file' + uri 参数
  2. 相对路径 'shards/x.json'  →  internal://app/rawfile/shards/x.json
  3. 19KB 分片超过 readText 默认 4096 字节上限 → 先 file.get 取长度，串行分块读
  4. '$media:fig_xxx' 动态拼接（编译期静态替换，真机取不到）
     → '/common/img/fig_xxx.png'，图片移到 js/default/common/img/

用法：python3 tools/fix_lite_runtime.py
"""
import os
import re
import shutil

PROJ = '/workspace/GeoPKFit-CI'

NEW_READ = """/** 读取 rawfile 下的文本资源（Lite 实测：file.get 取长度 + 4096 字节串行分块） */
function readRaw(path) {
  return new Promise((resolve, reject) => {
    const uri = 'internal://app/rawfile/' + path;
    const CHUNK = 4096;
    systemFile.get({
      uri: uri,
      success: (meta) => {
        const len = Number(meta && meta.length) || 0;
        const count = Math.ceil(len / CHUNK);
        if (count <= 0) { resolve(''); return; }
        let text = '';
        let idx = 0;
        const step = () => {
          if (idx >= count) { resolve(text); return; }
          systemFile.readText({
            uri: uri,
            position: idx * CHUNK,
            length: CHUNK,
            success: (d) => {
              text += (d && d.text) ? d.text : '';
              idx++;
              step();
            },
            fail: (_d, code) => {
              if (idx === 0) {
                reject(new Error('读取失败 ' + uri + ' code=' + code));
              } else {
                idx++;
                step();
              }
            }
          });
        };
        step();
      },
      fail: (_meta, code) => {
        reject(new Error('文件不存在 ' + uri + ' code=' + code));
      }
    });
  });
}
"""

OLD_READ_RE = re.compile(
    r"/\*\* 读取 rawfile 下的文本资源 \*/\s*function readRaw\(path\) \{.*?\n\}\n",
    re.S,
)


def rewrite(path, fn):
    with open(path, encoding='utf-8') as f:
        src = f.read()
    new = fn(src)
    if new != src:
        with open(path, 'w', encoding='utf-8') as f:
            f.write(new)
        print('已修改', path)


def fix_bank(src):
    src = OLD_READ_RE.sub(NEW_READ, src, count=1)
    if "import systemFile from '@system.file';" not in src:
        # 插到文件顶部注释块之后
        marker = '*/\n'
        pos = src.find(marker)
        src = src[:pos + len(marker)] + "\nimport systemFile from '@system.file';\n" + src[pos + len(marker):]
    src = src.replace("return '$media:fig_' + question.g;",
                      "return '/common/img/fig_' + question.g + '.png';")
    return src


def fix_play(src):
    return src.replace("this.figureSrc = q.g ? '$media:fig_' + q.g : '';",
                       "this.figureSrc = q.g ? '/common/img/fig_' + q.g + '.png' : '';")


def main():
    for mod in ('entry_rect', 'entry_circle'):
        js = f'{PROJ}/{mod}/src/main/js/default'
        rewrite(f'{js}/common/bank.js', fix_bank)
        rewrite(f'{js}/pages/play/index.js', fix_play)

        src_dir = f'{js}/common/img'
        os.makedirs(src_dir, exist_ok=True)
        media_dir = f'{PROJ}/{mod}/src/main/resources/base/media'
        moved = 0
        for fn in os.listdir(media_dir):
            if fn.startswith('fig_') and fn.endswith('.png'):
                shutil.move(os.path.join(media_dir, fn), os.path.join(src_dir, fn))
                moved += 1
        print(f'{mod}: 配图移动到 common/img/ 共 {moved} 张')

        # 更新注释
        p = f'{js}/common/bank.js'
        with open(p, encoding='utf-8') as f:
            t = f.read()
        t = t.replace('media/fig_<指纹>.png', 'common/img/fig_<指纹>.png')
        t = t.replace('引用形式为 $media:fig_xxxx', '引用形式为 /common/img/fig_xxxx.png')
        with open(p, 'w', encoding='utf-8') as f:
            f.write(t)

    print()
    print('运行时 API 修复完成。')


if __name__ == '__main__':
    main()
