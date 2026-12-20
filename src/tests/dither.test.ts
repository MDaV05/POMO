import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AVATAR_MAX_INPUT_BYTES,
  NOIR_BONE,
  NOIR_INK,
  applyBayerDither,
  ditherImageFileToBlob,
  sanitizeAvatarUrl,
} from '@/lib/dither';

const TEST_USER_ID = '11111111-2222-3333-4444-555555555555';
const EXPECTED_ORIGIN = 'https://myproj.supabase.co';
const LOOPBACK_ORIGIN = 'http://127.0.0.1:54321';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('dither', () => {
  it('quantizes synthetic RGB gradient pixels to strictly two monochrome tones', () => {
    const width = 16;
    const height = 16;
    const data = new Uint8ClampedArray(width * height * 4);

    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const idx = (y * width + x) * 4;
        data[idx] = Math.round((x / (width - 1)) * 255);
        data[idx + 1] = Math.round((y / (height - 1)) * 255);
        data[idx + 2] = Math.round(((x + y) / (width + height - 2)) * 255);
        data[idx + 3] = 200;
      }
    }

    const result = applyBayerDither({ width, height, data });
    const seen = new Set<string>();

    for (let i = 0; i < result.data.length; i += 4) {
      const rgbKey = `${result.data[i]},${result.data[i + 1]},${result.data[i + 2]}`;
      seen.add(rgbKey);
      expect(result.data[i + 3]).toBe(255);
    }

    const inkKey = `${NOIR_INK.r},${NOIR_INK.g},${NOIR_INK.b}`;
    const boneKey = `${NOIR_BONE.r},${NOIR_BONE.g},${NOIR_BONE.b}`;
    expect(seen.size).toBe(2);
    expect(seen.has(inkKey)).toBe(true);
    expect(seen.has(boneKey)).toBe(true);
  });

  it('produces pure ink on all-black and pure bone on all-white inputs', () => {
    const black = new Uint8ClampedArray([0, 0, 0, 255, 0, 0, 0, 255]);
    applyBayerDither({ width: 2, height: 1, data: black });
    expect(Array.from(black.slice(0, 3))).toEqual([NOIR_INK.r, NOIR_INK.g, NOIR_INK.b]);

    const white = new Uint8ClampedArray([255, 255, 255, 255, 255, 255, 255, 255]);
    applyBayerDither({ width: 2, height: 1, data: white });
    expect(Array.from(white.slice(0, 3))).toEqual([NOIR_BONE.r, NOIR_BONE.g, NOIR_BONE.b]);
  });
});

describe('sanitizeAvatarUrl', () => {
  it('accepts exact-origin HTTPS png/webp URLs and configured loopback mock origins', () => {
    const pngUrl = `${EXPECTED_ORIGIN}/storage/v1/object/public/avatars/${TEST_USER_ID}/avatar.png`;
    const webpVersioned = `${EXPECTED_ORIGIN}/storage/v1/object/public/avatars/${TEST_USER_ID}/avatar.webp?v=123`;
    const loopbackUrl = `${LOOPBACK_ORIGIN}/storage/v1/object/public/avatars/${TEST_USER_ID}/avatar.png?v=1`;

    expect(sanitizeAvatarUrl(pngUrl, EXPECTED_ORIGIN)).toBe(pngUrl);
    expect(sanitizeAvatarUrl(webpVersioned, EXPECTED_ORIGIN)).toBe(webpVersioned);
    expect(sanitizeAvatarUrl(loopbackUrl, LOOPBACK_ORIGIN)).toBe(loopbackUrl);
  });

  it('rejects cross-origin, unsafe schemes, wrong extensions, traversal, userinfo, and fragments', () => {
    const validPath = `/storage/v1/object/public/avatars/${TEST_USER_ID}/avatar.png`;
    const rejected: Array<[string, string | undefined]> = [
      [`https://evil.supabase.co${validPath}`, EXPECTED_ORIGIN],
      [`${EXPECTED_ORIGIN}/storage/v1/object/public/avatars/${TEST_USER_ID}/avatar.svg`, EXPECTED_ORIGIN],
      [`${EXPECTED_ORIGIN}/storage/v1/object/public/avatars/${TEST_USER_ID}/avatar.html`, EXPECTED_ORIGIN],
      [`${EXPECTED_ORIGIN}/storage/v1/object/public/avatars/${TEST_USER_ID}/avatar.jpg`, EXPECTED_ORIGIN],
      [`${EXPECTED_ORIGIN}/storage/v1/object/public/avatars/${TEST_USER_ID}/../other/avatar.png`, EXPECTED_ORIGIN],
      [`https://user@myproj.supabase.co${validPath}`, EXPECTED_ORIGIN],
      [`${EXPECTED_ORIGIN}${validPath}#frag`, EXPECTED_ORIGIN],
      ['blob:https://myproj.supabase.co/1234', EXPECTED_ORIGIN],
      ['data:image/png;base64,iVBORw0KGgo=', EXPECTED_ORIGIN],
      ['javascript:alert(1)', EXPECTED_ORIGIN],
      [`http://myproj.supabase.co${validPath}`, 'http://myproj.supabase.co'],
      [`http://myproj.supabase.co${validPath}`, ''],
    ];

    for (const [url, origin] of rejected) {
      expect(sanitizeAvatarUrl(url, origin), url).toBeNull();
    }
  });
});

describe('ditherImageFileToBlob', () => {
  it('rejects unsupported MIME, empty files, and oversized inputs before createObjectURL', async () => {
    const hadCreateObjectUrl = typeof URL.createObjectURL === 'function';
    const originalCreateObjectUrl = URL.createObjectURL;
    const createObjectUrlSpy = vi.fn(() => 'blob:mock');
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: createObjectUrlSpy,
    });

    try {
      const svgFile = new File(['<svg/>'], 'avatar.svg', { type: 'image/svg+xml' });
      const htmlFile = new File(['<html/>'], 'avatar.html', { type: 'text/html' });
      const emptyFile = new File([], 'empty.png', { type: 'image/png' });
      const oversizedBlob = new Blob(
        [new Uint8Array(AVATAR_MAX_INPUT_BYTES + 1)],
        { type: 'image/png' }
      );

      await expect(ditherImageFileToBlob(svgFile)).rejects.toThrow();
      await expect(ditherImageFileToBlob(htmlFile)).rejects.toThrow();
      await expect(ditherImageFileToBlob(emptyFile)).rejects.toThrow();
      await expect(ditherImageFileToBlob(oversizedBlob)).rejects.toThrow();
      expect(createObjectUrlSpy).toHaveBeenCalledTimes(0);
    } finally {
      if (hadCreateObjectUrl) {
        Object.defineProperty(URL, 'createObjectURL', {
          configurable: true,
          writable: true,
          value: originalCreateObjectUrl,
        });
      } else {
        Reflect.deleteProperty(URL, 'createObjectURL');
      }
    }
  });
});
