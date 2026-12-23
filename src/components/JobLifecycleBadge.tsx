import React from 'react'
import { AlertCircle, Ban, CheckCircle, Clock, EyeOff, Globe, Loader, UploadCloud, XCircle } from 'lucide-react'
import type { Job, JobLifecycle, JobLifecycleState } from '@/types/api'

// O3: one user-facing vocabulary for job state. `job.status` stays the internal state machine; this
// mirrors `core/job_lifecycle.py` and is only used when the API did not attach `lifecycle`.
const UPLOAD_STEPS = new Set(['uploading', 'uploading_shorts', 'uploading_variants', 'upload'])

const LABELS: Record<JobLifecycleState, string> = {
  queued: 'Queued',
  rendering: 'Rendering',
  ready: 'Ready to publish',
  uploading: 'Uploading',
  published: 'Published',
  uploaded_unlisted: 'Uploaded (unlisted)',
  uploaded_private: 'Uploaded (private)',
  uploaded: 'On YouTube',
  failed: 'Failed',
  interrupted: 'Interrupted',
  cancelled: 'Cancelled',
}

function deriveState(job: Partial<Job> & { status?: string }): JobLifecycleState {
  const status = String(job.status || '').toLowerCase()
  const step = String(job.current_step || '').toLowerCase()
  const privacy = String(job.upload_privacy || '').toLowerCase()
  if (job.cancelled_at) return 'cancelled'
  if (status === 'queued' || status === 'pending') return 'queued'
  if (status === 'running' || status === 'processing' || status === 'uploading') {
    return status === 'uploading' || UPLOAD_STEPS.has(step) ? 'uploading' : 'rendering'
  }
  if (status === 'interrupted' || status === 'stale') return 'interrupted'
  if (status === 'error' || status === 'failed') return 'failed'
  if (job.youtube_id) {
    if (privacy === 'public') return 'published'
    if (privacy === 'private') return 'uploaded_private'
    if (privacy === 'unlisted') return 'uploaded_unlisted'
    return 'uploaded'
  }
  if (status === 'done' || status === 'ready') return UPLOAD_STEPS.has(step) ? 'uploading' : 'ready'
  return status ? 'rendering' : 'queued'
}

export function jobLifecycle(job: (Partial<Job> & { status?: string; lifecycle?: JobLifecycle }) | null | undefined): JobLifecycle {
  if (!job) return { state: 'queued', label: LABELS.queued, tone: 'neutral', next_step: null }
  // The in-memory upload endpoint can report `uploading` before the stored record catches up.
  if (job.lifecycle && String(job.status) !== 'uploading') return job.lifecycle
  const state = deriveState(job)
  return { state, label: LABELS[state], tone: 'neutral', next_step: null }
}

const PILL: Record<JobLifecycleState, string> = {
  queued: 'bg-[#FAFAFA] text-[#525252] border border-[#E5E5E5]',
  rendering: 'bg-[#EFF6FF] text-[#2563EB] border border-[#BFDBFE]',
  ready: 'bg-[#FFFBEB] text-[#B45309] border border-[#FDE68A]',
  uploading: 'bg-[#EFF6FF] text-[#2563EB] border border-[#BFDBFE]',
  published: 'bg-[#F0FDF4] text-[#16A34A] border border-[#BBF7D0]',
  uploaded_unlisted: 'bg-[#F0FDF4] text-[#15803D] border border-[#BBF7D0]',
  uploaded_private: 'bg-[#F5F5F5] text-[#404040] border border-[#D4D4D4]',
  uploaded: 'bg-[#F0FDF4] text-[#15803D] border border-[#BBF7D0]',
  failed: 'bg-[#FFF1F2] text-[#BE123C] border border-[#FECDD3]',
  interrupted: 'bg-[#FFF7ED] text-[#C2410C] border border-[#FED7AA]',
  cancelled: 'bg-[#F5F5F5] text-[#737373] border border-[#E5E5E5]',
}

function icon(state: JobLifecycleState, size: number): React.ReactNode {
  const props = { size, strokeWidth: 1.5 }
  switch (state) {
    case 'rendering':
    case 'uploading':
      return <Loader {...props} className="animate-spin" />
    case 'ready': return <UploadCloud {...props} />
    case 'published': return <Globe {...props} />
    case 'uploaded_private':
    case 'uploaded_unlisted': return <EyeOff {...props} />
    case 'uploaded': return <CheckCircle {...props} />
    case 'failed': return <XCircle {...props} />
    case 'interrupted': return <AlertCircle {...props} />
    case 'cancelled': return <Ban {...props} />
    default: return <Clock {...props} />
  }
}

export function JobLifecycleBadge({
  job,
  size = 'md',
  lifecycleOverride,
}: {
  job: Parameters<typeof jobLifecycle>[0]
  size?: 'sm' | 'md'
  lifecycleOverride?: JobLifecycle
}) {
  const lifecycle = lifecycleOverride ?? jobLifecycle(job)
  const state = (lifecycle.state in PILL ? lifecycle.state : 'queued') as JobLifecycleState
  const sizing = size === 'sm'
    ? 'gap-1 px-2 py-0.5 text-[11px]'
    : 'gap-1.5 px-2.5 py-1 text-xs'
  return (
    <span
      data-testid="job-lifecycle-badge"
      data-state={state}
      title={lifecycle.next_step || undefined}
      className={`inline-flex items-center rounded-full font-medium ${sizing} ${lifecycleOverride?.tone === 'neutral' ? PILL.queued : PILL[state]}`}
    >
      {icon(state, size === 'sm' ? 11 : 12)} {lifecycle.label}
    </span>
  )
}
