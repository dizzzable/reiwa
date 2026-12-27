const motionProps = new Set(["initial", "animate", "exit", "transition", "whileTap", "whileHover", "layout"]);

/** Keep the DOM props, including event handlers and accessibility attributes. */
export function motionDomProps(props: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(props).filter(([key]) => !motionProps.has(key)));
}
