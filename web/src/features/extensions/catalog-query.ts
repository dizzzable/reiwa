import { useQuery } from '@tanstack/react-query'
import { apiClient } from '@/lib/api-client/transport'
import { directory70 } from '@/lib/api-client/catalog70'

class CatalogWarming extends Error {}

/** Public labels only. Private state and program bytes use account+id+revision
 * keys and appear only after an explicit selection. Fail independently of the
 * four legacy slots and never reuse an old result after suspension. */
export function useCatalog70(enabled: boolean) {
  const query = useQuery({
    queryKey: ['extensions', 'catalog', 1], enabled,
    gcTime: 0, staleTime: 0, refetchOnWindowFocus: true, refetchInterval: 30_000,
    retry: (count, error) => error instanceof CatalogWarming && count < 3,
    retryDelay: 2000,
    queryFn: async ({signal}) => {
      const result = await apiClient.request<unknown>({method:'GET', url:'/me/extension-catalog', signal, timeout:12_000})
      if (result.headers?.['x-reiwa-catalog-warming'] === '1') throw new CatalogWarming()
      return directory70.parse(result.data).items
    },
  })
  return enabled && query.isFetchedAfterMount && !query.isError && !query.failureCount && !query.isPaused ? query.data : undefined
}
