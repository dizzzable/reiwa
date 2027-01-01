import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { parseMarkup } from "./markup";
import { acquireRuntime, releaseRuntime, safeRoute70, platformBridge, playTone, preferences, readMove, snapshot, type RuntimeProps } from "./bridge";

// Telegram overlays its own controls in addition to the system inset.
const viewport = "var(--brand-bg-primary,var(--background,Canvas))";
const button = "min-h-11 flex-[1_1_9rem] rounded-[var(--radius-pill,1rem)] border border-[var(--color-border-soft,var(--border,currentColor))] bg-[var(--color-surface-high,var(--muted,transparent))] px-3 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 motion-safe:transition-colors disabled:opacity-50";
const launch = "min-h-11 rounded-[var(--radius-pill,1rem)] bg-[var(--brand-primary,var(--primary,Highlight))] px-4 py-2 text-sm font-semibold text-[color:var(--brand-primary-fg,var(--primary-foreground,HighlightText))] focus-visible:outline-2 focus-visible:outline-offset-2 motion-safe:transition-opacity disabled:opacity-50";

function Guest({ props, audio, fail, elapsed, expanded, collapse }: {
  collapse: () => void;
  expanded: boolean;
  props: RuntimeProps;
  audio: AudioContext | null;
  fail: () => void;
  elapsed: () => number;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const channel = useRef<MessagePort | null>(null);
  const platformChannel = useRef<ReturnType<typeof platformBridge> | null>(null);
  const latest = useRef({props, audio, fail, elapsed, collapse});
  const [height, setHeight] = useState(220);
  const [ready, setReady] = useState(false);
  const alive = useRef(false);
  const deadline = useRef<number | null>(null);
  function close() {
    platformChannel.current?.close();
    platformChannel.current = null;
    if (deadline.current !== null) window.clearTimeout(deadline.current);
    channel.current?.postMessage({type:"stop"});
    channel.current?.close();
    channel.current = null;
  }
  function sync() {
    if (!frame.current || !channel.current) return;
    channel.current.postMessage({type:"state", value:{
      ...snapshot(latest.current.props, latest.current.elapsed()), ...preferences(frame.current), mediaEnabled: !!latest.current.audio,
    }});
  }
  useLayoutEffect(() => {
    latest.current = {props, audio, fail, elapsed, collapse};
    sync();
  }, [props, audio, fail, elapsed, collapse]);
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

  const { onReadyChange, receiptPortRef } = props;
  useLayoutEffect(() => {
    if (!ready || !receiptPortRef) return;
    receiptPortRef.current = ({form,state}) => {
      if (!alive.current || !latest.current.props.app.platform || document.hidden) return;
      channel.current?.postMessage({type:"receipt",value:{form,state}});
    };
    return () => { receiptPortRef.current = null; };
  },[receiptPortRef,ready]);
  useLayoutEffect(() => {
    if (!ready || !onReadyChange) return;
    onReadyChange(true);
    return () => onReadyChange(false);
  }, [ready, onReadyChange]);

  function connect() {
    const node = frame.current;
    if (!alive.current || !node?.contentWindow) return;
    // The sandbox origin is opaque. Send once directly to this frame's
    // WindowProxy and thereafter accept messages only on this private port.
    if (channel.current) return fail();
    const {port1, port2} = new MessageChannel();
    channel.current = port1;
    if (props.app.platform) platformChannel.current = platformBridge(port1, () => latest.current.props);
    port1.onmessage = ({data}) => {
      if (!alive.current || channel.current !== port1 || !data) return;
      const current = latest.current;
      if (data.type === "api" || data.type === "cancel") return platformChannel.current?.request(data);
      if (data.type === "failure") return current.fail();
      if (data.type === "escape") return current.collapse();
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
      const {html, css, js, width, height, surface, audio, platform} = props.app;
      const fullstack = platform?.fullstack === true;
      if (!js.trim() || new TextEncoder().encode(js).length > (fullstack ? 1048576 : 262144)) throw new RangeError();
      const dynamic = platform?.ui === "dom" || platform?.ui === "hybrid";
      const app = {...parseMarkup(html, css, dynamic, fullstack), js, width, height, surface, audio,
        ...(fullstack && {route:safeRoute70(props.initialRoute)}),
        ...(platform && {platform:{ui:platform.ui, fullstack, routes:platform.routes, readonly:platform.readonly}})};
      const initial = {...snapshot(props, elapsed()), ...preferences(node), mediaEnabled: !!audio};
      node.contentWindow.postMessage({type:"runtime40", app, initial}, "*", [port2]);
    } catch { fail(); }
  }
  const ru = props.locale === "ru";
  const screen = props.application ?? props.app.platform?.ui === "dom";
  return <>
    {!ready && <span role="status">{screen ? (ru ? "Загрузка…" : "Loading…") : (ru ? "Запускаем игру…" : "Starting game…")}</span>}
    <iframe ref={frame} sandbox="allow-scripts" referrerPolicy="no-referrer" src="/runtime40.html"
      title={screen ? (ru ? "Изолированный интерфейс" : "Sandboxed interface") :
        (ru ? "Игра в изолированном окне" : "Sandboxed game")} onLoad={connect} onError={fail}
      style={{width:"100%", height:expanded ? "100%" : height, border:0, borderRadius:"var(--radius-card,1rem)", display:"block"}} />
  </>;
}

export default function Runtime40(props: RuntimeProps) {
  const ru = props.locale === "ru";
  const screen = props.application ?? props.app.platform?.ui === "dom";
  const immersive = props.app.platform?.fullstack === true;
  const dialog = useRef<HTMLDialogElement>(null);
  const [expanded, setExpanded] = useState(false);
  function expand(next: boolean) {
    // Preserve the same frame and worker. Only the trusted toolbar can
    // enter the browser's modal top layer, never the guest.
    const host = dialog.current;
    if (!host || typeof host.showModal !== "function") return;
    if (next) {
      host.removeAttribute("open");
      try { host.showModal(); } catch { host.setAttribute("open", ""); return; }
    } else {
      host.close();
      host.setAttribute("open", "");
    }
    setExpanded(next);
  }
  const [phase, setPhase] = useState<"off" | "playing" | "error" | "busy">("off");
  const [reservation] = useState(() => Symbol());
  useLayoutEffect(() => () => releaseRuntime(reservation), [reservation]);
  function start() {
    if (!props.locked && !document.hidden) setPhase(acquireRuntime(reservation) ? "playing" : "busy");
  }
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
      if (document.hidden) { releaseRuntime(reservation); setExpanded(false); setPhase("off"); setSound(null); }
    };
    document.addEventListener("visibilitychange", hide);
    return () => document.removeEventListener("visibilitychange", hide);
  }, [reservation]);
  useEffect(() => () => { if (sound) void sound.close().catch(() => undefined); }, [sound]);
  function stop(failed = false) {
    releaseRuntime(reservation);
    setExpanded(false);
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
  // A move may lead to the trusted confirmation surface outside the modal.
  const playing = expanded && props.onMove ? {...props, onMove:(index:number, values:number[]) => {
    if (props.paidMoves?.includes(index)) expand(false);
    props.onMove?.(index, values);
  }} : props;
  const content = <>
    <div className="flex flex-wrap items-stretch gap-2">
      <button type="button" className={button} onClick={() => stop()}>{screen ?
        (ru ? "Закрыть приложение" : "Close app") : (ru ? "Остановить игру" : "Stop game")}</button>
      {immersive && typeof HTMLDialogElement !== "undefined" && typeof HTMLDialogElement.prototype.showModal === "function" &&
        <button type="button" className={button} aria-pressed={expanded}
          onClick={() => expand(!expanded)}>{expanded ? (ru ? "Свернуть" : "Exit full screen") :
            (ru ? "На весь экран" : "Full screen")}</button>}
      {props.app.audio && typeof AudioContext !== "undefined" &&
        <button type="button" className={button} aria-pressed={!!sound} onClick={toggleSound}>
          {sound ? (ru ? "Выключить звук" : "Mute") : (ru ? "Включить звук" : "Enable sound")}
        </button>}
    </div>
    <Guest props={playing} audio={sound} fail={() => stop(true)} elapsed={elapsed} expanded={expanded} collapse={() => { if (expanded) expand(false); }} />
  </>;
  return <section className="grid min-w-0 gap-3" aria-label={screen ?
    (ru ? "Приложение плагина" : "Plugin app") : (ru ? "Игра плагина" : "Plugin game")}>
    {phase === "busy" && <p role="status" className="text-sm">{ru
      ? "Уже запущены два приложения. Закройте одно из них и повторите запуск."
      : "Two apps are already running. Close one and try again."}</p>}
    {phase === "error" && <p role="alert" className="text-sm">{screen ?
      (ru ? "Плагин не отвечает. Повторите запуск." : "The plugin stopped responding. Try again.") : ru
      ? "Игра не отвечает или не поддерживается браузером. Попробуйте ещё раз."
      : "Game stopped responding or is unsupported by this browser. Try again."}</p>}
    {phase !== "playing" ?
      <button type="button" className={launch} disabled={props.locked}
        onClick={start}>{screen ? (ru ? "Открыть приложение" : "Open app") :
          (ru ? "Запустить игру" : "Launch game")}</button> :
      !immersive ? content :
      <dialog ref={dialog} open aria-label={ru ? "Приложение плагина" : "Plugin app"}
        onCancel={event => { event.preventDefault(); expand(false); }}
        className="m-0 grid w-full min-w-0 gap-3 border-0 text-inherit"
        style={expanded ? {
          position:"fixed", inset:0, width:"100%", height:"100%", maxWidth:"100%", maxHeight:"100%",
          gridTemplateRows:"auto minmax(0,1fr)", background:"linear-gradient(" + viewport + "," + viewport + "),Canvas",
          padding:"max(.75rem,var(--app-safe-top,env(safe-area-inset-top,0px))) max(.75rem,env(safe-area-inset-right,0px)) max(.75rem,env(safe-area-inset-bottom,0px)) max(.75rem,env(safe-area-inset-left,0px))",
        } : {position:"static", background:"transparent", padding:0, maxWidth:"100%"}}>
        {content}
      </dialog>}
  </section>;
}
