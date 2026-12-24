import type { NextFunction, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import {
  createFlexibleSessionMiddleware,
  createSessionMiddleware,
  type AuthRequest,
} from '../../src/api/middleware/session.js';

function request(cookies: Record<string, string>): AuthRequest {
  return { cookies } as AuthRequest;
}

function response() {
  const result = { statusCode: 200, body: null as unknown };
  const res = {
    status(code: number) { result.statusCode = code; return this; },
    json(body: unknown) { result.body = body; return this; },
  } as Response;
  return { res, result };
}

describe('Connect-only context must not become a regular Reiwa session', () => {
  it.each([createSessionMiddleware, createFlexibleSessionMiddleware])(
    'rejects a Connect-only cookie on the existing session middleware',
    async (middleware) => {
      const req = request({ neix_connect_session: 'synthetic-limited-session' });
      const { res, result } = response();
      const next = vi.fn() as NextFunction;
      const get = vi.fn();
      const store = { get, refresh: vi.fn() } as never;
      await middleware(store)(req, res, next);
      expect(result.statusCode).toBe(401);
      expect(next).not.toHaveBeenCalled();
      expect(get).not.toHaveBeenCalled();
      expect(req.session).toBeUndefined();
      expect(req.telegramId).toBeUndefined();
    },
  );
});
