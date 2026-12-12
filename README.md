# 音乐闹钟 · 华为手表应用

给 HUAWEI WATCH FIT 3 / FIT 4 用的闹钟与计时器，到点播放音乐。
Lite Wearable（JS + HML/CSS）实现，无后台权限，靠 `setKeepScreenOn` 保持前台存活。

## 交互

| 操作 | 效果 |
|---|---|
| 左右滑动 | 闹钟 → 计时器 → 作者 |
| 表冠 | 调当前页面数值（闹钟的时/分、计时器的分钟） |
| 点选项 | 切换铃声、启停计时器 |

## 为什么不能后台响

Lite Wearable 第三方应用**没有后台运行权限**，息屏或退出即被系统销毁，
`reminderAgent` 的支持设备列表里也不含 Lite Wearable。
所以本应用的做法是：进入后申请**屏幕常亮**，应用常驻前台，到点自己播放。
适用场景：把手表放床头充电当闹钟用。

## 音频

- 只支持 MP3，且路径必须是 `internal://app/` 下 → 内置音乐启动时会从
  `resources/rawfile/audio/` 复制到 `internal://app/audio/`
- 官方要求应用包名进入设备侧音乐服务**白名单**，否则 `play()` 静默失败
- 内置 4 段合成铃声（无版权）：清脆钟声 / 木琴 / 柔和 / 急促，各 12 秒

## 构建

GitHub Actions：`ohpm install --all` → `hvigorw assembleApp` → 清洗配置 → 拆包 → 签名。

需要 AGC 调试 Profile（`certs/app.p7b`，绑定包名 `com.wwlgter.musicalarm` 与本机 UDID）。
