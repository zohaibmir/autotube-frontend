import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { jobsApi, channelsApi, queueApi, byokApi, aiApi } from '@api/services'
import { apiErrorMessage } from '@lib/apiError'
import { useAuthStore } from '@store/auth'
import { useToast } from '@components/Toast'

// ── Jobs list (JobsList + DashboardHome) ─────────────────────────────────────
export function useJobs(params?: { search?: string; status?: string }) {
  return useQuery({
    queryKey: ['jobs', params],
    queryFn: () => jobsApi.list(params),
    staleTime: 15_000,
  })
}

export function useDashboardJobs() {
  const owner = useAuthStore(state => state.user?.id)
  return useQuery({
    queryKey: ['jobs', 'dashboard', owner],
    queryFn: () => jobsApi.dashboard(),
    staleTime: 15_000,
  })
}

export function useJobsPage(params: {
  search?: string
  status?: string
  channel_slug?: string
  limit: number
  offset: number
}) {
  return useQuery({
    queryKey: ['jobs', 'page', params],
    queryFn: () => jobsApi.listPage(params),
    staleTime: 15_000,
    refetchOnMount: 'always',
    refetchInterval: 10_000,
    refetchIntervalInBackground: false,
    placeholderData: (previous) => previous,
  })
}

// ── Single job by ID - fetches only that record, overlays live status if running ──
export function useJob(jobId: string | undefined) {
  const { data: base, isLoading, isError, refetch } = useQuery({
    queryKey: ['job', jobId],
    queryFn: () => jobsApi.get(jobId!),
    enabled: Boolean(jobId),
    staleTime: 5_000,
    refetchInterval: (query) => {
      const status = String((query.state.data as { status?: string } | undefined)?.status ?? '')
      return ['running', 'uploading', 'pending', 'queued'].includes(status) ? 10_000 : false
    },
    refetchIntervalInBackground: false,
    refetchOnMount: 'always',
    retry: (failureCount, error) => {
      const status = (error as { response?: { status?: number } })?.response?.status
      return status === 404 && failureCount < 4
    },
    retryDelay: (attempt) => Math.min(500 * 2 ** attempt, 2_000),
  })
  const { data: live } = usePipelineStatus()

  const isLive = Boolean(
    jobId
    && (live?.status === 'running' || live?.status === 'uploading')
    && (live?.run_id === jobId || live?.job_id === jobId),
  )
  const job = base
    ? isLive
      ? { ...base, ...live, job_id: jobId }
      : base
    : undefined

  return { job, isLoading, isError, isLive, refetch }
}

// ── Active pipeline status (DashboardHome stat card, JobDetail progress) ────
export function usePipelineStatus() {
  return useQuery({
    queryKey: ['pipeline', 'status'],
    queryFn: () => jobsApi.getStatus(),
    refetchInterval: (query) => {
      const state = query.state.data as { status?: string } | undefined
      return ['running', 'uploading', 'pending'].includes(state?.status ?? '') ? 3_000 : 30_000
    },
    refetchIntervalInBackground: false,
    staleTime: 0,
  })
}

// ── Job action (cancel / retry / resume) ────────────────────────────────────
export function useJobAction() {
  const queryClient = useQueryClient()
  const toast = useToast()
  return useMutation({
    mutationFn: ({ jobId, action }: { jobId: string; action: 'cancel' | 'retry' | 'resume-from-merge' }) =>
      jobsApi.action(jobId, action),
    onSuccess: (
      res: { ok?: boolean; message?: string | null } | undefined,
      variables: { jobId: string; action: 'cancel' | 'retry' | 'resume-from-merge' },
    ) => {
      queryClient.invalidateQueries({ queryKey: ['jobs'] })
      queryClient.invalidateQueries({ queryKey: ['job'] })
      queryClient.invalidateQueries({ queryKey: ['pipeline'] })
      // The backend explains what it actually did. For long-form, a "resume" is a rerun because
      // checkpoints do not exist there, and saying so beats a success that means something other
      // than what the button implied.
      if (res?.message) {
        toast.info(res.message)
      } else if (variables.action === 'resume-from-merge') {
        toast.success('Resumed')
      } else if (variables.action === 'retry') {
        toast.success('Restarted from the beginning')
      } else {
        toast.success('Cancel requested')
      }
    },
    onError: (err: unknown) => {
      // This had no onError at all, so a failed action was silent -- and every long-form retry
      // failed with a 500, which is why the buttons looked like they did nothing.
      toast.error(apiErrorMessage(err, 'That action failed'))
    },
  })
}

// ── Channels (NewJob Step 1 + Channels page) ─────────────────────────────────
export function useChannels(all = false, strategy = false) {
  const owner = useAuthStore(state => state.user?.id)
  const cacheKey = `vidora_channels_${owner}_${all ? 'all' : 'mine'}_${strategy ? 'strategy' : 'full'}`
  let cached: any[] | undefined
  try {
    const raw = localStorage.getItem(cacheKey)
    const parsed = raw ? JSON.parse(raw) : null
    if (parsed && Array.isArray(parsed.channels)) cached = parsed.channels
  } catch {
    cached = undefined
  }
  return useQuery({
    // Keyed by scope so the two views never share a cache entry. Invalidations elsewhere use the
    // ['channels'] prefix, which matches both variants -- that is deliberate, so a mutation refreshes
    // whichever view is on screen.
    queryKey: ['channels', { owner, all, strategy }],
    queryFn: async () => {
      const channels = await channelsApi.list(all, strategy)
      try {
        localStorage.setItem(cacheKey, JSON.stringify({
          channels,
          updatedAt: Date.now(),
        }))
      } catch {
        // A full private-browsing cache must never block channel loading.
      }
      return channels
    },
    initialData: cached,
    initialDataUpdatedAt: 0,
    staleTime: 60_000,
  })
}

// ── Create job (NewJob Step 4 submit) ────────────────────────────────────────
export function useCreateJob() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (config: Record<string, any>) => jobsApi.create(config),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['jobs'] })
      queryClient.invalidateQueries({ queryKey: ['pipeline'] })
    },
  })
}

// ── Topic queue ──────────────────────────────────────────────────────────────
export function useQueue(channelSlug?: string) {
  return useQuery({
    queryKey: ['queue', channelSlug ?? 'all'],
    queryFn: () => queueApi.list(channelSlug),
    staleTime: 15_000,
  })
}

export function useQueueAdd() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ topic, channelSlug, contentType, payload, scheduledDate }: {
      topic: string
      channelSlug?: string
      contentType?: string
      payload?: Record<string, unknown>
      scheduledDate?: string
    }) => queueApi.add(topic, channelSlug, scheduledDate, contentType, payload),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['queue'], exact: false }),
  })
}

export function useQueueRemove() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string | number) => queueApi.remove(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['queue'], exact: false }),
  })
}

export function useQueueReorder() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (ids: number[]) => queueApi.reorder(ids),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['queue'], exact: false }),
  })
}

// ── Queue history ────────────────────────────────────────────────────────────
export function useQueueHistory(params?: { channelSlug?: string; status?: string; q?: string; limit?: number }) {
  return useQuery({
    queryKey: ['queue-history', params?.channelSlug ?? 'all', params?.q ?? '', params?.status ?? '', params?.limit ?? 50],
    queryFn: () => queueApi.history(params),
  })
}

export function useQueueHistoryRemove() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string | number) => queueApi.deleteHistory(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['queue-history'], exact: false }),
  })
}

export function useQueueHistoryClear() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (params?: { channelSlug?: string; status?: string }) => queueApi.clearHistory(params),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['queue-history'], exact: false }),
  })
}

// ── AI topic ideas (dedup-aware) ─────────────────────────────────────────────
export function useTopicIdeas() {
  return useMutation({
    mutationFn: (params: {
      channel_slug?: string
      content_type?: string
      count?: number
      prompt?: string
      dedupe?: boolean
    }) => aiApi.trending(params),
  })
}

// ── BYOK API keys status ──────────────────────────────────────────────────────
export function useByokStatus() {
  return useQuery({
    queryKey: ['byok'],
    queryFn: () => byokApi.status(),
    staleTime: 30_000,
  })
}

export function useByokSave() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ service, key }: { service: string; key: string }) => byokApi.save(service, key),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['byok'] }),
  })
}

export function useByokRemove() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (service: string) => byokApi.remove(service),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['byok'] }),
  })
}
