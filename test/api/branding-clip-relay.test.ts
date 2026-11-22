import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import express from 'express';
import http from 'node:http';
import type { AddressInfo } from 'node:net';

import { isBrandingClip, relayBrandingClip } from '../../src/api/branding-pwa.js';

const CLIP = Buffer.from(Array.from({ length: 64 }, (_, index) => index));
const seenRanges: Array<string | undefined> = [];

let admin: http.Server;
let cabinet: http.Server;
let cabinetUrl = '';

beforeAll(async () => {
  admin = http.createServer((req, res) => {
    seenRanges.push(req.headers.range);
    if (req.url !== '/uploads/branding/loop.mp4') {
      res.statusCode = 404;
      res.end();
      return;
    }
    const match = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range ?? '');
    if (match) {
      const start = Number(match[1]);
      const end = Number(match[2]);
      res.writeHead(206, {
        'Content-Type': 'video/mp4',
        'Content-Range': `bytes ${start}-${end}/${CLIP.length}`,
        'Content-Length': String(end - start + 1),
        'Accept-Ranges': 'bytes',
      });
      res.end(CLIP.subarray(start, end + 1));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': String(CLIP.length), 'Accept-Ranges': 'bytes' });
    res.end(CLIP);
  });
  await new Promise<void>((resolve) => admin.listen(0, '127.0.0.1', resolve));
  const adminBaseUrl = `http://127.0.0.1:${(admin.address() as AddressInfo).port}`;

  const app = express();
  app.get('/uploads/branding/:file', async (req, res) => {
    await relayBrandingClip({ file: String(req.params.file), adminBaseUrl, range: req.headers.range, res });
  });
  cabinet = http.createServer(app);
  await new Promise<void>((resolve) => cabinet.listen(0, '127.0.0.1', resolve));
  cabinetUrl = `http://127.0.0.1:${(cabinet.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => cabinet.close(() => resolve()));
  await new Promise<void>((resolve) => admin.close(() => resolve()));
});

describe('a background clip under /uploads/branding', () => {
  it('is told apart from a logo by its extension', () => {
    expect(isBrandingClip('loop.mp4')).toBe(true);
    expect(isBrandingClip('loop.WEBM')).toBe(true);
    expect(isBrandingClip('logo.png')).toBe(false);
  });

  it('passes the player\'s Range through and answers 206 with that slice', async () => {
    const response = await fetch(`${cabinetUrl}/uploads/branding/loop.mp4`, { headers: { Range: 'bytes=8-15' } });
    expect(response.status).toBe(206);
    expect(response.headers.get('content-range')).toBe('bytes 8-15/64');
    expect(response.headers.get('accept-ranges')).toBe('bytes');
    expect(Buffer.from(await response.arrayBuffer())).toEqual(CLIP.subarray(8, 16));
    expect(seenRanges.at(-1)).toBe('bytes=8-15');
  });

  it('streams the whole clip without a Range, and a missing clip is a 404 rather than a still', async () => {
    const whole = await fetch(`${cabinetUrl}/uploads/branding/loop.mp4`);
    expect(whole.status).toBe(200);
    expect(whole.headers.get('content-type')).toBe('video/mp4');
    expect(Buffer.from(await whole.arrayBuffer())).toEqual(CLIP);
    const missing = await fetch(`${cabinetUrl}/uploads/branding/gone.webm`);
    expect(missing.status).toBe(404);
  });
});
