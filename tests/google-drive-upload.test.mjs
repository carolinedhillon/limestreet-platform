import { generateKeyPairSync } from 'node:crypto';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { auth } from '@googleapis/drive';
import { upload_file_to_drive } from '../apps/control-api/dist/google-drive-upload.js';

test('uploads a local file with service account credentials and one Shared Drive parent', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'limestreet-drive-upload-'));
  const keyFile = join(directory, 'key.json');
  const localFile = join(directory, 'example.txt');
  const previousKeyFile = process.env.GOOGLE_DRIVE_KEY_FILE;
  const previousFolder = process.env.GOOGLE_DRIVE_UPLOAD_FOLDER_ID;
  t.after(async () => {
    if (previousKeyFile === undefined) delete process.env.GOOGLE_DRIVE_KEY_FILE;
    else process.env.GOOGLE_DRIVE_KEY_FILE = previousKeyFile;
    if (previousFolder === undefined) delete process.env.GOOGLE_DRIVE_UPLOAD_FOLDER_ID;
    else process.env.GOOGLE_DRIVE_UPLOAD_FOLDER_ID = previousFolder;
    await rm(directory, { recursive: true, force: true });
  });
  const serviceAccount = 'fixture@example.iam.gserviceaccount.com';
  await writeFile(keyFile, JSON.stringify({
    type: 'service_account', client_email: serviceAccount, private_key: generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }),
  }));
  await writeFile(localFile, 'Example content.');
  process.env.GOOGLE_DRIVE_KEY_FILE = keyFile;
  delete process.env.GOOGLE_DRIVE_UPLOAD_FOLDER_ID;

  await assert.rejects(upload_file_to_drive(localFile), /Provide a Shared Drive folder ID/);
  await assert.rejects(upload_file_to_drive(join(directory, 'missing'), 'folder-id'), /Could not open/);
  await assert.rejects(upload_file_to_drive(directory, 'folder-id'), /regular local file/);

  let rejectUpload = false;
  t.mock.method(auth.JWT.prototype, 'request', async function (options) {
    assert.equal(this.email, serviceAccount);
    assert.deepEqual(this.scopes, ['https://www.googleapis.com/auth/drive']);
    assert.equal(new URL(options.url).pathname, '/upload/drive/v3/files');
    assert.equal(options.params.supportsAllDrives, true);
    let body = '';
    for await (const chunk of options.data) body += chunk.toString();
    assert.match(body, /"name":"example.txt","parents":\["folder-id"\]/);
    assert.match(body, /Example content\./);
    if (rejectUpload) throw { response: { status: 403 } };
    return { data: { id: 'uploaded-file', parents: ['folder-id'] } };
  });

  assert.deepEqual(await upload_file_to_drive(localFile, 'folder-id'), {
    id: 'uploaded-file', parents: ['folder-id'],
  });
  process.env.GOOGLE_DRIVE_UPLOAD_FOLDER_ID = 'folder-id';
  rejectUpload = true;
  await assert.rejects(upload_file_to_drive(localFile), /Google denied the upload/);
});
