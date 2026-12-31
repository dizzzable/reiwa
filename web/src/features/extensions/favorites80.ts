import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod/v4'
import { isAxiosError } from 'axios'
import { apiClient } from '@/lib/api-client/transport'
import type { CatalogItem } from '@/lib/api-client/catalog70'

type Target = Pick<CatalogItem,'id'|'revision'>
export const targetKey = (item:Target) => item.id + '.' + item.revision
const answer = z.strictObject({
  accountId:z.string().min(1).max(96),
  items:z.array(z.strictObject({id:z.uuid(),revision:z.int().positive()})).max(24)
    .refine(rows=>new Set(rows.map(row=>row.id)).size===rows.length),
})

async function request(accountId:string,signal:AbortSignal,command?:Target & {enabled:boolean}) {
  const {data}=await apiClient.request<unknown>({
    url:'/me/extension-catalog/favorites',method:'POST',signal,timeout:12_000,
    data:command?{action:'favorite',accountId,...command}:{action:'favorites',accountId},
  }).catch((error:unknown)=>{
    if (!command && isAxiosError(error) && [404,405].includes(error.response?.status ?? 0)) return {data:null}
    throw error
  })
  if (data===null && !command) return null // Previous host with no preferences.
  const result=answer.safeParse(data)
  if (!result.success || result.data.accountId!==accountId) throw new Error('Unavailable')
  return result.data.items.map(targetKey)
}

export function useFavorites80(accountId:string|undefined, items:CatalogItem[]|undefined) {
  const client=useQueryClient()
  const key=['extensions','catalog-favorites',accountId] as const
  const [pending,setPending]=useState(false)
  const [failed,setFailed]=useState(false)
  const mutation=useRef<AbortController|null>(null)
  const enabled=!!accountId && !!items?.length
  const query=useQuery({
    queryKey:key,enabled:enabled && !pending,queryFn:({signal})=>request(accountId!,signal),
    gcTime:0,staleTime:15_000,retry:false,refetchOnWindowFocus:true,refetchInterval:60_000,
  })
  useEffect(()=>()=>{ mutation.current?.abort(); mutation.current=null },[accountId])
  // A stale generation cannot pin its replacement, even during polling.
  const supported = enabled && Array.isArray(query.data) && !query.isError && !query.isPaused && !failed
  const favorites = new Set((supported ? items ?? [] : []).filter(item=>query.data?.includes(targetKey(item))).map(targetKey))
  async function toggle({id,revision}:Target) {
    if (!supported || !accountId || mutation.current || !query.data || !items?.some(item=>item.id===id && item.revision===revision)) return
    const controller=new AbortController()
    mutation.current=controller
    setPending(true)
    setFailed(false)
    try {
      await client.cancelQueries({queryKey:key,exact:true})
      if (controller.signal.aborted) return
      const next=await request(accountId,controller.signal,{id,revision,enabled:!favorites.has(targetKey({id,revision}))})
      if (!controller.signal.aborted) client.setQueryData(key,next)
    } catch {
      if (!controller.signal.aborted) setFailed(true)
    } finally {
      if (!controller.signal.aborted) {mutation.current=null;setPending(false)}
    }
  }
  return {favorites,toggle,pending,supported,failed:failed||query.isError,
    retry:()=>{setFailed(false);void query.refetch()}}
}
