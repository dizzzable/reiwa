// A transient local texture for the one-shot effect. Never serialise the DOM,
// read pixels, fetch external assets, or remount an operator's WebGL renderer.
import { W, H } from './engine';

// getComputedStyle returns multiple CSS images, with commas both inside
// colors and between layers. Paint back to front and preserve hard stops.
function splitLayers(value: string) {
  const result: string[] = [];
  let depth = 0,
    start = 0;
  for (let i = 0; i < value.length; i++) {
    if (value[i] === '(') depth++;
    if (value[i] === ')') depth--;
    if (value[i] === ',' && depth === 0) {
      result.push(value.slice(start, i).trim());
      start = i + 1;
    }
  }
  result.push(value.slice(start).trim());
  return result;
}

function length(value: string, span: number) {
  const n = parseFloat(value);
  return value.endsWith('%') ? (n * span) / 100 : n;
}

// CSS interpolates in premultiplied sRGB. Canvas otherwise interpolates
// plain RGBA and darkens a translucent stop against a light background.
function rgba(value: string) {
  const match = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/.exec(value);
  return match ? [+match[1], +match[2], +match[3], Number(match[4] ?? 1)] : null;
}

function applyStops(
  g: CanvasGradient,
  stops: { color: string; at: number }[],
  cycles: number,
  period: number,
) {
  const parsed = stops.map((s) => rgba(s.color));
  const add = (at: number, color: string) => g.addColorStop(Math.max(0, Math.min(1, at)), color);
  for (let k = 0; k < cycles; k++) {
    const offset = k * period;
    for (let i = 0; i < stops.length; i++) {
      const from = parsed[i],
        to = parsed[i + 1];
      const stop = stops[i];
      if (!from || !to || from[3] === to[3] || stops[i + 1].at <= stop.at) {
        add(stop.at + offset, stop.color);
        continue;
      }
      const steps = from[3] === 0 || to[3] === 0 ? 1 : 8;
      const start = from[3] === 0 ? to : from,
        end = to[3] === 0 ? from : to;
      for (let j = 0; j <= steps; j++) {
        const f = j / steps;
        const alpha = from[3] * (1 - f) + to[3] * f;
        const u = alpha ? (to[3] * f) / alpha : f;
        const color = [0, 1, 2].map((n) => Math.round(start[n] * (1 - u) + end[n] * u));
        add(
          stop.at + (stops[i + 1].at - stop.at) * f + offset,
          'rgba(' + color.join(',') + ',' + alpha + ')',
        );
      }
    }
  }
}

function drawGradient(c: CanvasRenderingContext2D, image: string, w: number, h: number) {
  const match = /^(repeating-)?(linear|radial)-gradient\((.*)\)$/.exec(image);
  if (!match) return;
  const parts = splitLayers(match[3]);
  const head = /^(to |[-.\d]+deg|circle|ellipse|at |[\d.]+(?:%|px)\s)/.test(parts[0]) ? parts.shift()! : '';
  let span: number,
    g: CanvasGradient,
    rx = 1,
    ry = 1,
    x = 0,
    y = 0;
  if (match[2] === 'radial') {
    const center = head.match(/at\s+([-\d.]+(?:%|px))\s+([-\d.]+(?:%|px))/);
    const size = head.split('at ')[0].match(/[\d.]+(?:%|px)/g);
    x = center ? length(center[1], w) : w / 2;
    y = center ? length(center[2], h) : h / 2;
    const dx = Math.max(Math.abs(x), Math.abs(w - x)),
      dy = Math.max(Math.abs(y), Math.abs(h - y));
    const circle = head.includes('circle') || size?.length === 1;
    rx = size ? length(size[0], w) : circle ? Math.hypot(dx, dy) : dx * Math.SQRT2;
    ry = circle ? rx : size ? length(size[1], h) : dy * Math.SQRT2;
    if (!(rx > 0 && ry > 0)) return;
    span = rx;
    g = c.createRadialGradient(0, 0, 0, 0, 0, 1);
  } else {
    const angle = head.startsWith('to ')
      ? Math.atan2(
          (head.includes('right') ? 1 : head.includes('left') ? -1 : 0) * h,
          (head.includes('top') ? 1 : head.includes('bottom') ? -1 : 0) * w,
        )
      : ((head ? parseFloat(head) : 180) * Math.PI) / 180;
    const ax = Math.sin(angle),
      ay = -Math.cos(angle);
    span = Math.abs(ax) * w + Math.abs(ay) * h;
    g = c.createLinearGradient(
      w / 2 - (ax * span) / 2,
      h / 2 - (ay * span) / 2,
      w / 2 + (ax * span) / 2,
      h / 2 + (ay * span) / 2,
    );
  }
  const stops: { color: string; at: number }[] = [];
  for (const entry of parts.slice(0, 32)) {
    const tokens = /^((?:[\w-]+\([^()]*\)|#[a-f\d]+|transparent))\s*(.*)$/i.exec(entry);
    if (!tokens) return;
    for (const pos of tokens[2].trim().split(/\s+/).slice(0, 2)) {
      stops.push({ color: tokens[1], at: pos ? length(pos, span) / span : NaN });
    }
  }
  const last = stops.length - 1;
  if (last < 1) return;
  if (!Number.isFinite(stops[0].at)) stops[0].at = 0;
  if (!Number.isFinite(stops[last].at)) stops[last].at = 1;
  let prev = 0;
  for (let i = 1; i <= last; i++) {
    if (!Number.isFinite(stops[i].at)) continue;
    stops[i].at = Math.max(stops[i].at, stops[prev].at);
    for (let j = prev + 1; j < i; j++) {
      stops[j].at = stops[prev].at + ((stops[i].at - stops[prev].at) * (j - prev)) / (i - prev);
    }
    prev = i;
  }
  const period = stops[last].at - stops[0].at;
  const cycles = match[1] && period > 0 ? Math.min(64, Math.ceil(1 / period)) : 1;
  applyStops(g, stops, cycles, period);
  c.save();
  c.translate(x, y);
  c.scale(rx, ry);
  c.fillStyle = g;
  c.fillRect(-x / rx, -y / ry, w / rx, h / ry);
  c.restore();
}

function gradient(c: CanvasRenderingContext2D, style: CSSStyleDeclaration, w: number, h: number) {
  if (!style.backgroundImage.includes('gradient(')) return;
  const layers = splitLayers(style.backgroundImage).slice(0, 12);
  const sizes = splitLayers(style.backgroundSize);
  for (let i = layers.length - 1; i >= 0; i--) {
    const tile = /^([\d.]+)px ([\d.]+)px$/.exec(sizes[i % sizes.length]);
    if (
      tile &&
      Number(tile[1]) >= 2 &&
      Number(tile[2]) >= 2 &&
      Number(tile[1]) <= 128 &&
      Number(tile[2]) <= 128
    ) {
      const tw = Number(tile[1]),
        th = Number(tile[2]);
      const pattern = document.createElement('canvas');
      pattern.width = Math.round(2 * tw);
      pattern.height = Math.round(2 * th);
      const brush = pattern.getContext('2d');
      if (!brush) continue;
      brush.scale(2, 2);
      drawGradient(brush, layers[i], tw, th);
      const repeat = c.createPattern(pattern, 'repeat');
      if (repeat) {
        c.save();
        c.scale(0.5, 0.5);
        c.fillStyle = repeat;
        c.fillRect(0, 0, w * 2, h * 2);
        c.restore();
      }
    } else drawGradient(c, layers[i], w, h);
  }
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
      gradient(ctx, style, r.width, r.height);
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
