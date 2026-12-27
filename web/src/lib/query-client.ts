import { QueryClient } from '@tanstack/react-query'
import { isReadDenied } from './read-failure'

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      // Stop immediately on revoked access, including background reads.
      retry: (count, error) => count < 1 && !isReadDenied(error),
      refetchOnWindowFocus: false,
    },
  },
})
