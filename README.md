# 弈境五子棋 / Per-Gomoku

浏览器五子棋，支持好友联机、人机、同屏对弈。网页可以继续部署在 GitHub Pages，无需自建游戏后端。

## 为什么本机能连、两个网络却连不上？

原版本仅配置 STUN。STUN 用于发现公网候选地址，并不转发数据；部分多层 NAT、对称 NAT、防火墙或 UDP 受限网络不能建立直接连接，需要 **TURN 中继**。

PeerServer 是信令服务，负责交换连接信息；TURN 负责在直连失败时中继 WebRTC 数据，两者不能互相替代。公共信令节点也必须能被双方访问。手动交换 SDP 仅替代信令，不能绕过 NAT。

## Cloudflare Realtime TURN：自动获取凭据（推荐）

不用给游戏填写 Cloudflare 登录账号或密码。项目包含 `workers/turn-credentials/`：一次性部署一个很小的 Cloudflare Worker，将 TURN key 的管理令牌保存在 Worker Secret，前端每次建立连接自动申请短期 TURN 使用凭据。

按 [Worker 部署指南](workers/turn-credentials/README.md) 操作，然后在 GitHub Actions Repository Variable 设置 `VITE_ICE_CREDENTIALS_URL=https://你的Worker域名/ice` 并重新构建 Pages。玩家直接创建/加入房间，无需各自填写 TURN 配置。Worker 不承担棋局逻辑，网页仍在 GitHub Pages。

## 手动配置其他 TURN 服务：保留 GitHub Pages

1. 在支持标准 WebRTC 的 TURN 服务商处创建一组 **TURN 使用凭据**，取得 `iceServers` 数组（含 `urls`、`username`、`credential`）。Metered 等提供此类服务。不要使用其管理 API 密钥。
2. 双方打开游戏的「网络设置（TURN / 信令节点）」，分别粘贴数组，点击「应用网络设置」。配置保留在当前标签页会话中，邀请链接不会携带凭据。不同浏览器、标签页需检查自己的配置。
3. 点击「测试 TURN」。出现「已获取 TURN 中继地址」表示至少一个服务器接受凭据并分配地址，**不代表双方数据路径已经验证**。
4. 双方勾选「强制 TURN」，应用后，一方创建房间，另一方输入房间号。成功后状态应显示「TURN 中继已连接」。测试聊天和落子，确认双向数据正常。
5. 实测通过后可取消「强制 TURN」：优先尝试直连，无法直连时允许通过 TURN。恢复设置前退出当前房间。

建议配置同一服务商提供的 UDP、TCP、TLS 地址。TCP/TLS 连接方式能覆盖一些禁用 UDP 的网络；TLS 443 也不是对所有防火墙的连通保证。大陆用户需要用双方实际宽带、校园网、手机网络测试，不能仅凭「全球节点」宣传判定可用。

示例（域名、用户名、密码都必须替换为服务商提供的真实值）：

```json
[
  {
    "urls": [
      "turn:turn.example.com:3478?transport=udp",
      "turn:turn.example.com:3478?transport=tcp",
      "turns:turn.example.com:443?transport=tcp"
    ],
    "username": "YOUR_TURN_USERNAME",
    "credential": "YOUR_TURN_PASSWORD"
  }
]
```

TURN 只中继浏览器之间的 WebRTC DTLS 加密流量，不解密棋局或聊天内容。

## 给部署设置默认值

本地将 `.env.example` 复制为 `.env.local`，设置 `VITE_ICE_SERVERS`（JSON 数组字符串）。可选：

- `VITE_ICE_CREDENTIALS_URL`：自动临时凭据接口；设置后优先使用接口返回的 ICE 服务器，不使用手工配置的静态凭据。
- `VITE_ICE_TRANSPORT_POLICY=all`：允许直连及 TURN（默认）；`relay`：只允许 TURN。
- `VITE_PEER_SERVER_URL=https://peer.example.com/peerjs/`：自定义 **PeerServer** 的 HTTPS 地址及服务路径，留空使用 PeerJS 公共节点。此处不是 TURN 地址。

GitHub Pages 的构建工作流支持同名 Repository Variables，在 GitHub 仓库 Settings → Secrets and variables → Actions → Variables 中设置后，重新运行部署。已在页面应用的会话配置会覆盖构建默认值；需要切换默认值时关闭旧标签页再打开。

**静态网页中的 TURN 凭据必然对访客可见**，即便构建时来自 GitHub Secret，也会进入最终 JS。公开站点应使用限额、可轮换的 TURN 使用凭据；长期公开运营建议另用凭据签发服务生成短期凭据。不要把服务商管理密钥或 TURN 长期签名密钥写入 `VITE_*` 或网页。

## 故障定位

| 现象 | 检查方向 |
| --- | --- |
| 创建房间一直超时 | PeerServer 信令节点是否可达；TURN 不会修复信令连接 |
| 提示未找到房间 | 房主是否在线、房间号是否一致、双方是否使用同一信令节点 |
| 没有中继地址 | 凭据是否过期、TURN 地址是否可达，是否有 TCP/TLS 入口 |
| 有中继地址但仍无法联机 | 双方强制 TURN 后重试；检查服务配额、对等转发限制及双方网络 |
| 手动握手卡住 | 等待 ICE 收集完成，完整交换 Offer/Answer；收集超时会明确报错，不再导出不完整 SDP |
| 显示 WebRTC 已直连 | 当前使用直接路径，尚不能说明 TURN 数据转发可用；强制 TURN 后再测 |

手动凭据请尽快交换；Answer 生成后最多等待两分钟。连接中断会报错，房主可接受后续加入；不会在新游戏中重放旧游戏数据。

## 开发和验证

```sh
npm ci
npm run dev
npm run lint
npm run build
npx playwright install chromium
npm test
```

如已有 Chromium，可用 `CHROMIUM_PATH=/usr/bin/chromium npm test`。测试覆盖网络配置校验、ICE 完整收集/超时/取消、独立浏览器上下文通过本地 PeerServer 建立真实 DataChannel、双向通信、第三方加入保护与断开后重新加入。可设置 `TEST_TURN_URLS`（JSON 字符串数组）、`TEST_TURN_USERNAME`、`TEST_TURN_CREDENTIAL` 运行额外的强制 TURN 实测；未提供凭据时该测试明确跳过。CI 的本机直连测试不代表国内跨运营商 NAT 已经验证。

参考：[WebRTC TURN](https://webrtc.org/getting-started/turn-server)、[PeerJS 配置](https://peerjs.com/client/api/peer)、[Metered 节点列表](https://www.metered.ca/docs/turnserver-guides/turnserver-regions/)、[Cloudflare TURN](https://developers.cloudflare.com/realtime/turn/)。
