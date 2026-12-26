// Local end-to-end check for the change-login-email flow.
// Usage: start a local dev server with a throwaway database, then run
//   BASE_URL=http://127.0.0.1:8787 node scripts/change-email-e2e.mjs
// It registers fresh test accounts on that local instance only. Never point
// it at a production instance: the first registered user becomes admin.
import assert from 'node:assert/strict';
import { createCipheriv, createDecipheriv, createHmac, generateKeyPairSync, pbkdf2Sync, randomBytes } from 'node:crypto';

const BASE = (process.env.BASE_URL || 'http://127.0.0.1:8787').replace(/\/$/, '');
const ITERATIONS = 100000;
const stamp = Date.now().toString(36);
const emailA = `change-email-a-${stamp}@example.test`;
const emailB = `change-email-b-${stamp}@example.test`;
const emailC = `change-email-c-${stamp}@example.test`;
const password = 'Local-Test-Password-123!';

const b64 = (buf) => Buffer.from(buf).toString('base64');
const unb64 = (s) => Buffer.from(s, 'base64');

function hkdfExpand(prk, info, length) {
  const out = [];
  let prev = Buffer.alloc(0);
  let counter = 1;
  let total = 0;
  while (total < length) {
    prev = createHmac('sha256', prk).update(Buffer.concat([prev, Buffer.from(info), Buffer.from([counter])])).digest();
    out.push(prev);
    total += prev.length;
    counter += 1;
  }
  return Buffer.concat(out).subarray(0, length);
}

function derive(email, pwd) {
  const masterKey = pbkdf2Sync(pwd, email.toLowerCase(), ITERATIONS, 32, 'sha256');
  const hash = pbkdf2Sync(masterKey, pwd, 1, 32, 'sha256');
  return { masterKey, hash: b64(hash), enc: hkdfExpand(masterKey, 'enc', 32), mac: hkdfExpand(masterKey, 'mac', 32) };
}

function encryptBw(data, encKey, macKey) {
  const iv = randomBytes(16);
  const cipher = createCipheriv('aes-256-cbc', encKey, iv);
  const ct = Buffer.concat([cipher.update(data), cipher.final()]);
  const mac = createHmac('sha256', macKey).update(Buffer.concat([iv, ct])).digest();
  return `2.${b64(iv)}|${b64(ct)}|${b64(mac)}`;
}

function decryptBw(value, encKey, macKey) {
  const [ivB64, ctB64, macB64] = value.slice(value.indexOf('.') + 1).split('|');
  const iv = unb64(ivB64);
  const ct = unb64(ctB64);
  const mac = createHmac('sha256', macKey).update(Buffer.concat([iv, ct])).digest();
  assert.equal(b64(mac), macB64, 'MAC mismatch');
  const decipher = createDecipheriv('aes-256-cbc', encKey, iv);
  return Buffer.concat([decipher.update(ct), decipher.final()]);
}

async function req(path, { method = 'GET', token, json, form } = {}) {
  const headers = { Origin: BASE };
  let body;
  if (token) headers.Authorization = `Bearer ${token}`;
  if (json !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(json);
  } else if (form) {
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
    body = new URLSearchParams(form).toString();
  }
  const resp = await fetch(`${BASE}${path}`, { method, headers, body });
  const text = await resp.text();
  let data = null;
  try { data = JSON.parse(text); } catch { /* plain text */ }
  return { status: resp.status, data, text };
}

async function register(email, inviteCode) {
  const derived = derive(email, password);
  const sym = randomBytes(64);
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pub = publicKey.export({ type: 'spki', format: 'der' });
  const priv = privateKey.export({ type: 'pkcs8', format: 'der' });
  const resp = await req('/api/accounts/register', {
    method: 'POST',
    json: {
      email,
      name: email,
      masterPasswordHash: derived.hash,
      key: encryptBw(sym, derived.enc, derived.mac),
      kdf: 0,
      kdfIterations: ITERATIONS,
      inviteCode: inviteCode || undefined,
      keys: {
        publicKey: b64(pub),
        encryptedPrivateKey: encryptBw(priv, sym.subarray(0, 32), sym.subarray(32, 64)),
      },
    },
  });
  assert.equal(resp.status, 200, `register ${email}: ${resp.status} ${resp.text}`);
  return { derived, sym };
}

async function login(email, pwd = password) {
  const derived = derive(email, pwd);
  const resp = await req('/identity/connect/token', {
    method: 'POST',
    form: {
      grant_type: 'password',
      username: email,
      password: derived.hash,
      scope: 'api offline_access',
      deviceIdentifier: `e2e-${stamp}`,
      deviceName: 'e2e',
      deviceType: '14',
    },
  });
  return { ...resp, derived };
}

function changeEmailPayload(currentEmail, newEmail, pwd, profileKey) {
  const current = derive(currentEmail, pwd);
  const sym = decryptBw(profileKey, current.enc, current.mac);
  const next = derive(newEmail, pwd);
  return {
    masterPasswordHash: current.hash,
    newEmail,
    newMasterPasswordHash: next.hash,
    key: encryptBw(sym, next.enc, next.mac),
  };
}

// 1. Register the first user (admin on a fresh local instance) and log in.
const accountA = await register(emailA);
const loginA = await login(emailA);
assert.equal(loginA.status, 200, `login A: ${loginA.text}`);
const tokenA = loginA.data.access_token;
assert.ok(tokenA, 'access token issued');
console.log('ok register + login');

// 2. Create a cipher encrypted with the user key.
const cipherName = encryptBw(Buffer.from('E2E Secret Item'), accountA.sym.subarray(0, 32), accountA.sym.subarray(32, 64));
const cipherUser = encryptBw(Buffer.from('e2e-user'), accountA.sym.subarray(0, 32), accountA.sym.subarray(32, 64));
const cipherPass = encryptBw(Buffer.from('e2e-pass'), accountA.sym.subarray(0, 32), accountA.sym.subarray(32, 64));
const created = await req('/api/ciphers', {
  method: 'POST',
  token: tokenA,
  json: { type: 1, name: cipherName, login: { username: cipherUser, password: cipherPass } },
});
assert.equal(created.status, 200, `create cipher: ${created.text}`);
console.log('ok create cipher');

// 3. Register a second user via invite, to test the occupied-email rejection.
const inviteCreate = await req('/api/admin/invites', {
  method: 'POST',
  token: tokenA,
  json: { expiresInHours: 1, masterPasswordHash: accountA.derived.hash },
});
assert.ok([200, 201].includes(inviteCreate.status), `create invite: ${inviteCreate.status} ${inviteCreate.text}`);
const inviteList = await req('/api/admin/invites', { token: tokenA });
const invites = inviteList.data?.data || inviteList.data?.invites || [];
const inviteCode = invites.map((i) => i.code || i.inviteCode).find(Boolean);
assert.ok(inviteCode, `invite code listed: ${inviteList.text}`);
await register(emailC, inviteCode);
console.log('ok second user registered via invite');

const profile = await req('/api/accounts/profile', { token: tokenA });
assert.equal(profile.status, 200, `profile: ${profile.text}`);
const profileKey = profile.data.key;
assert.ok(profileKey, 'profile key present');

// 4. Wrong master password must be rejected.
const wrongPayload = {
  ...changeEmailPayload(emailA, emailB, password, profileKey),
  masterPasswordHash: derive(emailA, 'Wrong-Password-456!').hash,
};
// The server must reject it because the current-password hash does not verify.
const wrong = await req('/api/accounts/change-email', { method: 'POST', token: tokenA, json: wrongPayload });
assert.equal(wrong.status, 400, `wrong password rejected: ${wrong.status} ${wrong.text}`);
console.log('ok wrong master password rejected');

// 5. Occupied email must be rejected.
const occupiedPayload = changeEmailPayload(emailA, emailC, password, profileKey);
const occupied = await req('/api/accounts/change-email', { method: 'POST', token: tokenA, json: occupiedPayload });
assert.equal(occupied.status, 409, `occupied email rejected: ${occupied.status} ${occupied.text}`);
console.log('ok occupied email rejected');

// 6. Change the login email for real.
const payload = changeEmailPayload(emailA, emailB, password, profileKey);
const changed = await req('/api/accounts/change-email', { method: 'POST', token: tokenA, json: payload });
assert.equal(changed.status, 200, `change email: ${changed.status} ${changed.text}`);
console.log('ok change email');

// 7. Old access token / old email must no longer work.
const staleProfile = await req('/api/accounts/profile', { token: tokenA });
assert.equal(staleProfile.status, 401, `old token invalidated: ${staleProfile.status}`);
const oldLogin = await login(emailA);
assert.notEqual(oldLogin.status, 200, 'old email login must fail');
console.log('ok old token and old email rejected');

// 8. New email logs in, unlocks the same user key, and reads the cipher.
const loginB = await login(emailB);
assert.equal(loginB.status, 200, `login with new email: ${loginB.text}`);
const tokenB = loginB.data.access_token;
const profileB = await req('/api/accounts/profile', { token: tokenB });
assert.equal(profileB.status, 200, `profile B: ${profileB.text}`);
assert.equal(profileB.data.email, emailB);
const symB = decryptBw(profileB.data.key, loginB.derived.enc, loginB.derived.mac);
assert.deepEqual(symB, accountA.sym, 'user key preserved across email change');
const sync = await req('/api/sync', { token: tokenB });
assert.equal(sync.status, 200, `sync: ${sync.text}`);
const ciphers = sync.data.ciphers || sync.data.Ciphers || [];
const item = ciphers.find((c) => (c.name || c.Name) === cipherName);
assert.ok(item, 'cipher present after email change');
const plainName = decryptBw(item.name || item.Name, symB.subarray(0, 32), symB.subarray(32, 64)).toString();
assert.equal(plainName, 'E2E Secret Item');
console.log('ok new email login, vault unlocks, cipher readable');

console.log('CHANGE-EMAIL E2E PASSED');
