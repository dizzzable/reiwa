/** A missing or revoked right must hide a previously cached response. */
export function readFailureStatus(error: unknown): number | undefined {
  if (!error || typeof error !== "object") return undefined;
  const e = error as { response?: { status?: unknown }; status?: unknown };
  const status = e.response?.status ?? e.status;
  return typeof status === "number" ? status : undefined;
}

export function isReadDenied(error: unknown): boolean {
  const status = readFailureStatus(error);
  return status === 401 || status === 403;
}
