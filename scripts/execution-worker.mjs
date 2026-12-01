import { createHash } from 'node:crypto';

const base = process.env.CONTROL_API_URL ?? 'http://127.0.0.1:3000/api/v1';
const workerId = process.env.EXECUTION_WORKER_ID;

if (!workerId || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(workerId)) {
  throw new Error('Set EXECUTION_WORKER_ID to an approved worker identifier');
}

function jsonHeaders() {
  return { 'content-type': 'application/json' };
}

async function lease() {
  const response = await fetch(base + '/execution/lease', {
    method: 'POST',
    headers: jsonHeaders(),
    body: JSON.stringify({ workerId }),
  });
  if (!response.ok) throw new Error(`Lease failed: ${response.status}`);
  return response.json();
}

async function verifyRelease(task) {
  if (task.type !== 'reference-release.verify' || task.version !== 1) {
    throw new Error('Unsupported task contract');
  }
  const response = await fetch(task.input.previewUrl);
  if (!response.ok) throw new Error(`Preview fetch failed: ${response.status}`);
  const body = Buffer.from(await response.arrayBuffer());
  const sha256 = createHash('sha256').update(body).digest('hex');
  return {
    sha256,
    match: sha256 === task.input.expectedSha256,
    bytes: body.length,
  };
}

async function complete(task, status, result) {
  const response = await fetch(base + `/execution/tasks/${task.id}/complete`, {
    method: 'POST',
    headers: jsonHeaders(),
    body: JSON.stringify({ workerId, status, result }),
  });
  if (!response.ok) throw new Error(`Completion failed: ${response.status}`);
  return response.json();
}

const task = await lease();
if (!task) {
  console.log('No queued tasks');
  process.exit(0);
}

try {
  const result = await verifyRelease(task);
  await complete(task, result.match ? 'succeeded' : 'failed', result);
} catch (error) {
  await complete(task, 'failed', {
    error: error instanceof Error ? error.message : 'Worker failed',
  });
}
