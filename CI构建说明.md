# GeoPKFit-CI 构建说明

这是按 `lantianhcgp/lite-watch-starter` 真机验证规范改造过的版本，**已在本地用 HarmonyOS CLI 6.1.1.280 编译成功**（`BUILD SUCCESSFUL`），产出方表 + 圆表两个 HAP。

## 和原 `GeoPKFit/` 的区别

| 项 | 原工程 | 本工程（CI 版） |
|---|---|---|
| 构建任务 | `harTasks`（库，错误） | `legacyAppTasks` / `legacyHapTasks`（FA 应用） |
| `js/` 目录 | `js/default` | `js/MainAbility`（与 `.MainAbility` 匹配） |
| `modelVersion` | 5.0.0 | 6.1.1 |
| `compatibleSdkVersion` | 5.0.0(12) | **4.0.0(10)**（FIT3 实测可装） |
| `compileSdkVersion` | 缺失 | 6.1.1(24) |
| `config.json` | 含非法字段 | 已按 Lite schema 清理 |
| 题库读取 | `@system.fileio` + `path` | **`@system.file` + `uri` + 4KB 串行分块** |
| 配图 | `$media:fig_*` 动态拼接 | **`/common/img/fig_*.png`** |
| 图标 | 216 → 114，暗底 | 114 + 32，亮蓝底白前景 |
| CSS | 含 `font-weight` 等 | 已移除 Lite 不支持属性 |

编译和真机踩坑的关键点已固化在 `tools/adapt_ci.py` 和 `tools/fix_lite_runtime.py` 两个脚本里，可复现。

## 已验证的编译产物

- `split/geopkfit_rect.app`（方表，2.9MB）
- `split/geopkfit_circle.app`（圆表，2.9MB）

两者解包后的 `config.json` 均为已装成功包形态：
`compatible=40000010`、`target=60101024`、`deviceConfig={}`，
`distroFilter` 分别为 `rect`/`circle`。

**注意：这两个是未签名 `.app`，手表装不上**（会报「配置文件格式错误」）。
签名脚本会把 `version.code` 改成 0 并按证书包名覆写 `bundleName`。

## 下一步：签名（唯一需要人工的部分）

### 方式一：GitHub Actions（推荐，零本地环境）

1. 把 `GeoPKFit-CI/` 的内容 push 到你自己的 GitHub 仓库（`master` 分支）
2. 申请调试证书 `app.p7b`（约 10 分钟，一次性）：
   - 从 https://github.com/kqakqakqa/hap-sign-utils 下载 `default.csr`
   - 在 AGC 控制台创建应用 → 用该 CSR 签发调试证书 → 下载 `.p7b`
   - 改名为 `app.p7b` 放进 `certs/`，commit + push
3. push 触发 `.github/workflows/build.yml`：装 CLI → 编译 → 清洗 config → 拆双 HAP → 分别签名
4. Actions 变绿后从 Artifacts 下载 `geopkfit-<run>`，里面有：
   - `geopkfit_rect.hap`（方表）
   - `geopkfit_circle.hap`（圆表）
5. 把 `.hap` 传到手机，用「App 应用调测助手」或「华为穿戴 App → 应用管理」装到手表

> 仓库自带 `tools/split_app.py`，因为上游签名脚本只签 `.app` 里的**第一个** HAP，
> 不拆包圆表版会丢失。

### 方式二：本地签名

把 `app.p7b` 放进 `certs/` 后执行：

```bash
mkdir -p dist
cp -r tools/sign /tmp/sign && cd /tmp/sign && npm install && cd -
for app in split/*.app; do
  base=$(basename "$app" .app)
  FORCE_P7B_BUNDLE=1 node /tmp/sign/sign-app-to-hap.js "$app" certs/app.p7b "dist/${base}.hap"
done
```

## 已知限制

- 编译成功 ≠ 真机可装：仍需一块 FIT3 和一块 GT 各实测一局
- 部分 CSS 属性（`flex-grow`、`overflow`、`object-fit`、`border-*-width` 等）在 Lite 上有警告，
  构建不报错但视觉可能与预览图有差异，需真机截图确认
- 适配分辨率：FIT3 物理 408×480 / 适配 336×396，圆表物理 466×466 / 适配 336×306，
  当前 CSS 仍按物理像素设计，真机若出现裁切需按适配分辨率缩放
- 签名用的 `p7b` 与手表上已装应用身份绑定；同名覆盖会清掉旧数据
