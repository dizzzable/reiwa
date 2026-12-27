import { useLayoutEffect, useRef } from "react";

/** Long-lived listeners should only see the last committed render. */
export function useCommittedRef<T>(value: T) {
  const ref = useRef(value);
  useLayoutEffect(() => {
    ref.current = value;
  }, [value]);
  return ref;
}
