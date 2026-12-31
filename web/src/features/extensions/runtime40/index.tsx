import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { parseMarkup } from "./markup";
import { playTone, preferences, readMove, snapshot, type RuntimeProps } from "./bridge";

const button = "min-h-11 flex-[1_1_9rem] rounded-[var(--radius-pill,1rem)] border border-[var(--color-border-soft,var(--border,currentColor))] bg-[var(--color-surface-high,var(--muted,transparent))] px-3 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 motion-safe:transition-colors disabled:opacity-50";
const launch = "min-h-11 rounded-[var(--radius-pill,1rem)] bg-[var(--brand-primary,var(--primary,Highlight))] px-4 py-2 text-sm font-semibold text-[color:var(--brand-primary-fg,var(--primary-foreground,HighlightText))] focus-visible:outline-2 focus-visible:outline-offset-2 motion-safe:transition-opacity disabled:opacity-50";

function Guest({ props, audio, fail, elapsed }: {
  props: RuntimeProps;
  audio: AudioContext | null;
  fail: () => void;
  elapsed: () => number;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const channel = useRef<MessagePort | null>(null);
  const latest = useRef({props, audio, fail, elapsed});
  const [height, setHeight] = useState(220);
  const [ready, setReady] = useState(false);
  const alive = useRef(false);
  const deadline = useRef<number | null>(null);
  function close() {
    if (deadline.current !== null) window.clearTimeout(deadline.current);
    channel.current?.postMessage({type:"stop"});
    channel.current?.close();
    channel.current = null;
  }
  function sync() {
    if (!frame.current || !channel.current) return;
    channel.current.postMessage({type:"state", value:{
      ...snapshot(latest.current.props, latest.current.elapsed()), ...preferences(frame.current),
    }});
  }
  useLayoutEffect(() => {
    latest.current = {props, audio, fail, elapsed};
    sync();
  }, [props, audio, fail, elapsed]);
  useLayoutEffect(() => {
    alive.current = true;
    deadline.current = window.setTimeout(() => latest.current.fail(), 10_000);
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    media.addEventListener("change", sync);
    const observer = new MutationObserver(sync);
    for (const root of [document.documentElement, document.body]) observer.observe(root, {
      attributes:true, attributeFilter:["style", "class", "data-theme", "data-mode"],
    });
    return () => {
      alive.current = false;
      observer.disconnect();
      media.removeEventListener("change", sync);
      close();
    };
  }, []);

  function connect() {
    const node = frame.current;
    if (!alive.current || !node?.contentWindow) return;
    // The sandbox origin is opaque. Send once directly to this frame's
    // WindowProxy and thereafter accept messages only on this private port.
    if (channel.current) return fail();
    const {port1, port2} = new MessageChannel();
    channel.current = port1;
    port1.onmessage = ({data}) => {
      if (!alive.current || channel.current !== port1 || !data) return;
      const current = latest.current;
      if (data.type === "failure") return current.fail();
      if (data.type === "ready") {
        if (deadline.current !== null) window.clearTimeout(deadline.current);
        setReady(true);
      }
      if (data.type === "height" && Number.isSafeInteger(data.height)) {
        setHeight(Math.max(100, Math.min(1280, data.height)));
      }
      if (data.type === "sound" && current.audio && current.props.app.audio) {
        playTone(current.audio, data.hz, data.ms);
      }
      if (data.type === "move" && !document.hidden) {
        const command = readMove(data, current.props);
        if (command) current.props.onMove?.(command.index, command.values);
      }
    };
    port1.onmessageerror = fail;
    try {
      const {html, css, js, width, height, surface, audio} = props.app;
      if (!js.trim() || js.length > 262144) throw new RangeError();
      const app = {...parseMarkup(html, css), js, width, height, surface, audio};
      const initial = {...snapshot(props, elapsed()), ...preferences(node)};
      node.contentWindow.postMessage({type:"runtime40", app, initial}, "*", [port2]);
    } catch { fail(); }
  }
  const ru = props.locale === "ru";
  return <>
    {!ready && <span role="status">{ru ? "Запускаем игру…" : "Starting game…"}</span>}
    <iframe ref={frame} sandbox="allow-scripts" referrerPolicy="no-referrer" src="/runtime40.html"
      title={ru ? "Игра в изолированном окне" : "Sandboxed game"} onLoad={connect} onError={fail}
      style={{width:"100%", height, border:0, borderRadius:"var(--radius-card,1rem)", display:"block"}} />
  </>;
}

export default function Runtime40(props: RuntimeProps) {
  const ru = props.locale === "ru";
  const [phase, setPhase] = useState<"off" | "playing" | "error">("off");
  const [sound, setSound] = useState<AudioContext | null>(null);
  const sample = useRef<{time?: number; received?: number; at: number} | null>(null);
  function elapsed() {
    // Extrapolate between server snapshots even when the frame is
    // relaunched or a theme update arrives during a round.
    const time = props.app.serverNow;
    const received = props.receivedAt;
    if (!sample.current || time !== sample.current.time || received !== sample.current.received) {
      const age = received ? Math.max(0, Date.now() - received) : 0;
      sample.current = {time, received, at: performance.now() - age};
    }
    return performance.now() - sample.current.at;
  }
  useEffect(() => {
    const hide = () => {
      if (document.hidden) { setPhase("off"); setSound(null); }
    };
    document.addEventListener("visibilitychange", hide);
    return () => document.removeEventListener("visibilitychange", hide);
  }, []);
  useEffect(() => () => { if (sound) void sound.close().catch(() => undefined); }, [sound]);
  function stop(failed = false) {
    setSound(null);
    setPhase(failed ? "error" : "off");
  }
  function toggleSound() {
    if (sound) { setSound(null); return; }
    try {
      const context = new AudioContext();
      setSound(context);
      void context.resume().catch(() => setSound(current => current === context ? null : current));
    } catch { setSound(null); }
  }
  if (!props.app.js) return null;
  return <section className="grid min-w-0 gap-3" aria-label={ru ? "Игра плагина" : "Plugin game"}>
    {phase === "error" && <p role="alert" className="text-sm">{ru
      ? "Игра не отвечает или не поддерживается браузером. Попробуйте ещё раз."
      : "Game stopped responding or is unsupported by this browser. Try again."}</p>}
    {phase !== "playing" ?
      <button type="button" className={launch} disabled={props.locked}
        onClick={() => setPhase("playing")}>{ru ? "Запустить игру" : "Launch game"}</button> :
      <>
        <div className="flex flex-wrap items-stretch gap-2">
          <button type="button" className={button} onClick={() => stop()}>{ru ? "Остановить игру" : "Stop game"}</button>
          {props.app.audio && typeof AudioContext !== "undefined" &&
            <button type="button" className={button} aria-pressed={!!sound} onClick={toggleSound}>
              {sound ? (ru ? "Выключить звук" : "Mute") : (ru ? "Включить звук" : "Enable sound")}
            </button>}
        </div>
        <Guest props={props} audio={sound} fail={() => stop(true)} elapsed={elapsed} />
      </>}
  </section>;
}
