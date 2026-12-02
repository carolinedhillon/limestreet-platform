import { ManagedIdentityCredential } from '@azure/identity';
import { BlobServiceClient, type ContainerClient } from '@azure/storage-blob';
import { ConflictException, ServiceUnavailableException } from '@nestjs/common';
import type { ReleaseObject, ReleaseStore } from './releases';

const maxPageBytes = 1024 * 1024;

function failed(error: unknown): never {
  const status = (error as { statusCode?: number })?.statusCode;
  if (status === 412 || status === 409) throw new ConflictException('Release changed. Refresh and try again.');
  throw new ServiceUnavailableException('Release storage is temporarily unavailable');
}

class AzureReleaseStore implements ReleaseStore {
  constructor(readonly origin: URL, private readonly container: ContainerClient) {}

  async *list(prefix: string, versions: boolean): AsyncIterable<ReleaseObject> {
    try {
      for await (const item of this.container.listBlobsFlat({
        prefix, includeMetadata: true, includeVersions: versions, abortSignal: AbortSignal.timeout(15_000),
      })) {
        yield {
          name: item.name, etag: item.properties.etag, modifiedAt: item.properties.lastModified.toISOString(),
          metadata: item.metadata ?? {}, version: item.versionId,
        };
      }
    } catch (error) {
      failed(error);
    }
  }

  async info(path: string): Promise<ReleaseObject | null> {
    try {
      const item = await this.container.getBlobClient(path).getProperties({ abortSignal: AbortSignal.timeout(10_000) });
      if (!item.etag || !item.lastModified) throw new Error('Missing blob properties');
      return {
        name: path, etag: item.etag, modifiedAt: item.lastModified.toISOString(),
        metadata: item.metadata ?? {}, version: item.versionId,
      };
    } catch (error) {
      if ((error as { statusCode?: number })?.statusCode === 404) return null;
      return failed(error);
    }
  }

  async page(path: string, etag: string): Promise<Buffer> {
    try {
      const blob = this.container.getBlobClient(path);
      const conditions = { ifMatch: etag };
      const length = (await blob.getProperties({ conditions, abortSignal: AbortSignal.timeout(10_000) })).contentLength;
      if (length === undefined || length > maxPageBytes) throw new ConflictException('The release page exceeds its size limit');
      return await blob.downloadToBuffer(0, undefined, { conditions, abortSignal: AbortSignal.timeout(15_000) });
    } catch (error) {
      if (error instanceof ConflictException) throw error;
      return failed(error);
    }
  }

  async writePointer(page: string, metadata: Record<string, string>, etag: string | null) {
    try {
      const body = Buffer.from(page);
      await this.container.getBlockBlobClient('index.html').upload(body, body.length, {
        blobHTTPHeaders: { blobContentType: 'text/html; charset=utf-8', blobCacheControl: 'no-store' },
        metadata, conditions: etag ? { ifMatch: etag } : { ifNoneMatch: '*' },
        abortSignal: AbortSignal.timeout(15_000),
      });
    } catch (error) {
      failed(error);
    }
  }
}

export function createAzureReleaseStore(): ReleaseStore | null {
  const { REFERENCE_STORAGE_ACCOUNT, REFERENCE_SITE_ORIGIN, REFERENCE_IDENTITY_CLIENT_ID, AUTH_MODE } = process.env;
  if (AUTH_MODE === 'local' || (!REFERENCE_STORAGE_ACCOUNT && !REFERENCE_SITE_ORIGIN && !REFERENCE_IDENTITY_CLIENT_ID)) {
    return null;
  }
  if (!REFERENCE_STORAGE_ACCOUNT || !/^[a-z0-9]{3,24}$/.test(REFERENCE_STORAGE_ACCOUNT) || !REFERENCE_SITE_ORIGIN ||
      !REFERENCE_IDENTITY_CLIENT_ID || !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(REFERENCE_IDENTITY_CLIENT_ID)) {
    throw new Error('Incomplete reference release storage configuration');
  }
  const origin = new URL(REFERENCE_SITE_ORIGIN);
  if (origin.protocol !== 'https:' || origin.port || origin.username || origin.password ||
      origin.pathname !== '/' || origin.search || origin.hash ||
      !origin.hostname.startsWith(REFERENCE_STORAGE_ACCOUNT + '.') || !origin.hostname.endsWith('.web.core.windows.net')) {
    throw new Error('Reference release origin must be the configured Azure static website');
  }
  const credential = new ManagedIdentityCredential(REFERENCE_IDENTITY_CLIENT_ID);
  const service = new BlobServiceClient('https://' + REFERENCE_STORAGE_ACCOUNT + '.blob.core.windows.net', credential);
  return new AzureReleaseStore(origin, service.getContainerClient('$web'));
}
