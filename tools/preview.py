"""
手表 UI 预览：用 Chromium 以真机分辨率渲染各页面，验证布局不溢出、不裁切。

渲染方式：把 HML 转成等价 HTML（按 ArkUI.Lite 的 flex 语义写 CSS），
用真实题库数据填充，输出方表 408×480 与圆表 466×466 两套截图。
"""
import json
import os
import sys
import base64
from PIL import Image, ImageDraw, ImageFont

PROJ = '/workspace/GeoPKFit'
BUILD = '/root/.codebuddy/artifact/2f8a7d30-9c21-4f0b-1d90-d95840ae2000/build'
OUT = os.path.join(BUILD, 'preview')
os.makedirs(OUT, exist_ok=True)

# 取题库样例
bank = json.load(open(os.path.join(BUILD, 'bank_full.json'), encoding='utf-8'))
dd = json.load(open(os.path.join(BUILD, 'fig_dedup.json'), encoding='utf-8'))
q2fp = dd['q2fp']

with_fig = [q for q in bank if q['_id'] in q2fp]
with_mat = [q for q in bank if q.get('m') and q['_id'] not in q2fp]


def fig_b64(q):
    fp = q2fp.get(q['_id'])
    if not fp:
        return None
    for mod in ('entry_rect', 'entry_circle'):
        p = os.path.join(PROJ, mod, 'src/main/resources/base/media', f'fig_{fp}.png')
        if os.path.exists(p):
            with open(p, 'rb') as f:
                return 'data:image/png;base64,' + base64.b64encode(f.read()).decode()
    return None


CSS_COMMON = """
* { box-sizing: border-box; margin: 0; padding: 0; }
body { font-family: "Noto Sans CJK SC","Microsoft YaHei",sans-serif; background:#0B0E14; color:#fff; }
text { display:block; }
"""

# ---------- 方表 CSS（取自 entry_rect）----------
RECT_CSS = open(f'{PROJ}/entry_rect/src/main/js/default/pages/{{page}}/index.css'.replace('{page}', 'play'), encoding='utf-8').read()
CIRC_CSS = open(f'{PROJ}/entry_circle/src/main/js/default/pages/play/index.css', encoding='utf-8').read()

RECT_INDEX_CSS = open(f'{PROJ}/entry_rect/src/main/js/default/pages/index/index.css', encoding='utf-8').read()
CIRC_INDEX_CSS = open(f'{PROJ}/entry_circle/src/main/js/default/pages/index/index.css', encoding='utf-8').read()


def page_html(css, body, w, h, radius=0):
    return f"""<!DOCTYPE html><html><head><meta charset="utf-8"><style>{CSS_COMMON}{css}
body {{ width:{w}px; height:{h}px; overflow:hidden; }}
.container {{ width:{w}px !important; height:{h}px !important; }}
.stage.scroll {{ overflow-y:auto; overflow-x:hidden; display:block; position:relative; }}
.stage.scroll > div {{ width:100%; }}
</style></head><body>{body}</body></html>"""


def build_home(w, h, css):
    body = f"""
<div class="container">
  <div class="topbar"><text class="brand">地理PK课堂</text><text class="ver">v1.4.0</text></div>
  <div class="main">
    <div class="card"><text class="cardTitle">对战模式</text><text class="cardSub">轮流对战 · 一表两人</text></div>
    <div class="card"><text class="cardTitle">题库</text><text class="cardSub">2400 题 · 基础 / 进阶 / 竞赛</text></div>
    <div class="card"><text class="cardTitle">3 轮对战</text><text class="cardSub">点击调整轮数与选手名 ›</text></div>
  </div>
  <div class="actions"><div class="btnPrimary"><text class="btnPrimaryText">开始对战</text></div></div>
</div>"""
    return body


def build_setup(w, h, css):
    body = """
<div class="container">
  <div class="topbar"><text class="back">‹</text><text class="topTitle">对战设置</text><text class="topSpace"></text></div>
  <div class="main">
    <div class="row"><text class="rowLabel">对战轮数</text>
      <div class="stepper"><div class="stepBtn"><text class="stepText">−</text></div><text class="stepVal">3</text><div class="stepBtn"><text class="stepText">＋</text></div></div></div>
    <div class="row"><text class="rowLabel">选手一</text><div class="nameBox"><text class="nameText">玩家一</text></div></div>
    <div class="row"><text class="rowLabel">选手二</text><div class="nameBox"><text class="nameText">玩家二</text></div></div>
    <text class="hint">轮流对战：同一轮两人各答一组题，交替作答，按总分决胜</text>
  </div>
  <div class="actions"><div class="btnPrimary"><text class="btnPrimaryText">开始对战</text></div></div>
</div>"""
    return body


def build_play(w, h, css, q, mat, opts, answer, show_fig):
    fig = fig_b64(q) if show_fig else None
    fig_html = (f'<div class="figWrap"><img class="fig" src="{fig}"></div>' if fig else '')
    mat_html = f'<text class="material">{mat}</text>' if mat else ''
    hint = '<text class="scrollHint">上滑查看选项 ›</text>' if (len(mat) > 40 or len(q['s']) > 26 or fig) else ''
    body = f"""
<div class="container">
  <div class="topbar"><div class="topLeft"><text class="turnTag">轮到 玩家一</text><text class="scoreBox">30 : 20</text></div><text class="timerBox">12</text></div>
  <div class="progressWrap"><div class="progressBar" style="width:40%"></div></div>
  <div class="stage scroll">
    <div class="scrollItem">
      {mat_html}
      <text class="stem">{q['s']}</text>
      {fig_html}
      {hint}
    </div>
    <div class="optItem"><div class="opt"><text class="optKey" style="background-color:#2E6BE6">A</text><text class="optText">{opts[0]}</text></div></div>
    <div class="optItem"><div class="opt"><text class="optKey" style="background-color:#2E6BE6">B</text><text class="optText">{opts[1]}</text></div></div>
    <div class="optItem"><div class="opt"><text class="optKey" style="background-color:#2E6BE6">C</text><text class="optText">{opts[2]}</text></div></div>
    <div class="optItem"><div class="opt"><text class="optKey" style="background-color:#2E6BE6">D</text><text class="optText">{opts[3]}</text></div></div>
  </div>
</div>"""
    return body


def build_feedback(w, h, css, q, opts, answer):
    body = f"""
<div class="container">
  <div class="topbar"><div class="topLeft"><text class="turnTag">轮到 玩家一</text><text class="scoreBox">40 : 20</text></div><text class="timerBox" style="color:#EF4444">0</text></div>
  <div class="progressWrap"><div class="progressBar" style="width:40%"></div></div>
  <div class="stage">
    <text class="fbTitle" style="color:#16A34A">答对了 +10</text>
    <text class="fbAnswer">正确答案 {'ABCD'[answer]}. {opts[answer]}</text>
    <text class="fbExplain">{q.get('e','')}</text>
    <div class="btnPrimary"><text class="btnPrimaryText">继续</text></div>
  </div>
</div>"""
    return body


def build_result(w, h, css):
    body = """
<div class="container">
  <div class="topbar"><text class="topTitle">对战结算</text></div>
  <div class="main">
    <text class="verdict" style="color:#16A34A">玩家一 获胜</text>
    <div class="scoreRow"><text class="scoreName">玩家一</text><text class="scoreNum" style="color:#16A34A">450</text><text class="scoreMeta">正确率 87%<br>均用时 8.2s</text></div>
    <div class="scoreRow"><text class="scoreName">玩家二</text><text class="scoreNum" style="color:#99FFFFFF">380</text><text class="scoreMeta">正确率 80%<br>均用时 9.1s</text></div>
  </div>
  <div class="actions">
    <div class="btnPrimary"><text class="btnPrimaryText">再来一局</text></div>
    <div class="btnGhost"><text class="btnGhostText">返回首页</text></div>
  </div>
</div>"""
    return body


def build_select(w, h, css):
    body = """
<div class="container">
  <div class="topbar"><div class="topLeft"><text class="turnTag">第 1 轮 · 选难度</text><text class="scoreBox">0 : 0</text></div><text class="timerBox"></text></div>
  <div class="progressWrap"><div class="progressBar" style="width:0%"></div></div>
  <div class="stage">
    <text class="stageTitle">第 1 轮 · 选难度</text>
    <text class="stageSub">等待 玩家二 选择难度</text>
    <div class="levelGrid">
      <div class="levelBtn"><text class="levelName">基础</text><text class="levelMeta">15题 · 10分</text></div>
      <div class="levelBtn"><text class="levelName">进阶</text><text class="levelMeta">10题 · 15分</text></div>
      <div class="levelBtn"><text class="levelName">竞赛</text><text class="levelMeta">5题 · 30分</text></div>
      <div class="levelBtn"><text class="levelName">全覆盖</text><text class="levelMeta">11题 · 15分</text></div>
    </div>
  </div>
</div>"""
    return body


if __name__ == '__main__':
    from playwright.sync_api import sync_playwright

    q_fig = with_fig[3]
    q_mat = with_mat[3]
    q_plain = [q for q in bank if not q.get('m') and q['_id'] not in q2fp][5]

    def css_of(mod, page):
        p = f'{PROJ}/{mod}/src/main/js/default/pages/{page}/index.css'
        return open(p, encoding='utf-8').read()

    jobs = []
    for shape, (w, h, mod) in {
        'rect': (408, 480, 'entry_rect'),
        'circle': (466, 466, 'entry_circle'),
    }.items():
        css_main = css_of(mod, 'play')
        css_index = css_of(mod, 'index')
        jobs.append((f'{shape}_01_home', shape, w, h, css_index, build_home(w, h, css_index)))
        jobs.append((f'{shape}_02_setup', shape, w, h, css_of(mod, 'setup'), build_setup(w, h, None)))
        jobs.append((f'{shape}_03_select', shape, w, h, css_main, build_select(w, h, None)))
        jobs.append((f'{shape}_04_play_fig', shape, w, h, css_main,
                     build_play(w, h, None, q_fig, q_fig.get('m', ''), q_fig['o'], q_fig['a'], True)))
        jobs.append((f'{shape}_05_play_plain', shape, w, h, css_main,
                     build_play(w, h, None, q_plain, '', q_plain['o'], q_plain['a'], False)))
        jobs.append((f'{shape}_06_feedback', shape, w, h, css_main,
                     build_feedback(w, h, None, q_fig, q_fig['o'], q_fig['a'])))
        jobs.append((f'{shape}_07_result', shape, w, h,
                     css_of(mod, 'result'), build_result(w, h, None)))

    with sync_playwright() as pw:
        browser = pw.chromium.launch(args=['--no-sandbox'])
        for name, shape, w, h, css, body in jobs:
            page = browser.new_page(viewport={'width': w, 'height': h}, device_scale_factor=2)
            html = page_html(css, body, w, h)
            page.set_content(html)
            page.wait_for_timeout(120)
            out = os.path.join(OUT, f'{name}.png')
            page.screenshot(path=out)
            print('rendered', name, f'{w}x{h}')
            page.close()
        browser.close()
    print('预览输出目录:', OUT)
