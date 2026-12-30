import CustomerResults from './CustomerResults'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useMeasurementId } from '@lib/useMeasurementId'
import { analyticsApi } from '@api/services'
import { useAuthStore } from '@store/auth'
import ProductAnalytics from './ProductAnalytics'
import WorkflowActivity from './WorkflowActivity'

const reports = { Activation: ProductAnalytics, 'Results & revenue': CustomerResults, 'Editor activity': WorkflowActivity, 'Product health': ProductHealth, 'Public website': PublicWebsite }
const workflows: Record<string, string> = {
  pipeline: 'Other video jobs', scheduled: 'Scheduled video jobs', preview: 'Quick Preview', cinematic: 'Cinematic takes',
}
const reasons: Record<string, string> = {
  interrupted: 'Interrupted jobs', timeout: 'Timeouts', credentials: 'Access or key errors',
  quota: 'Credits or quota', rate_limit: 'Request limits', unknown: 'Unclassified',
}
const money = new Intl.NumberFormat('en-US', {style: 'currency', currency: 'USD', maximumFractionDigits: 4})
const providers: Record<string, string> = {
  ltx: 'LTX', kling: 'Kling', minimax: 'MiniMax', wan: 'Wan', sync: 'Sync',
}

export default function ProductReports() {
  const [selected, select] = useState<keyof typeof reports>('Activation')
  const Report = reports[selected]
  return <>
    <div role="group" aria-label="Product reports" className="mb-3 flex flex-wrap gap-1">
      {(Object.keys(reports) as (keyof typeof reports)[]).map(label =>
        <button key={label} type="button" aria-pressed={selected === label} onClick={() => select(label)}
          className="rounded-lg border px-3 py-2 text-xs font-medium aria-pressed:bg-neutral-900 aria-pressed:text-white">
          {label}
        </button>)}
    </div>
    <Report />
  </>
}

function PublicWebsite() {
  const measurementId = useMeasurementId()
  return <section aria-labelledby="public-website" className="app-surface mb-6 p-4 text-xs leading-relaxed">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 id="public-website" className="text-sm font-semibold">Website analytics</h2>
      <span className="rounded-full bg-neutral-100 px-3 py-1 font-medium">
        {measurementId === null ? 'Checking GA4…' : measurementId ? 'GA4 configured' : 'GA4 off'}
      </span>
    </div>
    <p className="mt-2 text-neutral-600">{measurementId
      ? <>The API supplied <code>{measurementId}</code>. Verify delivery in Google Analytics Realtime.</>
      : <>Check <code>GA4_ENABLED</code> and <code>GA4_MEASUREMENT_ID</code> in Azure App Configuration under the production-api label.</>}</p>
    <div className="my-4 grid gap-3 md:grid-cols-2">
      <div className="rounded-xl border p-3">
        <h3 className="font-semibold">After visitor consent</h3>
        <p>Home, pricing, how it works, about, FAQ, extension, API key guide and blog. Published articles share one label.</p>
        <p className="mt-2">Link clicks include signup, pricing, contact, SEO tool and the extension store. A signup click indicates interest. Separate signup permission enables first-party campaign comparisons in Results & revenue.</p>
      </div>
      <div className="rounded-xl border p-3">
        <h3 className="font-semibold">Excluded from Google Analytics</h3>
        <p>Signed-in sessions, workspace activity, private links, contact and SEO forms, legal pages and unknown routes.</p>
        <p className="mt-2">Test in a signed-out browser with audience measurement enabled. Check Realtime for a page view and signup click.</p>
      </div>
    </div>
    <a className="font-medium underline" href="https://analytics.google.com/" target="_blank" rel="noopener noreferrer">Open Google Analytics</a>
  </section>
}

function comparison(rate: number | null, previous?: number | null) {
  if (rate == null || previous == null) return 'No comparison yet'
  const diff = Math.round((rate - previous) * 1000) / 10
  return diff === 0 ? 'Unchanged' : (diff > 0 ? '+' : '') + diff + ' percentage points'
}

const percent = new Intl.NumberFormat(undefined, {style: 'percent', maximumFractionDigits: 1})
type Row = Awaited<ReturnType<typeof analyticsApi.productHealth>>['workflows'][number]

function Outcomes({rows, labels}: {rows: Row[]; labels: Record<string, string>}) {
  return <ul className="divide-y">
    {rows.map(row => <li key={row.segment} className="flex flex-wrap justify-between gap-2 py-3">
      <div>
        <h4 className="font-semibold">{labels[row.segment]}</h4>
        <p className="mt-1 text-neutral-600">{row.failed} failed · {row.successful} succeeded</p>
        <p className="text-neutral-600">{row.unresolved} unresolved · {row.cancelled} cancelled</p>
      </div>
      <div className="sm:text-right">
        <p className="font-semibold">{row.rate == null ? 'No results yet' : percent.format(row.rate) + ' failed'}</p>
        <p className="mt-1 text-neutral-600">{comparison(row.rate, row.previous?.rate)}</p>
      </div>
    </li>)}
  </ul>
}

function ProductHealth() {
  const account = useAuthStore(s => s.user?.id)
  const [days, setDays] = useState(7)
  const {data, isLoading, isError, refetch} = useQuery({
    queryKey: ['admin-product-health', account, days],
    queryFn: () => analyticsApi.productHealth(days),
    staleTime: 300_000,
    retry: false,
  })
  const rows = data?.workflows.filter(row => workflows[row.segment]) ?? []
  const services = data?.workflows.filter(row => providers[row.segment]) ?? []
  const focus = [...rows].sort((a,b) => b.failed - a.failed)[0]
  const paid = data?.conversion.current
  const metrics = data?.operations
  return <section aria-labelledby="product-health" className="app-surface mb-6 p-4 text-xs leading-relaxed">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 id="product-health" className="text-sm font-semibold">Product health</h2>
      <select aria-label="Health period" className="rounded-lg border border-neutral-300 bg-white p-2"
        value={days} onChange={event => setDays(Number(event.target.value))}>
        {[7,30,90].map(n => <option key={n} value={n}>{n} complete days</option>)}
      </select>
    </div>
    {isLoading ? <p role="status">Loading outcomes…</p>
      : isError ? <p role="alert">Report unavailable. <button className="underline" onClick={() => refetch()}>Try again</button></p>
      : data && <>
        <p className="mt-1 text-neutral-600">{data.start} – {data.through} compared with the previous {days} days</p>
        {focus?.failed > 0 && <p className="mt-3 rounded-lg bg-amber-50 p-3 text-amber-950">
          <strong>Review {workflows[focus.segment]} first.</strong> {focus.failed} failures among {focus.failed + focus.successful} resolved attempts.
          {focus.segment === 'cinematic' ? ' Compare services below and check where takes stopped.' : ' Check failed steps before retrying jobs.'}
        </p>}
        <div className="mt-4 grid gap-3 lg:grid-cols-2">
          <div className="min-w-0 rounded-xl border p-4">
            <h3 className="text-sm font-semibold">Generation outcomes</h3>
            {rows.length ? <Outcomes rows={rows} labels={workflows}/> : <p className="mt-2">Waiting for {data.minimum} customers in a workflow.</p>}
            {!!data.signals?.length && <details className="mb-2">
              <summary className="cursor-pointer font-semibold">Video job failure signals</summary>
              <p className="my-1 text-neutral-600">Hints from job status and error wording, excluding cinematic takes.</p>
              {data.signals.map(signal => <p key={signal.reason} className="flex justify-between">
                <span>{reasons[signal.reason] ?? 'Unclassified'}</span><strong>{signal.failures}</strong>
              </p>)}
            </details>}
            {services.length > 0 && <details>
              <summary className="cursor-pointer font-semibold">Cinematic takes by provider</summary>
              <Outcomes rows={services} labels={providers}/>
            </details>}
          </div>
          <div className="min-w-0 rounded-xl border p-4">
            <h3 className="text-sm font-semibold">Paid within 30 days</h3>
            <p className="mt-1 text-neutral-600">Signed up {data.conversion.start} – {data.conversion.through}</p>
            {paid ? <>
              <p className="mt-4 text-2xl font-semibold tabular-nums">{percent.format(paid.rate)}</p>
              <p>{paid.paid} of {paid.signups} signups · {comparison(paid.rate, data.conversion.previous?.rate)}</p>
            </> : <p className="mt-3">Waiting for {data.minimum} signups with a full 30 days of history.</p>}
            <p className="mt-4 text-neutral-600">Counts accounts with a recorded positive subscription invoice payment within 30 days. Excludes renewals. Later refunds do not change this count.</p>
          </div>
        </div>
        {metrics && <dl className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {[
            ['Provider spend', metrics.spend_usd == null ? null : money.format(metrics.spend_usd)],
            ['Spend per successful creator', metrics.per_creator_usd == null ? null : money.format(metrics.per_creator_usd)],
            ['Accounts with refund notices', metrics.refunded],
            ['Accounts using the extension', metrics.extension],
          ].map(([label, value]) => <div key={label} className="rounded-xl border p-3">
            <dt className="text-neutral-600">{label}</dt>
            <dd className="mt-1 text-base font-semibold tabular-nums">{value ?? '—'}</dd>
          </div>)}
        </dl>}
        <details className="mt-4 text-neutral-600">
          <summary className="cursor-pointer">How to interpret this report</summary>
          <p className="mt-2">Each job or take counts once by recorded start date and latest status. A retry saved to the same job replaces its earlier result. Failure rates exclude cancellations and unresolved work. A failed take can include setup or storage errors. Providers are shown only for identified takes.</p>
          <p className="mt-2">Spend includes recorded positive platform costs for all work, excluding customer keys. Divide by the {metrics?.creators ?? 'eligible'} distinct creators with a successful video job or cinematic take. Quick previews and publication records do not count as successes here.</p>
          <p className="mt-2">Refund notices include partial refunds. Extension activity counts accounts whose extension token was last used during the period. Anonymous use is unavailable. A dash means missing or insufficient records.</p>
          <p className="mt-2">Scheduled jobs have a matching automatic dispatch. Other jobs can include older automation without that link.</p>
          <p className="mt-2">Each period requires {data.minimum} customers per group. These operational records exclude staff and are independent of optional editor measurement. Changes are in percentage points.</p>
        </details>
      </>}
  </section>
}
