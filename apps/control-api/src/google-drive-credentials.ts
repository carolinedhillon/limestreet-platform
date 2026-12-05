import { createPrivateKey } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { auth } from '@googleapis/drive';

export async function serviceAccountCredentials(keyPath: string, scope: string) {
  const contents = await readFile(keyPath, 'utf8').catch(() => {
    throw new Error('Could not read the service account key file.');
  });
  return parseServiceAccountCredentials(contents, scope);
}

export function parseServiceAccountCredentials(contents: string, scope: string) {
  let credentials: unknown;
  try {
    credentials = JSON.parse(contents);
  } catch {
    throw new Error('The key file is not valid JSON.');
  }
  const key = credentials as { type?: unknown; client_email?: unknown; private_key?: unknown } | null;
  if (key?.type !== 'service_account' || typeof key.client_email !== 'string' ||
      !key.client_email || typeof key.private_key !== 'string' || !key.private_key) {
    throw new Error('The credentials file must contain a Google service account email and private key.');
  }

  try {
    if (createPrivateKey(key.private_key).asymmetricKeyType !== 'rsa') throw new Error();
  } catch {
    throw new Error('The service account private key is invalid.');
  }

  // Sign in as the service account with the requested Drive scope. The SDK obtains the OAuth token.
  return new auth.JWT({
    email: key.client_email,
    key: key.private_key,
    scopes: [scope],
  });
}
