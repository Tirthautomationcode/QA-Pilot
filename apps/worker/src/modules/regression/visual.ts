import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';

export interface VisualDiff {
  /** Share of pixels that differ (0–1) in the area both images cover. */
  ratio: number;
  changedPixels: number;
  sizeChanged: boolean;
  /** Red-highlighted diff image (PNG). */
  png: Buffer;
}

/** Copies `src` into an opaque magenta canvas of the given size, so area that only one image has counts as changed. */
function pad(src: PNG, w: number, h: number): PNG {
  const out = new PNG({ width: w, height: h });
  for (let i = 0; i < w * h; i++) out.data.set([255, 0, 255, 255], i * 4);
  PNG.bitblt(src, out, 0, 0, Math.min(src.width, w), Math.min(src.height, h), 0, 0);
  return out;
}

/** pixelmatch comparison of two screenshots. If the sizes differ, the extra area counts as changed. */
export function diffImages(before: Buffer, after: Buffer, threshold = 0.1): VisualDiff {
  const a = PNG.sync.read(before);
  const b = PNG.sync.read(after);
  const w = Math.max(a.width, b.width);
  const h = Math.max(a.height, b.height);
  const pa = pad(a, w, h);
  const pb = pad(b, w, h);
  const out = new PNG({ width: w, height: h });
  const changed = pixelmatch(pa.data, pb.data, out.data, w, h, { threshold });
  return {
    ratio: changed / (w * h),
    changedPixels: changed,
    sizeChanged: a.width !== b.width || a.height !== b.height,
    png: PNG.sync.write(out),
  };
}
