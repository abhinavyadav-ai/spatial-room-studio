export interface TrackAccentColors {
  accent1: string;
  accent2: string;
  rgb1: string;
  rgb2: string;
}

export const DEFAULT_TRACK_ACCENTS: TrackAccentColors = {
  accent1: '#ff4f6d',
  accent2: '#8b5cf6',
  rgb1: '255, 79, 109',
  rgb2: '139, 92, 246',
};

const CURATED_FALLBACK_PALETTES: TrackAccentColors[] = [
  DEFAULT_TRACK_ACCENTS,
  { accent1: '#2ee6ff', accent2: '#8b5cf6', rgb1: '46, 230, 255', rgb2: '139, 92, 246' },
  { accent1: '#f97316', accent2: '#ec4899', rgb1: '249, 115, 22', rgb2: '236, 72, 153' },
  { accent1: '#34d399', accent2: '#38bdf8', rgb1: '52, 211, 153', rgb2: '56, 189, 248' },
  { accent1: '#a855f7', accent2: '#f43f5e', rgb1: '168, 85, 247', rgb2: '244, 63, 94' },
];

const colorCache = new Map<string, TrackAccentColors>();
const MAX_CACHE_ENTRIES = 48;

function clampChannel(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

function toHex(r: number, g: number, b: number): string {
  const hr = clampChannel(r).toString(16).padStart(2, '0');
  const hg = clampChannel(g).toString(16).padStart(2, '0');
  const hb = clampChannel(b).toString(16).padStart(2, '0');
  return `#${hr}${hg}${hb}`;
}

/**
 * Clamp perceived luminance to [105, 208] and boost muted saturation
 * so extracted track accents stay legible and vibrant on dark surfaces.
 */
export function clampReadableVibrantRgb(r: number, g: number, b: number): [number, number, number] {
  let nr = clampChannel(r);
  let ng = clampChannel(g);
  let nb = clampChannel(b);

  const max = Math.max(nr, ng, nb);
  const min = Math.min(nr, ng, nb);
  const avg = (nr + ng + nb) / 3;

  // Slightly separate channels from gray when saturation is modest
  if (max - min > 8 && max - min < 90) {
    const boost = 1.35;
    nr = clampChannel(avg + (nr - avg) * boost);
    ng = clampChannel(avg + (ng - avg) * boost);
    nb = clampChannel(avg + (nb - avg) * boost);
  }

  const luma = 0.2126 * nr + 0.7152 * ng + 0.0722 * nb;
  if (luma < 105) {
    const factor = luma < 12 ? 1 : 105 / luma;
    if (luma < 12) {
      return [139, 92, 246];
    }
    nr = clampChannel(nr * factor + 14);
    ng = clampChannel(ng * factor + 10);
    nb = clampChannel(nb * factor + 18);
  } else if (luma > 208) {
    const factor = 208 / luma;
    nr = clampChannel(nr * factor);
    ng = clampChannel(ng * factor);
    nb = clampChannel(nb * factor);
  }

  return [nr, ng, nb];
}

export function extractColorPairFromPixels(pixels: Uint8ClampedArray | number[]): TrackAccentColors {
  if (!pixels || pixels.length < 4) return DEFAULT_TRACK_ACCENTS;

  const buckets = new Map<string, { r: number; g: number; b: number; weight: number }>();

  for (let i = 0; i + 3 < pixels.length; i += 4) {
    const a = pixels[i + 3];
    if (a < 128) continue;
    const r = pixels[i];
    const g = pixels[i + 1];
    const b = pixels[i + 2];

    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const sat = max === 0 ? 0 : (max - min) / max;
    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;

    // Ignore near-black and blown-out white pixels unless nothing else exists
    const lumaWeight = luma >= 24 && luma <= 235 ? 1.0 : 0.2;
    const weight = (0.35 + sat * 2.4) * lumaWeight;

    const qr = r >> 5;
    const qg = g >> 5;
    const qb = b >> 5;
    const key = `${qr}:${qg}:${qb}`;
    const prev = buckets.get(key);
    if (prev) {
      prev.r += r * weight;
      prev.g += g * weight;
      prev.b += b * weight;
      prev.weight += weight;
    } else {
      buckets.set(key, { r: r * weight, g: g * weight, b: b * weight, weight });
    }
  }

  if (buckets.size === 0) return DEFAULT_TRACK_ACCENTS;

  const sorted = Array.from(buckets.values())
    .map((bkt) => {
      const avgR = bkt.r / bkt.weight;
      const avgG = bkt.g / bkt.weight;
      const avgB = bkt.b / bkt.weight;
      return { r: avgR, g: avgG, b: avgB, weight: bkt.weight };
    })
    .sort((a, b) => b.weight - a.weight);

  const first = clampReadableVibrantRgb(sorted[0].r, sorted[0].g, sorted[0].b);

  let secondRaw = sorted[1];
  for (let i = 1; i < sorted.length; i++) {
    const c = sorted[i];
    const dist =
      Math.abs(c.r - first[0]) +
      Math.abs(c.g - first[1]) +
      Math.abs(c.b - first[2]);
    if (dist > 95) {
      secondRaw = c;
      break;
    }
  }

  const second = secondRaw
    ? clampReadableVibrantRgb(secondRaw.r, secondRaw.g, secondRaw.b)
    : clampReadableVibrantRgb(first[2], first[0] * 0.75 + 40, first[1] * 0.65 + 75);

  return {
    accent1: toHex(first[0], first[1], first[2]),
    accent2: toHex(second[0], second[1], second[2]),
    rgb1: `${first[0]}, ${first[1]}, ${first[2]}`,
    rgb2: `${second[0]}, ${second[1]}, ${second[2]}`,
  };
}

export function applyTrackAccentColors(colors: TrackAccentColors = DEFAULT_TRACK_ACCENTS): void {
  if (typeof document === 'undefined') return;
  const rootStyle = document.documentElement.style;
  rootStyle.setProperty('--track-accent-1', colors.accent1);
  rootStyle.setProperty('--track-accent-2', colors.accent2);
  rootStyle.setProperty('--track-accent-1-rgb', colors.rgb1);
  rootStyle.setProperty('--track-accent-2-rgb', colors.rgb2);
}

export function resetTrackAccentColors(): void {
  applyTrackAccentColors(DEFAULT_TRACK_ACCENTS);
}

function hashSeedPalette(url: string): TrackAccentColors {
  let hash = 0;
  for (let i = 0; i < url.length; i++) {
    hash = ((hash << 5) - hash + url.charCodeAt(i)) | 0;
  }
  return CURATED_FALLBACK_PALETTES[Math.abs(hash) % CURATED_FALLBACK_PALETTES.length];
}

/**
 * Sample an album/track thumbnail onto a tiny 16x16 offscreen canvas
 * ONLY on track change and morph :root CSS accent variables smoothly.
 */
export async function extractTrackAccentColors(imageUrl?: string | null): Promise<TrackAccentColors> {
  if (!imageUrl || typeof document === 'undefined' || typeof Image === 'undefined') {
    applyTrackAccentColors(DEFAULT_TRACK_ACCENTS);
    return DEFAULT_TRACK_ACCENTS;
  }

  const cached = colorCache.get(imageUrl);
  if (cached) {
    applyTrackAccentColors(cached);
    return cached;
  }

  const result = await new Promise<TrackAccentColors>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    let settled = false;

    const finish = (colors: TrackAccentColors) => {
      if (settled) return;
      settled = true;
      resolve(colors);
    };

    const timer = window.setTimeout(() => {
      finish(hashSeedPalette(imageUrl));
    }, 3500);

    img.onload = () => {
      window.clearTimeout(timer);
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 16;
        canvas.height = 16;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          finish(hashSeedPalette(imageUrl));
          return;
        }
        ctx.drawImage(img, 0, 0, 16, 16);
        const data = ctx.getImageData(0, 0, 16, 16).data;
        finish(extractColorPairFromPixels(data));
      } catch {
        // Cross-origin tainted image fallback
        finish(hashSeedPalette(imageUrl));
      }
    };

    img.onerror = () => {
      window.clearTimeout(timer);
      finish(hashSeedPalette(imageUrl));
    };

    img.src = imageUrl;
  });

  if (colorCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = colorCache.keys().next().value;
    if (oldest !== undefined) colorCache.delete(oldest);
  }
  colorCache.set(imageUrl, result);
  applyTrackAccentColors(result);
  return result;
}
