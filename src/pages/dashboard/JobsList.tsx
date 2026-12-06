import React, { useDeferredValue, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Plus, Search, CheckCircle, XCircle, Loader, Clock, Eye, RotateCcw, X, ChevronLeft, ChevronRight, Trash2, Lock, AlertCircle } from 'lucide-react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useChannels, useJobAction, useJobsPage } from '@hooks/useJobs'
import { jobsApi } from '@api/services'
import { useToast } from '@components/Toast'
import { useAuthStore } from '@store/auth'

const PAGE_SIZE = 25

type Status = 'all' | 'running' | 'done' | 'error' | 'interrupted'

const statusConfig: Record<string, { label: string; icon: React.ReactNode; pill: string }> = {
  queued:      { label: 'Queued',      icon: <Clock size={13} strokeWidth={1.5} />,                              pill: 'bg-[#FAFAFA] text-[#525252] border border-[#E5E5E5]' },
  running:     { label: 'Running',     icon: <Loader size={13} strokeWidth={1.5} className="animate-spin" />,   pill: 'bg-[#EFF6FF] text-[#2563EB] border border-[#BFDBFE]' },
  done:        { label: 'Done',        icon: <CheckCircle size={13} strokeWidth={1.5} />,                       pill: 'bg-[#F0FDF4] text-[#16A34A] border border-[#BBF7D0]' },
  error:       { label: 'Error',       icon: <XCircle size={13} strokeWidth={1.5} />,                           pill: 'bg-[#FFF1F2] text-[#BE123C] border border-[#FECDD3]' },
  interrupted: { label: 'Interrupted', icon: <XCircle size={13} strokeWidth={1.5} />,                           pill: 'bg-[#FFFBEB] text-[#B45309] border border-[#FDE68A]' },
}

export default function JobsList() {
  const [searchParams, setSearchParams] = useSearchParams()
  const initialStatus = searchParams.get('status')
  const [search, setSearch] = useState(searchParams.get('q') ?? '')
  const [statusFilter, setStatusFilter] = useState<Status>(
    ['running', 'done', 'error', 'interrupted'].includes(initialStatus ?? '')
      ? initialStatus as Status
      : 'all',
  )
  const initialPage = Number.parseInt(searchParams.get('page') ?? '1', 10)
  const [page, setPage] = useState(Number.isFinite(initialPage) && initialPage > 0 ? initialPage : 1)
  const [channelSlug, setChannelSlug] = useState(searchParams.get('channel') ?? '')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  // Deleting is the only irreversible action on this page, so it is two-step: the first click arms it and
  // says exactly what will and will not be removed.
  const [confirmDelete, setConfirmDelete] = useState(false)
  const toast = useToast()
  const deferredSearch = useDeferredValue(search)
  const isAdmin = useAuthStore((state) => ['admin', 'super_admin'].includes(state.user?.role ?? ''))
  const { data: channels = [] } = useChannels(isAdmin)

  const { data, isLoading, isError, refetch } = useJobsPage({
    search: deferredSearch || undefined,
    status: statusFilter !== 'all' ? statusFilter : undefined,
    channel_slug: channelSlug || undefined,
    limit: PAGE_SIZE,
    offset: (page - 1) * PAGE_SIZE,
  })
  const allJobs = data?.jobs ?? []
  const totalJobs = data?.total ?? 0
  const { mutate: runAction } = useJobAction()
  const queryClient = useQueryClient()

  const { data: lockData } = useQuery({
    queryKey: ['pipeline-lock-status'],
    queryFn: () => jobsApi.lockStatus(),
    refetchInterval: (query) => query.state.data?.running ? 5000 : 30000,
    refetchIntervalInBackground: false,
    staleTime: 4000,
  })

  const cancelMutation = useMutation({
    mutationFn: (jobId: string) => jobsApi.action(jobId, 'cancel'),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['pipeline-lock-status'], exact: false })
      queryClient.invalidateQueries({ queryKey: ['jobs'], exact: false })
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (ids: string[]) => jobsApi.deleteMany(ids),
    onSuccess: (r) => {
      const skipped = r.skipped?.length ?? 0
      toast.success(`Deleted ${r.deleted} job${r.deleted === 1 ? '' : 's'}${skipped ? ` — ${skipped} skipped` : ''}`)
      setSelected(new Set())
      setConfirmDelete(false)
      queryClient.invalidateQueries({ queryKey: ['jobs'], exact: false })
      queryClient.invalidateQueries({ queryKey: ['pipeline-lock-status'], exact: false })
    },
    onError: () => toast.error('Delete failed — nothing was removed'),
  })

  // pipeline_status() returns { running, running_count, jobs, pid } - there is no
  // top-level status/locked/topic/progress field (those never existed on the
  // backend response, so the banner previously never rendered at all).
  const runningJob = (lockData?.jobs as any[] | undefined)?.find((j) => j.status === 'running')
  const isLocked = Boolean(lockData?.running) && !!runningJob

  const totalPages = Math.max(1, Math.ceil(totalJobs / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const pageJobs = [...allJobs].sort((a: any, b: any) => {
    const aTime = Date.parse(a.start_time ?? '') || 0
    const bTime = Date.parse(b.start_time ?? '') || 0
    return bTime - aTime || String(b.job_id ?? '').localeCompare(String(a.job_id ?? ''))
  })

  useEffect(() => {
    if (!data || page <= totalPages) return
    setPage(totalPages)
    const next = new URLSearchParams(searchParams)
    totalPages > 1 ? next.set('page', String(totalPages)) : next.delete('page')
    setSearchParams(next, { replace: true })
  }, [data, page, searchParams, setSearchParams, totalPages])

  const handleSearch = (v: string) => {
    setSearch(v)
    setPage(1)
    setSelected(new Set())
    const next = new URLSearchParams(searchParams)
    v ? next.set('q', v) : next.delete('q')
    next.delete('page')
    setSearchParams(next, { replace: true })
  }
  const handleStatus = (s: Status) => {
    setStatusFilter(s)
    setPage(1)
    setSelected(new Set())
    const next = new URLSearchParams(searchParams)
    s !== 'all' ? next.set('status', s) : next.delete('status')
    next.delete('page')
    setSearchParams(next, { replace: true })
  }
  const handleChannel = (slug: string) => {
    setChannelSlug(slug)
    setPage(1)
    setSelected(new Set())
    const next = new URLSearchParams(searchParams)
    slug ? next.set('channel', slug) : next.delete('channel')
    next.delete('page')
    setSearchParams(next, { replace: true })
  }
  const goToPage = (nextPage: number) => {
    const clamped = Math.max(1, Math.min(totalPages, nextPage))
    setPage(clamped)
    setSelected(new Set())
    const next = new URLSearchParams(searchParams)
    clamped > 1 ? next.set('page', String(clamped)) : next.delete('page')
    setSearchParams(next, { replace: true })
  }

  const toggleRow = (jobId: string) =>
    setSelected((prev) => { const n = new Set(prev); n.has(jobId) ? n.delete(jobId) : n.add(jobId); return n })

  const allPageSelected = pageJobs.length > 0 && pageJobs.every((j: any) => selected.has(j.job_id))
  const toggleAll = () =>
    setSelected((prev) => {
      if (allPageSelected) { const n = new Set(prev); pageJobs.forEach((j: any) => n.delete(j.job_id)); return n }
      const n = new Set(prev); pageJobs.forEach((j: any) => n.add(j.job_id)); return n
    })

  const selectedCancellable = [...selected].filter((id) => {
    const j = (allJobs as any[]).find((x) => x.job_id === id)
    return j?.status === 'running'
  })
  const selectedRetryable = [...selected].filter((id) => {
    const j = (allJobs as any[]).find((x) => x.job_id === id)
    return j?.status === 'error' || j?.status === 'interrupted'
  })
  // Running jobs are excluded here as well as server-side: the button must not promise something the
  // endpoint will refuse.
  const selectedDeletable = [...selected].filter((id) => {
    const j = (allJobs as any[]).find((x) => x.job_id === id)
    return j && !['running', 'processing', 'pending', 'queued']
      .includes(String(j.status || '').toLowerCase())
  })

  return (
    <div className="min-h-screen bg-[#F7F7F6]">
      {/* Lock-status banner */}
      {isLocked && (
        <div className="mx-4 md:mx-8 mb-2 flex items-center gap-3 bg-[#EFF6FF] border border-[#BFDBFE] rounded-md px-4 py-2.5">
          <Lock size={13} strokeWidth={1.5} className="text-[#2563EB] shrink-0" />
          <div className="flex-1 min-w-0">
            <span className="text-[12px] font-medium text-[#1D4ED8]">Pipeline running</span>
            {runningJob?.topic && (
              <span className="text-[12px] text-[#3B82F6] ml-2 truncate">{runningJob.topic}</span>
            )}
            {runningJob?.progress != null && (
              <span className="text-[11px] text-[#93C5FD] ml-2">{runningJob.progress}%</span>
            )}
          </div>
          <button
            onClick={() => runningJob && cancelMutation.mutate(runningJob.job_id)}
            disabled={cancelMutation.isPending || !runningJob}
            className="text-[11px] font-medium text-[#BE123C] border border-[#FECACA] bg-white rounded px-2.5 py-1 hover:bg-[#FEF2F2] transition-colors disabled:opacity-40 shrink-0"
          >
            {cancelMutation.isPending ? 'Cancelling…' : 'Cancel'}
          </button>
        </div>
      )}

      {/* Header */}
      <div className="app-page !pb-0">
      <div className="app-page-header mb-5">
        <div>
          <h1 className="app-page-title">Jobs</h1>
          <p className="app-page-description">Monitor renders, retries, and publication status across every channel.</p>
        </div>
        <Link
          to="/app/create/ideas"
          className="app-button app-button-primary"
        >
          <Plus size={14} strokeWidth={1.5} /> New Job
        </Link>
      </div>

      {/* Filters + Bulk actions */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-grow max-w-xs">
            <Search size={14} strokeWidth={1.5} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#A3A3A3]" />
            <input
              type="text"
              placeholder="Search topic or channel…"
              value={search}
              onChange={(e) => handleSearch(e.target.value)}
              className="w-full pl-9 pr-4 py-2 border border-[#E5E5E5] rounded-md text-sm bg-white focus:outline-none focus:border-[#A3A3A3] text-[#0A0A0A] placeholder:text-[#A3A3A3]"
            />
          </div>
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {(['all', 'running', 'done', 'error', 'interrupted'] as Status[]).map((s) => (
              <button
                key={s}
                onClick={() => handleStatus(s)}
                className={`px-3 py-1.5 rounded-full text-xs font-medium capitalize transition-colors border ${
                  statusFilter === s
                    ? 'bg-[#0A0A0A] text-white border-[#0A0A0A]'
                    : 'bg-white text-[#525252] border-[#E5E5E5] hover:border-[#A3A3A3]'
                }`}
              >
                {s}
              </button>
            ))}
          </div>
          <select
            aria-label="Filter jobs by channel"
            value={channelSlug}
            onChange={(event) => handleChannel(event.target.value)}
            className="app-control sm:max-w-[220px]"
          >
            <option value="">All channels</option>
            {channels.map((channel: any) => (
              <option key={channel.slug} value={channel.slug}>
                {channel.name ?? channel.slug}
              </option>
            ))}
          </select>
        </div>

        {/* Bulk action bar */}
        {selected.size > 0 && (
          <div className="flex flex-wrap items-center gap-3 px-4 py-2.5 bg-[#0A0A0A] text-white rounded-md text-sm">
            <span className="font-medium">{selected.size} selected</span>
            <div className="flex items-center gap-2 ml-auto">
              {selectedRetryable.length > 0 && (
                <button
                  onClick={() => { selectedRetryable.forEach((id) => runAction({ jobId: id, action: 'retry' })); setSelected(new Set()) }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white/10 hover:bg-white/20 text-xs font-medium transition-colors"
                >
                  <RotateCcw size={12} strokeWidth={1.5} /> Retry ({selectedRetryable.length})
                </button>
              )}
              {selectedCancellable.length > 0 && (
                <button
                  onClick={() => { selectedCancellable.forEach((id) => runAction({ jobId: id, action: 'cancel' })); setSelected(new Set()) }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-red-500/80 hover:bg-red-500 text-xs font-medium transition-colors"
                >
                  <Trash2 size={12} strokeWidth={1.5} /> Cancel ({selectedCancellable.length})
                </button>
              )}
              {selectedDeletable.length > 0 && (
                confirmDelete ? (
                  <span className="inline-flex items-center gap-2">
                    <span className="text-[11px] text-white/60 hidden sm:inline">
                      Record only — videos stay
                    </span>
                    <button
                      onClick={() => deleteMutation.mutate(selectedDeletable)}
                      disabled={deleteMutation.isPending}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-red-500 hover:bg-red-400 text-xs font-medium transition-colors disabled:opacity-50"
                    >
                      <Trash2 size={12} strokeWidth={1.5} />
                      {deleteMutation.isPending ? 'Deleting…' : `Confirm delete (${selectedDeletable.length})`}
                    </button>
                    <button
                      onClick={() => setConfirmDelete(false)}
                      className="text-xs text-white/60 hover:text-white transition-colors"
                    >
                      Keep
                    </button>
                  </span>
                ) : (
                  <button
                    onClick={() => setConfirmDelete(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white/10 hover:bg-red-500/80 text-xs font-medium transition-colors"
                    title="Removes the job record. Published videos and rendered files are not touched."
                  >
                    <Trash2 size={12} strokeWidth={1.5} /> Delete ({selectedDeletable.length})
                  </button>
                )
              )}
              <button
                onClick={() => { setSelected(new Set()); setConfirmDelete(false) }}
                className="inline-flex items-center gap-1 text-xs text-white/60 hover:text-white transition-colors"
              >
                <X size={12} strokeWidth={1.5} /> Clear
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Table */}
      <div className="pt-4 pb-0">
      <div className="overflow-x-auto app-surface" tabIndex={0} aria-label="Jobs table">
        <table className="w-full">
          <thead className="bg-[#FAFAFA] border-b border-[#E5E5E5]">
            <tr>
              <th scope="col" className="px-4 py-3 w-10">
                <span className="sr-only">Selection</span>
                <input
                  type="checkbox"
                  aria-label={allPageSelected ? 'Deselect all jobs on this page' : 'Select all jobs on this page'}
                  checked={allPageSelected}
                  onChange={toggleAll}
                  className="rounded border-[#D4D4D4] accent-[#0A0A0A] cursor-pointer"
                />
              </th>
              {['Topic', 'Type', 'Status', 'Progress', 'Created', 'Actions'].map((h) => (
                <th key={h} scope="col" className="px-4 py-3 text-left text-[11px] font-medium text-[#A3A3A3] uppercase tracking-widest">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              <tr>
                <td colSpan={7} className="px-5 py-16 text-center">
                  <Loader size={18} strokeWidth={1.5} className="text-[#D4D4D4] animate-spin mx-auto" />
                </td>
              </tr>
            ) : isError ? (
              <tr>
                <td colSpan={7} className="px-5 py-16 text-center">
                  <AlertCircle size={20} strokeWidth={1.5} className="text-[#B45309] mx-auto mb-2" />
                  <p className="text-sm font-medium text-[#525252]">Couldn't load jobs</p>
                  <button onClick={() => refetch()} className="app-button app-button-secondary mt-3">
                    Retry
                  </button>
                </td>
              </tr>
            ) : pageJobs.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-5 py-16 text-center">
                  <p className="text-[#A3A3A3] text-sm">
                    {totalJobs === 0 && !search && statusFilter === 'all' && !channelSlug
                      ? 'No jobs yet - create your first job!'
                      : 'No jobs match your filter.'}
                  </p>
                  {totalJobs === 0 && !search && statusFilter === 'all' && !channelSlug && (
                    <Link
                      to="/app/create/ideas"
                      className="mt-4 bg-[#0A0A0A] text-white px-4 py-2 rounded-md text-sm font-medium inline-flex items-center gap-2"
                    >
                      <Plus size={13} strokeWidth={1.5} /> Create Job
                    </Link>
                  )}
                </td>
              </tr>
            ) : (
              pageJobs.map((job: any) => {
                const sc = statusConfig[job.status] || statusConfig.error
                const label = job.topic?.replace(/^\[Short\]\s*/i, '') || job.job_id
                const isShort = /\[short\]/i.test(job.topic || '')
                const isSelected = selected.has(job.job_id)
                return (
                  <tr
                    key={job.job_id}
                    className={`border-b border-[#E5E5E5] hover:bg-[#FAFAFA] transition-colors ${isSelected ? 'bg-[#F5F5F5]' : ''}`}
                  >
                    <td className="px-4 py-3 w-10">
                      <input
                        type="checkbox"
                        aria-label={`${isSelected ? 'Deselect' : 'Select'} ${label}`}
                        checked={isSelected}
                        onChange={() => toggleRow(job.job_id)}
                        className="rounded border-[#D4D4D4] accent-[#0A0A0A] cursor-pointer"
                      />
                    </td>
                    <td className="px-4 py-3 text-sm font-medium text-[#0A0A0A] max-w-[240px] truncate" title={label}>{label}</td>
                    <td className="px-4 py-3 text-xs text-[#525252]">{isShort ? 'Short' : 'Long-form'}</td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium ${sc.pill}`}>
                        {sc.icon} {sc.label}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <div className="w-16 h-1 bg-[#F5F5F5] rounded-full overflow-hidden">
                          <div
                            className="h-full bg-[#0A0A0A] rounded-full transition-all"
                            style={{ width: `${job.progress || 0}%` }}
                          />
                        </div>
                        <span className="text-xs text-[#A3A3A3] tabular-nums">{job.progress || 0}%</span>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-[#A3A3A3] whitespace-nowrap">
                      {job.start_time ? new Date(job.start_time).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }) : '—'}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <Link to={`/app/jobs/${job.job_id}`} title="View job" aria-label="View job" className="text-[#A3A3A3] hover:text-[#0A0A0A] transition-colors">
                          <Eye size={14} strokeWidth={1.5} />
                        </Link>
                        {(job.status === 'error' || job.status === 'interrupted') && (
                          <button title="Retry" aria-label="Retry job" className="text-[#A3A3A3] hover:text-[#0A0A0A] transition-colors"
                            onClick={() => runAction({ jobId: job.job_id, action: 'retry' })}>
                            <RotateCcw size={14} strokeWidth={1.5} />
                          </button>
                        )}
                        {job.status === 'running' && (
                          <button title="Cancel" aria-label={`Cancel ${label}`} className="text-[#A3A3A3] hover:text-[#BE123C] transition-colors"
                            onClick={() => runAction({ jobId: job.job_id, action: 'cancel' })}>
                            <X size={14} strokeWidth={1.5} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>
      </div>
      </div>

      {/* Pagination */}
      {totalJobs > PAGE_SIZE && (
        <div className="px-4 md:px-8 flex items-center justify-between mt-4 text-sm text-[#A3A3A3]">
          <span>
            Showing {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, totalJobs)} of {totalJobs} jobs
          </span>
          <div className="flex items-center gap-1">
            <button
              aria-label="Previous jobs page"
              onClick={() => goToPage(safePage - 1)}
              disabled={safePage === 1}
              className="p-1.5 rounded-md hover:bg-[#F5F5F5] disabled:opacity-30 disabled:cursor-not-allowed transition-colors text-[#525252]"
            >
              <ChevronLeft size={14} strokeWidth={1.5} />
            </button>
            {Array.from({ length: totalPages }, (_, i) => i + 1)
              .filter((n) => n === 1 || n === totalPages || Math.abs(n - safePage) <= 2)
              .reduce<(number | 'ellipsis')[]>((acc, n, idx, arr) => {
                if (idx > 0 && (arr[idx - 1] as number) + 1 < n) acc.push('ellipsis')
                acc.push(n)
                return acc
              }, [])
              .map((n, idx) =>
                n === 'ellipsis' ? (
                  <span key={`ellipsis-${idx}`} className="px-1">…</span>
                ) : (
                  <button
                    key={n}
                    onClick={() => goToPage(n as number)}
                    className={`w-8 h-8 rounded-md text-xs font-medium transition-colors ${
                      safePage === n
                        ? 'bg-[#0A0A0A] text-white'
                        : 'hover:bg-[#F5F5F5] text-[#525252]'
                    }`}
                  >
                    {n}
                  </button>
                )
              )}
            <button
              aria-label="Next jobs page"
              onClick={() => goToPage(safePage + 1)}
              disabled={safePage === totalPages}
              className="p-1.5 rounded-md hover:bg-[#F5F5F5] disabled:opacity-30 disabled:cursor-not-allowed transition-colors text-[#525252]"
            >
              <ChevronRight size={14} strokeWidth={1.5} />
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

