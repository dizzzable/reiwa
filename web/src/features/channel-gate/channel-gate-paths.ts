import { matchPath } from "react-router";

const CHANNEL_GATE_EXEMPT_PATHS: readonly string[] = [
  "/",
  "/tma",
  "/bootstrap",
  "/payment-return",
  "/legal",
  "/recover",
  "/recover/subscription",
  "/reset-password",
];

/** Matched the way the router matches: whole path, trailing slash and case tolerated. */
export function isChannelGateExemptPath(pathname: string): boolean {
  return CHANNEL_GATE_EXEMPT_PATHS.some((path) => matchPath({ path, end: true }, pathname) !== null);
}
