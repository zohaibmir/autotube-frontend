import { useQuery } from '@tanstack/react-query'
import { billingApi } from '@api/services'

export function useFreePlan() {
  const { data } = useQuery({
    queryKey: ['billing-usage'],
    queryFn: billingApi.usage,
    staleTime: 30_000,
  })
  return data?.plan === 'free'
}
