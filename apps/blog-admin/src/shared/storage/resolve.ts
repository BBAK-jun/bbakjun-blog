import type { R2BucketLike, Storage } from './types';
import { createBlobStorage } from './blob-storage';
import { createR2Storage } from './r2-storage';

/**
 * R2 콘텐츠 버킷의 공개 도메인.
 * DB(blob_files)에 저장된 URL도 이 도메인 기준이라, 여기서 만들어지는 URL과
 * 문자열이 정확히 같아야 syncBlobToDatabase()가 파일을 삭제로 오판하지 않는다.
 */
export const DEFAULT_R2_PUBLIC_BASE_URL = 'https://cdn.dev-bbak.site';

export interface StorageResolutionOptions {
  /** Cloudflare Workers R2 바인딩(CONTENT_BUCKET). 있으면 R2를 쓴다. */
  contentBucket?: R2BucketLike;
  /** Vercel Blob 폴백 토큰. */
  blobToken?: string;
  /** R2 공개 도메인. 기본값은 cdn.dev-bbak.site. */
  r2PublicBaseUrl?: string;
}

/**
 * 바인딩 상태로 실제 Storage 구현을 고른다.
 * - CONTENT_BUCKET(R2)이 있으면 R2 저장소
 * - 없으면(로컬/Node 실행) Vercel Blob 저장소
 */
export function createStorageFrom(options: StorageResolutionOptions): Storage {
  const {
    contentBucket,
    blobToken,
    r2PublicBaseUrl = DEFAULT_R2_PUBLIC_BASE_URL,
  } = options;

  if (contentBucket) {
    return createR2Storage({ bucket: contentBucket, publicBaseUrl: r2PublicBaseUrl });
  }

  return createBlobStorage({ token: blobToken });
}
