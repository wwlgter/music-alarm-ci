# 签名证书（唯一需要人工准备的东西）

把 AGC 调试证书 provisioning profile 放到这里，命名为 `app.p7b`：
1. 打开 https://github.com/kqakqakqa/hap-sign-utils 下载 `default.csr`
2. 到 AGC 控制台创建应用 → 用该 CSR 签发调试证书 → 下载 `.p7b`
3. 改名为 `app.p7b` 放进本目录，`git add certs/app.p7b && git commit && git push`

CI 检测到文件后会自动签名出方表版 + 圆表版两个 `.hap`。
没有这个文件时，CI 仍会构建，但只交付未签名的 `.app`（手表装不上，会报"配置文件格式错误"）。

⚠️ 不要把 `.p12` 私钥放进 `resources/` 或任何会被打进应用包的目录。
