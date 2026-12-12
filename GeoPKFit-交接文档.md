# GeoPKFit · 交接文档

> 给任何接手这个项目的 AI 看。**不依赖对话记忆，读完即可继续。**
> 最后更新：2026-12-12 15:45

---

## 一、项目是什么

华为 WATCH FIT 3 手表应用「高考地理双人PK」（轻量级智能穿戴 / Lite Wearable，JS+HML+CSS）。
2400 道高考地理真题，60 个题库分片，319 张配图，双人对战玩法。

---

## 二、当前状态（最重要）

| 项 | 状态 |
|---|---|
| 源码仓库 | ✅ https://github.com/wwlgter/geopkfit-ci （公开） |
| CI 构建链 | ✅ 已跑通，2 次成功构建 |
| 签名证书 | ✅ AGC 调试证书已配好（repo 内 `certs/app.p7b`） |
| 安装包 | ✅ `/sdcard/haps/geopkfit_rect.hap` 16.9MB（方表）<br>✅ `/sdcard/haps/geopkfit_circle.hap` 16.9MB（圆表） |
| **真机安装** | ⏳ **未验证** ← 下一步就这一步 |
| 界面裁切 | ⏳ 未知，需实机确认 |

---

## 三、必须知道的硬限制（血泪教训）

### 1. 运动手表 HAP 上限 20MB
华为官方文档：手机/平板/PC 4GB、智能手表 2GB、**运动手表 20MB**。
FIT3 = 运动手表 → **超 20MB 必然报「文件太大」，跟签名无关**。
来源：https://developer.huawei.com/consumer/cn/doc/doccenter-submission/agc-help-release-app-prepare-0000002306311921

### 2. 不要手工改构建产物的内部文件
曾经踩过的坑：
- 删掉 `assets/js/MainAbility/common/img/*.png.bin` 缩体积 → 装表报 **40 配置文件格式错误**
- 只缩 `.bin` 不缩 `.png`（两者尺寸不一致）→ 报 **30 签名验证失败**

**正确做法：改源图 `entry_*/src/main/js/MainAbility/common/img/*.png`，让构建重新生成 png+bin，两者天然一致。**

### 3. 构建会额外生成 `.bin`
`hvigorw` 会给每张 PNG 生成一份未压缩 RGBA 位图 `xxx.png.bin`（8 字节头 + 宽×高×4）。
319 张 392×232 → 108MB。**这是体积膨胀的主因**，唯一有效手段是缩小源图。

### 4. 这个工具链不生成 `.bc` 字节码
CI（CLT 6.1.1.280 + legacyHapTasks）构建产物 `.bc` 数量为 0，属正常。
**不要再去追 `.bc`** —— 那是一条错误线索，已证伪。

---

## 四、构建链路（已跑通，勿改）

```
push 到 main
 → GitHub Actions（ubuntu-latest）
 → ErBWs/setup-ohos@v2 (CLT 6.1.1.280)
 → ohpm install --all
 → hvigorw assembleApp --mode project -p product=default -p buildMode=debug
 → scripts/clean_config_in_app.py  （清洗非法字段）
 → tools/split_app.py              （拆双 Module）
 → tools/sign/sign-app-to-hap.js   （FORCE_P7B_BUNDLE=1 签名）
 → artifact geopkfit-<N>：两个已签名 .hap
```

单次构建约 2–4 分钟。

### 取产物的坑
artifact 下载会 302 到 Azure 对象存储，**重定向后必须去掉 Authorization 头**，否则 403。
仓库内无 curl；用 Python 自定义 `HTTPRedirectHandler` 实现。
（`/root/workspace/poll2.py` 是监控脚本，`artifact_id` 从 API 取。）

---

## 五、工程关键配置（已验证可装形态）

```json
app.apiVersion.compatible = 40000010   // 4.0.0(10)，写新了报 40
app.apiVersion.target     = 60101024   // 6.1.1(24)
app.version.code          = 0
deviceConfig              = {}         // 不能有 default.debug
module.deviceType         = ["liteWearable"]
module.distroFilter       // 方表 rect 408*480/336*480，圆表 circle 466*466/454*454
bundleName                = com.geopk.watch  // 占位，上架前须换自有域名
```

构建要求：`legacyAppTasks/legacyHapTasks`、`apiType: "faMode"`、`js/MainAbility/` 目录、
`modelVersion 6.1.1`、`compatibleSdkVersion "4.0.0(10)"`。

---

## 六、证书（已就绪，勿重复申请）

- `certs/app.p7b` — AGC 调试证书档案，有效期 **2026-12-11 → 2026-12-25**
- `certs/debug.cer` — 开发者证书（含根链）
- `certs/default.csr` — CSR
- p7b 内绑定 UDID：`FC67886CC15F262BBA4049FCA8F8CB2B63413791B95DD04474BCF78366186161`（用户的手表，已核对一致）
- 签名器私钥**内置**在 `tools/sign/sign-app-to-hap.js`，不是秘密；配套 CSR 必须是 hap-sign-utils 的 `default.csr`

---

## 七、下一步待办

1. **装表验证**：调测助手 → 应用管理 → `/sdcard/haps/geopkfit_rect.hap`
   - 需要先连表：调测助手「Lite Wearable」→ 连接设备 → 运动健康配对 FIT3
   - 安装期间别关运动健康后台
2. 按实机反馈处理：
   - 被裁切 → 调 CSS（FIT3 物理 408×480，**适配分辨率 336×396**，当前 CSS 按物理像素写，有裁切风险）
   - 配图糊 → 现在 145×86 放大到约 189×112 显示；可考虑更优压缩方案
3. 上架前：`bundleName` 换成自有域名反写

---

## 八、环境限制（别浪费时间）

- 本机**没有** HarmonyOS CLI / hvigorw / ohpm，**无法本地构建**，只能走 GitHub Actions
- 用户手机 Android 10，**Via 浏览器无法渲染 GitHub**（WebView 太老，复杂页面卡 Loading）；
  但命令行访问 GitHub API 完全正常
- GitHub 用设备授权（Device Flow）拿 token：`client_id=178c6fc778ccc68e1d6a`（GitHub CLI 公开值），
  需要 `repo` + `workflow` 两个 scope（创建工作流文件必须有 workflow）
- 模型 `global:*` 曾因网关账号池 503 不可用，`cn:*` 正常

---

## 九、给下一个 AI 的建议

- **先读这份文档，别重新摸索**
- 遇到装表报错，先查错误码表，再用「失败包 vs 已装成功包」全字段 diff
- 已装成功包样本在手机：`/sdcard/Android/data/com.watch.assistant/files/install_bin/`
  （斗地主、2048、ATRI、文件查看器等 8 个，全部含 `.bc`，可作结构参照）
- **不要手工改构建产物的内部文件**，改源码让 CI 重新构建
