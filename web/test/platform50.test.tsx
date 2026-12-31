// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { platformBridge, snapshot, type RuntimeProps } from "@/features/extensions/runtime40/bridge";
import { readEvents50, platformProvider } from "@/lib/api-client/platform50";
import { apiClient } from "@/lib/api-client/transport";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const view = {ui:"dom" as const, routes:["list","pin"],readonly:["list"],shared:false,webhook:false};
const reply = {rows:[[{id:"fixture", title:"Задача"}]]};
const fixture: RuntimeProps = {
  app:{js:"/* demo */",html:"",css:"",width:240,height:160,inputs:[],audio:false,surface:"2d",platform:view},
  state:[0,0,0],locale:"en",remaining:10,locked:false,sequence:1,
};
const message = {type:"api",ticket:1,route:"list",args:[],intervalMs:8_000,stamp:snapshot(fixture).stamp};

it("enforces host routes, read-only subscriptions and a maximum of three observers", async () => {
  vi.spyOn(document,"hidden","get").mockReturnValue(false);
  const postMessage = vi.fn();
  const signals: AbortSignal[] = [];
  const app = {...fixture.app};
  const bridge = platformBridge({postMessage} as unknown as MessagePort,() => ({...fixture,app,
    onPlatform:async (call,signal,deliver) => {
      expect(call.readonly).toBe(true);
      signals.push(signal);
      deliver(reply);
      await new Promise<void>(resolve => signal.addEventListener("abort",() => resolve(),{once:true}));
    },
  }));
  for (const patch of [{route:"pin"},{route:"unknown"},{stamp:"old"},{intervalMs:10},{args:[{}]}]) {
    bridge.request({...message,...patch});
    expect(postMessage).toHaveBeenLastCalledWith({type:"delivery", value:{ticket:1,result:null,done:true}});
  }
  for (let ticket=1; ticket<=4; ticket++) bridge.request({...message,ticket});
  expect(signals).toHaveLength(3);
  expect(postMessage).toHaveBeenLastCalledWith({type:"delivery",value:{ticket:4,result:null,done:true}});
  bridge.request({type:"cancel",ticket:1});
  expect(signals[0].aborted).toBe(true);
  bridge.close();
  expect(signals.every(s => s.aborted)).toBe(true);
});

function chunks(text:string) {
  const bytes = new TextEncoder().encode(text);
  return new ReadableStream<Uint8Array>({ start(controller) {
    for (let i=0;i<bytes.length;i+=3) controller.enqueue(bytes.slice(i,i+3));
    controller.close();
  }});
}

it("decodes split UTF-8 SSE events and stops on a revoked or malformed payload", async () => {
  const received = vi.fn();
  const event = "data:" + JSON.stringify(reply) + "\n\n";
  await expect(readEvents50(chunks(":ping\n\n"+event+"data:null\n\n"+event),received)).rejects.toThrow();
  expect(received).toHaveBeenCalledTimes(1);
  expect(received).toHaveBeenCalledWith(reply);
  await expect(readEvents50(chunks('data:{"rows":[[{"principal":"private"}]]}\n\n'),received)).rejects.toThrow();
});

it("does not stream a write, never retries a write and passes no ambient authority from the worker", async () => {
  const host = {accountId:"player",id:"8f11c661-bb6d-466e-a791-bd907b2171e9",revision:4};
  const call = platformProvider(host,vi.fn());
  const post = vi.spyOn(apiClient,"post").mockRejectedValue(new Error("network"));
  const fetch = vi.fn();
  vi.stubGlobal("fetch",fetch);
  const emit = vi.fn();
  const signal = new AbortController().signal;
  const cmd = {route:"pin",args:[true],readonly:false,intervalMs:8000};
  await call(cmd,signal,emit);
  expect(fetch).not.toHaveBeenCalled();
  expect(post).not.toHaveBeenCalled();
  await call({...cmd,intervalMs:0},signal,emit);
  expect(post).toHaveBeenCalledTimes(1);
  expect(post.mock.calls[0][1]).toEqual({...host,route:"pin",args:[true],requestId:expect.any(String)});
  expect(emit).toHaveBeenLastCalledWith(null);
});
