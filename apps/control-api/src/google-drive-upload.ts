import { open } from 'node:fs/promises';
import { basename } from 'node:path';
import { drive } from '@googleapis/drive';

import { serviceAccountCredentials } from './google-drive-credentials';

const uploadScope = 'https://www.googleapis.com/auth/drive';

export async function upload_file_to_drive(filePath: string, folderId = process.env.GOOGLE_DRIVE_UPLOAD_FOLDER_ID) {
  if (!folderId || !/^[\w-]+$/.test(folderId) || folderId === 'root') {
    throw new Error('Provide a Shared Drive folder ID or set GOOGLE_DRIVE_UPLOAD_FOLDER_ID.');
  }
  const file = await open(filePath, 'r').catch(() => {
    throw new Error('Could not open the local upload file.');
  });
  try {
    if (!(await file.stat()).isFile()) throw new Error('Provide a regular local file to upload.');
    // Bind the service account credentials to the Drive v3 API.
    const auth = await serviceAccountCredentials(process.env.GOOGLE_DRIVE_KEY_FILE || 'key.json', uploadScope);
    const api = drive({ version: 'v3', auth });
    const body = file.createReadStream({ autoClose: false });
    const upload = new AbortController();
    body.once('error', error => upload.abort(error));
    try {
      const result = await api.files.create({
        requestBody: { name: basename(filePath), parents: [folderId] },
        media: { mimeType: 'application/octet-stream', body },
        supportsAllDrives: true,
        fields: 'id,name,parents,webViewLink',
      }, { retry: false, timeout: 120_000, signal: upload.signal });
      return result.data;
    } catch (error) {
      const status = (error as { response?: { status?: number } } | null)?.response?.status;
      if (status === 401) throw new Error('Google rejected authentication. Check the service account key.');
      if (status === 403 || status === 404) {
        throw new Error('Google denied the upload. Verify the Drive API is enabled and the service account can add files to the target Shared Drive folder.');
      }
      if (status) throw new Error(`Google Drive upload failed (HTTP ${status}).`);
      if (upload.signal.aborted) throw new Error('Could not read the local file during upload.');
      throw new Error('Could not complete the upload. Check the local file, service account key, and network connection.');
    } finally {
      body.destroy();
    }
  } finally {
    await file.close();
  }
}

if (require.main === module) {
  const [filePath, folderId, ...extra] = process.argv.slice(2);
  if (!filePath || extra.length || filePath === '--help' || filePath === '-h') {
    console.error('Usage: npm run drive:upload -- <local-file> [shared-drive-folder-id]');
    process.exitCode = filePath === '--help' || filePath === '-h' ? 0 : 1;
  } else {
    void upload_file_to_drive(filePath, folderId).then(result => {
      console.log(JSON.stringify(result, null, 2));
    }).catch((error: unknown) => {
      console.error(error instanceof Error ? error.message : 'Upload failed.');
      process.exitCode = 1;
    });
  }
}
