import { useEffect, useRef, useState } from 'react';

type BuhoMarkProps = {
  size?: number | string;
  className?: string;
  /**
   * `icon` — square mark for chrome (sidebar / top bar).
   * `full` / `photo` — full emblem.
   */
  variant?: 'full' | 'icon' | 'photo';
  /** Kept for API compat; pulse lives in CSS on the canvas when enabled. */
  animated?: boolean;
  title?: string;
  /**
   * Override image. Use system logo URL when the instance customized it;
   * otherwise leave unset to show the MON-RED engine mark.
   */
  src?: string | null;
};

const ENGINE_MARK = '/brand/mon-red-engine.png';

type Bounds = { x: number; y: number; w: number; h: number };

type SharpMark = {
  px: number;
  bitmap: ImageBitmap;
};

const sharpCache = new Map<string, Promise<SharpMark>>();

/**
 * Largest even size that fits `raw` and centers inside `px` on a whole pixel
 * (`(px - n)` even ⇒ offset is an integer).
 */
function snapEdge(raw: number, px: number): number {
  let n = Math.max(1, Math.min(px, Math.round(raw)));
  if ((px - n) % 2 !== 0) n = Math.max(1, n - 1);
  return n;
}

function alphaBounds(img: HTMLImageElement): Bounds {
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  if (!w || !h) return { x: 0, y: 0, w: Math.max(1, w), h: Math.max(1, h) };
  const probe = document.createElement('canvas');
  probe.width = w;
  probe.height = h;
  const ctx = probe.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { x: 0, y: 0, w, h };
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, w, h).data;
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < h; y++) {
    const row = y * w * 4;
    for (let x = 0; x < w; x++) {
      if (data[row + x * 4 + 3] > 20) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return { x: 0, y: 0, w, h };
  const pad = 1;
  const x0 = Math.max(0, minX - pad);
  const y0 = Math.max(0, minY - pad);
  const x1 = Math.min(w - 1, maxX + pad);
  const y1 = Math.min(h - 1, maxY + pad);
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/**
 * Trim transparent padding and resample once at device pixels.
 * CSS-scaling the full 800px canvas down to ~32px blends the strokes into a blur,
 * and the empty margin makes the mark even smaller than the slot.
 */
function loadSharpMark(src: string, slot: number, dpr: number): Promise<SharpMark> {
  const safeDpr = Math.max(1, Math.min(3, dpr || 1));
  const px = Math.max(1, Math.round(slot * safeDpr));
  const key = `${src}|${slot}|${px}`;
  const hit = sharpCache.get(key);
  if (hit) return hit;

  const pending = (async () => {
    const img = new Image();
    img.src = src;
    await img.decode();
    const bounds = alphaBounds(img);
    const scale = Math.min(px / bounds.w, px / bounds.h);
    const dw = snapEdge(bounds.w * scale, px);
    const dh = snapEdge(bounds.h * scale, px);
    const resized = await createImageBitmap(img, bounds.x, bounds.y, bounds.w, bounds.h, {
      resizeWidth: dw,
      resizeHeight: dh,
      resizeQuality: 'high',
    });
    const surface = document.createElement('canvas');
    surface.width = px;
    surface.height = px;
    const ctx = surface.getContext('2d');
    if (!ctx) throw new Error('canvas');
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(
      resized,
      Math.round((px - dw) / 2),
      Math.round((px - dh) / 2),
    );
    resized.close();
    const bitmap = await createImageBitmap(surface);
    return { px, bitmap };
  })();

  pending.catch(() => {
    sharpCache.delete(key);
  });
  sharpCache.set(key, pending);
  return pending;
}

function useDevicePixelRatio(): number {
  const [dpr, setDpr] = useState(() =>
    typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1,
  );
  useEffect(() => {
    const read = () => setDpr(window.devicePixelRatio || 1);
    window.addEventListener('resize', read);
    return () => window.removeEventListener('resize', read);
  }, []);
  return dpr;
}

/**
 * System / engine mark in chrome.
 * Default = MON-RED engine logo. Instance can replace via Empresa → logo del sistema.
 */
export function BuhoMark({
  size = 40,
  className,
  variant = 'icon',
  animated = true,
  title = 'MON-RED',
  src,
}: BuhoMarkProps) {
  const dim = typeof size === 'number' ? `${size}px` : size;
  const numeric = typeof size === 'number' ? size : undefined;
  const resolved = src?.trim() || ENGINE_MARK;
  const dpr = useDevicePixelRatio();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  // variant kept for call-site compat (legacy BUHO icon sizes).
  void variant;

  useEffect(() => {
    if (numeric == null) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;
    setFailed(false);
    setReady(false);
    loadSharpMark(resolved, numeric, dpr)
      .then((mark) => {
        if (cancelled) return;
        const node = canvasRef.current;
        if (!node) return;
        node.width = mark.px;
        node.height = mark.px;
        const ctx = node.getContext('2d');
        if (!ctx) {
          setFailed(true);
          return;
        }
        ctx.imageSmoothingEnabled = false;
        ctx.clearRect(0, 0, mark.px, mark.px);
        ctx.drawImage(mark.bitmap, 0, 0);
        setReady(true);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [resolved, numeric, dpr]);

  const pulse = animated
    ? { animation: 'buhoMarkPulse 2.6s ease-in-out infinite' }
    : undefined;

  if (numeric == null || failed) {
    return (
      <img
        src={resolved}
        alt={title}
        width={numeric}
        height={numeric}
        className={className}
        style={{
          width: dim,
          height: dim,
          objectFit: 'contain',
          display: 'block',
          ...pulse,
        }}
        decoding="async"
      />
    );
  }

  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label={title}
      className={className}
      style={{
        width: dim,
        height: dim,
        display: 'block',
        visibility: ready ? 'visible' : 'hidden',
        ...pulse,
      }}
    />
  );
}
