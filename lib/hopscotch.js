// Everything that talks to Hopscotch lives here, on the server.
// The key is read from process.env.HOPSCOTCH_API_KEY and never sent to the browser or logged.
import OpenAI from 'openai';
import crypto from 'node:crypto';
import fs from 'node:fs';

export const OFFICIAL_BASE_URL = 'https://api.hopscotchlabs.ai/v1'; // from the Hopscotch quickstart
import { fileURLToPath } from 'node:url';
// CLUBKIT_CHECK_FILE lets the test suite use a temporary file instead of your real setup check.
export const CHECK_FILE = process.env.CLUBKIT_CHECK_FILE || fileURLToPath(new URL('../.hopscotch-check.json', import.meta.url));

export const baseUrl = () => process.env.HOPSCOTCH_BASE_URL || OFFICIAL_BASE_URL;
export const isOfficial = () => baseUrl() === OFFICIAL_BASE_URL;

export function getClient() {
  const apiKey = process.env.HOPSCOTCH_API_KEY;
  if (!apiKey) return null;
  return new OpenAI({ baseURL: baseUrl(), apiKey, timeout: 90_000, maxRetries: 1 });
}

// A short one-way fingerprint so we can tell if the key changed since the check ran.
// It can't be turned back into the key.
export function keyFingerprint() {
  const k = process.env.HOPSCOTCH_API_KEY;
  return k ? crypto.createHash('sha256').update(k).digest('hex').slice(0, 12) : null;
}

export function readCheck() {
  try { return JSON.parse(fs.readFileSync(CHECK_FILE, 'utf8')); } catch { return null; }
}
export function writeCheck(data) {
  fs.writeFileSync(CHECK_FILE, JSON.stringify(data, null, 2) + '\n');
}

// Turn any SDK error into a plain-language message. Never includes the key.
export function describeError(err) {
  const status = err?.status;
  const upstream = err?.error?.message || err?.message || 'Unknown error';
  const requestId = err?.requestID || err?.headers?.get?.('x-request-id') || null;
  const lower = String(upstream).toLowerCase();
  const out = (code, httpStatus, message, hint) => ({ code, httpStatus, message, hint, upstreamStatus: status ?? null, upstreamMessage: upstream, requestId });

  if (err?.name === 'APIConnectionTimeoutError') return out('TIMEOUT', 504, 'Hopscotch took too long to answer.', 'Try again. If it keeps happening, try a faster model.');
  if (err?.name === 'APIConnectionError') return out('NETWORK', 502, 'The server could not reach Hopscotch.', 'Check your internet connection, then try again.');
  if (status === 401 || status === 403) return out('AUTH', 502, 'Hopscotch did not accept the API key.', 'Check HOPSCOTCH_API_KEY in your .env file, restart the server, and run npm run check:hopscotch again.');
  if (status === 402 || /credit|balance|spend|limit exceeded|budget/.test(lower)) return out('NO_CREDIT', 502, 'Hopscotch refused the request because of your balance or a spending limit.', 'Check your credit and limits in the Hopscotch dashboard.');
  if (status === 404) return out('MODEL', 502, 'Hopscotch could not find that model.', 'Run npm run check:hopscotch to see the models your key can use.');
  if (status === 429) return out('RATE_LIMIT', 503, 'Too many requests right now.', 'Wait a minute, then try again.');
  if (status === 400) return out('BAD_REQUEST', 502, 'Hopscotch rejected the request.', 'See the details below. Running npm run check:hopscotch again can help.');
  if (status >= 500) return out('UPSTREAM', 502, 'Hopscotch or the model provider had a problem.', 'Try again in a moment.');
  return out('UNKNOWN', 502, 'Something went wrong talking to Hopscotch.', 'See the details below.');
}

// Some models wrap JSON in ``` fences even when asked not to.
export function parseJsonText(text) {
  const clean = String(text ?? '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  return JSON.parse(clean);
}
