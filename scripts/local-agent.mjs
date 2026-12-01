import { createHash, verify } from 'node:crypto';

const base = process.env.CONTROL_API_URL ?? 'http://127.0.0.1:3000/api/v1';
const deviceId = process.env.LOCAL_AGENT_DEVICE_ID;
const credential = process.env.LOCAL_AGENT_CREDENTIAL;

if (!deviceId || !credential) throw new Error('Configure LOCAL_AGENT_DEVICE_ID and LOCAL_AGENT_CREDENTIAL');

const signingKey = await fetch(base + '/agents/signing-key').then(response => {
  if (!response.ok) throw new Error(`Signing-key fetch failed: ${response.status}`);
  return response.json();
});

const polled = await fetch(base + `/agents/${deviceId}/poll`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ credential }),
}).then(async response => {
  if (!response.ok) throw new Error(`Poll failed: ${response.status}`);
  return response.json();
});

if (!polled) {
  console.log('No queued agent jobs');
  process.exit(0);
}

if (!verify(null, Buffer.from(polled.payload), signingKey.publicKey, Buffer.from(polled.signature, 'base64url'))) {
  throw new Error('Rejected invalid control-plane signature');
}
if (polled.type !== 'reference-release.verify' || polled.version !== 1) {
  throw new Error('Rejected unsupported signed job');
}
const response = await fetch(polled.input.previewUrl);
if (!response.ok) throw new Error(`Preview fetch failed: ${response.status}`);
const bytes = Buffer.from(await response.arrayBuffer());
const sha256 = createHash('sha256').update(bytes).digest('hex');
const match = sha256 === polled.input.expectedSha256;

const completed = await fetch(base + `/agents/jobs/${polled.id}/complete`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({
    credential,
    status: match ? 'succeeded' : 'failed',
    result: { sha256, match, bytes: bytes.length },
  }),
});
if (!completed.ok) throw new Error(`Completion failed: ${completed.status}`);
