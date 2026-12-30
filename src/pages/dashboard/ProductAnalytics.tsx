import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { analyticsApi } from '@api/services'
import { useAuthStore } from '@store/auth'

const labels: Record<string, string> = {
  signups: 'New accounts', channel_setup: 'Channel profile', job_started: 'Started a job',
  first_render: 'Finished a job', first_render_24h: 'Any job within 24h', video_job_24h: 'Video job within 24h',
  second_render_day: 'Finished on multiple days', first_publication: 'YouTube upload',
  failure_recovery: 'Recovered after failure', retained_day_7: 'Day 7 activity', retained_day_30: 'Day 30 activity',
}

function duration(minutes: number | null | undefined) {
  if (minutes == null) return '—'
  if (minutes < 1) return '<1 min'
  if (minutes < 60) return Math.round(minutes) + ' min'
  return minutes < 1440 ? (minutes / 60).toFixed(1) + ' hr' : (minutes / 1440).toFixed(1) + ' days'
}

const percent = new Intl.NumberFormat('en', {style: 'percent', maximumFractionDigits: 1})

export default function ProductAnalytics() {
  const owner = useAuthStore(s => s.user?.id)
  const [days, setDays] = useState(90)
  const report = useQuery({
    queryKey: ['admin-product-funnel', owner, days],
    queryFn: () => analyticsApi.productFunnel(days),
    staleTime: 300_000,
    retry: false,
  })
  const data = report.data
  const steps = data?.steps ?? []
  const metric = (key: string) => steps.find(s => s.name === key)
  const total = metric('signups')?.count ?? 0
  const started = metric('job_started')?.count ?? 0
  const finished = metric('first_render')?.count ?? 0
  const video = metric('video_job_24h')
  const fast = video ?? metric('first_render_24h')
  const gap = Math.max(0, started - finished)

  return <section aria-labelledby="product-heading" className="app-surface mb-6 overflow-hidden">
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200 p-4">
      <div>
        <h2 id="product-heading" className="font-semibold text-sm">Product analytics</h2>
        <p className="mt-1 text-xs text-neutral-600">What new customers do after signup</p>
      </div>
      <select aria-label="Signup period" className="rounded-lg border border-neutral-300 bg-white p-2 text-xs"
        value={days} onChange={e => setDays(Number(e.target.value))}>
        {[30, 60, 90, 180, 365].map(n => <option key={n} value={n}>Joined in the last {n} days</option>)}
      </select>
    </div>
    {report.isLoading ? <p role="status" className="p-4 text-sm">Loading customer milestones…</p>
      : report.isError ? <p role="alert" className="p-4 text-sm">Could not load product analytics. <button className="underline" onClick={() => report.refetch()}>Try again</button></p>
      : !fast ? <p className="p-4 text-xs">Customer milestones require the updated analytics API.</p>
      : !total ? <p className="p-4 text-sm">No new customer accounts in this period. Try a longer window.</p>
      : <>
        <div className="grid gap-3 p-4 sm:grid-cols-3">
          {[
            ['New accounts', total.toLocaleString(), 'Excludes staff and system accounts'],
            [video ? 'Video job within 24h' : 'Any job within 24h', fast.rate == null ? '—' : percent.format(fast.rate), fast.eligible ? fast.count+' of '+fast.eligible+' eligible accounts' : 'No complete 24-hour windows'],
            ['Median time to first finish', duration(data?.median_first_render_minutes), 'From signup · '+data?.timed_accounts+' timed accounts'],
          ].map(([label, value, note]) => <div key={label} className="rounded-xl bg-neutral-50 p-3">
            <p className="text-xs text-neutral-600">{label}</p>
            <p className="my-1 text-2xl font-semibold tabular-nums">{value}</p>
            <p className="text-xs text-neutral-600">{note}</p>
          </div>)}
        </div>
        <p className="px-4 pb-4 text-xs leading-relaxed text-neutral-600">
          <strong>Activation estimate.</strong> {video ? 'The 24-hour rate excludes labeled previews and cinematic publication records.' : 'The 24-hour rate includes previews and publication records.'} Jobs can run automatically. Completion does not confirm playback or download. See Results &amp; revenue for opted-in playback and delivery.
        </p>
        <div className="grid gap-x-8 gap-y-4 px-4 pb-4 lg:grid-cols-2">
          {[
            {title:'Customer milestones', keys:['channel_setup','job_started','first_render','first_publication']},
            {title:'Repeat activity and recovery', keys:['second_render_day','failure_recovery','retained_day_7','retained_day_30']},
          ].map(group => <div key={group.title}>
            <h3 className="mb-3 text-xs font-semibold">{group.title}</h3>
            {group.keys.map(key => {
              const step = metric(key)
              if (!step) return null
              return <div key={key} className="mb-3">
                <div className="mb-1 flex flex-wrap justify-between gap-1 text-xs">
                  <span>{labels[key]}</span>
                  <span className="tabular-nums text-neutral-600">{step.rate == null ? 'Not eligible yet' :
                    step.count+' / '+step.eligible+' · '+percent.format(step.rate)}</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-neutral-100">
                  <div className="h-full rounded-full bg-teal-700" style={{width:100*(step.rate ?? 0)+'%'}} />
                </div>
              </div>
            })}
          </div>)}
        </div>
        <div className="mx-4 mb-4 rounded-lg bg-teal-50 p-3 text-xs text-teal-950">
          <strong>Before the first finish</strong>
          <p className="mt-1">{total-started} accounts have no recorded job. {gap} started a job without a recorded finish. Some may still be processing.</p>
        </div>
        <details className="border-t border-neutral-200 p-4 text-xs leading-relaxed text-neutral-600">
          <summary className="cursor-pointer font-medium">How these numbers are calculated</summary>
          <p className="my-2">{data?.methodology}</p>
          {steps.map(s => <p key={s.name}><strong>{labels[s.name] ?? s.name}</strong> · {s.evidence}</p>)}
          <p className="mt-2">Calculated {new Date(data!.freshness).toLocaleString()}</p>
        </details>
      </>}
  </section>
}
