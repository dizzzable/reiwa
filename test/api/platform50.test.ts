import { once } from "node:events";
import { createServer } from "node:http";
import express from "express";
import { expect, it, vi } from "vitest";
import { createProfileRouter } from "../../src/api/routes/profile.js";
import { createCsrfProtection } from "../../src/api/middleware/csrf-protection.js";
import { input50, live50, reply50, runtimeView40 } from "../../src/api/lib/runtime40.js";
import { sendSocketless } from "./socketless-request.js";

const command = {
  id:"8f11c661-bb6d-466e-a791-bd907b2171e9", revision:2,
  requestId:"edf898de-8673-4f13-b61e-ec5c6024b928",route:"tasks",args:[true,42,"user input"],
};
const input = {accountId:"player", ...command};
const stream = {...input,readonly:true,intervalMs:8000};
const payload = {rows:[[{id:"abc",score:44,enabled:true}],[]]};
const origin = "https://cabinet.example.test";
const path = "/me/extension-platform";

function fixture() {
  const app = express();
  const call = vi.fn<() => Promise<unknown>>().mockResolvedValue(payload);
  const check = vi.fn(async () => true);
  const sessionsState = vi.fn(async () => ({sessionsRevokedAt:null as string|null}));
  const getSession = vi.fn(async () => ({id:"player"}));
  app.use(express.json());
  app.use((req,_res,next) => {
    if (req.headers["x-legacy"]) req.cookies = {reiwa_session:"legacy"};
    else if (!req.headers["x-guest"]) {
      req.webSession = {userId:"player", createdAt:Date.now()-1_000, lastActivity:Date.now(), ip:"127.0.0.1"};
      req.webSessionId = "synthetic";
      req.revalidateWebSession = check;
    }
    next();
  });
  app.use(createCsrfProtection({allowedOrigin:origin}));
  app.use(createProfileRouter({
    adminClient:{user:{callExtensionPlatform:call,getSession},webAuth:{sessionsState}} as never,
    sessionStore:{get:async () => ({telegramId:"123",userId:1}),refresh:async () => {}} as never,
    config:{NODE_ENV:"test"} as never,
    webSessionStore:{getRedis:() => ({
      get:async () => JSON.stringify({kind:"declared", version:"0.9.7.86",capabilities:["panel.extension-cards"],at:Date.now()}),
    })} as never,
  }));
  const send = (body:unknown,headers:Record<string,string> = {}) => sendSocketless(app,{
    method:"POST",url:path,body,headers:{origin,...headers},
  });
  return {app,send,call,check,sessionsState,getSession};
}

it("projects only known numeric or text columns and refuses unbounded or privileged values", () => {
  expect(reply50(payload)).toEqual(payload);
  for (const raw of [
    {rows:[[{principal:"private"}]]}, {rows:[[{id:1}]]}, {rows:[[{nested:{}}]]},
    {rows:[[{score:2**31}]]}, {rows:[[{constructor:"polluted"}]]}, {rows:[[{title:"\0"}]]},
    {rows:[Array(101).fill({id:"one"})]}, {rows:Array(33).fill([])},
    {rows:[Array(70).fill({id:"one",text:"x".repeat(1024)})]}, {...payload,config:{secret:"private"}},
  ]) expect(reply50(raw)).toBeNull();
  for (const args of [[{}],["z".repeat(257)],Array(9).fill(0),[-2147483649],[1.2],[null]]) {
    expect(input50.safeParse({...input,args}).success).toBe(false);
  }
  for (const extra of [{readonly:false},{intervalMs:7999},{intervalMs:60001},{scope:"shared"}]) {
    expect(live50.safeParse({...stream,...extra}).success).toBe(false);
  }
  const runtime = {
    platform:{ui:"dom",routes:["list"],readonly:["list"],shared:false,webhook:false},
    js:"",html:"",css:"",width:240,height:160,surface:"2d",audio:false,inputs:[],inventory:0,rooms:0,
    placements:["profile"],serverNow:1,lastMoveAt:null,inventoryValues:[],room:null,
  };
  expect(runtimeView40.safeParse(runtime).success).toBe(true);
  for (const value of [{readonly:["unbound"]},{storage:{}},{routes:["list","list"]}]) {
    expect(runtimeView40.safeParse({...runtime,platform:{...runtime.platform,...value}}).success).toBe(false);
  }
});

it("uses the current account and CSRF boundary, without accepting guest identity or stale sessions", async () => {
  const h = fixture();
  expect((await h.send(input,{"x-guest":"true"})).status).toBe(401);
  expect((await h.send(input,{origin:"https://other.example.test"})).status).toBe(403);
  expect((await h.send({...input,accountId:"other"})).status).toBe(409);
  for (const add of [{userId:"other"},{args:[{}]},{url:"/anything"},{route:"profile/move"},{platformId:1}]) {
    expect((await h.send({...input,...add})).status).toBe(400);
  }
  h.sessionsState.mockResolvedValueOnce({sessionsRevokedAt:new Date().toISOString()});
  expect((await h.send(input)).status).toBe(401);
  expect(h.call).not.toHaveBeenCalled();
  expect((await h.send(input)).body).toEqual(payload);
  expect(h.call).toHaveBeenLastCalledWith({userId:"player"},command);
  expect((await h.send(input,{"x-legacy":"1"})).body).toEqual(payload);
  expect(h.getSession).toHaveBeenCalledWith({telegramId:"123"});
  h.call.mockResolvedValueOnce({rows:[[{principal:"private"}]]});
  expect((await h.send(input)).body).toBeNull();
});

it("suppresses one-shot replies when the Web or Telegram session changed during the operation", async () => {
  const h = fixture();
  h.call.mockImplementationOnce(async () => {
    h.check.mockResolvedValue(false);
    return payload;
  });
  const result = await h.send(input);
  expect(result.status).toBe(409);
  expect(result.body).toBeNull();
  expect(h.call).toHaveBeenCalledTimes(1);

  const legacy = fixture();
  legacy.call.mockImplementationOnce(async () => {
    legacy.getSession.mockResolvedValue({id:"other"});
    return payload;
  });
  const switched = await legacy.send(input, {"x-legacy":"1"});
  expect(switched.status).toBe(409);
  expect(switched.body).toBeNull();
  expect(legacy.call).toHaveBeenCalledTimes(1);
});

it("caps open readers and suppresses an in-flight reply on sign-out", async () => {
  const h = fixture();
  const server = createServer(h.app);
  const controller = new AbortController();
  try {
    server.listen(0,"127.0.0.1");
    await once(server,"listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing test listener");
    const open = () => fetch("http://127.0.0.1:"+address.port+path+"/live",{
      method:"POST",body:JSON.stringify(stream),signal:controller.signal,headers:{origin,"Content-Type":"application/json"},
    });
    h.check.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const stale = await open();
    expect(stale.headers.get("content-type")).toContain("text/event-stream");
    expect(await stale.text()).toBe("data:null\n\n");
    expect(h.call).toHaveBeenLastCalledWith({userId:"player"},{...command,readonly:true});
    for (let i=0; i<3; i++) {
      const reply = await open();
      expect(reply.status).toBe(200);
      const data = await reply.body!.getReader().read();
      expect(new TextDecoder().decode(data.value)).toContain(JSON.stringify(payload));
    }
    expect((await open()).status).toBe(429);
  } finally {
    controller.abort();
    server.closeAllConnections();
    server.close();
  }
});
