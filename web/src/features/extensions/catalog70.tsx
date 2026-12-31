import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { CatalogItem } from '@/lib/api-client/catalog70'
import { useCatalog70 } from './catalog-query'

const step = 'min-h-11 rounded-[var(--radius-pill)] border border-(--color-border-soft) px-4 py-2 text-sm text-(--brand-foreground) disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-(--brand-primary)'

export function CatalogPages<T>({ items, render }: { items: T[]; render: (item:T) => ReactNode }) {
  const { i18n } = useTranslation()
  const ru = i18n.language.startsWith('ru')
  const [offset,setOffset] = useState(0)
  const pages = Math.ceil(items.length/4)
  const index = Math.min(offset, Math.max(0, pages-1))
  return <>
    {items.slice(index*4,index*4+4).map(render)}
    {pages>1 && <nav aria-label={ru ? 'Страницы приложений' : 'App pages'}
      className="mb-4 flex flex-wrap items-center justify-between gap-2">
      <button type="button" className={step} disabled={index===0} onClick={() => setOffset(index-1)}>
        {ru ? 'Назад' : 'Previous'}
      </button>
      <span className="tabular-nums text-sm text-(--brand-muted-foreground)" aria-live="polite">{index+1} / {pages}</span>
      <button type="button" className={step} disabled={index+1>=pages} onClick={() => setOffset(index+1)}>
        {ru ? 'Далее' : 'Next'}
      </button>
    </nav>}
  </>
}

export function ProfileCatalog({preferred,render}:{preferred?:string; render:(item:CatalogItem,linked:boolean)=>ReactNode}) {
  const {i18n}=useTranslation()
  const ru=i18n.language.startsWith('ru')
  const items=useCatalog70(true)?.filter(item=>item.places.includes('profile'))
  const [selected,select] = useState<string>()
  if (!items?.length) return null
  const key=(item:CatalogItem)=> item.id + '.' + item.revision
  const target=items.find(item=>key(item)===preferred)
  if (target) items.unshift(...items.splice(items.indexOf(target),1))
  return <section className="mb-5 grid min-w-0 gap-3" aria-label={ru ? 'Каталог приложений' : 'App catalog'}>
    <h2 className="text-sm font-semibold text-(--brand-foreground)">{ru ? 'Приложения' : 'Apps'} · {items.length}</h2>
    <CatalogPages key={preferred} items={items} render={item=>{
      const active=selected===key(item)
      return <section key={key(item)} className="min-w-0 rounded-[var(--radius-card)] border border-(--color-border-soft) bg-(--color-surface)">
        <button type="button" className="flex min-h-12 w-full items-center justify-between gap-3 px-4 py-3 text-start focus-visible:outline-2 focus-visible:outline-(--brand-primary)"
          aria-expanded={active} onClick={()=>select(active ? undefined : key(item))}>
          <bdi className="min-w-0 text-sm font-medium [overflow-wrap:anywhere]">{item.title[ru?'ru':'en']}</bdi>
          <span className="shrink-0 rounded-[var(--radius-pill)] bg-(--brand-primary) px-3 py-2 text-sm text-(--brand-primary-fg)">
            {active ? (ru ? 'Свернуть' : 'Collapse') : (ru ? 'Открыть' : 'Open')}
          </span>
        </button>
        {active && <div className="px-2">{render(item,item===target)}</div>}
      </section>
    }} />
  </section>
}
