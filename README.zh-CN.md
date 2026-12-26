# BeWards

[English](./README.md) | **简体中文**

一个完全运行在 [Cloudflare Workers](https://workers.cloudflare.com/) 上的
Bitwarden 兼容密码库服务端——Workers + D1 + KV/R2，不需要 VPS、不需要
Docker、不用维护数据库服务器。官方 Bitwarden 客户端把服务器地址填成你
自己的 BeWards 地址即可使用，个人使用在 Cloudflare 免费额度内即可运行。

> **免责声明：** BeWards 是独立的开源项目，与 Bitwarden 官方无关，未获
> 其背书或支持。部署与备份由你自己负责——请定期备份你的密码库。

## 界面截图

| 登录 | 密码库 | 发送 |
| --- | --- | --- |
| ![登录](./docs/images/login.png) | ![密码库](./docs/images/vault-mobile.png) | ![发送](./docs/images/send-mobile.png) |

## 目录

- [功能](#功能)
- [架构](#架构)
- [部署](#部署)
- [连接官方客户端](#连接官方客户端)
- [使用指南](#使用指南)
- [环境变量与绑定](#环境变量与绑定)
- [开发](#开发)
- [安全说明](#安全说明)
- [常见问题](#常见问题)
- [限制](#限制)
- [许可证](#许可证)

## 功能

### 密码库与客户端

- **Bitwarden 兼容 API**——官方移动端、桌面端、浏览器扩展和 CLI 填自
  托管服务器地址即可连接，实时同步推送变更到已连接的客户端。
- **完整条目类型**——登录、笔记、银行卡、身份信息，支持文件夹、收藏、
  回收站、搜索和条目密码历史。
- **附件**——条目可挂附件（KV 或 R2 存储，见[部署](#部署)）。
- **TOTP 验证码**——存在登录条目里，网页版有专门的验证器视图。
- **密码生成器**（密码与密码短语）和**密码健康检查**（弱密码、复用、
  久未更换）在网页版内提供。
- **导入 / 导出**——Bitwarden JSON/CSV（含加密 JSON、带附件的 ZIP），
  以及 1Password、KeePass/KeePassX、Dashlane、Proton Pass、
  Chrome/Arc/Safari/Firefox CSV 等第三方格式导入。

### 账号安全

- **修改登录邮箱**——官方客户端对没有邮件通道的服务器做不到这件事。
  BeWards 用新邮箱重新派生主密钥并重新加密密码库密钥；主密码和库内容
  不变，修改后所有设备强制退出重新登录。
- **两步登录**——验证器 App（TOTP）、WebAuthn 安全密钥、YubiKey OTP，
  带恢复码。
- **Passkey 登录**——网页版可用 Passkey 登录，不用输主密码。
- **设备管理**——查看已登录设备并吊销会话。
- **个人 API 密钥**——供 CLI/脚本使用（`client_credentials` 授权）。
- **登录请求**——在已登录设备上批准新设备的登录。

### 分享

- **发送（Send）**——通过链接分享文本或文件，可设密码、过期时间和
  最大访问次数（文件大小受附件上限约束，删除日期最远 31 天）。

### 管理与备份

- **多用户、仅邀请注册**——第一个注册的用户成为管理员；此后新账号
  必须用管理面板生成的邀请码。没有开放注册需要记得关闭。
- **管理面板**——用户与邀请管理、审计日志。
- **定时加密备份**——到 WebDAV 或 S3 兼容存储，可配间隔与保留份数，
  备份中心可手动备份/恢复。

### 网页版

- **极简无盒子 UI**——平铺编辑式排版、发丝线分隔、黑白灰配色、
  深浅主题，手机端完整响应式（底部导航）。
- **12 种界面语言**：English、简体中文、繁體中文、Deutsch、Español、
  Suomi、Français、Italiano、日本語、Русский、Svenska、العربية。
  （见 `webapp/src/lib/i18n/locales/`）

## 架构

全部运行在一个 Cloudflare Worker 里：

| 组件 | 作用 |
| --- | --- |
| **Workers** | 提供 API（`/api`、`/identity`、通知）并以静态资源方式托管构建好的网页版 |
| **D1**（`DB`） | SQLite 数据库：用户、条目、文件夹、发送、设备、邀请、审计日志——只存密文 |
| **KV**（`ATTACHMENTS_KV`）*或* **R2**（`ATTACHMENTS`） | 附件与发送文件 |
| **Durable Objects** | `NotificationsHub`（WebSocket 实时同步）、`BackupTransferRunner`（后台备份传输） |
| **定时任务**（`*/5 * * * *`） | 执行到期的定时备份与清理 |

### 加密模型

BeWards 遵循 Bitwarden 的安全模型：

- **主密码永不离开你的设备。** 客户端在本地派生主密钥（PBKDF2，盐为
  小写邮箱），解锁一把随机生成的密码库密钥。
- 条目内容、文件夹名、附件和发送内容都**在客户端加密**；服务端只存
  和同步密文。数据库泄露也不会暴露你的密码。
- 服务端保存主密码的验证哈希用于登录校验，会话令牌用你的
  `JWT_SECRET` 签名。
- 这也是改登录邮箱需要专门流程的原因：邮箱参与密钥派生，必须用新
  邮箱派生的密钥重新加密密码库密钥。

## 部署

### 前置条件

- 一个 [Cloudflare 账号](https://dash.cloudflare.com/sign-up)（免费版
  足够个人使用）。
- Node.js 22 或 24（见 `package.json` 的 `engines`；`.node-version`
  固定 24）和 npm。

### 选择附件模式

| | 方案 A：KV | 方案 B：R2 |
| --- | --- | --- |
| 配置文件 | `wrangler.kv.toml` | `wrangler.toml` |
| 是否绑卡 | **不用** | 启用 R2 需要绑卡 |
| 单文件上限 | 25 MiB | 100 MB |
| 免费存储 | 1 GB | 10 GB |

不想绑卡选 KV；附件大选 R2。之后可改绑定迁移，但已有文件需手动复制。

### 步骤

```bash
git clone https://github.com/SoCr4/BeWards.git
cd BeWards
npm install
npx wrangler login
```

**方案 A——KV 附件（不用绑卡）：**

```bash
npx wrangler deploy -c wrangler.kv.toml
npx wrangler secret put JWT_SECRET -c wrangler.kv.toml
```

**方案 B——R2 附件：**

```bash
npx wrangler deploy -c wrangler.toml
npx wrangler secret put JWT_SECRET -c wrangler.toml
```

说明：

- `JWT_SECRET` 必须是一串足够长的随机字符串（32 字符以上），每个部署
  独立。可用 `openssl rand -base64 48` 生成。之后更换会让所有会话失效。
- Wrangler 会按配置模板自动创建 D1 数据库（`bewards-db`）和 KV 命名
  空间 / R2 存储桶（`bewards-attachments`）。如需使用已有资源，把
  `database_id` / `id` 写进你**本地**的配置副本——不要把真实 ID 或
  密钥提交到仓库。
- 数据库表结构在首次请求时自动创建，不需要单独跑迁移。
- 验证部署：打开 `https://bewards.<你的子域名>.workers.dev`，应看到
  BeWards 登录页；`GET /api/config` 返回服务器配置 JSON。

### 第一个账号与注册策略

打开部署地址**立刻注册第一个账号**——第一个用户就是管理员，在此之前
任何人发现这个地址都能抢注。第一个账号建好后注册即变为仅邀请：在
管理面板生成邀请码给其他用户。没有需要记得关闭的开放注册开关。

### 自定义域名（可选）

Cloudflare 控制台：**Workers & Pages → 你的 Worker → Settings →
Domains & Routes → Add custom domain**，之后客户端服务器地址填该域名。
默认 `workers.dev` 地址在你的网络被拦截或误报时推荐绑自定义域名。
之后换域名的话，客户端要改地址并重新登录；Passkey 与域名绑定，需
重新注册。

### 更新

```bash
git pull
npm install
npx wrangler deploy -c wrangler.kv.toml   # 或 wrangler.toml
```

绑定、密钥和数据在更新部署时保留。

## 连接官方客户端

所有服务（网页版、API、身份、图标）都在同一域名下，客户端只需要填
一个服务器地址。

| 客户端 | 填法 |
| --- | --- |
| 手机 App（iOS/Android） | 登录页 → 服务器区域选择（“Logging in on: bitwarden.com”）→ **自托管** → 服务器 URL |
| 浏览器扩展 | 登录页 → 服务器区域选择 → **自托管** → 服务器 URL |
| 桌面端 | 登录页 → 服务器区域选择 → **自托管** → 服务器 URL |
| CLI | `bw config server https://你的域名` 后 `bw login` |

然后用 BeWards 的邮箱和主密码登录。

- **自定义环境字段留空**（网页版 / API / 身份 / 图标服务器 URL）。
  App 会从服务器 URL 自动推导；只有分域名部署才需要填，BeWards 不是。
- **客户端证书（mTLS）留空**，除非你自己的网络要求——BeWards 不要求。
- 改登录邮箱后，各设备用**新邮箱 + 原主密码**重新登录。

## 使用指南

### 修改登录邮箱

网页版 → **设置 → 主密码 → 修改登录邮箱**，填新邮箱和主密码。密码库
密钥会用新邮箱重新加密，安全戳轮换，**所有设备强制退出**。库内容
不受影响。新邮箱不能是已注册过的。

### 两步登录与 Passkey

- 网页版 → **设置 → 安全**：开启验证器 App（TOTP）、WebAuthn 安全
  密钥或 YubiKey OTP 作为第二因素。恢复码离线保存好——丢了第二因素
  时只有它能让你回来。
- **Passkey 登录**在同一区域管理；注册 Passkey 后网页版可免输主密码
  登录。Passkey 与域名绑定。
- 你其他账号的 TOTP 验证码存在各登录条目里、网页版验证器视图可看，
  别和 BeWards 本身的两步登录混淆。

### 导入与导出

- **导入**：网页版 → **导入**。支持 Bitwarden JSON/CSV、加密 JSON、
  带附件的 ZIP 导出，以及第三方格式（1Password、KeePass/KeePassX、
  Dashlane、Proton Pass、浏览器 CSV 等）。
- **导出**：网页版 → **设置 → 导出密码库**。备份优先选**加密 JSON**。
  明文 JSON/CSV 导出包含全部密码明文——当密码本身对待，用完删除。

### 发送（Send）

网页版 → **发送**：创建文本或文件发送，可设密码、过期时间和最大访问
次数，然后分享链接。拿到链接（及密码，如设了）的人在过期或删除前可
打开；内容在客户端加密。

### 备份与恢复

网页版 → **备份中心**：

- 配置 **WebDAV** 或 **S3 兼容**存储目标和计划（间隔 + 保留份数）。
  定时任务在后台执行到期备份；备份包用你设的备份密码加密。
- 同一页面可手动备份或从已有备份包恢复。依赖它之前先实测恢复一次。
- Cloudflare 之外再留一份加密导出——没恢复过的备份只是希望，不是备份。

### API 密钥（CLI）

网页版 → **设置 → API 密钥**显示 client ID/secret，供
`bw login --apikey` 和脚本使用。它等同于你的全部 API 权限：妥善保管，
一旦暴露（比如截图发出去）立刻重新生成。

## 环境变量与绑定

除注明外在 `wrangler.toml` / `wrangler.kv.toml` 中配置：

| 名称 | 类型 | 必需 | 说明 |
| --- | --- | --- | --- |
| `JWT_SECRET` | Secret | 是 | 签名会话令牌。足够长的随机串，每部署独立 |
| `DB` | D1 | 是 | 主数据库（`bewards-db`） |
| `ATTACHMENTS` | R2 | R2 模式 | 附件/发送文件（`bewards-attachments`） |
| `ATTACHMENTS_KV` | KV | KV 模式 | 附件/发送文件（单文件 25 MiB 上限） |
| `ASSETS` | Assets | 是 | 构建好的网页版（`dist/`） |
| `NOTIFICATIONS_HUB` | Durable Object | 是 | 实时同步 |
| `BACKUP_TRANSFER_RUNNER` | Durable Object | 是 | 后台备份传输 |
| `HIDE_WEB_VAULT` | 变量 | 否 | 设为 `1` 关闭网页版 UI（API/客户端照常） |
| `WEBAUTHN_RP_ID` / `WEBAUTHN_RP_NAME` / `WEBAUTHN_ALLOWED_ORIGINS` | 变量 | 否 | 多域名时覆盖 WebAuthn 依赖方设置 |

## 开发

```bash
npm install
npm run dev          # wrangler dev（R2 配置）
npm run dev:kv       # wrangler dev（KV 配置）
npm run dev:demo     # 网页版 demo 模式（示例数据，无需服务器）
npm run build        # 构建网页版到 dist/
```

测试与检查：

```bash
npm run i18n:validate              # 12 种语言 key 齐全
npm run test:config-compatibility
npm run test:vault-compatibility
npm run test:two-factor-recovery
npm run test:web-crypto
npm run test:notifications-security
npm run test:webauthn-connectors
```

- 服务端代码在 `src/`（handlers、services、Durable Objects）；网页版
  是 `webapp/` 里的 Preact 应用。
- 界面文案在 `webapp/src/lib/i18n/locales/`——新增文案要补齐**全部
  12 个**语言文件，并跑 `npm run i18n:validate`。
- 另见 [CONTRIBUTING.md](./CONTRIBUTING.md) 与 [SECURITY.md](./SECURITY.md)。

## 安全说明

- 密码库内容在客户端加密，服务端只存密文。这保护静态数据，但被攻破
  的服务器仍可能下发恶意网页版——日常优先用官方客户端，并给你的
  Cloudflare 账号本身设强密码和两步验证。
- 主密码要强且唯一。**主密码忘了无法找回**——没有重置邮件，没有后门。
- 开启两步登录，恢复码离线保存，加密备份/导出妥善保管。
- `JWT_SECRET` 不要泄露，拿到它的人可伪造会话。
- 部署后、分享地址之前，立刻注册第一个（管理员）账号。

## 常见问题

**客户端提示连不上 / 找不到服务器。**
确认服务器 URL 不带路径、用 `https://`。浏览器打开该地址：登录页和
`GET /api/config` 应能加载。`workers.dev` 域名在你的网络不可达或被
误报时，绑自定义域名（见[部署](#部署)）。

**自定义环境 URL 和客户端证书要填吗？**
不用，都留空。所有服务都在同一个服务器地址下。

**附件上传提示文件太大。**
KV 模式单文件上限 25 MiB，R2 模式 100 MB。需要更大就换模式（已有
文件需手动复制）。

**改了登录邮箱，所有设备都被退出了。**
正常现象——改邮箱会轮换安全戳。用新邮箱 + 原主密码重新登录即可。

**主密码忘了怎么办？**
无法找回或重置；密码库用主密码派生的密钥加密。有加密备份/导出的话，
可导入到新账号。

**别人能在我的服务器上注册吗？**
只能用你生成的邀请码。唯一例外是第一个账号（成为管理员）——部署后
立刻自己注册。

**Cloudflare 免费版够用吗？**
个人使用够：Workers、D1、KV 免费额度覆盖个人密码库。R2 模式需绑卡，
但含 10 GB 免费存储。

**浏览器为什么警告站点危险？**
全新子域名 + 登录页有时会被误判为钓鱼。绑自定义域名，和/或在警告页
提交“此网页很安全”申诉；审核通常需要几天。

## 限制

- 无组织、集合、SSO、SCIM——BeWards 面向个人与小型多用户密码库。
- 无邮件通道：无邮箱验证、无密码重置邮件；官方客户端的改邮箱流程由
  网页版内置功能替代。
- 无邮箱新设备验证；请改用 TOTP 或 WebAuthn 两步登录。
- 附件大小上限取决于存储模式（KV 25 MiB / R2 100 MB）。

## 许可证

[LGPL-3.0](./LICENSE)
