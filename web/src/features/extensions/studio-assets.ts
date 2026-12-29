import { useEffect, useState } from 'react'
import { fetchAsset } from './asset-client'
import { fontAsset, imageAsset, type StudioApp } from './studio'

export type AssetSource = {
  scope?: { id: string; revision?: number; slot: string }
  assetFiles?: ReadonlyMap<string, Blob>
  preview?: boolean
}

type Assets = { images: ReadonlyMap<string, string>; font?: string }
const empty: Assets = { images: new Map() }
let serial = 0

// Only in-view screens are retained. The host owns the URLs and FontFace,
// never shares them between users and discards them on a revision change.
export function useStudioAssets({ scope, assetFiles, preview }: AssetSource, app: StudioApp, page: number, modal?: number) {
  const paths = new Set<string>()
  const font = app.theme?.fontAsset
  if (font) paths.add(font)
  if (app.theme?.backgroundAsset) paths.add(app.theme.backgroundAsset)
  for (const index of [page, modal]) {
    if (index === undefined) continue
    for (const node of app.pages[index]?.items ?? []) {
      if (node.type === 'image') paths.add(node.asset)
      if (node.iconAsset) paths.add(node.iconAsset)
    }
  }
  const id = scope?.id
  const slot = scope?.slot
  const revision = scope?.revision
  const list = JSON.stringify([...paths])
  const key = JSON.stringify([id, slot, revision, preview, list])
  const [result, setResult] = useState<{ key: string; files?: ReadonlyMap<string, Blob>; value: Assets }>()
  useEffect(() => {
    if (list === '[]' || (preview ? !assetFiles : !id || !slot || !revision)) return
    const queue = JSON.parse(list) as string[]
    const controller = new AbortController()
    const { signal } = controller
    const images = new Map<string, string>()
    let face: FontFace | undefined
    let name: string | undefined
    async function consume() {
      while (queue.length && !signal.aborted) {
        const path = queue.shift()!
        if (!(path === font ? fontAsset : imageAsset).safeParse(path).success) continue
        try {
          const blob = preview ? assetFiles?.get(path) : id && revision && slot
            ? await fetchAsset({ id, revision, slot }, path, signal) : undefined
          if (!blob?.size || signal.aborted) continue
          if (path === font) {
            if (blob.size > 1048576 || blob.type !== 'font/woff2' || typeof FontFace !== 'function' || !document.fonts) continue
            const family = 'rzx_font_' + (++serial)
            const loaded = await new FontFace(family, await blob.arrayBuffer()).load()
            if (signal.aborted) return
            document.fonts.add(loaded)
            face = loaded
            name = family
          } else {
            if (blob.size > 8 * 1024 * 1024 || !['image/png', 'image/jpeg', 'image/webp'].includes(blob.type)) continue
            images.set(path, URL.createObjectURL(blob))
          }
          setResult({ key, files: assetFiles, value: { images: new Map(images), font: name } })
        } catch { /* The built-in text, icon or theme remains usable. */ }
      }
    }
    void consume()
    void consume()
    const deadline = setTimeout(() => controller.abort(), 20_000)
    return () => {
      controller.abort()
      clearTimeout(deadline)
      images.forEach(url => URL.revokeObjectURL(url))
      if (face) document.fonts.delete(face)
    }
  }, [assetFiles, font, id, key, list, preview, revision, slot])
  return result?.key === key && result.files === assetFiles ? result.value : empty
}
