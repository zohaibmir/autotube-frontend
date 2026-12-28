import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { analyticsApi } from '@api/services'
import { useAuthStore } from '@store/auth'
import ProductAnalytics from './ProductAnalytics'
import WorkflowActivity from './WorkflowActivity'

const reports = { Activation: ProductAnalytics, 'Editor activity': WorkflowActivity, 'Product health': ProductHealth }
const workflows: Record<string, string> = {
  pipeline: 'Video jobs', preview: 'Quick Preview', cinematic: 'Cinematic takes',
}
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
        <details className="mt-4 text-neutral-600">
          <summary className="cursor-pointer">How to interpret this report</summary>
          <p className="mt-2">Each job or take counts once by recorded start date and latest status. A retry saved to the same job replaces its earlier result. Failure rates exclude cancellations and unresolved work. A failed take can include setup or storage errors. Providers are shown only for identified takes.</p>
          <p className="mt-2">Each period requires {data.minimum} customers per group. These operational records exclude staff and are independent of optional editor measurement. Changes are in percentage points.</p>
        </details>
      </>}
  </section>
}
