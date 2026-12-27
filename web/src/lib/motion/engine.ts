// Motion Studio • shared deterministic renderer. Does not read data or schedule frames.
import type { Selection } from './selection';
type Ctx = CanvasRenderingContext2D;
type Point = number[];
export const W = 440,
  H = 242,
  X = W / 2,
  Y = H / 2,
  TAU = Math.PI * 2;
export const clamp = (n: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, n));
const ease = (n: number) => n * n * (3 - 2 * n),
  soft = (v: number, a = 0, b = 1) => ease(clamp((v - a) / (b - a)));
const { sin, cos, abs, pow, sqrt, PI } = Math;
const rnd = Array.from({ length: 8192 }, (_, i) => {
  const a = sin(806 + i * 436.9) * 45671;
  return a - Math.floor(a);
});
const r = (n: number) => rnd[Math.abs(n | 0) % 8192],
  mid = (n: number) => 2 * r(n) - 1;

const tint = (col: string, o: number) => {
  const alpha = col.length === 9 ? parseInt(col.slice(7), 16) : 255;
  return (
    col.slice(0, 7) +
    Math.round(clamp(o) * alpha)
      .toString(16)
      .padStart(2, '0')
  );
};
function rect(c: Ctx, x: number, y: number, w: number, h: number, rad = 0) {
  c.beginPath();
  if (c.roundRect) c.roundRect(x, y, w, h, rad);
  else c.rect(x, y, w, h);
}
function circle(c: Ctx, x: number, y: number, r: number) {
  c.beginPath();
  c.arc(x, y, Math.max(0.01, r), 0, TAU);
}
function poly(c: Ctx, v: Point[]) {
  c.beginPath();
  v.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
  c.closePath();
}
function drawText(
  c: Ctx,
  label: string,
  x: number,
  y: number,
  size: number,
  color: string,
  weight = 550,
  family = 'system-ui',
  align: CanvasTextAlign = 'left',
) {
  c.font = weight + ' ' + size + 'px ' + family + ',sans-serif';
  c.fillStyle = color;
  c.textAlign = align;
  c.fillText(label, x, y);
}
function halo(c: Ctx, x: number, y: number, size: number, col: string, opacity = 1) {
  const g = c.createRadialGradient(x, y, 0, x, y, size);
  g.addColorStop(0, tint(col, opacity));
  g.addColorStop(0.4, tint(col, opacity * 0.55));
  g.addColorStop(1, tint(col, 0));
  c.fillStyle = g;
  c.fillRect(x - size, y - size, size * 2, size * 2);
}
// A jittered triangular mesh covers the original exactly. Each triangle
// retains its own texture coordinates under fracture and deformation.
function lattice(nx: number, ny: number, jitter: number) {
  const points = Array.from({ length: ny + 1 }, (_, j) =>
    Array.from({ length: nx + 1 }, (_, i) => [
      (W * (i + (i && i < nx ? jitter * mid(j * 193 + i) : 0))) / nx,
      (H * (j + (j && j < ny ? jitter * mid(i * 883 + j) : 0))) / ny,
    ]),
  );
  const tris: Point[][] = [];
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const a = points[j][i],
        b = points[j][i + 1],
        d = points[j + 1][i],
        e = points[j + 1][i + 1];
      if ((i + j) % 2 === 0) tris.push([a, b, d], [b, e, d]);
      else tris.push([a, b, e], [a, e, d]);
    }
  return tris;
}
const facets = lattice(7, 4, 0.34),
  mesh = lattice(16, 9, 0),
  paperMesh = lattice(9, 6, 0.22);
function mapTri(c: Ctx, tex: HTMLCanvasElement, src: Point[], dst: Point[], shine?: string) {
  const [[ax, ay], [bx, by], [dx, dy]] = src,
    [[x, y], [s, t], [q, z]] = dst;
  const a = bx - ax,
    b = by - ay,
    d = dx - ax,
    e = dy - ay,
    k = a * e - b * d;
  const u = ((s - x) * e - (q - x) * b) / k,
    v = ((t - y) * e - (z - y) * b) / k,
    w = ((q - x) * a - (s - x) * d) / k,
    h = ((z - y) * a - (t - y) * d) / k;
  if (Math.abs(u * h - v * w) < 0.00001) return;
  c.save();
  const cx = (x + s + q) / 3,
    cy = (y + t + z) / 3;
  poly(
    c,
    dst.map(([px, py]) => [px + (px - cx) * 0.021, py + (py - cy) * 0.021]),
  );
  c.clip();
  c.transform(u, v, w, h, x - u * ax - w * ay, y - v * ax - h * ay);
  const l = Math.min(ax, bx, dx),
    m = Math.min(ay, by, dy),
    rw = Math.max(ax, bx, dx) - l,
    rh = Math.max(ay, by, dy) - m;
  c.drawImage(tex, l * 2, m * 2, rw * 2, rh * 2, l, m, rw, rh);
  if (shine) {
    c.fillStyle = shine;
    c.fillRect(l, m, rw, rh);
  }
  c.restore();
}
const centers = (tr: Point[]) => tr.reduce(([x, y], [u, v]) => [x + u / 3, y + v / 3], [0, 0]);

export function paint(
  canvas: HTMLCanvasElement,
  opts: Selection,
  time: number,
  face: HTMLCanvasElement,
  small = false,
) {
  const id = opts.index,
    del = (id >= 15 && id < 30) || id >= 35,
    p = clamp(time),
    q = del ? 1 - p : p;
  const c = canvas.getContext('2d');
  if (!c) throw new Error('No 2D context');
  const paper = face,
    col = opts.color;
  const force = opts.intensity / 100,
    amp = 0.22 + force * 0.95,
    glow = opts.glow / 100,
    n = small ? Math.min(opts.particles, 100) : opts.particles;
  const sx = canvas.width / (W * 1.36),
    sy = canvas.height / (H * 1.5);
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, canvas.width, canvas.height);
  if (q === 0) return;
  c.setTransform(sx, 0, 0, sy, canvas.width / 2 - X * sx, canvas.height / 2 - Y * sy);
  c.save();
  const alpha = (v: number) => (c.globalAlpha = clamp(v));
  const tile = (tex = face) => c.drawImage(tex, 0, 0, W, H);
  const card = (op = 1, zoom = 1, dy = 0, angle = 0, texture = face) => {
    if (op <= 0 || zoom < 0.001) return;
    c.save();
    alpha(op);
    c.translate(X, Y + dy);
    c.rotate(angle);
    c.scale(zoom, zoom);
    c.translate(-X, -Y);
    tile(texture);
    c.restore();
  };
  const part = (x: number, y: number, w: number, h: number, dx = x, dy = y, dw = w, dh = h, tex = face) => {
    if (w > 0 && h > 0 && dw > 0 && dh > 0) c.drawImage(tex, x * 2, y * 2, w * 2, h * 2, dx, dy, dw, dh);
  };
  const clip = (fn: () => void) => {
    c.save();
    rect(c, 0, 0, W, H, 24);
    c.clip();
    fn();
    c.restore();
  };
  const outline = (color = col, w = 1.6) => {
    rect(c, 1, 1, W - 2, H - 2, 24);
    c.strokeStyle = color;
    c.lineWidth = w;
    c.stroke();
  };
  const beam = (x: number, y: number, len: number, vertical = true, color = col, width = 2) => {
    c.save();
    c.translate(x, y);
    if (!vertical) c.rotate(-PI / 2);
    const k = 5 + glow * 30 * amp,
      gr = c.createLinearGradient(-k, 0, k, 0);
    gr.addColorStop(0, tint(color, 0));
    gr.addColorStop(0.5, tint(color, 0.08 + 0.59 * glow));
    gr.addColorStop(1, tint(color, 0));
    c.fillStyle = gr;
    c.fillRect(-k, 0, k * 2, len);
    c.fillStyle = color;
    c.fillRect(-width / 2, 0, width, len);
    c.fillStyle = '#FFFFFFD0';
    c.fillRect(-0.46, 0, 0.92, len);
    c.restore();
  };
  const sparks = (x: number, y: number, size: number, opacity: number, clr = col) => {
    if (opacity <= 0) return;
    alpha(opacity);
    c.fillStyle = clr;
    c.fillRect(x - size / 2, y - size / 2, size, size);
  };
  const flash = (x: number, y: number, v: number, s = 100, color = col) => {
    if (v <= 0 || glow <= 0) return;
    c.save();
    alpha(v * glow);
    halo(c, x, y, s, color);
    c.restore();
  };
  const ring = (
    x: number,
    y: number,
    rad: number,
    width = 1,
    opacity = 1,
    color = col,
    start = 0,
    len = TAU,
  ) => {
    if (rad <= 0 || opacity <= 0) return;
    c.save();
    alpha(opacity);
    c.strokeStyle = color;
    c.lineWidth = width;
    c.beginPath();
    c.arc(x, y, rad, start, start + len);
    c.stroke();
    c.restore();
  };
  const glint = (t: number, amount = 1) => {
    if (t <= 0 || t >= 1) return;
    clip(() => {
      c.translate(-190 + 840 * t, 0);
      c.rotate(0.32);
      const g = c.createLinearGradient(-94, 0, 94, 0);
      g.addColorStop(0, '#ffffff00');
      g.addColorStop(0.5, tint('#ffffff', (0.12 + 0.26 * glow) * amount));
      g.addColorStop(1, '#ffffff00');
      c.fillStyle = g;
      c.fillRect(-94, -150, 188, 560);
    });
  };
  const haze = sin(PI * p);

  if (q === 1) {
    card();
    c.restore();
    return;
  }
  if (!small && glow && id !== 14 && id !== 29) flash(X, Y, 0.2 * haze * amp, 305);
  switch (id) {
    case 0: {
      const frame = soft(p, 0, 0.2);
      alpha(frame);
      c.setLineDash([frame * 350 + 1, 335 * (1 - frame)]);
      outline(col);
      c.setLineDash([]);
      card(soft(p, 0.1, 0.32), 1, 0, 0, paper);
      clip(() => {
        for (const [i, y, h] of [
          [0, 0, 65],
          [1, 65, 46],
          [2, 111, 51],
          [3, 162, 80],
        ]) {
          const tr = soft(p, 0.23 + i * 0.095, 0.41 + i * 0.106);
          if (tr < 1) {
            alpha((1 - tr) * soft(p, 0, 0.25));
            rect(c, 24, y + 17, i === 2 ? 392 : 100, 12, 6);
            c.fillStyle = '#DFEDFF3B';
            c.fill();
          }
          alpha(tr);
          part(0, y, W, h, 0, y + 7 * amp * (1 - tr));
          if (i === 2 && tr > 0) beam(tr * W, y, h);
        }
      });
      const ignite = soft(p, 0.58, 0.84);
      if (ignite > 0) card(ignite, 1 + sin(ignite * PI) * 0.024);
      glint(soft(p, 0.62, 0.9));
      alpha(sin(ignite * PI) * 0.8);
      outline(col, 2.4);
      break;
    }
    case 1: {
      const cols = 32;
      for (let i = 0; i < cols; i++) {
        const u = clamp((p - r(i) * 0.27) / 0.64),
          x = (W * i) / cols,
          y = u * (H + 50);
        alpha(1);
        part(x, 0, W / cols + 0.2, clamp(y, 0, H));
        if (u <= 0 || u >= 1) continue;
        for (let j = 0; j < 9; j++) {
          alpha((1 - j / 9) * soft(u, 0, 0.06) * (1 - soft(u, 0.76, 1)) * (0.36 + 0.64 * force));
          drawText(
            c,
            '01F9E+0A'[Math.floor(8 * r(i * 52 + j + Math.floor(p * 21)))],
            x,
            y - 13 * j,
            12,
            j === 0 ? '#FFFFFF' : col,
            500,
            'monospace',
          );
        }
        flash(x, y, 1 - u, 21);
      }
      card(soft(p, 0.83, 0.94));
      break;
    }
    case 2:
    case 16: {
      const u = soft(p, 0.04, 0.96),
        edge = del ? W * u : W * (1 - u);
      const front = (y: number) => edge + sin(y * 0.036 + 4 * p) * 17 * haze + sin(y * 0.092) * 7 * haze;
      for (let j = 0; j < H; j += 2) {
        const x = clamp(front(j) + mid(j) * 8 * haze, 0, W);
        part(x, j, W - x, 2);
      }
      for (let i = 0; i < n; i++) {
        const y = r(2 * i + 170) * H,
          t = del ? p : 1 - p;
        const f = (t * 2.9 + r(i) * 1.6) % 1,
          spread = pow(f, 1.6) * amp;
        const ox = front(y) + r(4 * i) * 12,
          x = ox - spread * (del ? 165 : 205) * (1 + r(3 * i + 15)) + sin(y * 4 + t * 19) * f * 11;
        const py = y + (mid(6 * i + 37) * 115 - (del ? 67 : 0)) * spread + sin(t * 12 + i) * f * 16;
        const a = clamp((1 - f) * 1.6) * soft(p, 0, 0.12) * (1 - soft(p, 0.83, 1));
        const size = 0.7 + r(7 * i) * 3.1;
        if (i % 5 === 1 && !del) {
          c.fillStyle = tint(col, 0.45);
          alpha(a);
          c.fillRect(x - size * 7, py, size * 8, 1);
        }
        sparks(x, py, size, a, i % 4 === 0 ? '#ECFFFF' : i % 3 ? col : '#83AAFF');
        if (i % 18 === 0 && !small) flash(x, py, a, 12);
      }
      alpha(1);
      for (let i = 0; i < 9; i++) flash(front(i * 30), i * 30, haze * 0.72, 43);
      if (!del) glint(soft(p, 0.73, 1), 0.6);
      break;
    }
    case 3:
    case 18:
    case 28: {
      const ice = id === 28,
        begin = ice ? 0.47 : id === 18 ? 0.14 : 0,
        end = id === 3 ? 0.92 : 1;
      const a = clamp((p - begin) / (end - begin));
      if (id === 3) card(soft(p, 0.72, 0.92));
      else card(1 - soft(a, 0.015, 0.19));
      const tr = id === 3 ? 1 - a : a;
      for (const [i, tri] of facets.entries()) {
        const [x, y] = centers(tri),
          u = soft(tr, 0.02 + r(i) * 0.27, 0.72 + r(i + 12) * 0.28);
        if (u >= 1) continue;
        const angle = mid(i + 38) * u * amp * 3,
          dx = (x - X) * u * 0.65 + mid(37 * i) * u * 85 * amp,
          dy =
            id === 3
              ? ((y - Y) * 0.98 + mid(i * 4) * 122) * u * amp
              : 365 * u * u - u * (ice ? 68 : 98) * r(6 * i);
        const sx = (1 - u * 0.39) * cos(u * 3 * r(i + 80)),
          sy = 1 - u * 0.16;
        const dest = tri.map(([h, v]) => [
          x + dx + cos(angle) * (h - x) * sx - sin(angle) * (v - y) * sy,
          y + dy + sin(angle) * (h - x) * sx + cos(angle) * (v - y) * sy,
        ]);
        alpha(
          (1 - soft(u, 0.45, 1)) *
            (ice ? soft(p, 0, 0.48) : id === 3 ? 1 - soft(p, 0.85, 0.96) : soft(p, 0, 0.2)),
        );
        mapTri(
          c,
          face,
          tri,
          dest,
          ice
            ? tint('#C7FBFF', soft(p, 0.05, 0.54) * (0.25 + 0.55 * r(i)))
            : tint('#D8F4FF', sin(u * PI) * r(i) * 0.47),
        );
        c.strokeStyle = tint(
          ice ? '#D8FEFF' : col,
          clamp(ice ? soft(p, 0.02, 0.4) : id === 3 ? u * 3 : soft(p, 0.01, 0.16)) * 0.8,
        );
        c.lineWidth = 1;
        poly(c, dest);
        c.stroke();
      }
      alpha(1);
      if (ice && p < 0.65)
        clip(() => {
          const k = soft(p, 0, 0.54);
          for (let i = 0; i < 24; i++) {
            const x = r(i + 90) * W,
              y = r(i + 10) * H;
            for (let j = 0; j < 6; j++) {
              const b = (j * PI) / 3 + i,
                s = soft(k, r(i) * 0.55, 1) * 75;
              c.save();
              c.translate(x, y);
              c.rotate(b);
              c.strokeStyle = '#D3FFFFB0';
              c.lineWidth = 0.95;
              c.beginPath();
              c.moveTo(0, 0);
              c.lineTo(s, 0);
              for (let m = 0.25; m < 0.96; m += 0.2) {
                c.moveTo(s * m, 0);
                c.lineTo(s * (m + 0.18), s * 0.13);
                c.moveTo(s * m, 0);
                c.lineTo(s * (m + 0.18), -s * 0.13);
              }
              c.stroke();
              c.restore();
            }
          }
        });
      if (id === 3) {
        card(soft(p, 0.76, 0.93));
        glint(soft(p, 0.54, 1));
      }
      break;
    }
    case 4:
    case 5: {
      const draw = soft(p, 0, 0.61);
      if (id === 5) {
        c.save();
        alpha(soft(p, 0, 0.16) * (1 - soft(p, 0.57, 0.97)));
        c.strokeStyle = tint(col, 0.38);
        c.lineWidth = 0.8;
        for (let i = 0; i < 12; i++) {
          const x = 40 * i;
          c.beginPath();
          c.moveTo(x, -24);
          c.lineTo(x, -24 + draw * (H + 48));
          c.stroke();
          if (i < 7) {
            c.beginPath();
            c.moveTo(-24, 40 * i);
            c.lineTo(-24 + draw * (W + 48), 40 * i);
            c.stroke();
          }
        }
        for (const [x, y, w, h] of [
          [22, 18, 142, 26],
          [325, 18, 92, 28],
          [22, 76, 108, 25],
          [22, 118, 396, 10],
          [22, 178, 94, 45],
          [310, 178, 107, 45],
        ]) {
          rect(c, x, y, w, h, 5);
          c.setLineDash([draw * 850 + 0.1, 850]);
          c.strokeStyle = col;
          c.stroke();
        }
        c.restore();
      }
      card(soft(p, 0.44, 0.89));
      c.save();
      alpha(soft(p, 0, 0.12) * (1 - soft(p, 0.79, 1)));
      c.setLineDash([draw * 1318 + 0.1, 1400]);
      c.shadowColor = col;
      c.shadowBlur = small ? 0 : glow * 22 * amp;
      outline(col, id === 4 ? 4 : 1.6);
      if (id === 4) outline('#FFFFFF', 1.25);
      c.restore();
      glint(soft(p, 0.56, 0.99));
      break;
    }
    case 6: {
      const v = H + 32 - (H + 64) * soft(p);
      const wave = (x: number) => v + amp * haze * (12 * sin(x * 0.02 + p * 10) + 6 * sin(x * 0.04 - p * 8));
      c.save();
      c.beginPath();
      c.moveTo(0, H + 1);
      for (let x = 0; x <= W; x += 2) c.lineTo(x, wave(x));
      c.lineTo(W, H);
      c.clip();
      tile();
      clip(() => {
        const g = c.createLinearGradient(0, v - 10, 0, v + 60);
        g.addColorStop(0, tint(col, 0.77));
        g.addColorStop(1, tint(col, 0));
        c.fillStyle = g;
        c.fillRect(0, 0, W, H);
      });
      c.restore();
      clip(() => {
        c.strokeStyle = col;
        c.lineWidth = 2;
        c.beginPath();
        for (let x = 0; x <= W; x += 2) c.lineTo(x, wave(x));
        c.stroke();
        for (let i = 0; i < n / 8; i++) {
          const x = r(i + 40) * W,
            b = (p * 2.5 + r(i)) % 1,
            y = wave(x) + 90 * (1 - b);
          alpha(haze * (1 - b) * 0.8);
          circle(c, x, y, 1 + r(i + 9) * 3);
          c.stroke();
        }
      });
      break;
    }
    case 7: {
      const grow = soft(p, 0.05, 0.84),
        h = H * grow;
      alpha(haze * 0.37 * amp);
      poly(c, [
        [X - 16, H + 46],
        [0, H - h],
        [W, H - h],
        [X + 16, H + 46],
      ]);
      c.fillStyle = col;
      c.fill();
      alpha(0.65 + 0.35 * grow);
      part(0, H - h, W, h);
      clip(() => {
        alpha(haze * 0.54);
        c.fillStyle = col;
        for (let i = 0; i < h; i += 5) c.fillRect(0, H - h + i, W, 1.4);
      });
      alpha(haze);
      beam(0, H - h, W, false);
      beam(X - 42, H + 41, 84, false, col, 3);
      flash(X, H + 38, haze, 120);
      for (let i = 0; i < n * 0.25; i++) {
        const a = r(i + 25),
          u = (p * 2 + r(i)) % 1;
        sparks(X + u * W * (a - 0.5), H + 40 - u * (h + 40), 1.8, haze * (1 - u));
      }
      card(soft(p, 0.75, 1));
      break;
    }
    case 8:
    case 25: {
      const cells = Math.round(12 + sqrt(n) * 0.8),
        rows = Math.round(cells * 0.55),
        w = W / cells,
        h = H / rows;
      for (let i = 0; i < cells; i++)
        for (let j = 0; j < rows; j++) {
          const u = r(i + 41 * j),
            start = del ? (1 - j / rows) * 0.41 + 0.24 * u : 0.56 * (i / cells + j / rows) * 0.5 + 0.18 * u;
          const a = soft(p, start, start + (del ? 0.35 : 0.26)),
            v = del ? 1 - a : a;
          if (!v) continue;
          alpha(v);
          const dx = i * w + (del ? mid(i + j) * a * a * 63 * amp : ((1 - v) * w) / 2),
            dy = j * h + (del ? a * a * 300 * amp : ((1 - v) * h) / 2);
          part(i * w, j * h, w + 0.18, h + 0.18, dx, dy, v * w + 0.18, v * h + 0.18);
          if (v < 1) {
            alpha(1.6 * v * (1 - v));
            c.fillStyle = col;
            c.fillRect(dx, dy, w * v, h * v);
          }
        }
      card(del ? 1 - soft(p, 0, 0.13) : soft(p, 0.84, 1));
      break;
    }
    case 9: {
      const rad = soft(p, 0.04, 0.82) * 266;
      c.save();
      circle(c, X, Y, rad);
      c.clip();
      tile();
      c.restore();
      ring(X, Y, rad, 4, haze, col);
      ring(X, Y, rad + 14, 1, haze, col);
      flash(X, Y, haze, 225);
      for (let i = 0; i < n * 0.6; i++) {
        const b = r(i) * TAU,
          k = rad * (0.66 + r(i + 19) * 0.57);
        sparks(X + cos(b) * k, Y + sin(b) * k, 1 + r(6 * i) * 2, haze * (0.4 + r(i + 82)));
      }
      break;
    }
    case 10:
    case 26: {
      const u = del ? 1 - soft(p, 0.08, 0.91) : soft(p, 0.02, 0.91);
      const panels = del ? 2 : 6,
        w = W / panels,
        angle = (1 - u) * PI * 0.49,
        ww = w * cos(angle),
        depth = sin(angle) * w * amp * 0.33;
      const x0 = X - (ww * panels) / 2;
      for (let i = 0; i < panels; i++) {
        const left = i * w,
          right = left + w,
          x = x0 + ww * i,
          hl = i % 2 ? depth : 0,
          hr = i % 2 ? 0 : depth;
        const f0 = [left, 0],
          f1 = [right, 0],
          f2 = [right, H],
          f3 = [left, H];
        const g0 = [x, hl],
          g1 = [x + ww, hr],
          g2 = [x + ww, H - hr],
          g3 = [x, H - hl];
        alpha(soft(u, 0, 0.16));
        const light = tint(i % 2 ? '#001328' : '#B3F5FF', sin(angle) * 0.48);
        mapTri(c, face, [f0, f1, f2], [g0, g1, g2], light);
        mapTri(c, face, [f0, f2, f3], [g0, g2, g3], light);
      }
      if (!del) {
        card(soft(p, 0.82, 0.95));
        glint(soft(p, 0.75, 1));
      } else card(1 - soft(p, 0, 0.16));
      break;
    }
    case 11: {
      const u = soft(p, 0.18, 0.89),
        ringR = sin(PI * soft(p, 0, 0.96));
      const k = ringR * 159;
      c.save();
      c.translate(X, Y);
      c.scale(1, 0.41);
      flash(0, 0, haze, 230);
      for (let i = 0; i < 9; i++)
        ring(0, 0, k + i * 2, 1.7, haze, i % 3 ? col : '#FFFFFF', p * 7 + i, 0.56 * PI);
      c.restore();
      card(soft(p, 0.18, 0.5), u * (1 + 0.1 * sin(u * PI)), (1 - u) * -20, (1 - u) * -0.62);
      for (let i = 0; i < n * 0.46; i++) {
        const b = r(i) * TAU + p * 4,
          k2 = k * (1 + amp * r(i * 4) * 0.36);
        sparks(X + cos(b) * k2, Y + sin(b) * k2 * 0.42, r(i + 39) * 3, haze);
      }
      break;
    }
    case 12:
    case 15: {
      const u = soft(p, 0.05, 0.95),
        edge = del ? W * (1 - u) : W * u;
      part(0, 0, edge, H);
      alpha(haze);
      beam(edge, -9, H + 18);
      for (let i = 0; i < n * 0.23; i++) {
        const x = edge + mid(i) * (del ? 62 : 16) * amp,
          y = r(i + 27) * H;
        sparks(x, y, r(6 * i) * 2.8, haze * r(7 * i + 53), i % 4 ? col : '#FFFFFF');
      }
      if (del) {
        for (let i = 0; i < 8; i++) {
          alpha(haze * 0.58);
          drawText(c, '0101   0xA' + i, edge + 10 + 24 * r(i), 19 + 30 * i, 11, col, 500, 'monospace');
        }
      } else {
        alpha(haze * 0.52);
        c.fillStyle = col;
        for (let i = 0; i < 8; i++) c.fillRect(edge - 16 - 6 * i, 0, 1, H);
      }
      break;
    }
    case 13:
    case 20: {
      const slices = 22,
        sh = H / slices,
        a = del ? soft(p, 0, 0.85) : 1 - soft(p, 0.08, 0.96);
      for (let i = 0; i < slices; i++) {
        const dx = mid(i * 19) * a * 119 * amp + (del ? sin(p * 31 + i) * 12 * a : 0);
        const dy = del ? 0 : mid(i + 70) * a * 118;
        const v = del
          ? 1 - soft(p, 0.08 + r(i) * 0.64, 0.35 + r(i) * 0.65)
          : soft(p, r(i) * 0.42, 0.42 + r(i) * 0.31);
        alpha(v);
        part(0, sh * i, W, sh + 0.15, dx, sh * i + dy);
        if (i % 3 === 0) {
          alpha(haze * v * 0.61);
          c.fillStyle = del && i % 2 ? '#FF6CB4' : col;
          c.fillRect(dx + 6 * a, sh * i + dy, W, sh * 0.8);
        }
      }
      card(del ? 1 - soft(p, 0, 0.14) : soft(p, 0.73, 1));
      break;
    }

    case 14: {
      const inView = 1 - pow(1 - p, 3);
      card(soft(p, 0, 0.92), 1, 18 * amp * (1 - inView));
      break;
    }
    case 29: {
      const away = ease(p);
      card(1 - away, 1 - 0.115 * amp * away, 5 * amp * away);
      break;
    }
    case 17:
    case 27:
    case 21: {
      const fold = id === 21,
        v = soft(p, 0.04, 0.94),
        out = id === 27;
      const warp = ([x, y]: Point) => {
        const dx = x - X,
          dy = y - Y,
          d = Math.hypot(dx, dy) / 251;
        if (fold) {
          const a = v * amp,
            shrink = 1 - v * 0.86;
          const qx = dx * shrink + sin(x * 0.057 + cos(y * 0.054)) * 44 * a;
          const qy = dy * shrink + sin(y * 0.092 + x * 0.031) * 29 * a;
          const ang = v * 0.82;
          return [X + qx * cos(ang) - qy * sin(ang), Y + qy * cos(ang) + qx * sin(ang) + 343 * pow(v, 5)];
        }
        const angle = out ? -v * (1.9 + d * 4.2) * amp : v * (0.3 + (1 - d) * 4.8) * amp;
        const m = out ? 1 + 1.6 * v * v : pow(1 - soft(p, 0.1 + d * 0.42, 0.61 + d * 0.38), 1.2);
        return [X + (dx * cos(angle) - dy * sin(angle)) * m, Y + (dy * cos(angle) + dx * sin(angle)) * m];
      };
      card(1 - soft(p, 0.02, 0.15));
      if (!fold) flash(X, Y, haze, 165);
      const tri = fold || small ? paperMesh : mesh;
      for (let i = 0; i < tri.length; i++) {
        const source = tri[i],
          dest = source.map(warp);
        alpha(out ? 1 - soft(v, 0.24 + r(Math.floor(i / 2)) * 0.4, 1) : 1 - soft(p, 0.76, 1));
        const shadow = fold ? tint(i % 3 ? '#06111E' : '#DBFBFF', v * r(i) * 0.78) : undefined;
        mapTri(c, face, source, dest, shadow);
      }
      if (!fold) {
        const R = soft(p, 0, 0.4) * (1 - soft(p, 0.7, 0.98));
        if (!out) {
          c.save();
          alpha(R);
          flash(X, Y, R, 96);
          c.fillStyle = '#02030A';
          circle(c, X, Y, R * 51);
          c.fill();
          ring(X, Y, R * 51, 2, R, '#FFFFFF');
          c.restore();
        }
        for (let i = 0; i < n * 0.33; i++) {
          const a = r(i) * TAU + p * 6,
            dist = out ? 28 + v * 310 * r(i + 80) : R * (55 + pow((r(i + 60) + 1 - p) % 1, 2.4) * 131);
          ring(
            X,
            Y,
            dist,
            1 + haze * r(i + 33),
            haze * r(i),
            i % 4 ? col : '#E8F7FF',
            a,
            0.04 + r(i + 12) * 0.35,
          );
        }
      }
      break;
    }
    case 19: {
      const edge = (x: number) =>
        H +
        38 -
        (H + 82) * soft(p) +
        haze * amp * (sin(x * 0.038 + p * 9) * 12 + cos(x * 0.13 + p * 12) * 7 + mid(x) * 6);
      c.save();
      c.beginPath();
      c.moveTo(0, 0);
      for (let i = 0; i <= W; i += 2) c.lineTo(i, edge(i));
      c.lineTo(W, 0);
      c.clip();
      tile();
      c.globalCompositeOperation = 'source-atop';
      for (let x = 0; x < W; x += 2) {
        const h = edge(x);
        c.fillStyle = '#230F16BF';
        c.fillRect(x, h - 12, 2, 12);
        c.fillStyle = col;
        c.fillRect(x, h - 6, 2, 6);
        c.fillStyle = '#FFE495';
        c.fillRect(x, h - 2, 2, 2);
      }
      c.restore();
      for (let i = 0; i < 20; i++) {
        const x = i * 23;
        flash(x, edge(x), 0.87 * haze, 36, col);
      }
      for (let i = 0; i < n * 0.68; i++) {
        const x = r(3 * i) * W,
          u = (p * 2.8 + r(i + 7)) % 1;
        sparks(
          x + sin(i + p * 16) * u * 24,
          edge(x | 0) - u * u * 120 * amp,
          1 + r(i + 68) * 3,
          haze * (1 - u),
          i % 2 ? '#FFDE82' : col,
        );
      }
      break;
    }
    case 22: {
      const slot = H + 20 - (H + 55) * soft(p, 0.05, 0.95);
      const height = clamp(slot, 0, H);
      part(0, 0, W, height);
      const size = W / 24;
      for (let i = 0; i < 24; i++) {
        const length = H - height,
          amount = soft(p, 0.06 + 0.2 * r(i), 0.82 + 0.18 * r(i)),
          offset = amount * amount * 360 * (0.55 + r(i) * 0.65);
        alpha(1 - soft(p, 0.6, 0.99));
        c.save();
        c.translate(i * size, height + offset);
        c.rotate(sin(i + 14 * p) * amount * 0.32 * amp);
        part(i * size, height, size - 1, length, 0, 0, size - 1.6, length);
        c.restore();
      }
      alpha(haze);
      beam(-10, slot, W + 20, false);
      break;
    }
    case 23: {
      const pieces = small ? 55 : 110,
        sw = W / pieces;
      for (let i = 0; i < pieces; i++) {
        const x = i * sw,
          t = soft(p, 0.01 + 0.17 * (1 + sin(x * 0.12)) * 0.5, 0.71 + 0.22 * (1 + cos(x * 0.07)) * 0.5);
        const dy = t * t * (H + 129) + (sin(x * 0.063) + sin(x * 0.115) * 0.42) * 39 * amp * sin(PI * t);
        const k = 1 + 0.56 * amp * sin(PI * t);
        alpha(1 - soft(t, 0.48, 0.96));
        part(x, 0, sw + 0.19, H, x, dy, sw + 0.19, H * k);
      }
      for (let i = 0; i < n * 0.13; i++) {
        const u = clamp((p - r(i) * 0.35) * 1.62);
        const x = r(27 * i) * W,
          y = Y + u * u * 288;
        alpha(sin(u * PI) * 0.83);
        c.fillStyle = col;
        c.beginPath();
        c.ellipse(x, y, 3.8, 4 + 12 * u, 0, 0, TAU);
        c.fill();
      }
      break;
    }
    case 24: {
      const sw = W / 102;
      for (let i = 0; i < 102; i++) {
        const x = i * sw,
          k = soft(p, 0.02 + 0.11 * cos(i * 0.18), 0.91 + 0.07 * sin(i * 0.27)),
          dx = sin(i * 0.042 + p * 8) * 42 * k;
        alpha(pow(1 - k, 1.9));
        part(x, 0, sw + 0.24, H, x + dx, -k * (120 + sin(i * 0.13) * 56), sw + 1 + k * 4, H * (1 + k * 0.55));
      }
      for (let i = 0; i < n * 0.33; i++) {
        const u = (p + r(i)) % 1,
          x = W * r(i + 9) + amp * sin(p * 6 + r(i + 11) * 9) * u * 72;
        const y = H * r(i * 98) - u * 236 * amp;
        alpha(haze * (1 - u) * 0.27);
        halo(c, x, y, 18 + u * 61, i % 3 ? '#D8E9FC' : col);
      }
      break;
    }
    case 30: {
      // iris
      const radius = soft(p, 0.05, 0.92) * 266;
      c.save();
      circle(c, X, Y, radius);
      c.clip();
      tile();
      c.restore();
      for (let i = 0; i < 10; i++) {
        const a = (i * TAU) / 10 + p * 1.6 * amp,
          rad = radius + 23 * haze;
        ring(X, Y, rad, 5, haze, col, a, 0.42);
        const b = a + 0.46;
        poly(c, [
          [X + radius * cos(a), Y + radius * sin(a)],
          [X + rad * cos(b), Y + rad * sin(b)],
          [X + radius * cos(b), Y + radius * sin(b)],
        ]);
        alpha(haze * 0.75);
        c.fillStyle = col;
        c.fill();
      }
      break;
    }
    case 31:
    case 37: {
      // rotating slats and falling dominoes
      const cols = 12,
        sw = W / cols;
      for (let i = 0; i < cols; i++) {
        const t = soft(p, i * 0.038, 0.57 + i * 0.038),
          k = del ? 1 - t : t;
        const w = sw * sin((k * PI) / 2);
        c.save();
        alpha(soft(k, 0, 0.2));
        c.translate((i + 0.5) * sw, del ? H : Y);
        if (del) c.rotate(t * amp * 1.45);
        part(sw * i, 0, sw, H, -w / 2, del ? -H : -Y, w + 0.25, H);
        alpha(sin(t * PI) * 0.52);
        c.fillStyle = col;
        c.fillRect(-w / 2, del ? -H : -Y, w, H);
        c.restore();
      }
      card(del ? 1 - soft(p, 0, 0.11) : soft(p, 0.88, 1));
      break;
    }
    case 32: {
      // constellation
      const count = Math.floor(9 + n / 15),
        step = soft(p, 0, 0.78);
      card(soft(p, 0.38, 0.95));
      c.save();
      c.strokeStyle = col;
      c.lineWidth = 0.9;
      c.beginPath();
      for (let i = 0; i < count * step; i++) {
        const x = r(i * 36) * W,
          y = r(i + 42) * H;
        c.lineTo(x, y);
        flash(x, y, haze * amp, 22);
        sparks(x, y, 3.8, haze, col);
      }
      alpha(0.66 * haze);
      c.stroke();
      c.restore();
      glint(soft(p, 0.6, 1));
      break;
    }
    case 33: {
      // rippling lens
      const radius = soft(p, 0, 0.81) * 305;
      for (let x = 0; x < W; x += 2) {
        const d = abs(x - X),
          a = haze * amp * sin(d * 0.06 - p * 14) * 11;
        alpha(soft(radius - d, 0, 68));
        part(x, 0, 2, H, x, a, 2.4, H - a * 2);
      }
      for (let i = 0; i < 4; i++) {
        c.save();
        c.translate(X, Y);
        c.scale(1, 0.54);
        ring(0, 0, radius - i * 22, 2, haze * (1 - i * 0.21), col);
        c.restore();
      }
      card(soft(p, 0.72, 1));
      break;
    }
    case 34: {
      // zip
      const z = soft(p, 0.04, 0.94);
      for (let y = 0; y < H; y += 2) {
        const d = 1 - soft(z * 1.45 - y / H, 0, 0.45),
          gap = d * d * X * amp;
        alpha(1 - d);
        part(0, y, X, 2, -gap, y);
        part(X, y, X, 2, X + gap, y);
      }
      alpha(haze);
      const tip = H * z;
      beam(X, tip - 16, 32, true, col, 5);
      for (let j = 0; j < 12; j++) {
        c.fillStyle = col;
        c.fillRect(X + (j % 2 === 0 ? -8 : 0), tip - j * 5, 8, 2);
      }
      flash(X, tip, haze, 52);
      break;
    }
    case 35: {
      // eclipse
      const x = -330 + soft(p) * 600;
      c.save();
      rect(c, 0, 0, W, H);
      c.moveTo(x + 300, Y);
      c.arc(x, Y, 300, 0, TAU);
      c.clip('evenodd');
      tile();
      c.restore();
      ring(x, Y, 300, 4, haze, col);
      ring(x, Y, 302, 11, 0.16 * haze, col);
      flash(x + 296, Y, haze, 80 * amp);
      break;
    }
    case 36: {
      // diagonal split
      const v = soft(p, 0.09, 0.94);
      for (const dir of [-1, 1]) {
        c.save();
        alpha(1 - soft(p, 0.38, 1));
        c.translate(v * dir * 145 * amp, v * dir * 115);
        c.rotate(dir * v * 0.12);
        poly(c, [
          [X + 55, 0],
          [dir < 0 ? 0 : W, 0],
          [dir < 0 ? 0 : W, H],
          [X - 55, H],
        ]);
        c.clip();
        tile();
        c.strokeStyle = col;
        c.lineWidth = 5 * haze;
        c.beginPath();
        c.moveTo(X + 55, 0);
        c.lineTo(X - 55, H);
        c.stroke();
        c.restore();
      }
      break;
    }
    case 38: {
      // CRT
      const sy = 1 - soft(p, 0.1, 0.7),
        sx = 1 - soft(p, 0.62, 0.97);
      alpha(1 - soft(p, 0.8, 1));
      part(0, 0, W, H, X * (1 - sx), Y * (1 - sy), W * sx, H * sy);
      alpha(haze);
      beam(X * (1 - sx), Y, W * sx, false, col, 0.4 + 3 * amp);
      flash(X, Y, haze, 100);
      break;
    }
    case 39: {
      // wind
      const count = Math.floor(14 + n / 12),
        h = H / count;
      for (let j = 0; j < count; j++) {
        const v = soft(p, r(j + 77) * 0.42, 0.58 + r(j + 77) * 0.42),
          dx = v * v * W;
        alpha(1 - v);
        part(
          0,
          h * j,
          W,
          h + 0.22,
          dx,
          j * h - amp * v * (30 + sin(j * 0.8 + p * 6) * 85),
          W * (1 + 0.25 * v),
          h + 0.22,
        );
        if (v > 0 && v < 1) {
          alpha(sin(v * PI) * 0.7);
          c.fillStyle = col;
          c.fillRect(dx - 60, j * h - 35 * v, 80 * v, 1);
        }
      }
      break;
    }
  }
  c.restore();
}
