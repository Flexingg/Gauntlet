#!/usr/bin/env node
/**
 * Upload a signed Android App Bundle (.aab) to Google Play via the Android Publisher v3 API
 * using an OAuth access token from Workload Identity Federation (no JSON service account key).
 *
 * Usage:
 *   PLAY_ACCESS_TOKEN=... node scripts/upload-play.mjs <packageName> <aabPath> <track> [releaseName]
 *
 * Tracks: internal, alpha (Closed testing), beta, production
 */
import fs from 'fs';

const [packageName, aabPath, track = 'alpha', releaseName = ''] = process.argv.slice(2);
const token = process.env.PLAY_ACCESS_TOKEN;

if (!packageName || !aabPath || !token) {
  console.error('Usage: PLAY_ACCESS_TOKEN=... node scripts/upload-play.mjs <pkg> <aab> <track> [name]');
  process.exit(1);
}

const API = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(packageName)}`;
const UPLOAD = `https://androidpublisher.googleapis.com/upload/androidpublisher/v3/applications/${encodeURIComponent(packageName)}`;
const auth = { Authorization: `Bearer ${token}` };

async function call(url, init = {}) {
  const res = await fetch(url, { ...init, headers: { ...auth, ...init.headers } });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Play API ${init.method ?? 'GET'} ${url} failed (${res.status}): ${text}`);
  }
  return text ? JSON.parse(text) : {};
}

const edit = await call(`${API}/edits`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: '{}',
});
const editId = edit.id;
console.log(`Opened Play edit ${editId} for ${packageName}`);

const aabBytes = fs.readFileSync(aabPath);
const bundle = await call(`${UPLOAD}/edits/${editId}/bundles?uploadType=media`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/octet-stream' },
  body: aabBytes,
});
console.log(`Uploaded bundle versionCode=${bundle.versionCode} (${(aabBytes.length / 1e6).toFixed(1)} MB)`);

const release = {
  status: 'completed',
  versionCodes: [String(bundle.versionCode)],
  ...(releaseName ? { name: releaseName } : {}),
};

await call(`${API}/edits/${editId}/tracks/${encodeURIComponent(track)}`, {
  method: 'PUT',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ track, releases: [release] }),
});
console.log(`Assigned versionCode ${bundle.versionCode} to track '${track}'`);

await call(`${API}/edits/${editId}:commit`, { method: 'POST' });
console.log(`Committed Play edit ${editId} to track '${track}'!`);
