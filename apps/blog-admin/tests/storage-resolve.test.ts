import { describe, expect, it } from 'vitest';
import { createStorageFrom, DEFAULT_R2_PUBLIC_BASE_URL } from '@/shared/storage/resolve';
import type { R2BucketLike, R2ObjectLike } from '@/shared/storage/types';

class FakeBucket implements R2BucketLike {
  readonly deleted: string[] = [];
  readonly puts: string[] = [];
  private readonly pages: Array<{ objects: R2ObjectLike[]; truncated: boolean; cursor?: string }>;

  constructor(pages: Array<{ objects: R2ObjectLike[]; truncated: boolean; cursor?: string }> = [{ objects: [], truncated: false }]) {
    this.pages = pages;
  }

  async put(key: string, _value: unknown, options?: { httpMetadata?: { contentType?: string } }) {
    this.puts.push(key);
    return {
      key,
      size: 11,
      uploaded: new Date('2026-12-02T00:00:00.000Z'),
      httpMetadata: { contentType: options?.httpMetadata?.contentType },
    };
  }

  async delete(key: string) {
    this.deleted.push(key);
  }

  async list(options?: { cursor?: string }) {
    return this.pages[options?.cursor ? 1 : 0];
  }

  async get() {
    return {
      arrayBuffer: async () => new TextEncoder().encode('# motivation').buffer,
    };
  }
}

describe('createStorageFrom', () => {
  it('CONTENT_BUCKET이 있으면 R2로 쓰고 cdn 공개 URL을 만든다', async () => {
    const bucket = new FakeBucket();
    const storage = createStorageFrom({ contentBucket: bucket, blobToken: 'blob-token' });

    const object = await storage.putObject('DEV/motivation.md', '# motivation', {
      contentType: 'text/markdown',
    });

    expect(bucket.puts).toEqual(['DEV/motivation.md']);
    expect(object.pathname).toBe('DEV/motivation.md');
    expect(object.url).toBe(`${DEFAULT_R2_PUBLIC_BASE_URL}/DEV/motivation.md`);
  });

  it('R2 공개 URL은 DB에 저장된 URL 형식(세그먼트 퍼센트 인코딩)과 같아야 한다', () => {
    const bucket = new FakeBucket();
    const storage = createStorageFrom({ contentBucket: bucket });
    const pathname = 'images/시스템 아키텍처.png';

    expect(storage.publicUrl(pathname)).toBe(
      `${DEFAULT_R2_PUBLIC_BASE_URL}/images/${encodeURIComponent('시스템')}%20${encodeURIComponent('아키텍처')}.png`
    );
  });

  it('R2에서는 public URL로 받은 객체도 pathname으로 되돌려 삭제한다', async () => {
    const bucket = new FakeBucket();
    const storage = createStorageFrom({ contentBucket: bucket });

    await storage.deleteObject(`${DEFAULT_R2_PUBLIC_BASE_URL}/DEV/motivation.md`);

    expect(bucket.deleted).toEqual(['DEV/motivation.md']);
  });

  it('R2 목록을 공개 URL과 함께 그대로 매핑한다', async () => {
    const bucket = new FakeBucket([
      {
        objects: [{ key: 'DEV/motivation.md', size: 11, uploaded: new Date('2026-12-02T00:00:00.000Z') }],
        truncated: false,
      },
    ]);
    const storage = createStorageFrom({ contentBucket: bucket });

    const page = await storage.listObjects();

    expect(page.objects.map(object => object.url)).toEqual([
      `${DEFAULT_R2_PUBLIC_BASE_URL}/DEV/motivation.md`,
    ]);
    expect(await storage.getObjectText('DEV/motivation.md')).toBe('# motivation');
  });

  it('바인딩이 없으면 Vercel Blob 구현으로 폴백한다', () => {
    const storage = createStorageFrom({ blobToken: 'blob-token' });

    expect(typeof storage.putObject).toBe('function');
    // Blob 구현은 publicBaseUrl을 받지 않으면 pathname을 그대로 돌려준다(기존 동작).
    expect(storage.publicUrl('DEV/motivation.md')).toBe('DEV/motivation.md');
  });
});
