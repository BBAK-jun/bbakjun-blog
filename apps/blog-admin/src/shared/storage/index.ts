import { getCloudflareContext } from '@opennextjs/cloudflare';
import { env } from '@/env';
import type { R2BucketLike, Storage, StorageObject } from './types';
import { createStorageFrom, DEFAULT_R2_PUBLIC_BASE_URL } from './resolve';

export type {
  ListObjectsResult,
  PutObjectOptions,
  R2BucketLike,
  Storage,
  StorageBody,
  StorageObject,
} from './types';
export { createBlobStorage } from './blob-storage';
export { createR2Storage } from './r2-storage';
export { createStorageFrom, DEFAULT_R2_PUBLIC_BASE_URL } from './resolve';
export type { StorageResolutionOptions } from './resolve';

interface ContentBucketBindings {
  CONTENT_BUCKET?: R2BucketLike;
}

function publicUrlFor(baseUrl: string, pathname: string): string {
  return `${baseUrl.replace(/\/$/, '')}/${pathname
    .split('/')
    .map(segment => encodeURIComponent(segment))
    .join('/')}`;
}

async function resolveContentBucket(): Promise<R2BucketLike | undefined> {
  try {
    const context = await getCloudflareContext({ async: true });
    const bindings = context.env as typeof context.env & ContentBucketBindings;
    return bindings.CONTENT_BUCKET ?? undefined;
  } catch (error) {
    // Vercel/Node 빌드나 Workers 밖 실행에는 바인딩이 없다. Blob으로 폴백한다.
    console.warn('[storage] Cloudflare CONTENT_BUCKET 바인딩을 읽지 못했습니다:', error);
    return undefined;
  }
}

let storagePromise: Promise<Storage> | undefined;

/**
 * 첫 호출에서 한 번만 프로바이더를 정한다.
 * getCloudflareContext가 비동기라 모듈 최상단에서 동기로 만들 수 없다.
 */
export function getStorage(): Promise<Storage> {
  if (!storagePromise) {
    storagePromise = resolveContentBucket()
      .then(contentBucket =>
        createStorageFrom({
          contentBucket,
          blobToken: env.BLOB_READ_WRITE_TOKEN,
          r2PublicBaseUrl: env.STORAGE_PUBLIC_BASE_URL || DEFAULT_R2_PUBLIC_BASE_URL,
        })
      )
      .catch(error => {
        // 초기화 실패는 다음 호출에서 다시 시도한다.
        storagePromise = undefined;
        throw error;
      });
  }

  return storagePromise;
}

/**
 * 기존 호출부(shared/server/blog-mcp-posts.ts, shared/server/blob-cdc.ts,
 * rpc/routes/blob-files)를 그대로 두기 위한 파사드.
 * 실제 프로바이더는 첫 호출 시 결정된다.
 */
export const storage: Storage = {
  putObject: (pathname, body, options) =>
    getStorage().then(resolved => resolved.putObject(pathname, body, options)),
  deleteObject: pathnameOrUrl => getStorage().then(resolved => resolved.deleteObject(pathnameOrUrl)),
  listObjects: cursor => getStorage().then(resolved => resolved.listObjects(cursor)),
  getObjectText: pathnameOrUrl =>
    getStorage().then(resolved => resolved.getObjectText(pathnameOrUrl)),
  // 동기 시그니처라 프로바이더를 기다릴 수 없다. R2 공개 도메인 기준으로 만든다.
  publicUrl: pathname =>
    publicUrlFor(env.STORAGE_PUBLIC_BASE_URL || DEFAULT_R2_PUBLIC_BASE_URL, pathname),
};

export async function listAllStorageObjects(): Promise<StorageObject[]> {
  const resolved = await getStorage();
  const objects: StorageObject[] = [];
  let cursor: string | undefined;

  do {
    const page = await resolved.listObjects(cursor);
    objects.push(...page.objects);
    if (!page.hasMore || !page.cursor) break;
    cursor = page.cursor;
  } while (cursor);

  return objects;
}
