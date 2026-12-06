import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertCircle, Bell, Check, CheckCircle2, Info, Loader2, Trash2, X } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { notificationsApi, type InboxNotification } from '@api/services'
import { useToast } from '@components/Toast'
import { relativeTime } from '@hooks/useStudioAssets'

const severityIcon = {
  info: <Info size={15} strokeWidth={1.5} className="text-[#2563EB]" />,
  success: <CheckCircle2 size={15} strokeWidth={1.5} className="text-[#15803D]" />,
  warning: <AlertCircle size={15} strokeWidth={1.5} className="text-[#B45309]" />,
  error: <AlertCircle size={15} strokeWidth={1.5} className="text-[#DC2626]" />,
}

export default function NotificationBell() {
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<'all' | 'unread'>('all')
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const toast = useToast()

  const countQuery = useQuery({
    queryKey: ['notifications', 'unread-count'],
    queryFn: notificationsApi.unreadCount,
    staleTime: 20_000,
    refetchInterval: 45_000,
    refetchOnWindowFocus: true,
  })

  const inboxQuery = useQuery({
    queryKey: ['notifications', 'inbox', tab],
    queryFn: () => notificationsApi.inbox({ unread_only: tab === 'unread' }),
    enabled: open,
  })

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['notifications'] })
  }

  const readMutation = useMutation({
    mutationFn: notificationsApi.markRead,
    onSuccess: refresh,
  })
  const dismissMutation = useMutation({
    mutationFn: notificationsApi.dismiss,
    onSuccess: refresh,
  })
  const readAllMutation = useMutation({
    mutationFn: () => notificationsApi.markAllRead(inboxQuery.data?.items[0]?.created_at),
    onSuccess: refresh,
  })
  const dismissAllMutation = useMutation({
    mutationFn: () => notificationsApi.dismissAll(inboxQuery.data?.items[0]?.created_at),
    onSuccess: () => {
      refresh()
      toast.success('Notifications cleared')
    },
  })

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
        window.setTimeout(() => triggerRef.current?.focus(), 0)
      }
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const count = countQuery.data ?? 0
  const items = inboxQuery.data?.items ?? []

  const openItem = async (item: InboxNotification) => {
    if (!item.read_at) {
      await readMutation.mutateAsync(item.notification_id)
    }
    setOpen(false)
    if (item.action_url?.startsWith('/')) navigate(item.action_url)
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="relative flex h-[36px] w-[36px] items-center justify-center rounded-md text-[#737373] hover:bg-[#F5F5F5] hover:text-[#0A0A0A]"
        aria-label={`Notifications${count ? `, ${count} unread` : ''}`}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <Bell size={17} strokeWidth={1.6} />
        {count > 0 && (
          <span className="absolute right-[1px] top-[1px] min-w-[16px] rounded-full bg-[#171717] px-1 text-center text-[9px] font-semibold leading-[16px] text-white" aria-hidden="true">
            {count > 9 ? '9+' : count}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Notifications"
          className="fixed inset-x-3 top-[64px] z-50 overflow-hidden rounded-xl border border-[#D4D4D4] bg-white shadow-[0_16px_50px_rgba(0,0,0,0.16)] sm:absolute sm:inset-x-auto sm:right-0 sm:top-11 sm:w-[390px]"
        >
          <div className="flex items-center justify-between border-b border-[#E5E5E5] px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold text-[#171717]">Notifications</h2>
              <p className="mt-0.5 text-[11px] text-[#737373]">{count ? `${count} unread` : 'You are all caught up'}</p>
            </div>
            <button type="button" onClick={() => setOpen(false)} aria-label="Close notifications" className="rounded p-1.5 text-[#A3A3A3] hover:bg-[#F5F5F5] hover:text-[#171717]">
              <X size={15} />
            </button>
          </div>

          <div className="flex items-center justify-between border-b border-[#E5E5E5] px-4 py-2">
            <div className="flex gap-1 rounded-md bg-[#F5F5F5] p-0.5">
              {(['all', 'unread'] as const).map((value) => (
                <button
                  type="button"
                  key={value}
                  onClick={() => setTab(value)}
                  className={`rounded px-2.5 py-1 text-[11px] font-medium ${tab === value ? 'bg-white text-[#171717] shadow-sm' : 'text-[#737373]'}`}
                  aria-pressed={tab === value}
                >
                  {value === 'all' ? 'All' : 'Unread'}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => readAllMutation.mutate()}
                disabled={!count || readAllMutation.isPending}
                className="flex items-center gap-1 rounded px-2 py-1 text-[11px] text-[#737373] hover:bg-[#F5F5F5] disabled:opacity-40"
              >
                <Check size={12} /> Mark all read
              </button>
              <button
                type="button"
                onClick={() => dismissAllMutation.mutate()}
                disabled={!items.length || dismissAllMutation.isPending}
                className="flex items-center gap-1 rounded px-2 py-1 text-[11px] text-[#737373] hover:bg-[#F5F5F5] disabled:opacity-40"
              >
                <Trash2 size={12} /> Clear
              </button>
            </div>
          </div>

          <div className="max-h-[420px] overflow-y-auto">
            {inboxQuery.isLoading ? (
              <div className="flex items-center justify-center py-12 text-[#737373]" role="status">
                <Loader2 size={18} className="animate-spin" />
                <span className="sr-only">Loading notifications</span>
              </div>
            ) : inboxQuery.isError ? (
              <div className="px-5 py-10 text-center">
                <p className="text-sm font-medium text-[#171717]">Couldn’t load notifications</p>
                <button type="button" onClick={() => inboxQuery.refetch()} className="mt-2 text-xs font-medium text-[#171717] underline">Try again</button>
              </div>
            ) : items.length === 0 ? (
              <div className="px-5 py-12 text-center">
                <CheckCircle2 size={24} strokeWidth={1.5} className="mx-auto mb-3 text-[#A3A3A3]" />
                <p className="text-sm font-medium text-[#171717]">{tab === 'unread' ? 'No unread notifications' : 'Nothing here yet'}</p>
                <p className="mt-1 text-xs text-[#737373]">Job outcomes and important account updates will appear here.</p>
              </div>
            ) : (
              <ul>
                {items.map((item) => (
                  <li key={item.notification_id} className={`group border-b border-[#F0F0EE] last:border-0 ${item.read_at ? 'bg-white' : 'bg-[#FAFAF9]'}`}>
                    <div className="flex gap-3 px-4 py-3.5">
                      <span className="mt-0.5 flex-shrink-0">{severityIcon[item.severity]}</span>
                      <button type="button" onClick={() => openItem(item)} className="min-w-0 flex-1 text-left">
                        <div className="flex items-start gap-2">
                          <p className="flex-1 text-[13px] font-medium leading-5 text-[#171717]">{item.title}</p>
                          {!item.read_at && <span className="mt-1.5 h-1.5 w-1.5 flex-shrink-0 rounded-full bg-[#171717]" aria-label="Unread" />}
                        </div>
                        {item.message && <p className="mt-0.5 truncate text-[12px] leading-5 text-[#525252]">{item.message}</p>}
                        <p className="mt-1 text-[10px] text-[#A3A3A3]">{relativeTime(item.created_at)}</p>
                      </button>
                      <button
                        type="button"
                        aria-label={`Clear ${item.title}`}
                        onClick={() => dismissMutation.mutate(item.notification_id)}
                        className="self-start rounded p-1 text-[#A3A3A3] opacity-100 hover:bg-[#EEEEEB] hover:text-[#171717] sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
                      >
                        <X size={13} />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
