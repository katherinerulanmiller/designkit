// Google Slides export.
// Sign-in uses OAuth 2.0 with PKCE and asks only for the drive.file scope: Clubkit can see and edit
// only the presentations it creates, nothing else in your Drive. The sign-in token is saved on this
// computer in .google-token.json (git-ignored) and can be revoked with Disconnect.
// GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET live in .env, never in the browser.
import crypto from 'node:crypto';
import fs from 'node:fs';

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
const SLIDES = 'https://slides.googleapis.com/v1/presentations';
export const SCOPE = 'https://www.googleapis.com/auth/drive.file';
// CLUBKIT_GOOGLE_TOKEN_FILE lets the test suite use a temporary file instead of your real sign-in.
const TOKEN_FILE = process.env.CLUBKIT_GOOGLE_TOKEN_FILE || new URL('../.google-token.json', import.meta.url);

export const googleConfigured = () => Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
export const redirectUri = () => `http://localhost:${process.env.PORT || 3000}/auth/google/callback`;

function readToken() { try { return JSON.parse(fs.readFileSync(TOKEN_FILE, 'utf8')); } catch { return null; } }
function saveToken(t) { fs.writeFileSync(TOKEN_FILE, JSON.stringify(t, null, 2), { mode: 0o600 }); }
export const googleConnected = () => Boolean(readToken()?.refresh_token || readToken()?.access_token);

// ---------- sign-in ----------
const pending = new Map(); // state -> { verifier, created }
export function startSignIn() {
  const state = crypto.randomBytes(16).toString('hex');
  const verifier = crypto.randomBytes(48).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  pending.set(state, { verifier, created: Date.now() });
  for (const [k, v] of pending) if (Date.now() - v.created > 10 * 60_000) pending.delete(k);
  const q = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID, redirect_uri: redirectUri(), response_type: 'code', scope: SCOPE,
    access_type: 'offline', prompt: 'consent', state, code_challenge: challenge, code_challenge_method: 'S256',
  });
  return `${AUTH_URL}?${q}`;
}

export async function finishSignIn(query) {
  if (query.error) throw new Error(query.error === 'access_denied' ? 'You declined access, so nothing was connected.' : `Google said: ${query.error}`);
  const p = pending.get(query.state);
  if (!p) throw new Error('This sign-in link expired or was not started here. Try Connect again.');
  pending.delete(query.state);
  const r = await fetch(TOKEN_URL, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code: query.code, client_id: process.env.GOOGLE_CLIENT_ID, client_secret: process.env.GOOGLE_CLIENT_SECRET,
      redirect_uri: redirectUri(), grant_type: 'authorization_code', code_verifier: p.verifier,
    }),
  });
  const t = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Google did not finish the sign-in (${t.error_description || t.error || r.status}).`);
  saveToken({ access_token: t.access_token, refresh_token: t.refresh_token, expires_at: Date.now() + (t.expires_in || 3600) * 1000, scope: t.scope });
}

async function accessToken() {
  const t = readToken();
  if (!t) throw Object.assign(new Error('Google Slides is not connected.'), { code: 'NOT_CONNECTED' });
  if (t.access_token && t.expires_at - 60_000 > Date.now()) return t.access_token;
  if (!t.refresh_token) throw Object.assign(new Error('Your Google sign-in expired. Connect again.'), { code: 'NOT_CONNECTED' });
  const r = await fetch(TOKEN_URL, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID, client_secret: process.env.GOOGLE_CLIENT_SECRET, refresh_token: t.refresh_token, grant_type: 'refresh_token' }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    try { fs.unlinkSync(TOKEN_FILE); } catch { /* already gone */ }
    // In Google's "testing" mode, sign-ins expire after about a week.
    throw Object.assign(new Error('Your Google sign-in expired or was revoked. Connect again.'), { code: 'NOT_CONNECTED' });
  }
  saveToken({ ...t, access_token: j.access_token, expires_at: Date.now() + (j.expires_in || 3600) * 1000 });
  return j.access_token;
}

export async function disconnect() {
  const t = readToken();
  try { fs.unlinkSync(TOKEN_FILE); } catch { /* already gone */ }
  const token = t?.refresh_token || t?.access_token;
  if (token) await fetch(`${REVOKE_URL}?token=${encodeURIComponent(token)}`, { method: 'POST' }).catch(() => {});
}

// ---------- Slides API ----------
async function api(method, url, body) {
  const r = await fetch(url, { method, headers: { Authorization: `Bearer ${await accessToken()}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = j.error?.message || `status ${r.status}`;
    let hint = 'Try again.';
    if (/has not been used|is disabled|SERVICE_DISABLED/i.test(msg)) hint = 'Turn on the Google Slides API for your Google Cloud project (see README), wait a minute, then try again.';
    else if (r.status === 401) hint = 'Connect Google Slides again.';
    else if (r.status === 403) hint = 'Check that your Gmail address is listed as a test user in your Google Cloud project.';
    throw Object.assign(new Error(`Google Slides refused the request: ${msg}`), { code: 'GOOGLE_API', hint, status: r.status });
  }
  return j;
}

// Google Slides can't set a custom page size when building slides through its API (new decks are 16:9).
// So Clubkit makes the PowerPoint file (already 1080 x 1350, logo included) and uploads it to Drive
// with Google's "convert to Google Slides" option, then reads the slide size back to confirm it.
const DRIVE_UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink';
const PPTX_TYPE = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';

async function uploadAsSlides(name, buffer) {
  const boundary = `clubkit${crypto.randomBytes(8).toString('hex')}`;
  const meta = JSON.stringify({ name, mimeType: 'application/vnd.google-apps.presentation' });
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: ${PPTX_TYPE}\r\n\r\n`),
    buffer,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  const r = await fetch(DRIVE_UPLOAD, { method: 'POST', headers: { Authorization: `Bearer ${await accessToken()}`, 'Content-Type': `multipart/related; boundary=${boundary}` }, body });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = j.error?.message || `status ${r.status}`;
    let hint = 'Try again.';
    if (/has not been used|is disabled|SERVICE_DISABLED|accessNotConfigured/i.test(msg)) hint = 'Turn on the Google Drive API and Google Slides API for your Google Cloud project (see README), wait a minute, then try again.';
    else if (r.status === 401) hint = 'Connect Google Slides again.';
    else if (r.status === 403) hint = 'Check that your Gmail address is listed as a test user in your Google Cloud project.';
    throw Object.assign(new Error(`Google Drive refused the upload: ${msg}`), { code: 'GOOGLE_API', hint, status: r.status });
  }
  return j;
}

// pptxBuffer: from buildPptx. Returns { url, notes }.
export async function exportToSlides(pptxBuffer, opts = {}) {
  const file = await uploadAsSlides(opts.title || 'Clubkit post templates', pptxBuffer);
  const notes = [];
  // Confirm Google kept the 4:5 post size (1080 x 1350 px = 7.5 x 9.375 in).
  try {
    const pres = await api('GET', `${SLIDES}/${file.id}?fields=pageSize`);
    const toIn = (d) => (d?.unit === 'EMU' ? d.magnitude / 914400 : d?.unit === 'PT' ? d.magnitude / 72 : null);
    const w = toIn(pres.pageSize?.width); const h = toIn(pres.pageSize?.height);
    if (w && h && Math.abs(w / h - 0.8) > 0.01) notes.push(`Google changed the slide shape to ${w.toFixed(2)} × ${h.toFixed(2)} in. In Slides, use File → Page setup → Custom, 1080 × 1350 pixels.`);
  } catch { notes.push('Clubkit could not double-check the slide size. If the slides look wide, use File → Page setup → Custom, 1080 × 1350 pixels.'); }
  notes.push('Fonts: if a font looks different, pick it from the font menu in Slides (most Google Fonts are available there).');
  return { url: file.webViewLink || `https://docs.google.com/presentation/d/${file.id}/edit`, notes };
}
