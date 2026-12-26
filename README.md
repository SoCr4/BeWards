# BeWards

**English** | [简体中文](./README.zh-CN.md)

A Bitwarden-compatible password vault server that runs entirely on
[Cloudflare Workers](https://workers.cloudflare.com/) — Workers + D1 + KV/R2,
no VPS required. Use it with the official Bitwarden clients by pointing them
at your own server URL.

> BeWards is an independent open-source project and is not affiliated with
> Bitwarden. Back up your vault regularly.

## Screenshots

| Login | Vault | Send |
| --- | --- | --- |
| ![Login](./docs/images/login.png) | ![Vault](./docs/images/vault-mobile.png) | ![Send](./docs/images/send-mobile.png) |

## Features

- **Bitwarden-compatible API** — works with official Bitwarden mobile,
  desktop, browser and CLI clients via a self-hosted server URL.
- **Minimal, boxless web vault** — flat editorial layout, hairline dividers,
  black-and-white palette, light/dark themes, fully responsive on mobile.
- **Change login email** — re-derive the master key with the new email and
  re-encrypt the vault key; all devices are signed out afterwards.
- **TOTP, Passkey login and two-step login**, device management.
- **Attachments and Send** (text/file), import/export (Bitwarden JSON/CSV
  and more), folders, favorites, trash, password generator and health checks.
- **Scheduled encrypted backups** to WebDAV or S3-compatible storage.
- **Multi-user** with invite-only registration; the first registered user
  becomes the administrator.
- **12 interface languages**: English, 简体中文， 繁體中文， Deutsch, Español,
  Suomi, Français, Italiano, 日本語， Русский, Svenska, العربية.
  (See `webapp/src/lib/i18n/locales/`.)

## Deploy

Requirements: a Cloudflare account and Node.js 20+.

```bash
git clone https://github.com/HelloTrys/BeWards.git
cd BeWards
npm install
npx wrangler login
```

### Option A — KV attachments (no card required)

Attachments are stored in Workers KV (25 MiB per file, 1 GB free tier).

```bash
npx wrangler deploy -c wrangler.kv.toml
npx wrangler secret put JWT_SECRET -c wrangler.kv.toml   # paste a long random string
```

### Option B — R2 attachments

Attachments are stored in R2 (100 MB per file, 10 GB free tier; enabling R2
requires a payment method on the Cloudflare account).

```bash
npx wrangler deploy -c wrangler.toml
npx wrangler secret put JWT_SECRET -c wrangler.toml
```

Wrangler provisions the D1 database (`bewards-db`) and the KV namespace / R2
bucket from the config templates automatically. To use existing resources,
add `database_id` / `id` to your local copy of the config — never commit
real IDs or secrets.

After deployment, open your `https://bewards.<your-subdomain>.workers.dev`
URL and **register the first account immediately** — the first user becomes
the administrator. Then switch registration to invite-only in the admin
settings. You can also attach a custom domain in the Cloudflare dashboard
(Workers → your worker → Settings → Domains & Routes).

## Connect official clients

In the Bitwarden app, on the login screen choose the region/server selector
(“Logging in on: bitwarden.com”) and enter your BeWards URL as the
self-hosted server address, then sign in with your BeWards email and master
password.

## Development

```bash
npm run dev          # wrangler dev (R2 config)
npm run dev:kv       # wrangler dev (KV config)
npm run dev:demo     # web vault demo mode with sample data
npm run build        # build the web vault into dist/
npm run i18n:validate
npm run test:vault-compatibility
```

## Security notes

- Vault contents are encrypted client-side; the server stores ciphertext.
- Use a strong master password, enable two-step login, and keep encrypted
  backups/exports somewhere safe. A forgotten master password cannot be
  recovered.
- Keep `JWT_SECRET` private and unique per deployment.

## License

[LGPL-3.0](./LICENSE)
