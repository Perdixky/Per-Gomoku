# Cloudflare TURN 临时凭据接口

游戏网页继续放在 GitHub Pages。这个 Worker 只负责调用 Cloudflare 的凭据签发 API；TURN 中继本身由 Cloudflare Realtime 提供。玩家不需要 Cloudflare 账号，也无需每次输入凭据。

## 一次性部署

1. 在 Cloudflare Realtime TURN 控制台创建 TURN key，保存 **TURN Key ID** 和对应的 **API Token**。这是服务密钥，不是 Cloudflare 登录密码；不要放进前端、GitHub Variable、邀请链接或提交到仓库。
2. 检查本目录 `wrangler.jsonc` 的 `ALLOWED_ORIGINS`，填写游戏页面的 **origin**，例如 `https://perdixky.github.io`，不带 `/Per-Gomoku/` 路径。多个 origin 用英文逗号分隔。若账户已有 `namespace_id=1001` 限流器，换成另一个未使用的正整数。
3. 在自己的电脑上，从项目根目录运行（Wrangler 会引导你登录 Cloudflare，登录只用于部署）：

```sh
cd workers/turn-credentials
npx wrangler@4 login
npx wrangler@4 secret put TURN_KEY_ID
npx wrangler@4 secret put TURN_KEY_API_TOKEN
npx wrangler@4 deploy
```

每条 `secret put` 在你本机终端提示时输入相应值，无需发给聊天助手。Wrangler 会在需要时创建 Worker；部署完成后记录其 HTTPS 地址。也可在 Cloudflare 控制台创建 Worker、粘贴源码，设置相同的 Secrets、Variables 和 Rate Limiting binding。

4. 在 GitHub 仓库 Settings → Secrets and variables → Actions → **Variables** 新增：

```text
VITE_ICE_CREDENTIALS_URL=https://你的Worker域名/ice
```

此 URL 是公开接口地址，不含任何密钥。合并代码并重新运行 Pages 部署，所有玩家就能自动取临时凭据，不用各自填写。临时调试也可在游戏「网络设置」中填写此接口 URL；部署默认值适合长期使用。

5. 双方打开网页，在网络设置点击「测试 TURN」，再开启「强制 TURN」验证真实双向落子及聊天。Worker 地址、公共 PeerServer 和 TURN 地址都需在双方网络中可达；`workers.dev` 地址若不可达，可绑定双方能访问的自有域名后再测。

## 行为与边界

- 每次创建/加入房间或生成手动握手时，自动申请有效期 **24 小时**的临时使用凭据。临时凭据只放在内存，不写入会话配置。等待超过一天的房间请重新创建；不对超过凭据有效期的超长连接自动续期。
- 保留服务商返回的 UDP、TCP、TLS 入口，移除浏览器受限的 53 端口。
- 浏览器只收到 `iceServers` 和到期时间。Worker 不转发上游错误正文，不记录密钥，返回 `Cache-Control: no-store`。
- 配置 origin 白名单及每 IP 每分钟约 30 次签发限流。大量用户共享出口的校园网可能触发限流，可根据实际情况调整。
- **CORS 和签发限流不是用户鉴权，也不是 TURN 流量花费上限**。这是适合小范围试用的凭据入口；公开推广前应加用户鉴权或 Turnstile，并监控 TURN 用量。短期凭据可被持有人在有效期内使用，撤销或轮换 TURN key 可用于处置泄漏。

官方文档：[签发临时凭据](https://developers.cloudflare.com/realtime/turn/generate-credentials/)、[Worker 限流绑定](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/)。
