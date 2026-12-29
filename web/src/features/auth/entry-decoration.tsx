import { useEffect, useState } from 'react'

type Decoration = {
  slot: 'cabinet.login' | 'cabinet.register'
  revision: number
  sha256: string
  path: string
}

// Separate from the credentials and the form's layout. A missing resource
// must never move a control or delay the native sign-in flow.
export function EntryDecoration({ slot, revision, sha256, path }: Decoration) {
  const [image, show] = useState<{ key: string; url: string }>()
  const key = new URLSearchParams({ slot, revision: String(revision), sha256, path }).toString()
  useEffect(() => {
    if (!/^[a-f0-9]{64}$/.test(sha256) || !Number.isSafeInteger(revision) || revision <= 0 ||
        path.length > 180 || !/^assets\/(?:[A-Za-z0-9][A-Za-z0-9_-]{0,47}\/){0,3}[A-Za-z0-9][A-Za-z0-9_-]{0,47}\.(?:png|jpe?g|webp)$/.test(path)) return
    const controller = new AbortController()
    let url: string | undefined
    const timer = setTimeout(() => controller.abort(), 8000)
    void fetch('/api/v1/extension-entry-assets?' + key, {
      signal: controller.signal, credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer',
    }).then(async response => {
      if (!response.ok) return
      const blob = await response.blob()
      if (controller.signal.aborted || blob.size > 8388608 || !['image/png', 'image/jpeg', 'image/webp'].includes(blob.type)) return
      url = URL.createObjectURL(blob)
      show({ key, url })
    }).catch(() => undefined).finally(() => clearTimeout(timer))
    return () => {
      clearTimeout(timer)
      controller.abort()
      if (url) URL.revokeObjectURL(url)
    }
  }, [key, path, revision, sha256])
  return image?.key === key ? <img alt="" className="entry-decoration" decoding="async" src={image.url} /> : null
}
