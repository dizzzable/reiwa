// @vitest-environment jsdom
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { act, useLayoutEffect } from "react";
import { Placements } from "@/features/extensions/placements";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { readMove, snapshot, type RuntimeProps } from "@/features/extensions/runtime40/bridge";
import { parseMarkup } from "@/features/extensions/runtime40/markup";
import { apiClient } from "@/lib/api-client/transport";
import type { Game } from "@/lib/api-client/extension-game";
import BusinessGames from "@/features/extensions/business-games";

vi.mock("@/hooks/use-session", () => ({
  SESSION_QUERY_KEY: ["session"],
  useSession: () => ({session:{id:"player"}}),
}));
vi.mock("@/lib/use-access-mode", () => ({
  useAccessMode: () => ({ known:true, restricted:false, purchasesBlocked:false }),
}));
vi.mock("react-i18next", () => ({useTranslation: () => ({i18n:{language:"en"}})}));
vi.mock("@/features/extensions/runtime40", () => ({
  default: function Runtime(p: RuntimeProps) {
    const { onReadyChange } = p;
    useLayoutEffect(() => {
      onReadyChange?.(true);
      return () => onReadyChange?.(false);
    }, [onReadyChange]);
    if (p.app.js === "unavailable") throw new Error("Missing renderer");
    return <button type="button" disabled={p.locked} onClick={() => p.onMove?.(1,[402])}>Throw</button>;
  },
}));

const label = {ru:"Маяк", en:"Beacon"};
const room = {id:2, version:12, values:[11,0,0,0,0,0,0,0]};
const runtime: NonNullable<Game["runtime"]> = {
  js:"sdk.on('click', () => sdk.move(1,[402]))", html:'<button id="hit">Hit</button>', css:"",
  surface:"2d", audio:false, width:420, height:280, inputs:[{min:0,max:999}],
  placements:["home"], inventory:2, inventoryValues:[2,4], rooms:8, room, serverNow:1000, lastMoveAt:null,
};
const empty = {...runtime,js:"", html:"", inventoryValues:[],room:null};
const game: Game = {
  id:"7921ebc7-7704-4858-a018-e19f839a5f07", revision:5, sequence:20, title:label, message:label,
  moves:[{label,cost:5}], events:[], readUser:false, readSubscription:false,
  joined:true, requiresSubscription:false, subscriptionId:null, subscriptions:[],
  labels:[label,label,label], state:[1,2,3], remaining:6, points:11, leaders:[], last:null, runtime,
};

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);
  vi.useFakeTimers();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("pins the relay script in the browser document and the dedicated static response", () => {
  const html = readFileSync("web/public/runtime40.html","utf8").replace(/\r\n/g,"\n");
  const script = html.split("<script>")[1].split("</script>")[0];
  const pin = "script-src 'sha256-" + createHash("sha256").update(script).digest("base64") + "'";
  expect(html).toContain(pin);
  expect(readFileSync("src/api/app.ts","utf8")).toContain(pin);
  expect(html).toContain("default-src 'none'");
  expect(html).toContain("event.source !== parent");
  expect(html).toContain('self.origin !== "null"');
  expect(html).not.toContain("innerHTML");
  expect(html).not.toContain("allow-same-origin");
});

it("restricts FullStack structural elements and grids to SDK 6.0 without active HTML", () => {
  const view = '<main><header id="head"></header><article><button id="go">Go</button></article></main>'
  const style = '#head{display:grid;grid-template-columns:repeat(2,1fr);transition:color 150ms ease}'
  expect(parseMarkup(view, style, true, true).nodes[0].tag).toBe("main")
  expect(() => parseMarkup(view, style, true)).toThrow()
  for (const tag of ["script","input","iframe","video","svg","style","form","object","a"])
    expect(() => parseMarkup("<"+tag+"></"+tag+">", "", true, true)).toThrow()
  for (const css of ["#head { background:url(x) }", "#head { position:fixed }", "@import 'x'"])
    expect(() => parseMarkup(view,css,true,true)).toThrow()
})

it("validates the HUD and rejects external or active markup before any frame is initialized", () => {
  const valid = parseMarkup(runtime.html,"#hit { color:var(--text); }");
  expect(valid.nodes[0]).toMatchObject({tag:"button", text:"Hit",id:"hit"});
  for (const html of ['<iframe></iframe>','<img src="x">','<input>','<button onclick="x"></button>']) {
    expect(() => parseMarkup(html,"")).toThrow();
  }
  for (const css of ["#hit { position:fixed }","#hit { color:url(x) }","@import 'x'"]) {
    expect(() => parseMarkup(runtime.html,css)).toThrow();
  }
});

it("strips private fields, extrapolates elapsed time, rejects invalid envelopes and stale rooms", () => {
  const p: RuntimeProps = {app:{...runtime, ...{secret:"hidden"}}, state:[1,2,3,111], locale:"en",
    moveCount:1, sequence:12, remaining:1, locked:false};
  const view = snapshot(p, 200);
  expect(view).toMatchObject({state:[1,2,3], room, serverNow:1200});
  expect(JSON.stringify(view)).not.toContain("hidden");
  expect(view).not.toHaveProperty("js");
  const turn = {type:"move",index:1,values:[0],stamp:view.stamp};
  expect(readMove(turn,p)).toEqual({index:1,values:[0]});
  for (const values of [[],[-1],[1000],[1.5],["2"],[0,1],[NaN],[Infinity]]) {
    expect(readMove({...turn,values},p)).toBeNull();
  }
  for (const index of [0,2,"1",Number.MAX_SAFE_INTEGER+1]) {
    expect(readMove({...turn,index},p)).toBeNull();
  }
  for (const change of [{remaining:0},{sequence:13},{locked:true},{app:{...runtime,room:{...room,version:13}}}]) {
    expect(readMove(turn,{...p,...change})).toBeNull();
  }
});

it("discloses checkout and shared effects for an app before consent and keeps guest code hidden", async () => {
  const platform = {ui:"dom",routes:["list"],readonly:["list"],shared:true,webhook:true,checkout:true};
  const idle = {...game,joined:false,readSubscription:true,readUser:true,
    runtime:{...empty,rooms:0,platform}};
  vi.spyOn(apiClient,"post").mockResolvedValueOnce({data:{games:[idle],reason:null}});
  const element = document.createElement("div");
  const root = createRoot(element);
  const client = new QueryClient();
  try {
    await act(async () => root.render(<QueryClientProvider client={client}>
      <BusinessGames selectedId={game.id} placement="home" />
    </QueryClientProvider>));
    await act(async () => { await vi.advanceTimersByTimeAsync(20); });
    for (const text of ["before payment","points balance","plan identifier","shared plugin data",
      "external service","Allow access"]) expect(element.textContent).toContain(text);
    expect(element.querySelector("iframe")).toBeNull();
    expect(element.textContent).not.toContain("Throw");
    expect(element.querySelector("summary")?.classList.contains("hidden")).toBe(true);
  } finally {
    await act(async () => root.unmount());
    client.clear();
  }
});

it("only runs in authorized placements after consent and retires a paid challenge on room change or revocation", async () => {
  const post = vi.spyOn(apiClient,"post");
  const element = document.createElement("div");
  const root = createRoot(element);
  const client = new QueryClient();
  const reply = (entry: Game, confirmation?: string) =>
    ({data:{games:[entry],reason:confirmation ? "confirm" : null,confirmation}});
  const show = async (placement:"profile"|"home") => {
    await act(async () => root.render(<QueryClientProvider client={client}>
      <BusinessGames selectedId={game.id} placement={placement} />
    </QueryClientProvider>));
    await act(async () => { await vi.advanceTimersByTimeAsync(20); });
  };
  const button = (text:string) => [...element.querySelectorAll("button")].find(el => el.textContent?.includes(text));
  const click = async (text:string) => {
    await act(async () => button(text)!.click());
    await act(async () => { await vi.advanceTimersByTimeAsync(20); });
  };
  const idle = {...game,joined:false,runtime:empty};
  post.mockResolvedValueOnce(reply(idle))
    .mockResolvedValueOnce(reply(game))
    .mockResolvedValueOnce(reply(game,"single-use"))
    .mockResolvedValueOnce(reply({...game,runtime:{...runtime,room:{...room,version:13}}}))
    .mockResolvedValueOnce(reply({...game,runtime:empty}));
  try {
    await show("profile");
    expect(element.textContent).toBe("");
    await show("home");
    expect(element.textContent).toContain("share gameplay data");
    expect(button("Throw")).toBeUndefined();
    await click("Join game");
    expect(button("Throw")).toBeTruthy();
    await click("Throw");
    expect(post.mock.calls[2][1]).toMatchObject({action:"move", values:[402], roomVersion:12, move:1});
    expect(post.mock.calls[2][1]).not.toHaveProperty("confirmation");
    expect(button("Confirm charge")).toBeTruthy();
    expect(button("Throw")?.disabled).toBe(true);
    expect(JSON.stringify(client.getQueryData(["extensions","business-games","player"]))).not.toContain("single-use");
    await act(async () => { await vi.advanceTimersByTimeAsync(8_050); });
    expect(button("Confirm charge")).toBeUndefined();
    expect(button("Throw")?.disabled).toBe(false);
    await act(async () => { await vi.advanceTimersByTimeAsync(8_050); });
    expect(button("Throw")).toBeUndefined();
    expect(element.textContent).toContain("Game access is paused");
    expect(button("Leave game")).toBeTruthy();
  } finally {
    await act(async () => root.unmount());
    client.clear();
  }
});

it("requires both live replacement grants, keeps native forms and restores them on a collision or revocation", async () => {
  const hint = {id:game.id,title:label,message:label,tone:"info",component:"notice",revision:5,runtime:"support",replace:true};
  const get = vi.spyOn(apiClient,"get").mockResolvedValue({data:[hint]});
  const platform = {ui:"dom",routes:["list"],readonly:["list"],shared:false,webhook:false,fullstack:true,replace:true};
  const app = {...game, runtime:{...runtime,placements:["support"],platform}};
  const post = vi.spyOn(apiClient,"post").mockResolvedValue({data:{games:[app],reason:null}});
  const element = document.createElement("div");
  const root = createRoot(element);
  const client = new QueryClient();
  const button = (text:string) => [...element.querySelectorAll("button")].find(el => el.textContent?.includes(text));
  const tick = async () => act(async () => { await vi.advanceTimersByTimeAsync(25); });
  const click = async (text:string) => { await act(async () => button(text)!.click()); await tick(); };
  const refresh = async () => {
    await act(async () => { await client.invalidateQueries({queryKey:["extensions"]}); });
    await tick();
  };
  try {
    await act(async () => root.render(<QueryClientProvider client={client}>
      <Placements path="/support"><input defaultValue="draft" /></Placements>
    </QueryClientProvider>));
    await tick();
    const native = element.querySelector("input")!;
    expect(native.closest("[hidden]")).toBeNull();
    expect(button("Replace section")).toBeUndefined();
    await click("Open");
    await tick();
    expect(native.closest("[hidden]")).toBeNull();
    await click("Replace section");
    expect(native.closest("[hidden]")).not.toBeNull();
    await click("Restore standard");
    expect(native.closest("[hidden]")).toBeNull();
    await click("Replace section");
    get.mockResolvedValue({data:[hint,{...hint,id:"second"}]});
    await refresh();
    expect(button("Replace section")).toBeUndefined();
    expect(native.closest("[hidden]")).toBeNull();
    get.mockResolvedValue({data:[hint]});
    await refresh();
    expect(native.closest("[hidden]")).toBeNull();
    await click("Replace section");
    post.mockResolvedValue({data:{games:[{...app,revision:6}],reason:null}});
    await refresh();
    expect(button("Replace section")).toBeUndefined();
    expect(native.closest("[hidden]")).toBeNull();
    expect(button("Throw")).toBeUndefined();
    expect(element.textContent).toContain("The plugin changed or was disabled");
    expect(element.querySelector("input")).toBe(native);
    expect(native.value).toBe("draft");
  } finally {
    await act(async () => root.unmount());
    client.clear();
  }
});

it("orders app launches within both sides and rejects malformed placement hints", async () => {
  const hint = {id:game.id,title:label,message:label,tone:"info",component:"notice",revision:5,runtime:"support"};
  const card = (name:string, position:string, order:number) => ({
    ...hint, id:name, title:{en:name,ru:name}, placement:{position,order},
  });
  vi.spyOn(apiClient,"get").mockResolvedValue({data:[
    card("Last","after",99),card("Second","before",42),card("First","before",2),card("Bad","before",-3),
  ]});
  const element = document.createElement("div");
  const root = createRoot(element);
  const client = new QueryClient();
  try {
    await act(async () => root.render(<QueryClientProvider client={client}>
      <Placements path="/support"><p>Standard</p></Placements>
    </QueryClientProvider>));
    await act(async () => { await vi.advanceTimersByTimeAsync(35); });
    expect(element.textContent).toContain("FirstOpenSecondOpenStandardLastOpen");
    expect(element.textContent).not.toContain("Bad");
  } finally {
    await act(async () => root.unmount());
    client.clear();
  }
});

it("keeps the native section mounted when the isolated rendering component fails", async () => {
  const hint = {id:game.id,title:label,message:label,tone:"info",component:"notice",revision:5,runtime:"support",replace:true};
  vi.spyOn(apiClient,"get").mockResolvedValue({data:[hint]});
  const platform = {ui:"dom",routes:["list"],readonly:["list"],shared:false,webhook:false,fullstack:true,replace:true};
  const app = {...game, runtime:{...runtime,js:"unavailable",placements:["support"],platform}};
  vi.spyOn(apiClient,"post").mockResolvedValue({data:{games:[app],reason:null}});
  const element = document.createElement("div");
  const root = createRoot(element,{onCaughtError:vi.fn()});
  const client = new QueryClient();
  const tick = async () => act(async () => { await vi.advanceTimersByTimeAsync(25); });
  try {
    await act(async () => root.render(<QueryClientProvider client={client}>
      <Placements path="/support"><input defaultValue="draft" /></Placements>
    </QueryClientProvider>));
    await tick();
    const native = element.querySelector("input")!;
    await act(async () => element.querySelector("button")!.click());
    await tick();
    await tick();
    expect(element.textContent).toContain("Could not open the plugin");
    expect(element.querySelector("input")).toBe(native);
    expect(native.closest("[hidden]")).toBeNull();
    expect(element.textContent).not.toContain("Replace section");
  } finally {
    await act(async () => root.unmount());
    client.clear();
  }
});

it("offers the current SDK 7 section when an unrelated legacy placement request fails", async () => {
  const item = {id:game.id,title:label,kind:"app",revision:5,places:["support"],
    sections:[{place:"support",position:"after",order:15,replace:false}]};
  vi.spyOn(apiClient,"request").mockResolvedValue({data:{version:1,items:[item]}});
  vi.spyOn(apiClient,"get").mockRejectedValue(new Error("Legacy unavailable"));
  const app = vi.spyOn(apiClient,"post");
  const element = document.createElement("div");
  const root = createRoot(element);
  const client = new QueryClient();
  try {
    await act(async () => root.render(<QueryClientProvider client={client}>
      <Placements path="/support"><input defaultValue="draft" /></Placements>
    </QueryClientProvider>));
    // The catalog schema is loaded only for a non-empty response. Advancing
    // the query notification clock does not settle a dynamic import.
    await act(async () => {
      await vi.dynamicImportSettled();
      await vi.advanceTimersByTimeAsync(50);
    });
    expect(element.querySelector("input")?.value).toBe("draft");
    expect(element.textContent).toContain("Beacon");
    expect(app).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    client.clear();
  }
});
