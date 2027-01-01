// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { directory70 } from '@/lib/api-client/catalog70'
import { apiClient } from '@/lib/api-client/transport'
import { catalogItems } from '@/features/extensions/catalog-query'
import { ProfileCatalog } from '@/features/extensions/catalog70'
import { acquireRuntime, releaseRuntime, platformBridge, safeRoute70, snapshot, type RuntimeProps } from '@/features/extensions/runtime40/bridge'

vi.mock('react-i18next',()=>({useTranslation:()=>({i18n:{language:'en'}})}))
afterEach(()=>{ vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers() })
const item=(index:number)=>({
  id:'54cd745f-499c-49dd-a4e7-'+String(index).padStart(12,'0'),
  revision:2,title:{ru:'Путеводитель '+index,en:'Guide '+index},kind:'app',places:['profile','support'],
  sections:[{place:'support',position:'before',order:15,replace:false}],
})
const items=Array.from({length:24},(_,i)=>item(i))
it('accepts only a strict empty envelope without the catalog schema and validates all populated rows',async()=>{
  await expect(catalogItems({version:1,items:[]})).resolves.toEqual([])
  await expect(catalogItems({version:1,items})).resolves.toEqual(items)
  for(const payload of [null,{},[],{version:2,items:[]},{version:1,items:null},
    {version:1,items:[],extra:true},{version:1,items:[{...item(0),js:'unapproved'}]}]) {
    await expect(catalogItems(payload)).rejects.toThrow()
  }
})

it('projects only bounded metadata, screens and local routes',()=>{
  expect(directory70.parse({version:1,items}).items).toHaveLength(24)
  for(const invalid of [[...items,item(24)],[items[0],items[0]],[{...item(0),js:'unapproved'}],
    [{...item(0),places:['login']}],[{...item(0),sections:[]}]])
    expect(directory70.safeParse({version:1,items:invalid}).success).toBe(false)
  expect(safeRoute70('/help/android')).toBe('/help/android')
  for(const invalid of ['//host','/a//b','/../auth','/a?token','https://invalid.test','/x#hash','/'+'x'.repeat(96)])
    expect(safeRoute70(invalid)).toBe('/')
})

it('loads one selected item, paginates without loading programs and ignores a stale deep link', async()=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true)
  vi.useFakeTimers()
  const directory=vi.spyOn(apiClient,'request').mockResolvedValue({data:{version:1,items}})
  const render=vi.fn((row:{id:string},linked:boolean)=><b>{linked?'linked':row.id}</b>)
  const client=new QueryClient()
  const el=document.createElement('main')
  const root=createRoot(el)
  const show=async(preferred:string)=>{
    await act(async()=>root.render(<QueryClientProvider client={client}>
      <ProfileCatalog preferred={preferred} render={render}/></QueryClientProvider>))
    await act(async()=>vi.advanceTimersByTimeAsync(50).then(()=>undefined))
  }
  const hit=async(label:string)=>act(async()=>{
    const button=[...el.querySelectorAll('button')].find(e=>e.textContent?.includes(label))
    expect(button).toBeTruthy()
    button!.click()
  })
  try{
    await show(items[23].id+'.1')
    expect(el.textContent).not.toContain('Guide 23')
    await hit('Next')
    expect(el.textContent).toContain('2 / 6')
    expect(render).not.toHaveBeenCalled()
    await show(items[23].id+'.2')
    expect(render).not.toHaveBeenCalled()
    await hit('Guide 23')
    expect(el.textContent).toContain('linked')
    await hit('Next')
    await hit('Previous')
    expect(el.textContent).not.toContain('linked')
    await hit('Guide 23')
    directory.mockResolvedValue({data:{version:1,items:items.slice(0,23)}})
    await act(async()=>{ await client.invalidateQueries() })
    await act(async()=>vi.advanceTimersByTimeAsync(50).then(()=>undefined))
    expect(el.textContent).not.toContain('linked')
    directory.mockResolvedValue({data:{version:1,items}})
    await act(async()=>{ await client.invalidateQueries() })
    await act(async()=>vi.advanceTimersByTimeAsync(50).then(()=>undefined))
    expect(el.textContent).not.toContain('linked')
  }finally{ await act(async()=>root.unmount());client.clear() }
})

it('reserves two workers and three combined watch streams, releasing every slot once',()=>{
  const keys=[Symbol(),Symbol(),Symbol()]
  try {
    expect(keys.map(acquireRuntime)).toEqual([true,true,false])
    releaseRuntime(keys[0]); expect(acquireRuntime(keys[2])).toBe(true)
  } finally {keys.forEach(releaseRuntime)}
  const app={js:'',html:'',css:'',width:320,height:200,audio:false,surface:'2d' as const,inputs:[],
    platform:{fullstack:true as const,ui:'dom' as const,routes:['list'],readonly:['list'],shared:false,webhook:false}}
  const api=vi.fn(async (_call,signal:AbortSignal)=>new Promise<void>(resolve=>signal.addEventListener('abort',()=>resolve())))
  const props:RuntimeProps={app,locale:'en',state:[],remaining:1,locked:false,onPlatform:api}
  const create=()=>platformBridge({postMessage:vi.fn()} as unknown as MessagePort,()=>props)
  const a=create(), b=create()
  const cmd={type:'api',route:'list',args:[],intervalMs:8000,stamp:snapshot(props).stamp}
  try {
    a.request({...cmd,ticket:1});a.request({...cmd,ticket:2})
    b.request({...cmd,ticket:1});b.request({...cmd,ticket:2})
    expect(api).toHaveBeenCalledTimes(3)
    a.close();a.close();b.request({...cmd,ticket:3});expect(api).toHaveBeenCalledTimes(4)
  } finally {a.close();b.close()}
})

it('filters both locales and binds favorite state to account and generation without opening the guest', async()=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true)
  vi.useFakeTimers()
  const saved=new Map<string,{id:string;revision:number}[]>()
  const cards=[item(1),item(2),item(3)]
  let offline=false
  vi.spyOn(apiClient,'request').mockImplementation(async config=>{
    if(config.url==='/me/extension-catalog')return {data:{version:1,items:cards.map(row=>({...row}))}}
    const {accountId,id,revision,enabled,action}=config.data as {
      accountId:string; id:string; revision:number; enabled:boolean; action:string
    }
    if(offline) throw new Error('Status unavailable')
    if(action==='favorite') saved.set(accountId,enabled?[{id,revision}]:[])
    return {data:{accountId,items:saved.get(accountId)??[]}}
  })
  const client=new QueryClient()
  const el=document.createElement('main')
  const root=createRoot(el)
  const render=vi.fn(()=>null)
  const tick=async()=>act(async()=>vi.advanceTimersByTimeAsync(30).then(()=>undefined))
  const show=async(accountId:string)=>{
    await act(async()=>root.render(<QueryClientProvider client={client}>
      <ProfileCatalog key={accountId} accountId={accountId} render={render}/></QueryClientProvider>))
    await tick()
    await tick()
  }
  const add=()=>el.querySelector<HTMLButtonElement>('[aria-label="Add to favorites"]')!
  try{
    await show('a')
    const field=el.querySelector('input')!
    const enter=async(text:string)=>act(async()=>{
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')?.set?.call(field,text)
      field.dispatchEvent(new Event('input',{bubbles:true}))
    })
    await enter('ПУТЕВОДИТЕЛЬ 2')
    expect(el.textContent).not.toContain('Guide 1')
    expect(el.textContent).toContain('Guide 2')
    await act(async()=>add().click())
    await tick()
    expect(el.textContent).toContain('Favorites · 1')
    expect(saved.get('a')).toEqual([{id:cards[1].id,revision:2}])
    await show('b')
    expect(el.textContent).toContain('Favorites · 0')
    await show('a')
    expect(el.textContent).toContain('Favorites · 1')
    offline=true
    await act(async()=>{ await client.invalidateQueries() })
    await tick()
    expect(el.textContent).toContain('Could not update favorites')
    expect(el.textContent).not.toContain('Favorites · 1')
    expect(el.querySelector('[aria-label="Remove from favorites"]')).toBeNull()
    offline=false
    cards[1].revision++
    await act(async()=>{ await client.invalidateQueries() })
    await tick()
    expect(el.textContent).toContain('Favorites · 0')
    expect(render).not.toHaveBeenCalled()
  } finally {await act(async()=>root.unmount());client.clear()}
})

it('rechecks only a warming catalog, preserving deep links and stopping after three retries', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true)
  vi.useFakeTimers()
  const cold={data:{version:1,items:[]},headers:{'x-reiwa-catalog-warming':'1'}}
  const directory=vi.spyOn(apiClient,'request').mockResolvedValue(cold)
    .mockResolvedValueOnce(cold).mockResolvedValueOnce({data:{version:1,items}})
  const render=vi.fn((row:{id:string},linked:boolean)=><b>{linked?'linked':row.id}</b>)
  const client=new QueryClient()
  const el=document.createElement('main')
  const root=createRoot(el)
  const wait=async(ms:number)=>act(async()=>{await vi.advanceTimersByTimeAsync(ms)})
  try {
    await act(async()=>root.render(<QueryClientProvider client={client}>
      <ProfileCatalog preferred={items[0].id+'.2'} render={render}/>
    </QueryClientProvider>))
    await wait(100)
    expect(render).not.toHaveBeenCalled()
    await wait(2050)
    expect(render).not.toHaveBeenCalled()
    const launch=[...el.querySelectorAll('button')].find(e=>e.textContent?.includes('Guide 0'))
    expect(launch).toBeDefined()
    await act(async()=>launch!.click())
    expect(el.textContent).toContain('linked')
    expect(directory).toHaveBeenCalledTimes(2)
    await act(async()=>{void client.invalidateQueries()})
    await wait(7200)
    // A six-second window could close before the first declaration at 6999 ms.
    expect(directory).toHaveBeenCalledTimes(5)
    expect(el.textContent).not.toContain('linked')
    directory.mockResolvedValueOnce({data:{version:1,items}})
    await wait(2000)
    expect(directory).toHaveBeenCalledTimes(6)
    expect(el.textContent).toContain('Guide 0')
    await act(async()=>{void client.invalidateQueries()})
    await wait(12000)
    expect(directory).toHaveBeenCalledTimes(10)
    expect(el.textContent).not.toContain('linked')
  } finally { await act(async()=>root.unmount());client.clear() }
})
