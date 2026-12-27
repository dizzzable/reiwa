// A transient local texture for the one-shot effect. Never serialise the DOM,
// read pixels, fetch external assets, or remount an operator's WebGL renderer.
import { W, H } from './engine';

function gradient(c: CanvasRenderingContext2D, image: string, w: number, h: number) {
  if (!image.includes('gradient(')) return;
  const colors = image.match(/#[a-f\d]{3,8}\b|(?:rgba?|hsla?|oklch|color)\([^()]*\)/gi)?.slice(0, 16);
  if (!colors || colors.length < 2) return;
  const degrees = Number(image.match(/(-?[\d.]+)deg/)?.[1] ?? 180);
  const angle = (degrees * Math.PI) / 180;
  const x = Math.sin(angle),
    y = -Math.cos(angle),
    half = (Math.abs(x) * w + Math.abs(y) * h) / 2;
  const g = image.startsWith('radial')
    ? c.createRadialGradient(w / 2, h / 2, 1, w / 2, h / 2, Math.max(w, h) / 2)
    : c.createLinearGradient(w / 2 - x * half, h / 2 - y * half, w / 2 + x * half, h / 2 + y * half);
  colors.forEach((v, i) => g.addColorStop(i / (colors.length - 1), v));
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
}

function drawSymbol(
  c: CanvasRenderingContext2D,
  node: SVGSVGElement,
  w: number,
  h: number,
  style: CSSStyleDeclaration,
) {
  const box = node.viewBox.baseVal;
  if (!box.width || !box.height || typeof Path2D === 'undefined') return;
  c.scale(w / box.width, h / box.height);
  c.translate(-box.x, -box.y);
  c.lineCap = 'round';
  c.lineJoin = 'round';
  c.strokeStyle = style.color;
  c.fillStyle = style.color;
  c.lineWidth = parseFloat(style.strokeWidth) || 1.5;
  for (const path of Array.from(node.querySelectorAll('path')).slice(0, 16)) {
    const d = path.getAttribute('d');
    if (!d || d.length > 32000) continue;
    const figure = new Path2D(d);
    if (style.fill === 'none') c.stroke(figure);
    else c.fill(figure);
  }
}

export function paintSurface(surface: HTMLElement, primary: string): HTMLCanvasElement | null {
  const box = surface.getBoundingClientRect();
  if (!box.width || !box.height) return null;
  const face = document.createElement('canvas');
  face.width = 2 * W;
  face.height = 2 * H;
  const c = face.getContext('2d');
  if (!c) return null;
  c.scale((2 * W) / box.width, (2 * H) / box.height);
  const rootStyle = getComputedStyle(surface);
  const radius = parseFloat(rootStyle.borderTopLeftRadius) || 0;
  if (c.roundRect) {
    c.beginPath();
    c.roundRect(0, 0, box.width, box.height, radius);
    c.clip();
  }
  c.fillStyle = primary;
  c.fillRect(0, 0, box.width, box.height);
  const range = document.createRange();
  let budget = 120;
  function visit(ctx: CanvasRenderingContext2D, node: Element, opacity: number) {
    if (--budget < 0) return;
    const r = node.getBoundingClientRect();
    if (
      !r.width ||
      !r.height ||
      r.right < box.left ||
      r.left > box.right ||
      r.top > box.bottom ||
      r.bottom < box.top
    )
      return;
    const style = getComputedStyle(node);
    if (style.display === 'none' || style.visibility === 'hidden' || node.classList.contains('sr-only'))
      return;
    const x = r.left - box.left,
      y = r.top - box.top;
    const alpha = node === surface ? 1 : opacity * Number(style.opacity);
    if (alpha <= 0) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(0, 0, r.width, r.height, parseFloat(style.borderTopLeftRadius) || 0);
    else ctx.rect(0, 0, r.width, r.height);
    ctx.clip();
    ctx.fillStyle = style.backgroundColor;
    ctx.fillRect(0, 0, r.width, r.height);
    try {
      gradient(ctx, style.backgroundImage, r.width, r.height);
      if (node instanceof HTMLCanvasElement && node.width) ctx.drawImage(node, 0, 0, r.width, r.height);
      if (node instanceof HTMLImageElement && node.complete && node.naturalWidth)
        ctx.drawImage(node, 0, 0, r.width, r.height);
      if (node instanceof SVGSVGElement) drawSymbol(ctx, node, r.width, r.height, style);
    } catch {
      /* a missing image never prevents the underlying card from rendering */
    }
    ctx.restore();
    if (node instanceof SVGElement) return;
    for (const child of node.childNodes) {
      if (child instanceof Element) visit(ctx, child, alpha);
      else if (child.nodeType === Node.TEXT_NODE && child.textContent?.trim()) {
        range.selectNodeContents(child);
        const bounds = range.getBoundingClientRect();
        if (!bounds.width || !bounds.height) continue;
        const value = child.textContent.trim().slice(0, 140);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.font = style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily;
        ctx.textBaseline = 'middle';
        ctx.fillStyle = style.color;
        ctx.beginPath();
        ctx.rect(x, y, r.width, r.height);
        ctx.clip();
        ctx.fillText(
          style.textTransform === 'uppercase' ? value.toUpperCase() : value,
          bounds.left - box.left,
          bounds.top - box.top + bounds.height / 2,
          Math.max(1, bounds.width),
        );
        ctx.restore();
      }
    }
  }
  visit(c, surface, 1);
  return face;
}
