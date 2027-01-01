import express from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createProfileRouter } from '../../src/api/routes/profile.js';
import { profileNoticeReader, readExtensionCompute } from '../../src/api/lib/profile-notices.js';
import { sendSocketless } from './socketless-request.js';

it('allows a full-length WASM call but still bounds a stalled compute reply', async () => {
  vi.useFakeTimers();
  try {
    const expected = { revision: 3, results: [37] };
    const pending = readExtensionCompute(new Promise(resolve => setTimeout(() => resolve(expected), 5500)), 3);
    await vi.advanceTimersByTimeAsync(5500);
    expect(await pending).toEqual(expected);
    const stalled = readExtensionCompute(new Promise(() => {}), 3);
    await vi.advanceTimersByTimeAsync(9000);
    expect(await stalled).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  } finally { vi.useRealTimers(); }
});

const card = {
  id: '39efe288-bf79-4a3c-b66c-48def01298af',
  component: 'notice',
  title: { ru: 'Поддержка', en: 'Support' },
  tone: 'info',
  message: { ru: 'Ежедневно', en: 'Every day' },
};

function fixture(signedIn = true, capabilities = ['panel.extension-cards']) {
  const getExtensionTabs = vi.fn<() => Promise<unknown>>();
  const getExtensionPlacement = vi.fn<() => Promise<unknown>>();
  const getProfileNotices = vi.fn<() => Promise<unknown>>().mockResolvedValue([card]);
  const getExtensionPoints = vi.fn<(identity: { userId?: string }) => Promise<unknown>>();
  const getExtensionGame = vi.fn<() => Promise<unknown>>();
  const revalidate = vi.fn(async () => true);
  const getSession = vi.fn<() => Promise<unknown>>();
  const getExtensionCompute = vi.fn<() => Promise<unknown>>();
  const getExtensionFlow = vi.fn<() => Promise<unknown>>();
  const app = express();
  app.use(express.json());
  if (signedIn) app.use((req, _res, next) => {
    if (req.headers['x-fixture'] === 'legacy') {
      req.cookies = { reiwa_session: 'legacy' };
      return next();
    }
    req.webSessionId = 'synthetic';
    req.revalidateWebSession = revalidate;
    req.webSession = { userId: req.headers['x-fixture'] === 'b' ? 'user-b' : 'user-a', createdAt: Date.now(), lastActivity: Date.now(), ip: '127.0.0.1' };
    next();
  });
  app.use(createProfileRouter({
    adminClient: { webAuth: { sessionsState: async () => ({ sessionsRevokedAt: null }) }, user: { getSession, getExtensionGame, getExtensionTabs, getExtensionPlacement, getProfileNotices, getExtensionPoints, getExtensionCompute, getExtensionFlow } } as never,
    sessionStore: { get: async () => ({ telegramId: '123', userId: 7 }), refresh: async () => {} } as never,
    config: { NODE_ENV: 'test' } as never,
    webSessionStore: { getRedis: () => ({
      get: async () => JSON.stringify({ kind: 'declared', version: '0.9.7.86', capabilities, at: Date.now() }),
    }) } as never,
  }));
  return {
    forms: (body:unknown) => sendSocketless(app,{method:'POST',url:'/me/extension-forms',body}),
    favorites: (body:unknown) => sendSocketless(app,{method:'POST',url:'/me/extension-catalog/favorites',body}),
    catalog: () => sendSocketless(app, { method:'GET', url:'/me/extension-catalog' }),
    getExtensionPlacement,
    placement: (url: string) => sendSocketless(app, { method: 'GET', url }),
    getExtensionTabs,
    tabs: (body?: unknown) => sendSocketless(app, { method: body ? 'POST' : 'GET', url: '/me/extension-tabs', body }),
    getProfileNotices, getExtensionPoints,
    getSession, getExtensionGame, revalidate,
    game: (body: unknown, account = 'a') => sendSocketless(app, {
      method: 'POST', url: '/me/extension-game', body, headers: { 'x-fixture': account },
    }),
    getExtensionCompute,
    compute: (body: unknown) => sendSocketless(app, { method: 'POST', url: '/me/extension-compute', body }),
    getExtensionFlow,
    flow: (body: unknown) => sendSocketless(app, { method: 'POST', url: '/me/extension-flow', body }),
    balance: (account = 'a') => sendSocketless(app, {
      method: 'GET', url: '/me/extension-points?userId=ignored', headers: { 'x-fixture': account },
    }),
    read: () => sendSocketless(app, { method: 'GET', url: '/me/extension-cards' }),
  };
}

describe('subscriber notice projection', () => {
  afterEach(() => vi.useRealTimers());

  it('binds game calls to a session, projects only safe fields and rejects fabricated game events', async () => {
    const { game, getExtensionGame } = fixture();
    const move = { id: card.id, action: 'move', revision: 3, sequence: 0, requestId: card.id, move: 1, subscriptionId: null };
    expect((await fixture(false).game(move)).status).toBe(401);
    expect((await game(move)).status).toBe(400);
    for (const extra of [{ userId: 'other' }, { roll: 1 }, { points: 2 }, { event: 'renewal' }, { state: [1, 0, 0] }]) {
      expect((await game({ ...move, accountId: 'user-a', ...extra })).status).toBe(400);
    }
    expect((await game({ ...move, accountId: 'user-a' }, 'b')).status).toBe(409);
    expect((await game({ action: 'list', accountId: 'user-a' }, 'b')).status).toBe(409);
    expect(getExtensionGame).not.toHaveBeenCalled();
    getExtensionGame.mockResolvedValue({ games: [], reason: 'stale', receipt: { private: true } });
    expect((await game({ ...move, accountId: 'user-b' }, 'b')).body).toEqual({ games: [], reason: 'stale' });
    expect(getExtensionGame).toHaveBeenCalledWith({ userId: 'user-b' }, move);
    const finish = { id: card.id, action: 'finish', revision: 3, sequence: 2, requestId: card.id,
      subscriptionId: null, roundId: card.id, samples: [[250, 500, 300]] };
    for (const extra of [{ hits: 50 }, { reward: 1 }, { samples: [] }, { samples: [[-1, 0, 0]] },
      { samples: [[0, 0, 180001]] }, { samples: Array(241).fill([0, 0, 100]) }]) {
      expect((await game({ ...finish, accountId: 'user-b', ...extra }, 'b')).status).toBe(400);
    }
    expect((await game({ ...finish, accountId: 'user-a' }, 'b')).status).toBe(409);
    expect((await game({ ...finish, accountId: 'user-b' }, 'b')).body).toEqual({ games: [], reason: 'stale' });
    expect(getExtensionGame).toHaveBeenLastCalledWith({ userId: 'user-b' }, finish);
    getExtensionGame.mockResolvedValue({ games: [{ id: 'bad' }] });
    expect((await game({ action: 'list', accountId: 'user-a' })).body).toBeNull();
    expect((await fixture(true, []).game({ ...move, accountId: 'user-a' })).body).toBeNull();
  });

  it('resolves a legacy Telegram player to the current panel ID before reading or acting', async () => {
    const { game, getSession, getExtensionGame } = fixture();
    getSession.mockResolvedValue({ id: 'user-b' });
    expect((await game({ accountId: '7', action: 'list' }, 'legacy')).status).toBe(409);
    expect(getExtensionGame).not.toHaveBeenCalled();
    getExtensionGame.mockResolvedValue({ games: [], reason: null });
    await game({ accountId: 'user-b', action: 'list' }, 'legacy');
    expect(getSession).toHaveBeenCalledWith({ telegramId: '123' });
    expect(getExtensionGame).toHaveBeenCalledWith({ userId: 'user-b' }, { action: 'list' });
  });

  it('does not deliver an in-flight game reply after the Telegram account changes', async () => {
    const { game, getSession, getExtensionGame } = fixture();
    getSession.mockResolvedValueOnce({ id: 'user-a' }).mockResolvedValueOnce({ id: 'user-b' });
    getExtensionGame.mockResolvedValue({ games: [], reason: 'confirm', confirmation: 'demo' });
    const result = await game({ accountId: 'user-a', action: 'list' }, 'legacy');
    expect(result.status).toBe(409);
    expect(result.body).toBeNull();
    expect(getExtensionGame).toHaveBeenCalledTimes(1);
  });

  it('keeps code out of the SDK 7 directory and opens only the requested current revision', async () => {
    const current = fixture(true, ['panel.extension-cards','panel.extension-catalog-v70']);
    const old = fixture();
    const item = {id:card.id,kind:'app',revision:4,title:card.title,places:['profile'],sections:[]};
    const catalog = {version:1,items:[item]};
    const action = {action:'open',id:card.id,revision:4,accountId:'user-a'};
    current.getExtensionGame.mockResolvedValueOnce({catalog});
    expect((await current.catalog()).body).toEqual(catalog);
    expect(current.getExtensionGame).toHaveBeenLastCalledWith({userId:'user-a'},{action:'catalog'});
    current.getExtensionGame.mockResolvedValueOnce({catalog:{version:1,items:[{...item,js:'secret'}]}});
    expect((await current.catalog()).body).toEqual({version:1,items:[]});
    expect((await old.catalog()).body).toEqual({version:1,items:[]});
    expect((await old.game(action)).body).toBeNull();
    expect(old.getExtensionGame).not.toHaveBeenCalled();
    current.getExtensionGame.mockResolvedValueOnce({games:[],reason:null});
    expect((await current.game(action)).body).toEqual({games:[],reason:null});
    expect((await current.game({...action,accountId:'other'})).status).toBe(409);
    expect((await current.game({...action,revision:0})).status).toBe(400);
  });

  it('does not deliver a directory after its requesting session has ended', async () => {
    const current = fixture(true, ['panel.extension-cards','panel.extension-catalog-v70']);
    const item = { id:card.id, kind:'app', revision:4, title:card.title, places:['profile'], sections:[] };
    current.getExtensionGame.mockImplementationOnce(async () => {
      current.revalidate.mockResolvedValue(false);
      return { catalog:{version:1,items:[item]} };
    });
    const response = await current.catalog();
    expect(response.status).toBe(409);
    expect(response.body).toBeNull();
    expect(current.getExtensionGame).toHaveBeenCalledTimes(1);
  });

  it('checks the form session before submission and before disclosing the result', async () => {
    const current=fixture(true,['panel.extension-cards','panel.extension-forms-v80']);
    const scope={accountId:'user-a',id:card.id,revision:1,sequence:1};
    const request={...scope,action:'forms',command:{type:'list'}};
    const forms={...scope,forms:[],requests:[]};
    expect((await fixture().forms(request)).body).toBeNull();
    expect((await fixture(true,['panel.extension-forms-v80']).forms(request)).body).toBeNull();
    expect((await current.forms({...request,accountId:'user-b'})).status).toBe(409);
    expect((await current.forms({...request,command:{type:'submit',form:'test',requestId:card.id,
      host:null,values:{topic:'A'},confirm:false}})).status).toBe(400);
    expect(current.getExtensionGame).not.toHaveBeenCalled();
    current.getExtensionGame.mockResolvedValue({forms});
    expect((await current.forms(request)).body).toEqual(forms);
    for(const delta of [{accountId:'user-b'},{revision:2},{sequence:2},{private:true}]) {
      current.getExtensionGame.mockResolvedValueOnce({forms:{...forms,...delta}});
      expect((await current.forms(request)).status).toBe(409);
    }
    current.revalidate.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    expect((await current.forms(request)).status).toBe(409);
    current.getExtensionGame.mockClear();
    current.revalidate.mockResolvedValue(false);
    expect((await current.forms(request)).status).toBe(409);
    expect(current.getExtensionGame).not.toHaveBeenCalled();
  });

  it('rejects unconfirmed workflow capabilities, receipt payloads and private fields', async () => {
    const caps=['panel.extension-cards','panel.extension-forms-v80'];
    const scope={accountId:'user-a',id:card.id,revision:1,sequence:1};
    const request={...scope,action:'forms',command:{type:'receipt',requestId:card.id}};
    const old=fixture(true,caps);
    expect((await old.forms(request)).body).toBeNull();
    expect(old.getExtensionGame).not.toHaveBeenCalled();
    const current=fixture(true,[...caps,'panel.extension-sdk-v90']);
    const result={id:card.id,form:'help',state:'accepted',delivery:'local',receipt:'f'.repeat(64),
      created:'2027-01-01T10:00:00.000Z',expires:'2027-01-31T10:00:00.000Z'};
    const forms={...scope,workflow:true,share:true,forms:[],requests:[result]};
    current.getExtensionGame.mockResolvedValueOnce({forms});
    expect((await current.forms(request)).body).toEqual(forms);
    for(const delta of [{values:{field:'hidden'}},{reviewer:'hidden'},{receipt:'bad'},{clarify:'field'}]){
      current.getExtensionGame.mockResolvedValueOnce({forms:{...forms,requests:[{...result,...delta}]}});
      expect((await current.forms(request)).status).toBe(409);
    }
  });

  it('binds favorites to the authenticated user and fails closed on stale or malformed responses', async () => {
    const current = fixture(true,['panel.extension-favorites-v80']);
    const command = { action:'favorite', id:card.id, revision:1, enabled:true };
    const request = { ...command, accountId:'user-a' };
    const favorites = { accountId:'user-a',items:[{id:card.id,revision:1}] };
    expect((await fixture().favorites(request)).body).toBeNull();
    expect((await current.favorites({...request,accountId:'user-b'})).status).toBe(409);
    expect((await current.favorites({...request,userId:'other'})).status).toBe(400);
    expect((await current.favorites({...request,revision:0})).status).toBe(400);
    expect(current.getExtensionGame).not.toHaveBeenCalled();
    current.getExtensionGame.mockResolvedValue({favorites});
    expect((await current.favorites(request)).body).toEqual(favorites);
    expect(current.getExtensionGame).toHaveBeenLastCalledWith({userId:'user-a'},command);
    current.getExtensionGame.mockResolvedValueOnce({favorites:{...favorites,accountId:'user-b'}});
    expect((await current.favorites(request)).status).toBe(409);
    current.revalidate.mockResolvedValue(false);
    expect((await current.favorites({accountId:'user-a',action:'favorites'})).status).toBe(409);
  });

  it('pins answers to the session, projects one step and never relays the solution', async () => {
    const { tabs, getExtensionTabs } = fixture(true, ['panel.extension-placements']);
    const answer = { id: card.id, accountId: 'user-a', revision: 3, step: 0, choice: 1 };
    const screen = { ...card, revision: 3, icon: 'game', total: 1, step: 0,
      prompt: { label: card.title, choices: [card.title, card.title] } };
    expect((await tabs({ ...answer, accountId: 'user-b' })).status).toBe(400);
    expect((await tabs({ ...answer, score: 1 })).status).toBe(400);
    expect(getExtensionTabs).not.toHaveBeenCalled();
    getExtensionTabs.mockResolvedValueOnce({ accountId: 'user-a', cards: [{ ...screen, correct: 0, audience: {} }] });
    expect((await tabs()).body).toEqual({ accountId: 'user-a', cards: [screen] });
    getExtensionTabs.mockResolvedValueOnce({ accountId: 'user-b', cards: [screen] });
    expect((await tabs(answer)).status).toBe(409);
    expect(getExtensionTabs).toHaveBeenLastCalledWith({ userId: 'user-a' }, answer);
    expect((await fixture(false).tabs()).status).toBe(401);
  });

  it('accepts native presentation separately from the legacy login payload and rejects custom URLs', async () => {
    const { getExtensionPlacement, placement } = fixture(false, ['panel.extension-placements']);
    const auth = { layout: 'providers-first', buttons: 'adaptive', order: ['YANDEX'], collapse: true };
    const presentation = { registerTitle: card.title, format: 'split', side: 'right', visual: 'brand', providerShape: 'soft' };
    const path = '/extension-entry/cabinet.register';
    getExtensionPlacement.mockResolvedValueOnce([{ ...card, auth, presentation, settings: { internal: true } }]);
    expect((await placement(path)).body).toEqual([{ title: card.title, message: card.message, auth, presentation }]);
    for (const patch of [{ visual: 'media' }, { url: 'https://example.test' }, { registerTitle: { en: 'partial' } }]) {
      getExtensionPlacement.mockResolvedValueOnce([{ ...card, auth, presentation: { ...presentation, ...patch } }]);
      expect((await placement(path)).body).toEqual([]);
    }
  });

  it('only serves a projected sign-in layout to guests, never a private section', async () => {
    const { getExtensionPlacement, placement } = fixture(false, ['panel.extension-placements']);
    const auth = { layout: 'providers-first', buttons: 'rows', order: ['YANDEX'], collapse: true };
    const path = '/extension-entry/cabinet.login';
    getExtensionPlacement.mockResolvedValueOnce([{ ...card, auth, settings: { internal: true } }]);
    expect((await placement(path)).body).toEqual([{ title: card.title, message: card.message, auth }]);
    expect((await placement('/extension-entry/cabinet.renew')).body).toEqual([]);
    expect((await placement('/me/extension-placements/cabinet.renew')).status).toBe(401);
    expect(getExtensionPlacement).toHaveBeenCalledTimes(1);
    getExtensionPlacement.mockResolvedValueOnce([{ ...card, auth: { ...auth, url: 'untrusted' } }]);
    expect((await placement(path)).body).toEqual([]);
    getExtensionPlacement.mockRejectedValueOnce(new Error('offline'));
    const unavailable = await placement(path);
    expect(unavailable.body).toEqual([]);
    expect(unavailable.headers['x-reiwa-placements']).toBe('unavailable');
    const old = fixture(true);
    expect((await old.placement(path)).body).toEqual([]);
    expect(old.getExtensionPlacement).not.toHaveBeenCalled();
  });

  it('projects only section cards for subscribers', async () => {
    const { getExtensionPlacement, placement } = fixture(true, ['panel.extension-placements']);
    const ordered = { ...card, placement: { position: 'after', order: 20 } };
    getExtensionPlacement.mockResolvedValueOnce([{ ...ordered, raw: true, actions: ['plans'] }]);
    expect((await placement('/me/extension-placements/cabinet.renew')).body).toEqual([ordered]);
    expect((await placement('/me/extension-placements/admin.plans')).body).toEqual([]);
    expect(getExtensionPlacement).toHaveBeenCalledTimes(1);
  });

  it('recovers guest and private slots on the same router without caching off or a completed answer', async () => {
    const capabilities: string[] = [];
    const { getExtensionPlacement, placement } = fixture(true, capabilities);
    const auth = { layout: 'form-first', buttons: 'rows', order: [], collapse: false };
    for (const path of ['/extension-entry/cabinet.login', '/extension-entry/cabinet.register', '/me/extension-placements/cabinet.renew']) {
      const off = await placement(path);
      expect(off.headers['x-reiwa-placements']).toBe('off');
      expect(off.headers['cache-control']).toContain('no-store');
      expect(off.body).toEqual([]);
      capabilities.push('panel.extension-placements');
      const notice = path.startsWith('/extension-entry/') ? { ...card, auth } : card;
      getExtensionPlacement.mockResolvedValueOnce([notice]).mockResolvedValueOnce([]).mockResolvedValueOnce([notice]);
      const on = await placement(path);
      expect(on.headers['x-reiwa-placements']).toBeUndefined();
      expect(on.body).toHaveLength(1);
      expect((await placement(path)).body).toEqual([]);
      expect((await placement(path)).body).toEqual(on.body);
      capabilities.pop();
    }
    expect(getExtensionPlacement).toHaveBeenCalledTimes(9);
  });

  it('forwards only bounded inputs and projects the public formula fields and matching revision', async () => {
    const { getProfileNotices, read, compute, getExtensionCompute } = fixture();
    const tool = { ...card, component: 'compute', revision: 3, compute: {
      action: card.title, inputs: [{ min: 1, max: 10, initial: 5, label: card.title }], outputs: [{ label: card.title }],
    } };
    getProfileNotices.mockResolvedValueOnce([{ ...tool, compute: { ...tool.compute, wasm: 'hidden', parameters: [] } }]);
    expect((await read()).body).toEqual([tool]);
    const input = { id: card.id, revision: 3, inputs: [5] };
    expect((await fixture(false).compute(input)).status).toBe(401);
    expect((await fixture(true, []).compute(input)).body).toBeNull();
    for (const invalid of [{ parameters: [] }, { inputs: [0.1] }, { inputs: [1000001] }, { inputs: [] }, { revision: 0 }]) {
      expect((await compute({ ...input, ...invalid })).body).toBeNull();
    }
    expect(getExtensionCompute).not.toHaveBeenCalled();
    getExtensionCompute.mockResolvedValueOnce({ revision: 3, results: [10], extra: 1 })
      .mockResolvedValueOnce({ revision: 2, results: [10] })
      .mockResolvedValueOnce({ revision: 3, results: [2147483648] }).mockRejectedValueOnce(new Error('offline'));
    const first = await compute(input);
    expect(first.headers['cache-control']).toBe('private, no-store');
    expect(first.body).toEqual({ revision: 3, results: [10] });
    expect(getExtensionCompute).toHaveBeenCalledWith(input);
    for (let i = 0; i < 3; i++) expect((await compute(input)).body).toBeNull();
  });

  it('projects a module and passes only validated paths, without sharing answers or disclosing the graph', async () => {
    const moduleCard = { ...card, component: 'flow', revision: 3, passPercent: 75 };
    const input = { id: card.id, revision: 3, path: [] };
    const step = { done: false, text: card.title, choices: [card.title, card.message] };
    const end = { done: true, score: 1, total: 1, passed: true };
    const { getProfileNotices, read, flow, getExtensionFlow } = fixture();
    getProfileNotices.mockResolvedValueOnce([{ ...moduleCard, flow: [step] }]);
    expect((await read()).body).toEqual([moduleCard]);
    expect((await fixture(false).flow(input)).status).toBe(401);
    const old = fixture(true, []);
    expect((await old.flow(input)).body).toBeNull();
    expect(old.getExtensionFlow).not.toHaveBeenCalled();
    for (const invalid of [{ score: 2 }, { path: [4] }, { path: Array(13).fill(1) }, { revision: 0 }]) {
      expect((await flow({ ...input, ...invalid })).body).toBeNull();
    }
    expect(getExtensionFlow).not.toHaveBeenCalled();
    getExtensionFlow.mockResolvedValueOnce({ ...step, scores: [1, 0] })
      .mockResolvedValueOnce(end).mockResolvedValueOnce(end).mockResolvedValueOnce({ ...end, score: 2 })
      .mockRejectedValueOnce(new Error('offline'));
    const first = await flow(input);
    expect(first.headers['cache-control']).toBe('private, no-store');
    expect(first.body).toEqual(step);
    expect(getExtensionFlow).toHaveBeenCalledWith(input);
    expect((await flow({ ...input, path: [0] })).body).toEqual(end);
    expect((await flow(input)).body).toBeNull();
    expect((await flow({ ...input, path: [1] })).body).toBeNull();
    expect((await flow(input)).body).toBeNull();
  });

  it('requires a session and does not ask legacy panels for cards', async () => {
    const guest = fixture(false);
    expect((await guest.read()).status).toBe(401);
    expect(guest.getProfileNotices).not.toHaveBeenCalled();
    const old = fixture(true, ['panel.login-recovery']);
    expect((await old.read()).body).toEqual([]);
    expect(old.getProfileNotices).not.toHaveBeenCalled();
  });

  it('does not pass subscriber information upstream, expose metadata, or replay a revoked notice', async () => {
    const { read, getProfileNotices } = fixture();
    getProfileNotices.mockResolvedValueOnce([
      { ...card, grants: ['private'], title: { ...card.title, extra: 'private' } },
      { ...card, component: 'html' },
      { ...card, message: { ...card.message, en: 'x'.repeat(401) } },
    ]).mockResolvedValueOnce([]).mockRejectedValueOnce(new Error('internal details'));
    const result = await read();
    expect(result.headers['cache-control']).toBe('no-store');
    expect(result.body).toEqual([card]);
    expect(getProfileNotices).toHaveBeenCalledWith();
    expect((await read()).body).toEqual([]);
    expect((await read()).body).toEqual([]);
    getProfileNotices.mockResolvedValueOnce(Array(5).fill(card));
    expect((await read()).body).toEqual([]);
  });

  it('keeps the common goal separate and resolves concurrent balances using only the signed-in identity', async () => {
    const { read, getProfileNotices, balance, getExtensionPoints } = fixture();
    const pointsGoal = { target: 200, below: card.title, reached: card.message };
    getProfileNotices.mockResolvedValueOnce([{ ...card, pointsGoal, points: 9999, accountId: 'hidden' }]);
    expect((await read()).body).toEqual([{ ...card, pointsGoal }]);
    getProfileNotices.mockResolvedValueOnce([{ ...card, pointsGoal: { ...pointsGoal, target: 0 } }]);
    expect((await read()).body).toEqual([]);
    getExtensionPoints.mockImplementation(async ({ userId }) => ({
      accountId: userId, points: userId === 'user-a' ? 0 : 210, ids: [card.id], extra: 'private',
    }));
    const [a, b] = await Promise.all([balance(), balance('b')]);
    expect(a.headers['cache-control']).toBe('private, no-store');
    expect(a.body).toEqual({ accountId: 'user-a', points: 0, ids: [card.id] });
    expect(b.body).toEqual({ accountId: 'user-b', points: 210, ids: [card.id] });
    expect(getExtensionPoints).toHaveBeenCalledTimes(2);
    expect(getProfileNotices).toHaveBeenCalledTimes(2);
    getExtensionPoints.mockResolvedValueOnce(b.body).mockRejectedValueOnce(new Error('offline'));
    expect((await balance()).body).toBeNull();
    expect((await balance()).body).toBeNull();
    expect((await fixture(false).balance()).status).toBe(401);
    const old = fixture(true, []);
    expect((await old.balance()).body).toBeNull();
    expect(old.getExtensionPoints).not.toHaveBeenCalled();
  });

  it('keeps only ordered built-in navigation and rejects duplicate or user-defined destinations', async () => {
    const { read, getProfileNotices } = fixture();
    const actions = ['plans', 'quests', 'exchange'];
    const valid = { ...card, actions };
    getProfileNotices.mockResolvedValueOnce([{ ...valid, href: 'other', grants: ['test'] }]);
    expect((await read()).body).toEqual([valid]);
    for (const bad of [[], ['quests', 'quests'], ['buy'], ['/plans'], [{ id: 'plans', label: 'custom' }]]) {
      getProfileNotices.mockResolvedValueOnce([card, { ...card, id: '39efe288-bf79-4a3c-b66c-48def01298ab', actions: bad }]);
      expect((await read()).body).toEqual([card]);
    }
  });

  it('projects only valid display blocks and keeps unrelated cards available', async () => {
    const { read, getProfileNotices } = fixture();
    const label = card.title;
    const blocks = [
      { type: 'metric', label, value: card.message },
      { type: 'progress', label, percent: 100 },
      { type: 'list', items: [card.message] },
      { type: 'details', label, body: card.message },
    ];
    const invalid = { ...card, id: 'aaaae288-bf79-4a3c-b66c-48def01298af' };
    getProfileNotices.mockResolvedValueOnce([
      { ...card, blocks, metadata: 'private' },
      { ...invalid, blocks: [{ ...blocks[1], percent: 101 }] },
      { ...invalid, blocks: [{ ...blocks[3], url: 'external' }] },
      { ...invalid, blocks: [{ type: 'list', items: [] }] },
    ]);
    expect((await read()).body).toEqual([{ ...card, blocks }]);
  });

  it('projects a local page and excludes author-supplied links and invalid codes', async () => {
    const { read, getProfileNotices } = fixture();
    const page = { title: card.title, label: card.title, message: card.message, code: 'DEMO_25' };
    getProfileNotices.mockResolvedValueOnce([{ ...card, page, archive: 'hidden' }]);
    expect((await read()).body).toEqual([{ ...card, page }]);
    for (const change of [{ url: 'other' }, { code: 'bad code' }, { image: { png: 'url', alt: card.message } },
      { label: { en: 'One language' } }, { blocks: [{ type: 'script' }] }]) {
      getProfileNotices.mockResolvedValueOnce([{ ...card, page: { ...page, ...change } }]);
      expect((await read()).body).toEqual([]);
    }
  });

  it('bounds waiting for an unavailable panel and coalesces concurrent reads', async () => {
    vi.useFakeTimers();
    const fetch = vi.fn(() => new Promise<unknown>(() => {}));
    const read = profileNoticeReader(fetch);
    const requests = Promise.all([read(), read()]);
    await vi.advanceTimersByTimeAsync(2500);
    expect(await requests).toEqual([[], []]);
    expect(fetch).toHaveBeenCalledTimes(1);
    fetch.mockResolvedValueOnce([card]);
    expect(await read()).toEqual([card]);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});

it('projects only granted SDK 2 facts and accepts events only for the current subscriber', async () => {
  const { tabs, getExtensionTabs } = fixture(true, ['panel.extension-placements']);
  const screen = { ...card, revision: 3, icon: 'game', total: 0, step: 0,
    app: { initial: [0], persist: true, pages: [{ title: card.title, items: [
      { type: 'metric', source: 'points', label: card.title },
      { type: 'button', label: card.title, run: [{ op: 'add', target: 0, value: 1 }] },
    ] }] }, facts: { points: 15 }, state: { sequence: 0, values: [0] } };
  const event = { page: 0, item: 1, sequence: 0 };
  const request = { id: card.id, revision: 3, event, accountId: 'user-a' };
  expect((await tabs({ ...request, accountId: 'user-b' })).status).toBe(400);
  expect((await tabs({ ...request, event: { ...event, values: [2] } })).status).toBe(400);
  expect(getExtensionTabs).not.toHaveBeenCalled();
  getExtensionTabs.mockResolvedValueOnce({ accountId: 'user-a', cards: [{ ...screen, settings: {} }] });
  expect((await tabs(request)).body).toEqual({ accountId: 'user-a', cards: [screen] });
  expect(getExtensionTabs).toHaveBeenLastCalledWith({ userId: 'user-a' }, request);
  getExtensionTabs.mockResolvedValueOnce({ accountId: 'user-a', cards: [{ ...screen, facts: { subscriptions: 1 } }] });
  expect((await tabs(request)).status).toBe(409);
});

it('only hints a catalog retry at cold start before the first panel declaration', async () => {
  const { RedisPanelCapabilities } = await import('../../src/infrastructure/config-versions/panel-capabilities.js');
  const age = vi.spyOn(process, 'uptime').mockReturnValue(2);
  const known = vi.spyOn(RedisPanelCapabilities.prototype, 'read').mockResolvedValueOnce(null);
  try {
    const cold = fixture();
    const reply = await cold.catalog();
    expect(reply.body).toEqual({ version: 1, items: [] });
    expect(reply.headers['x-reiwa-catalog-warming']).toBe('1');
    expect((await fixture(true, []).catalog()).headers['x-reiwa-catalog-warming']).toBeUndefined();
    age.mockReturnValue(30);
    known.mockResolvedValueOnce(null);
    expect((await cold.catalog()).headers['x-reiwa-catalog-warming']).toBeUndefined();
    expect(cold.getExtensionGame).not.toHaveBeenCalled();
  } finally { known.mockRestore(); age.mockRestore(); }
});
