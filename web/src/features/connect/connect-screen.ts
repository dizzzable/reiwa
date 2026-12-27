import { readCatalog, readConnectScreenMode } from './connect-catalog'

/** The screen a catalog payload asks for; `page` for anything the walk could not be built from. */
export function connectScreenFor(payload: unknown, view: string | null): 'page' | 'wizard' {
  if (view === 'page') return 'page'
  return readConnectScreenMode(payload) === 'interactive' && readCatalog(payload) !== null ? 'wizard' : 'page'
}
