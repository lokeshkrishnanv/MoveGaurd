import * as THREE from 'three';

/**
 * Small mono text labels drawn on a canvas (no font files or network requests: the page's own
 * Atkinson Hyperlegible Mono is used once loaded, a system monospace before that).
 */
const MONO = "'Atkinson Hyperlegible Mono Variable', ui-monospace, 'SFMono-Regular', Menlo, Consolas, monospace";
const SANS = "'Atkinson Hyperlegible Next Variable', system-ui, sans-serif";

export const LABEL_FONTS = { mono: MONO, sans: SANS } as const;

export interface CanvasLabel {
  texture: THREE.CanvasTexture;
  /** width / height of the texture. */
  aspect: number;
}

/** Draw `draw` on a canvas texture and redraw once web fonts are ready. Returns null without a 2D context. */
export function canvasTexture(width: number, height: number, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void, colorSpace = true): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  let ctx: CanvasRenderingContext2D | null = null;
  try {
    ctx = canvas.getContext('2d');
  } catch {
    ctx = null;
  }
  if (!ctx) return null;
  const c = ctx;
  const paint = () => {
    c.clearRect(0, 0, width, height);
    draw(c, width, height);
  };
  paint();
  const texture = new THREE.CanvasTexture(canvas);
  if (colorSpace) texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
  if (fonts) {
    void Promise.all([fonts.load(`600 32px ${MONO}`), fonts.load(`600 32px ${SANS}`)])
      .catch(() => undefined)
      .then(() => {
        paint();
        texture.needsUpdate = true;
      });
  }
  return texture;
}

/** One line of white mono text (tint it with the material colour). */
export function textLabel(text: string, px = 44): CanvasLabel | null {
  const height = Math.round(px * 1.5);
  const width = Math.max(64, Math.round(px * 0.62 * text.length + px));
  const texture = canvasTexture(width, height, (ctx, w, h) => {
    ctx.font = `600 ${px}px ${MONO}`;
    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.fillText(text, w / 2, h / 2 + 1);
  });
  return texture ? { texture, aspect: width / height } : null;
}
