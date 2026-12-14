import { BRANDING } from "../../../config/branding";
import type { CountryCode } from "../../../shared/geo";
import { flagUrl } from "../profile/Flag";

/**
 * The POP Passport share image (PASS-04, docs/pop-passport-plan.md §10): a square PNG drawn on a canvas in
 * the browser. It holds only the title (the Passport nickname when set, Q14, else "My Passport"), the
 * collected count, the collected flags, the share line, the official logo and the service URL. Never the
 * recovery phrase, an id, a stamp or anything about a partner. Nothing is uploaded: the caller shares or
 * saves the PNG, only on the user's explicit action.
 *
 * Every image comes from this site (logo, flag files), so the canvas is never tainted and the CSP needs no
 * change. Colors are read from the theme's custom properties, never hard-coded.
 */
export const SHARE_IMAGE_SIZE = 1080;
/** At most this many flags are drawn (5 rows of 9); the count says the rest. */
export const SHARE_IMAGE_MAX_FLAGS = 45;

export interface ShareImageContent {
  title: string;
  count: number;
  countText: string;
  countries: readonly CountryCode[];
  tagline: string;
  url: string;
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
  });
}

function token(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

/** Shrink the font until `text` fits `maxWidth` (long nicknames, long translations). */
function fitFont(
  ctx: CanvasRenderingContext2D,
  text: string,
  weight: number,
  size: number,
  family: string,
  maxWidth: number,
): void {
  let px = size;
  ctx.font = `${weight} ${px}px ${family}`;
  while (px > 20 && ctx.measureText(text).width > maxWidth) {
    px -= 2;
    ctx.font = `${weight} ${px}px ${family}`;
  }
}

/** Draw the share image on `canvas` (resized to the image size). */
export async function drawShareImage(
  canvas: HTMLCanvasElement,
  content: ShareImageContent,
): Promise<void> {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  canvas.width = SHARE_IMAGE_SIZE;
  canvas.height = SHARE_IMAGE_SIZE;
  await document.fonts?.ready;
  const flags = content.countries.slice(0, SHARE_IMAGE_MAX_FLAGS);
  const [logo, ...flagImages] = await Promise.all([
    loadImage(BRANDING.logo.src),
    ...flags.map((country) => {
      const url = flagUrl(country);
      return url ? loadImage(url) : Promise.resolve(null);
    }),
  ]);

  const S = SHARE_IMAGE_SIZE;
  const margin = 80;
  const width = S - margin * 2;
  const display = token("--font-display");
  const body = token("--font-body");
  ctx.fillStyle = token("--color-background");
  ctx.fillRect(0, 0, S, S);
  ctx.fillStyle = token("--color-brand");
  ctx.fillRect(0, 0, S, 24);
  ctx.textBaseline = "alphabetic";

  if (logo) {
    const logoWidth = 280;
    ctx.drawImage(
      logo,
      margin,
      88,
      logoWidth,
      (logoWidth * logo.naturalHeight) / logo.naturalWidth,
    );
  }

  ctx.fillStyle = token("--color-text");
  fitFont(ctx, content.title, 800, 64, display, width);
  ctx.fillText(content.title, margin, 300);

  const count = String(content.count);
  ctx.font = `800 200px ${display}`;
  ctx.fillText(count, margin, 500);
  const countWidth = ctx.measureText(count).width;
  ctx.fillStyle = token("--color-muted");
  fitFont(ctx, content.countText, 700, 40, body, width - countWidth - 24);
  ctx.fillText(content.countText, margin + countWidth + 24, 500);

  const flagW = 88;
  const flagH = 66;
  const gap = 16;
  ctx.strokeStyle = token("--color-border");
  ctx.lineWidth = 2;
  flagImages.forEach((image, i) => {
    const x = margin + (i % 9) * (flagW + gap);
    const y = 560 + Math.floor(i / 9) * (flagH + gap);
    if (image) ctx.drawImage(image, x, y, flagW, flagH);
    ctx.strokeRect(x, y, flagW, flagH);
  });

  ctx.fillStyle = token("--color-text");
  fitFont(ctx, content.tagline, 700, 44, body, width);
  ctx.fillText(content.tagline, margin, 1000 - 64);
  ctx.fillStyle = token("--color-muted");
  fitFont(ctx, content.url, 700, 32, body, width);
  ctx.fillText(content.url, margin, 1000);
}

/** The canvas as a PNG blob (`null` when the browser cannot encode it). */
export function canvasToPng(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob), "image/png");
    } catch {
      resolve(null);
    }
  });
}
