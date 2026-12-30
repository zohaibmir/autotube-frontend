import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { analyticsApi } from '@api/services'
import { useAuthStore } from '@store/auth'

const names: Record<string,string> = {
  topic_chosen: 'Chose a topic', script_accepted: 'Continued with a script',
  submitted: 'Submitted for generation', queued: 'Added to queue',
  story_edited: 'Edited the story or action', frame_approved: 'Approved a frame',
  take_selected: 'Selected a take', preview_played: 'Played a finished preview',
  download_clicked: 'Clicked download',
  kids_title_edited: 'Edited the title', kids_story_requested: 'Requested a storyboard', kids_render_requested: 'Requested animation',
  clip_editor_opened: 'Opened Clips', clip_saved: 'Saved a vertical clip', clip_download_clicked: 'Clicked download',
  queue_form_opened: 'Opened Add topic', queue_topic_added: 'Added a topic', queue_run_requested: 'Started a queue item',
  calendar_form_opened: 'Opened scheduling form', calendar_topic_added: 'Scheduled a new topic', calendar_rescheduled: 'Rescheduled a topic',
}

const workflows = {
  new_video: ['New Video', 'topic_chosen', 'who chose a topic also submitted a job or added it to the queue.'],
  cinematic: ['Cinematic Studio', 'story_edited', 'who edited a story also played a preview or clicked download.'],
  kids: ['Kids Studio', 'kids_title_edited', 'who edited a title also requested a storyboard.'],
  reels: ['Animated reels', 'clip_editor_opened', 'who opened Clips also saved a vertical clip.'],
  queue: ['Queue', 'queue_form_opened', 'who opened Add topic also added a topic.'],
  calendar: ['Calendar', 'calendar_form_opened', 'who opened scheduling also scheduled a new topic.'],
}

export default function WorkflowActivity() {
  const account = useAuthStore(s => s.user?.id)
  const [days, setDays] = useState(30)
  const report = useQuery({
    queryKey: ['admin-product-activity', account, days],
    queryFn: () => analyticsApi.productActivity(days),
    staleTime: 300_000,
    retry: false,
  })
  return <section aria-labelledby="usage-title" className="app-surface mb-6 p-4 text-xs">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 id="usage-title" className="text-sm font-semibold">Editor activity</h2>
        <p className="mt-1 text-neutral-600">Distinct customers who opted in, including returning creators</p>
      </div>
      <select aria-label="Activity period" className="rounded-lg border border-neutral-300 bg-white p-2"
        value={days} onChange={event => setDays(Number(event.target.value))}>
        {[7,30,90].map(n => <option key={n} value={n}>Last {n} days</option>)}
      </select>
    </div>
    {report.isLoading ? <p role="status" className="mt-4">Loading activity…</p>
      : report.isError ? <p role="alert" className="mt-4">Editor activity unavailable. <button className="underline" onClick={()=>report.refetch()}>Retry</button></p>
      : <div className="mt-4 grid gap-3 lg:grid-cols-2">
        {report.data?.workflows?.map(item => {
          if (!workflows[item.studio]) return null
          const [title, start, detail] = workflows[item.studio]
          const starters = item.counts[start]
          return <div key={item.studio} className="min-w-0 space-y-3 rounded-xl border p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-1">
              <h3 className="text-sm font-semibold">{title}</h3>
              {item.accounts != null && <span className="tabular-nums text-neutral-600">{item.accounts.toLocaleString()} customers</span>}
            </div>
            {item.accounts == null ? <p className="text-neutral-600">Counts appear after {report.data.minimum} participating customers in this period.</p>
              : <>
                {Object.entries(item.counts).map(([name,n]) => <div key={name}>
                  <div className="flex justify-between gap-2"><span>{names[name]}</span><span className="tabular-nums">{n.toLocaleString()}</span></div>
                  <div className="mt-1 h-1.5 rounded-full bg-neutral-100">
                    <div className="h-full rounded-full bg-teal-700" style={{width:100*n/(item.accounts || 1)+'%'}} />
                  </div>
                </div>)}
                {item.reached != null && <p className="rounded-lg bg-teal-50 p-3 leading-relaxed text-teal-950">
                  <strong>{item.reached} of {starters}</strong> {detail}
                </p>}
              </>}
          </div>
        })}
      </div>}
    <details className="mt-4 leading-relaxed text-neutral-600">
      <summary className="cursor-pointer">How to read these counts</summary>
      <p className="mt-2">Each bar counts accounts that reached a step at least once. Quick Preview can skip the script editor. Returning creators can resume saved projects. Outcome comparisons include the same UTC day or a later day within the period, even across projects. A gap does not prove someone abandoned a project.</p>
    </details>
  </section>
}
