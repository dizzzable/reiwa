// Entry pages have no session. Use only a fixed guest route, never the API
// client's auth interceptors or storage shared with an authenticated page.
export function watchEntryLayout(screen: 'login' | 'register', apply: (raw: unknown, filled: boolean) => void) {
  let pending: AbortController | undefined
  let timeout: ReturnType<typeof setTimeout>
  let timer: ReturnType<typeof setTimeout>
  let lastRead = -Infinity
  let lastInteraction = -Infinity
  let away = false

  function filled() {
    return Array.from(document.querySelectorAll<HTMLInputElement>('[data-entry-card] input:not([type=hidden])'))
      .some(field => field.type === 'checkbox' || field.type === 'radio'
        ? field.checked !== field.defaultChecked : field.value.length > 0)
  }

  function busy() {
    // Desktop autofocus and prefilled credentials alone aren't gestures.
    // Keep these forms expanded, but never block their initial layout.
    return lastInteraction !== -Infinity && (performance.now() - lastInteraction < 1500 ||
      document.activeElement?.closest('[data-entry-card]') || filled())
  }

  function pause() {
    clearTimeout(timer)
    clearTimeout(timeout)
    pending?.abort()
    pending = undefined
  }

  function check() {
    if (away || document.hidden || !navigator.onLine || pending) return
    clearTimeout(timer)
    if (busy()) {
      timer = setTimeout(check, 10_000)
      return
    }
    const remaining = lastRead + 5_000 - performance.now()
    if (remaining > 0) {
      timer = setTimeout(check, remaining)
      return
    }
    lastRead = performance.now()
    const controller = new AbortController()
    pending = controller
    const finish = (raw: unknown, delay: number) => {
      if (pending !== controller) return
      pending = undefined
      clearTimeout(timeout)
      timer = setTimeout(check, delay)
      if (!busy()) apply(raw, filled())
    }
    timeout = setTimeout(() => {
      controller.abort()
      finish(null, 30_000)
    }, 1500)
    void fetch('/api/v1/extension-entry/cabinet.' + screen, {
      signal: controller.signal, credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer',
    }).then(async response => {
      const state = response.headers?.get('x-reiwa-placements')
      if (response.status === 404 || state === 'off') return finish([], 60_000)
      finish(response.ok && state !== 'unavailable' ? await response.json() : null, 30_000)
    }).catch(() => finish(null, 30_000))
  }

  function interact(event: Event) {
    // Switching back to the operator's window with Ctrl+Tab or Alt+Tab
    // must not pin an untouched, auto-focused desktop form indefinitely.
    if (event instanceof KeyboardEvent && (event.ctrlKey || event.metaKey || event.altKey ||
      ['Shift', 'Control', 'Alt', 'Meta'].includes(event.key))) return
    if (event.target instanceof Element && !event.target.closest('[data-entry-card]')) return
    lastInteraction = performance.now()
    if (pending) {
      pause()
      timer = setTimeout(check, 10_000)
    }
  }
  function visibility() {
    if (document.hidden) pause()
    else check()
  }
  function leave() { away = true; pause() }
  function resume(event: PageTransitionEvent) {
    if (!away && !event.persisted) return
    away = false
    check()
  }
  const events = new AbortController()
  const { signal } = events
  for (const name of ['keydown', 'pointerdown', 'beforeinput', 'paste', 'compositionstart']) {
    window.addEventListener(name, interact, { signal, capture: true })
  }
  document.addEventListener('visibilitychange', visibility, { signal })
  window.addEventListener('pagehide', leave, { signal })
  window.addEventListener('pageshow', resume, { signal })
  window.addEventListener('offline', pause, { signal })
  window.addEventListener('online', check, { signal })
  window.addEventListener('focus', check, { signal })
  check()
  return () => { events.abort(); pause() }
}
