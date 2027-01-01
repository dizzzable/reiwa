import { useQuery } from '@tanstack/react-query'
import { apiClient } from '@/lib/api-client/transport'
import type { CatalogItem } from '@/lib/api-client/catalog70'

// A disabled catalog is still polled by ordinary dashboards. Keep the schema
// chunk off that path. Never expose a row without the full strict validator.
export async function catalogItems(data: unknown): Promise<CatalogItem[]> {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid catalog')
  const keys = Object.keys(data)
  if (
    keys.length !== 2 || !keys.includes('version') || !keys.includes('items') ||
    !('version' in data) || data.version !== 1 ||
    !('items' in data) || !Array.isArray(data.items)
  ) throw new Error('Invalid catalog')
  if (data.items.length === 0) return []
  const { directory70 } = await import('@/lib/api-client/catalog70')
  return directory70.parse(data).items
}

class CatalogWarming extends Error {}

/** Public labels only. Private state and program bytes use account+id+revision
 * keys and appear only after an explicit selection. Fail independently of the
 * four legacy slots and never reuse an old result after suspension. */
export function useCatalog70(enabled: boolean) {
  const query = useQuery({
    queryKey: ['extensions', 'catalog', 1], enabled,
    gcTime: 0, staleTime: 0, refetchOnWindowFocus: true, refetchInterval: 30_000,
    retry: (count, error) => error instanceof CatalogWarming && count < 3,
    // The first capabilities poll starts after 5 s plus up to 2 s of jitter.
    // Probe at 2, 5 and 9 s. Never retry a write or an ordinary empty list.
    retryDelay: (attempt) => 2000 + Math.min(attempt, 2) * 1000,
    queryFn: async ({signal}) => {
      const result = await apiClient.request<unknown>({method:'GET', url:'/me/extension-catalog', signal, timeout:12_000})
      if (result.headers?.['x-reiwa-catalog-warming'] === '1') throw new CatalogWarming()
      return catalogItems(result.data)
    },
  })
  return enabled && query.isFetchedAfterMount && !query.isError && !query.failureCount && !query.isPaused ? query.data : undefined
}
