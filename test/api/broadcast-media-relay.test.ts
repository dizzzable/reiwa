import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import express from 'express';
import http from 'node:http';
import type { AddressInfo } from 'node:net';

import { isSafeBroadcastMediaFile, relayBroadcastMedia } from '../../src/api/lib/broadcast-media-relay.js';

/**
 * Panel C3: a broadcast's picture or clip is named in the cabinet feed row as
 * `/uploads/broadcast/<file>`, and the SPA — another origin than the panel —
 * loads it from this relay. A clip seeks, so the Range must survive the hop.
 */

const CLIP = Buffer.from(Array.from({ length: 64 }, (_, index) => index));
const seen: string[] = [];

let admin: http.Server;
let cabinet: http.Server;
let cabinetUrl = '';

beforeAll(async () => {
  admin = http.createServer((req, res) => {
    seen.push(req.url ?? '');
    if (req.url !== '/uploads/broadcast/abc.mp4' && req.url !== '/uploads/broadcast/pic.png') {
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
    // The panel's static route might say anything; the relay pins the type.
    res.writeHead(200, { 'Content-Type': 'text/html', 'Content-Length': String(CLIP.length) });
    res.end(CLIP);
  });
  await new Promise<void>((resolve) => admin.listen(0, '127.0.0.1', resolve));
  const adminBaseUrl = `http://127.0.0.1:${(admin.address() as AddressInfo).port}`;

  const app = express();
  app.get('/uploads/broadcast/:file', async (req, res) => {
    await relayBroadcastMedia({ file: String(req.params.file), adminBaseUrl, range: req.headers.range, res });
  });
  cabinet = http.createServer(app);
  await new Promise<void>((resolve) => cabinet.listen(0, '127.0.0.1', resolve));
  cabinetUrl = `http://127.0.0.1:${(cabinet.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => cabinet.close(() => resolve()));
  await new Promise<void>((resolve) => admin.close(() => resolve()));
});

describe('the broadcast media relay', () => {
  it('accepts only the names and formats the panel writes', () => {
    expect(isSafeBroadcastMediaFile('0123abcd.gif')).toBe(true);
    expect(isSafeBroadcastMediaFile('clip.MP4')).toBe(true);
    expect(isSafeBroadcastMediaFile('page.html')).toBe(false);
    expect(isSafeBroadcastMediaFile('x.svg')).toBe(false);
    expect(isSafeBroadcastMediaFile('..png')).toBe(false);
    expect(isSafeBroadcastMediaFile('.hidden.png')).toBe(false);
  });

  it("passes the player's Range through and answers 206 with that slice", async () => {
    const response = await fetch(`${cabinetUrl}/uploads/broadcast/abc.mp4`, { headers: { Range: 'bytes=8-15' } });
    expect(response.status).toBe(206);
    expect(response.headers.get('content-range')).toBe('bytes 8-15/64');
    expect(Buffer.from(await response.arrayBuffer())).toEqual(CLIP.subarray(8, 16));
  });

  it('pins the content type by extension and sets the upload policy headers', async () => {
    const response = await fetch(`${cabinetUrl}/uploads/broadcast/pic.png`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/png');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('content-security-policy')).toContain("default-src 'none'");
  });

  it('is a 404 for a missing file and asks nothing upstream for an unsafe name', async () => {
    expect((await fetch(`${cabinetUrl}/uploads/broadcast/gone.webm`)).status).toBe(404);
    const before = seen.length;
    expect((await fetch(`${cabinetUrl}/uploads/broadcast/evil.html`)).status).toBe(404);
    expect(seen.length).toBe(before);
  });
});
