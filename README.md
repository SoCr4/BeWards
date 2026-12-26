# BeWards

**English** | [简体中文](./README.zh-CN.md)

A Bitwarden-compatible password vault server that runs entirely on
[Cloudflare Workers](https://workers.cloudflare.com/) — Workers + D1 + KV/R2,
no VPS, no Docker, no database server to maintain. Point the official
Bitwarden clients at your own server URL and keep your vault on
infrastructure you control, within Cloudflare's free tier for personal use.

> **Disclaimer:** BeWards is an independent open-source project. It is not
> affiliated with, endorsed by, or supported by Bitwarden. You are
> responsible for your own deployment and backups — back up your vault
> regularly.

## Screenshots

| Login | Vault | Send |
| --- | --- | --- |
| ![Login](./docs/images/login.png) | ![Vault](./docs/images/vault-mobile.png) | ![Send](./docs/images/send-mobile.png) |

## Contents

- [Features](#features)
- [Architecture](#architecture)
- [Deployment](#deployment)
- [Connect official clients](#connect-official-clients)
- [Usage guide](#usage-guide)
- [Environment variables and bindings](#environment-variables-and-bindings)
- [Development](#development)
- [Security notes](#security-notes)
- [FAQ](#faq)
- [Limitations](#limitations)
- [License](#license)

## Features

### Vault and clients

- **Bitwarden-compatible API** — works with the official Bitwarden mobile
  apps, desktop apps, browser extensions and CLI via a self-hosted server
  URL. Real-time sync pushes changes to connected clients.
- **Full item types** — logins, secure notes, cards and identities, with
  folders, favorites, trash, search and per-item password history.
- **Attachments** on vault items (KV or R2 storage, see
  [Deployment](#deployment)).
- **TOTP codes** stored with logins and shown in the web vault's dedicated
  authenticator view.
- **Password generator** (passwords and passphrases) and **password health
  checks** (weak, reused and old passwords) in the web vault.
- **Import / export** — Bitwarden JSON/CSV (including encrypted JSON and
  ZIP with attachments), plus importers for 1Password, KeePass/KeePassX,
  Dashlane, Proton Pass, Chrome/Arc/Safari/Firefox CSV and more.

### Account security

- **Change login email** — something the official clients cannot do against
  a server without an email channel. BeWards re-derives the master key with
  the new email and re-encrypts the vault key; the master password and vault
  contents stay the same, and all devices are signed out afterwards.
- **Two-step login** — authenticator app (TOTP), WebAuthn security keys and
  YubiKey OTP, with a recovery code.
- **Passkey login** — sign in to the web vault with a passkey instead of
  typing the master password.
- **Device management** — see signed-in devices and revoke sessions.
- **Personal API key** for CLI/script access (`client_credentials` grant).
- **Login requests** — approve a new sign-in from an already signed-in
  device.

### Sharing

- **Send** — share text or files through a link, with optional password,
  expiration and maximum access count (files up to the attachment limit,
  deletion date up to 31 days out).

### Administration and backup

- **Multi-user with invite-only registration** — the first registered user
  becomes the administrator; after that, new accounts require an invite
  code created in the admin panel. There is no open registration to close.
- **Admin panel** — user and invite management, audit log.
- **Scheduled encrypted backups** to WebDAV or S3-compatible storage, with
  configurable interval and retention, plus manual backup/restore from the
  backup center.

### Web vault

- **Minimal, boxless UI** — flat editorial layout, hairline dividers,
  black-and-white palette, light/dark themes, fully responsive on mobile
  with a bottom navigation bar.
- **12 interface languages**: English, 简体中文， 繁體中文， Deutsch, Español,
  Suomi, Français, Italiano, 日本語， Русский, Svenska, العربية.
  (See `webapp/src/lib/i18n/locales/`.)

## Architecture

Everything runs in a single Cloudflare Worker:

| Component | Role |
| --- | --- |
| **Workers** | Serves the API (`/api`, `/identity`, notifications) and the built web vault as static assets |
| **D1** (`DB`) | SQLite database for users, ciphers, folders, sends, devices, invites, audit log — ciphertext only |
| **KV** (`ATTACHMENTS_KV`) *or* **R2** (`ATTACHMENTS`) | Attachment and Send file blobs |
| **Durable Objects** | `NotificationsHub` (real-time sync over WebSocket), `BackupTransferRunner` (background backup transfers) |
| **Cron trigger** (`*/5 * * * *`) | Runs due scheduled backups and cleanup |

### Encryption model

BeWards follows the Bitwarden security model:

- Your **master password never leaves your device**. Clients derive the
  master key locally (PBKDF2, salted with your lowercase email) and unlock
  a random vault key.
- Vault items, folder names, attachment contents and Send contents are
  **encrypted client-side**; the server only ever stores and syncs
  ciphertext. A database leak does not expose your passwords.
- The server stores a verifier hash of the master password for
  authentication, and signs session tokens with your `JWT_SECRET`.
- This is also why changing the login email needs the special flow above:
  the email is part of key derivation, so the vault key must be
  re-encrypted under a key derived from the new email.

## Deployment

### Prerequisites

- A [Cloudflare account](https://dash.cloudflare.com/sign-up) (free plan is
  enough for personal use).
- Node.js 22 or 24 (see `engines` in `package.json`; `.node-version` pins
  24) and npm.

### Choose an attachment mode

| | Option A: KV | Option B: R2 |
| --- | --- | --- |
| Config file | `wrangler.kv.toml` | `wrangler.toml` |
| Payment method | **Not required** | Required to enable R2 |
| Max file size | 25 MiB | 100 MB |
| Free storage | 1 GB | 10 GB |

Pick KV if you want zero billing setup; pick R2 if you store large
attachments. You can migrate later by changing bindings, but existing
blobs must be copied manually.

### Steps

```bash
git clone https://github.com/SoCr4/BeWards.git
cd BeWards
npm install
npx wrangler login
```

**Option A — KV attachments (no card required):**

```bash
npx wrangler deploy -c wrangler.kv.toml
npx wrangler secret put JWT_SECRET -c wrangler.kv.toml
```

**Option B — R2 attachments:**

```bash
npx wrangler deploy -c wrangler.toml
npx wrangler secret put JWT_SECRET -c wrangler.toml
```

Notes:

- `JWT_SECRET` must be a long random string (32+ characters), unique to
  your deployment. Generate one with e.g. `openssl rand -base64 48`.
  Changing it later signs out every session.
- Wrangler provisions the D1 database (`bewards-db`) and the KV namespace /
  R2 bucket (`bewards-attachments`) from the config templates. To reuse
  existing resources, add `database_id` / `id` to your **local** copy of
  the config — never commit real IDs or secrets.
- The database schema is created automatically on first request; there is
  no separate migration step.
- Verify the deployment: open `https://bewards.<your-subdomain>.workers.dev`
  — you should see the BeWards login page. `GET /api/config` returns the
  server configuration JSON.

### First account and registration policy

Open your deployment URL and **register the first account immediately** —
the first user becomes the administrator, and until that happens anyone
who finds the URL could claim it. After the first account exists,
registration is invite-only: create invite codes in the admin panel for
additional users. There is no open-registration switch to remember to turn
off.

### Custom domain (optional)

In the Cloudflare dashboard: **Workers & Pages → your worker → Settings →
Domains & Routes → Add custom domain**, then use that domain as the server
URL in clients. A custom domain is recommended if the default
`workers.dev` address is blocked or flagged in your network. If you change
domains later, clients must be pointed at the new URL and signed in again;
passkeys are bound to the domain and must be re-registered.

### Updating

```bash
git pull
npm install
npx wrangler deploy -c wrangler.kv.toml   # or wrangler.toml
```

Bindings, secrets and data are preserved across deploys.

## Connect official clients

All services (web vault, API, identity, icons) are served from the same
origin, so clients only need the one server URL.

| Client | Where to set it |
| --- | --- |
| Mobile app (iOS/Android) | Login screen → server selector (“Logging in on: bitwarden.com”) → **Self-hosted** → Server URL |
| Browser extension | Login screen → server selector → **Self-hosted** → Server URL |
| Desktop app | Login screen → server selector → **Self-hosted** → Server URL |
| CLI | `bw config server https://your-domain.example` then `bw login` |

Then sign in with your BeWards email and master password.

- **Leave the custom environment fields empty** (web vault / API / identity
  / icon server URLs). The app derives them from the server URL; filling
  them in is only needed for split-domain setups, which BeWards is not.
- **Leave the client certificate (mTLS) empty** unless your own network
  requires one — BeWards does not.
- After changing your login email, sign in everywhere with the **new**
  email and the **same** master password.

## Usage guide

### Change login email

Web vault → **Settings → Master password → Change login email**. Enter the
new email and your master password. The vault key is re-encrypted under
the new email, the security stamp is rotated, and **all devices are signed
out**. Vault contents are unaffected. The new email must not already be
registered on the server.

### Two-step login and passkeys

- Web vault → **Settings → Security**: enable authenticator app (TOTP),
  WebAuthn security key or YubiKey OTP as a second factor. Save the
  recovery code offline — it is the only way back in if you lose the
  factor.
- **Passkey login** is managed in the same area; register a passkey to
  sign in to the web vault without typing the master password. Passkeys
  are bound to your domain.
- The TOTP codes *for your other accounts* live on each login item and in
  the web vault's authenticator view — don't confuse them with two-step
  login for BeWards itself.

### Import and export

- **Import**: web vault → **Import**. Supported: Bitwarden JSON/CSV,
  encrypted JSON, ZIP exports with attachments, and third-party formats
  (1Password, KeePass/KeePassX, Dashlane, Proton Pass, browser CSVs, …).
- **Export**: web vault → **Settings → Export vault**. Prefer the
  **encrypted JSON** export for backups. A plain JSON/CSV export contains
  every password in clear text — treat it like the passwords themselves
  and delete it after use.

### Send

Web vault → **Send**: create a text or file Send, optionally set a
password, expiration date and maximum access count, then share the link.
Anyone with the link (and password, if set) can open it until it expires
or is deleted; the content is encrypted client-side.

### Backup and restore

Web vault → **Backup center**:

- Configure a **WebDAV** or **S3-compatible** destination and a schedule
  (interval + retention count). The cron trigger runs due backups in the
  background; archives are encrypted with a backup password you set.
- Run a manual backup or restore from an existing archive in the same
  place. Test a restore once before you rely on it.
- Keep at least one encrypted export outside Cloudflare as well — a backup
  you have never restored is a hope, not a backup.

### API key (CLI)

Web vault → **Settings → API key** shows a client ID/secret pair for
`bw login --apikey` and scripts. It grants full API access as you: keep it
secret, and regenerate it immediately if it is ever exposed (for example
in a screenshot).

## Environment variables and bindings

Configured in `wrangler.toml` / `wrangler.kv.toml` unless noted:

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `JWT_SECRET` | Secret | Yes | Signs session tokens. Long random string, unique per deployment |
| `DB` | D1 | Yes | Main database (`bewards-db`) |
| `ATTACHMENTS` | R2 | R2 mode | Attachment/Send blobs (`bewards-attachments`) |
| `ATTACHMENTS_KV` | KV | KV mode | Attachment/Send blobs (25 MiB/file limit) |
| `ASSETS` | Assets | Yes | Built web vault (`dist/`) |
| `NOTIFICATIONS_HUB` | Durable Object | Yes | Real-time sync |
| `BACKUP_TRANSFER_RUNNER` | Durable Object | Yes | Background backup transfers |
| `HIDE_WEB_VAULT` | Variable | No | Set to `1` to disable the web vault UI (API/clients keep working) |
| `WEBAUTHN_RP_ID` / `WEBAUTHN_RP_NAME` / `WEBAUTHN_ALLOWED_ORIGINS` | Variable | No | Override WebAuthn relying-party settings if you serve multiple domains |

## Development

```bash
npm install
npm run dev          # wrangler dev with R2 config
npm run dev:kv       # wrangler dev with KV config
npm run dev:demo     # web vault demo mode with sample data (no server)
npm run build        # build the web vault into dist/
```

Tests and checks:

```bash
npm run i18n:validate              # all 12 locales have the same keys
npm run test:config-compatibility
npm run test:vault-compatibility
npm run test:two-factor-recovery
npm run test:web-crypto
npm run test:notifications-security
npm run test:webauthn-connectors
```

- Server code lives in `src/` (handlers, services, Durable Objects);
  the web vault is a Preact app in `webapp/`.
- Interface strings live in `webapp/src/lib/i18n/locales/` — when adding a
  string, add it to **all 12** locale files and run `npm run i18n:validate`.
- See [CONTRIBUTING.md](./CONTRIBUTING.md) and [SECURITY.md](./SECURITY.md).

## Security notes

- Vault contents are encrypted client-side; the server stores ciphertext.
  That protects your data at rest, but a compromised server could still
  serve a malicious web vault — prefer official clients for day-to-day use
  and keep your Cloudflare account itself secured with a strong password
  and two-factor authentication.
- Use a strong, unique master password. **A forgotten master password
  cannot be recovered** — there is no reset email and no back door.
- Enable two-step login, save the recovery code offline, and keep
  encrypted backups/exports somewhere safe.
- Keep `JWT_SECRET` private. Anyone with it can forge sessions.
- Register the first (admin) account immediately after deploying, before
  sharing the URL anywhere.

## FAQ

**The client says it cannot connect / server not found.**
Check the server URL has no trailing path and uses `https://`. Open the
URL in a browser: the login page and `GET /api/config` should load. If the
`workers.dev` domain is unreachable or flagged by your browser/network,
attach a custom domain (see [Deployment](#deployment)).

**Do I need to fill in the custom environment URLs or a client
certificate?**
No. Leave both empty; everything is served from the one server URL.

**Attachment upload fails with “file too large”.**
KV mode caps files at 25 MiB; R2 mode at 100 MB. Switch modes if you need
larger files (existing blobs must be copied manually).

**I changed my login email and got signed out everywhere.**
That is expected — the security stamp rotates on email change. Sign in
with the new email and the same master password.

**I forgot my master password.**
It cannot be recovered or reset; the vault is encrypted with a key derived
from it. Restore from an encrypted backup/export into a new account if you
have one.

**Can other people register on my server?**
Only with an invite code you create. The single exception is the very
first account, which becomes the administrator — register it yourself
immediately after deploying.

**Does it work on the Cloudflare free plan?**
Yes for personal use: Workers, D1 and KV free tiers cover a personal
vault. R2 mode needs a payment method on file but includes 10 GB free.

**Why does my browser warn that the site is dangerous?**
A brand-new subdomain with a login page is sometimes misclassified as
phishing. Use a custom domain, and/or submit the “this page is safe”
report in the browser warning; reviews typically take a few days.

## Limitations

- No organizations, collections, SSO or SCIM — BeWards targets personal
  and small multi-user vaults.
- No email delivery: no email verification, no password-reset emails, and
  the official clients' email-change flow is replaced by the built-in one
  in the web vault.
- New-device verification by email is not available; use TOTP or WebAuthn
  two-step login instead.
- Attachment size limits depend on the storage mode (25 MiB KV / 100 MB
  R2).

## License

[LGPL-3.0](./LICENSE)
