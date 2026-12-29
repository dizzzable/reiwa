// Private resources use the current same-origin session. Guest decorations
// never send the page query, credentials, or a subscriber identity.
export async function fetchAsset(scope: { id: string; revision: number; slot: string }, path: string, signal: AbortSignal) {
  const { id, revision, slot } = scope
  const query = new URLSearchParams({ id, revision: String(revision), slot, path })
  const response = await fetch('/api/v1/me/extension-assets?' + query, {
    signal, credentials: 'same-origin', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer',
  })
  if (!response.ok) throw new Error('Resource unavailable')
  return response.blob()
}
