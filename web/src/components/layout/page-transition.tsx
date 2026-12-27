import { useLayoutEffect, useRef, type PropsWithChildren } from "react";

// Preserve the route tree, scroll container and sticky/fixed elements. No
// waiting for exit, transform, remount or animation during first paint.
export function PageTransition({ children, path, wide = false }: PropsWithChildren<{ path?: string; wide?: boolean }>) {
  const view = useRef<HTMLDivElement>(null);
  const previous = useRef(path);
  useLayoutEffect(() => {
    if (previous.current === path) return;
    previous.current = path;
    const mode = document.documentElement.getAttribute("data-motion-routes");
    if (mode !== "soft" && mode !== "expressive") return;
    const query = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (document.hidden || query?.matches) return;
    const animation = view.current?.animate?.(
      [{ opacity: mode === "soft" ? 0.84 : 0.66 }, { opacity: 1 }],
      { duration: mode === "soft" ? 130 : 200, easing: "ease-out" },
    );
    const cancel = () => animation?.cancel();
    query?.addEventListener?.("change", cancel);
    return () => {
      query?.removeEventListener?.("change", cancel);
      cancel();
    };
  }, [path]);
  return (
    <div ref={view} className={wide ? "mx-auto w-full max-w-[46rem] px-2" : "h-full"}>
      {children}
    </div>
  );
}
