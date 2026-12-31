import { useId, useState, type ReactNode } from 'react'
import { Search, Star, X } from 'lucide-react'
import { targetKey, useFavorites80 } from './favorites80'
import { useTranslation } from 'react-i18next'
import type { CatalogItem } from '@/lib/api-client/catalog70'
import { useCatalog70 } from './catalog-query'

const step = 'min-h-11 rounded-[var(--radius-pill)] border border-(--color-border-soft) px-4 py-2 text-sm text-(--brand-foreground) disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-(--brand-primary)'

export function CatalogPages<T>({ items, render, onTurn }: {
  items:T[]; render:(item:T) => ReactNode; onTurn?:()=>void
}) {
  const { i18n } = useTranslation()
  const ru = i18n.language.startsWith('ru')
  const [offset,setOffset] = useState(0)
  const pages = Math.ceil(items.length/4)
  const index = Math.min(offset, Math.max(0, pages-1))
  function turn(next:number) {
    onTurn?.()
    setOffset(next)
  }
  return <>
    {items.slice(index*4,index*4+4).map(render)}
    {pages>1 && <nav aria-label={ru ? 'Страницы приложений' : 'App pages'}
      className="mb-4 flex flex-wrap items-center justify-between gap-2">
      <button type="button" className={step} disabled={index===0} onClick={() => turn(index-1)}>
        {ru ? 'Назад' : 'Previous'}
      </button>
      <span className="tabular-nums text-sm text-(--brand-muted-foreground)" aria-live="polite">{index+1} / {pages}</span>
      <button type="button" className={step} disabled={index+1>=pages} onClick={() => turn(index+1)}>
        {ru ? 'Далее' : 'Next'}
      </button>
    </nav>}
  </>
}

function normalize(value:string) {
  return value.normalize('NFKC').toLowerCase().replaceAll('ё','е').trim()
}

export function ProfileCatalog({accountId,preferred,render}:{accountId?:string; preferred?:string; render:(item:CatalogItem,linked:boolean)=>ReactNode}) {
  const {i18n}=useTranslation()
  const ru=i18n.language.startsWith('ru')
  const t=(r:string,en:string)=>ru?r:en
  const prefix=useId()
  const items=useCatalog70(true)?.filter(item=>item.places.includes('profile'))
  const saved=useFavorites80(accountId,items)
  const [selected,select] = useState<string>()
  const [search, setSearch] = useState('')
  const [starred, setStarred] = useState(false)
  const onlySaved=starred && saved.supported
  const term=normalize(search)
  const matches=items?.filter(item=>
    (!onlySaved || saved.favorites.has(targetKey(item))) &&
    (!term || [item.title.ru,item.title.en].some(title=>normalize(title).includes(term))))
  // A return to a page or a previously missing listing must not fetch
  // another program until the account explicitly opens that card again.
  if (selected && !matches?.some(item=>targetKey(item)===selected)) select(undefined)
  if (!items?.length || !matches) return null
  const target=matches.find(item=>targetKey(item)===preferred)
  if (target) matches.unshift(...matches.splice(matches.indexOf(target),1))
  const clear=()=>{setSearch(''); setStarred(false); select(undefined)}
  return <section className="mb-5 grid min-w-0 gap-3" aria-label={t('Каталог приложений','App catalog')}>
    <header className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-sm font-semibold text-(--brand-foreground)" aria-live="polite">
        {t('Приложения','Apps')} · {matches.length}{(term || onlySaved) && ' / ' + items.length}
      </h2>
      {saved.supported && <button type="button" className={step+' inline-flex items-center gap-2 aria-pressed:bg-(--color-surface-high)'}
        aria-pressed={onlySaved} onClick={()=>{setStarred(!onlySaved); select(undefined)}}>
        <Star aria-hidden className="size-4" fill={onlySaved?'currentColor':'none'}/>
        {t('Избранное','Favorites')} · {saved.favorites.size}
      </button>}
    </header>
    {(items.length>1 || search) && <div className="flex items-center rounded-[var(--radius-card)] border border-(--color-border-soft) bg-(--color-surface) focus-within:outline-2 focus-within:outline-(--brand-primary)">
      <Search className="ms-3 size-4 shrink-0 text-(--brand-muted-foreground)" aria-hidden/>
      <input type="search" className="min-h-11 w-full min-w-0 bg-transparent px-3 text-base text-(--brand-foreground) outline-none"
        placeholder={t('Найти приложение','Find an app')} aria-label={t('Поиск по названию','Search app titles')}
        autoComplete="off" maxLength={128} value={search}
        onChange={event=>{setSearch(event.target.value);select(undefined)}} />
      {search && <button type="button" className="grid size-11 shrink-0 place-items-center rounded-[var(--radius-pill)] text-(--brand-foreground)"
        aria-label={t('Очистить поиск','Clear search')} onClick={()=>setSearch('')}><X aria-hidden className="size-4"/></button>}
    </div>}
    {saved.failed && <div role="status" className="flex flex-wrap items-center justify-between gap-2 text-sm text-(--brand-muted-foreground)">
      {t('Не удалось обновить избранное.','Could not update favorites.')}
      <button type="button" className={step} onClick={saved.retry}>{t('Обновить','Refresh')}</button>
    </div>}
    {!matches.length && <div role="status" className="grid justify-items-center gap-3 py-5 text-sm text-(--brand-muted-foreground)">
      {onlySaved && !term ? t('Нажмите звезду рядом с приложением, чтобы добавить его сюда.','Use the star beside an app to add it here.') :
        t('По запросу ничего не найдено.','No matching apps.')}
      <button type="button" className={step} onClick={clear}>{t('Все приложения','All apps')}</button>
    </div>}
    <CatalogPages key={JSON.stringify([preferred,term,onlySaved])} items={matches} onTurn={()=>select(undefined)} render={item=>{
      const key=targetKey(item)
      const active=selected===key
      const favorite=saved.favorites.has(key)
      const titleId=prefix+'-'+item.id
      return <section key={key} className="min-w-0 rounded-[var(--radius-card)] border border-(--color-border-soft) bg-(--color-surface)">
        <div className="flex min-w-0 items-center">
          <button type="button" className="flex min-h-12 min-w-0 flex-1 items-center justify-between gap-2 px-3 py-3 text-start focus-visible:outline-2 focus-visible:outline-(--brand-primary)"
            aria-expanded={active} onClick={()=>select(active ? undefined : key)}>
            <bdi id={titleId} className="min-w-0 text-sm font-medium [overflow-wrap:anywhere]">{item.title[ru?'ru':'en']}</bdi>
            <span className="shrink-0 rounded-[var(--radius-pill)] bg-(--brand-primary) px-3 py-2 text-sm text-(--brand-primary-fg)">
              {active ? t('Свернуть','Collapse') : t('Открыть','Open')}
            </span>
          </button>
          {saved.supported && <button type="button" aria-pressed={favorite} aria-describedby={titleId}
            aria-label={favorite ? t('Удалить из избранного','Remove from favorites') : t('Добавить в избранное','Add to favorites')}
            disabled={saved.pending} onClick={()=>void saved.toggle(item)}
            className="me-1 grid size-11 shrink-0 place-items-center rounded-[var(--radius-pill)] text-(--brand-muted-foreground) focus-visible:outline-2 focus-visible:outline-(--brand-primary) motion-safe:transition-colors disabled:opacity-50 aria-pressed:text-(--brand-ink-text)">
            <Star className="size-5" aria-hidden fill={favorite?'currentColor':'none'}/>
          </button>}
        </div>
        {active && <div className="px-2">{render(item,item===target)}</div>}
      </section>
    }} />
  </section>
}
