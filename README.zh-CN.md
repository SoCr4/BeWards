# BeWards

[English](./README.md) | **简体中文**

一个完全运行在 [Cloudflare Workers](https://workers.cloudflare.com/) 上的
Bitwarden 兼容密码库服务端——Workers + D1 + KV/R2，不需要 VPS。
官方 Bitwarden 客户端把服务器地址填成你自己的 BeWards 地址即可使用。

> BeWards 是独立的开源项目，与 Bitwarden 官方无关。请定期备份你的密码库。

## 界面截图

| 登录 | 密码库 | 发送 |
| --- | --- | --- |
| ![登录](./docs/images/login.png) | ![密码库](./docs/images/vault-mobile.png) | ![发送](./docs/images/send-mobile.png) |

## 功能

- **Bitwarden 兼容 API**——官方移动端、桌面端、浏览器扩展和 CLI
  填自托管服务器地址即可连接。
- **极简无盒子网页版**——平铺编辑式排版、发丝线分隔、黑白灰配色、
  深浅主题、手机端完整响应式。
- **修改登录邮箱**——用新邮箱重新派生主密钥并重新加密密码库密钥，
  修改后所有设备强制退出重新登录。
- **TOTP、Passkey 登录、两步登录**、设备管理。
- **附件与发送**（文本/文件）、导入导出（Bitwarden JSON/CSV 等）、
  文件夹、收藏、回收站、密码生成器与安全检测。
- **定时加密备份**到 WebDAV 或 S3 兼容存储。
- **多用户**，支持仅邀请注册；第一个注册的用户成为管理员。
- **12 种界面语言**：English、简体中文、繁體中文、Deutsch、Español、
  Suomi、Français、Italiano、日本語、Русский、Svenska、العربية。
  （见 `webapp/src/lib/i18n/locales/`）

## 部署

需要一个 Cloudflare 账号和 Node.js 20+。

```bash
git clone https://github.com/HelloTrys/BeWards.git
cd BeWards
npm install
npx wrangler login
```

### 方案 A——KV 附件（不用绑卡）

附件存 Workers KV（单文件 25 MiB，免费 1 GB）。

```bash
npx wrangler deploy -c wrangler.kv.toml
npx wrangler secret put JWT_SECRET -c wrangler.kv.toml   # 粘贴一串足够长的随机字符串
```

### 方案 B——R2 附件

附件存 R2（单文件 100 MB，免费 10 GB；启用 R2 需要 Cloudflare 账号绑卡）。

```bash
npx wrangler deploy -c wrangler.toml
npx wrangler secret put JWT_SECRET -c wrangler.toml
```

Wrangler 会按配置模板自动创建 D1 数据库（`bewards-db`）和 KV 命名空间 / R2
存储桶。如需使用已有资源，把 `database_id` / `id` 写进你本地的配置副本——
不要把真实 ID 或密钥提交到仓库。

部署后打开 `https://bewards.<你的子域名>.workers.dev`，
**立刻注册第一个账号**——第一个用户就是管理员。注册后在管理设置里把注册
改成仅邀请。也可以在 Cloudflare 控制台给 Worker 绑定自定义域名
（Workers → 你的 Worker → Settings → Domains & Routes）。

## 连接官方客户端

在 Bitwarden App 登录页点服务器区域选择（“Logging in on: bitwarden.com”），
把自托管服务器地址填成你的 BeWards 地址，再用 BeWards 的邮箱和主密码登录。

## 开发

```bash
npm run dev          # wrangler dev（R2 配置）
npm run dev:kv       # wrangler dev（KV 配置）
npm run dev:demo     # 网页版 demo 模式（示例数据）
npm run build        # 构建网页版到 dist/
npm run i18n:validate
npm run test:vault-compatibility
```

## 安全说明

- 密码库内容在客户端加密，服务端只存密文。
- 主密码要足够强，开启两步登录，加密备份/导出文件妥善保管；
  主密码忘了无法找回。
- `JWT_SECRET` 不要泄露，每个部署用独立的一串。

## 许可证

[LGPL-3.0](./LICENSE)
