export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

/** Default Xerox Noir two-tone palette (ink black & bone white). */
export const NOIR_INK: RgbColor = { r: 10, g: 10, b: 9 };
export const NOIR_BONE: RgbColor = { r: 235, g: 231, b: 222 };

/** Standard 4×4 ordered Bayer threshold matrix (values 0–15). */
export const BAYER_4X4: readonly (readonly number[])[] = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

export interface PixelBufferLike {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export interface BayerDitherOptions {
  ink?: RgbColor;
  paper?: RgbColor;
  contrast?: number;
  bias?: number;
}

/**
 * Pure 4×4 ordered Bayer monochrome ditherer.
 * Mutates a copy of the pixel buffer (or accepts an `ImageData`-compatible
 * object in Node/jsdom tests) and outputs strictly 2-tone ink/paper pixels.
 */
export function applyBayerDither<T extends PixelBufferLike>(
  imageData: T,
  options?: BayerDitherOptions
): T {
  const ink = options?.ink ?? NOIR_INK;
  const paper = options?.paper ?? NOIR_BONE;
  const contrast = options?.contrast ?? 1.18;
  const bias = options?.bias ?? 0;

  const { data, width, height } = imageData;
  for (let y = 0; y < height; y += 1) {
    const row = BAYER_4X4[y & 3];
    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];

      // ITU-R BT.601 relative luminance in [0, 1]
      let luma = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      luma = (luma - 0.5) * contrast + 0.5 + bias;

      const threshold = (row[x & 3] + 0.5) / 16;
      const tone = luma >= threshold ? paper : ink;

      data[idx] = tone.r;
      data[idx + 1] = tone.g;
      data[idx + 2] = tone.b;
      data[idx + 3] = 255;
    }
  }

  return imageData;
}

export const AVATAR_MAX_BYTES = 50 * 1024; // Matches Supabase bucket limit (51200 bytes)
export const AVATAR_MAX_INPUT_BYTES = 10 * 1024 * 1024; // 10 MB pre-decode input cap
export const AVATAR_MAX_DIMENSION = 8192; // Max width/height before canvas draw
export const AVATAR_MAX_PIXELS = 40_000_000; // 40 MP guard against decompression bombs
export const AVATAR_DEFAULT_SIZE = 128;

const ALLOWED_AVATAR_INPUT_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
]);

const AVATAR_PATH_RE =
  /^\/storage\/v1\/object\/public\/avatars\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[A-Za-z0-9._-]+\.(png|webp)$/;
const AVATAR_SEARCH_RE = /^\?[A-Za-z0-9=&_-]+$/;
const SUPABASE_HOST_RE = /^[a-z0-9-]+\.supabase\.co$/;

function isLoopbackHttpOrigin(url: URL): boolean {
  return (
    url.protocol === 'http:' &&
    (url.hostname === '127.0.0.1' || url.hostname === 'localhost')
  );
}

/**
 * Validates and pins avatar URLs to this deployment's Supabase Storage public
 * `avatars` bucket (strictly HTTPS except loopback mock origins for local tests).
 */
export function sanitizeAvatarUrl(
  url: string | null | undefined,
  expectedBaseUrl?: string
): string | null {
  if (!url || typeof url !== 'string') return null;

  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }
  if (parsed.username || parsed.password) {
    return null;
  }
  if (parsed.protocol === 'http:' && !isLoopbackHttpOrigin(parsed)) {
    return null;
  }

  const rawExpected =
    expectedBaseUrl !== undefined
      ? expectedBaseUrl
      : (import.meta.env?.VITE_SUPABASE_URL ?? '');
  const expectedStr = typeof rawExpected === 'string' ? rawExpected.trim() : '';

  if (expectedStr.length > 0) {
    let expected: URL;
    try {
      expected = new URL(expectedStr);
    } catch {
      return null;
    }
    if (expected.protocol !== 'https:' && !isLoopbackHttpOrigin(expected)) {
      return null;
    }
    if (parsed.origin !== expected.origin) {
      return null;
    }
  } else {
    if (
      parsed.protocol !== 'https:' ||
      parsed.port !== '' ||
      !SUPABASE_HOST_RE.test(parsed.hostname)
    ) {
      return null;
    }
  }

  if (
    !AVATAR_PATH_RE.test(parsed.pathname) ||
    parsed.pathname.includes('..') ||
    parsed.hash !== '' ||
    (parsed.search !== '' && !AVATAR_SEARCH_RE.test(parsed.search))
  ) {
    return null;
  }

  return parsed.toString();
}

/**
 * Center-crops an uploaded image file to `size × size` (default 128×128),
 * applies 4×4 Bayer monochrome dithering, and exports a compact PNG Blob
 * (<= 50 KB target; 2-tone 128×128 PNGs typically weigh 2–8 KB).
 */
export async function ditherImageFileToBlob(
  file: File | Blob,
  size: number = AVATAR_DEFAULT_SIZE,
  options?: BayerDitherOptions
): Promise<Blob> {
  if (!ALLOWED_AVATAR_INPUT_TYPES.has(file.type)) {
    throw new Error('فرمت تصویر باید PNG، JPEG یا WebP باشد.');
  }
  if (!Number.isFinite(file.size) || file.size <= 0) {
    throw new Error('فایل تصویر خالی یا نامعتبر است.');
  }
  if (file.size > AVATAR_MAX_INPUT_BYTES) {
    throw new Error('حجم فایل ورودی نباید بیشتر از ۱۰ مگابایت باشد.');
  }

  if (typeof document === 'undefined') {
    throw new Error('ditherImageFileToBlob requires a browser DOM canvas context.');
  }

  const bitmap = await loadImageElement(file);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Unable to acquire 2D canvas context for avatar dithering.');
  }

  const srcWidth = bitmap.width;
  const srcHeight = bitmap.height;
  const side = Math.min(srcWidth, srcHeight);
  const sx = Math.floor((srcWidth - side) / 2);
  const sy = Math.floor((srcHeight - side) / 2);

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap.source, sx, sy, side, side, 0, 0, size, size);

  const imageData = ctx.getImageData(0, 0, size, size);
  applyBayerDither(imageData, options);
  ctx.putImageData(imageData, 0, 0);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((result) => {
      if (result) {
        resolve(result);
      } else {
        reject(new Error('Failed to encode dithered avatar PNG blob.'));
      }
    }, 'image/png');
  });

  if (blob.size > AVATAR_MAX_BYTES) {
    throw new Error(
      `Dithered avatar exceeded ${Math.round(AVATAR_MAX_BYTES / 1024)} KB limit (${blob.size} bytes).`
    );
  }

  return blob;
}

interface LoadedSource {
  source: CanvasImageSource;
  width: number;
  height: number;
}

async function loadImageElement(file: File | Blob): Promise<LoadedSource> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('خواندن و رمزگشایی تصویر انتخاب‌شده ناموفق بود.'));
      el.src = objectUrl;
    });
    if (img.naturalWidth <= 0 || img.naturalHeight <= 0) {
      throw new Error('ابعاد تصویر نامعتبر است.');
    }
    if (
      img.naturalWidth > AVATAR_MAX_DIMENSION ||
      img.naturalHeight > AVATAR_MAX_DIMENSION
    ) {
      throw new Error('ابعاد تصویر بیش از حد مجاز (۸۱۹۲ پیکسل) است.');
    }
    if (img.naturalWidth * img.naturalHeight > AVATAR_MAX_PIXELS) {
      throw new Error('تعداد پیکسل‌های تصویر بیش از حد مجاز (۴۰ مگاپیکسل) است.');
    }
    return { source: img, width: img.naturalWidth, height: img.naturalHeight };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
