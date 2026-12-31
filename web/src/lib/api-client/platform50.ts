import { apiClient } from "./transport";
import { gameRequestId } from "./extension-game";
import { reply50 } from "./runtime40";
import type { PlatformProvider, PlatformRows } from "../../features/extensions/runtime40/bridge";

type Bound = { accountId:string; id:string; revision:number };
const path = "/me/extension-platform";

function pause(ms: number, signal: AbortSignal) {
  return new Promise<void>(resolve => {
    const timer = setTimeout(finish,ms);
    function finish() { clearTimeout(timer); signal.removeEventListener("abort",finish); resolve(); }
    if (signal.aborted) finish();
    else signal.addEventListener("abort",finish,{once:true});
  });
}

// POST SSE keeps private arguments out of URLs and applies the same CSRF
// gate as a one-shot call. Only this narrow JSON event grammar is accepted.
export async function readEvents50(stream: ReadableStream<Uint8Array>, emit: (data: PlatformRows) => void,
  signal?: AbortSignal) {
  const reader = stream.getReader();
  const cancel = () => { void reader.cancel().catch(() => undefined); };
  signal?.addEventListener("abort",cancel,{once:true});
  const decoder = new TextDecoder("utf-8",{fatal:true});
  let buffer = "";
  try {
    while (!signal?.aborted) {
      const {done,value} = await reader.read();
      if (done) return;
      buffer += decoder.decode(value,{stream:true});
      let end: number;
      while ((end = buffer.indexOf("\n\n")) !== -1) {
        const event = buffer.slice(0,end);
        buffer = buffer.slice(end+2);
        if (event === ":ping") continue;
        if (!event.startsWith("data:") || event.length > 65541) throw new Error("Invalid event");
        const result = reply50(JSON.parse(event.slice(5)));
        if (!result) throw new Error("Unavailable");
        emit(result);
      }
      if (buffer.length > 65543) throw new Error("Invalid event");
    }
  } finally {
    signal?.removeEventListener("abort",cancel);
    await reader.cancel().catch(() => undefined);
  }
}

export function platformProvider(binding: Bound, changed: () => void): PlatformProvider {
  return async ({route,args,readonly,intervalMs},signal,deliver) => {
    const body = () => ({...binding,route,args,requestId:gameRequestId(),...(readonly && {readonly:true})});
    async function once() {
      const result = await apiClient.post<unknown>(path, body(),{signal,timeout:12_000});
      if (!signal.aborted) deliver(reply50(result.data));
    }
    try {
      if (!intervalMs) return await once();
      if (!readonly) return deliver(null);
      let streaming = typeof ReadableStream !== "undefined" && typeof TextDecoder !== "undefined";
      while (!signal.aborted && !document.hidden && navigator.onLine) {
        if (!streaming) {
          await once();
          await pause(intervalMs,signal);
          continue;
        }
        const connection = new AbortController();
        const abort = () => connection.abort();
        const ttl = setTimeout(abort,125_000);
        signal.addEventListener("abort",abort,{once:true});
        let last = performance.now();
        try {
          const response = await fetch("/api/v1"+path+"/live",{
            method:"POST", credentials:"same-origin", mode:"same-origin", redirect:"error", cache:"no-store",
            headers:{"Content-Type":"application/json","Accept":"text/event-stream","x-request-id":gameRequestId()},
            body:JSON.stringify({...body(),intervalMs}), signal:connection.signal,
          });
          if (!response.ok || !response.headers.get("content-type")?.startsWith("text/event-stream")) {
            throw new Error("Unavailable");
          }
          if (!response.body?.getReader) streaming = false;
          else await readEvents50(response.body, data => {
            last = performance.now();
            if (!signal.aborted && !document.hidden) deliver(data);
          },connection.signal);
        } finally {
          abort();
          clearTimeout(ttl);
          signal.removeEventListener("abort",abort);
        }
        // Rotate the connection on expiry without an immediate extra read.
        await pause(Math.max(1000, intervalMs - (performance.now()-last)),signal);
      }
    } catch (error) {
      if (!signal.aborted) {
        const code = (error as {response?:{status?:number}})?.response?.status;
        if (intervalMs || code === 409 || code === 401) changed();
        deliver(null);
      }
    }
  };
}
