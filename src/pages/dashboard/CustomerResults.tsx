import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { analyticsApi } from '@api/services'
import { useAuthStore } from '@store/auth'

type Ratio = {count: number; eligible: number} | null
const percentage = new Intl.NumberFormat(undefined, {style:'percent', maximumFractionDigits:1})

function ratio(value: Ratio) {
  return value ? percentage.format(value.count / value.eligible) + ' · ' + value.count + ' of ' + value.eligible : 'Insufficient data'
}

function amount(currency: string, units: number) {
  const format = new Intl.NumberFormat('en-US', {style:'currency', currency, currencyDisplay:'code'})
  const decimals = ['isk', 'ugx'].includes(currency) ? 2 : format.resolvedOptions().maximumFractionDigits ?? 2
  return format.format(units / 10 ** decimals)
}

export default function CustomerResults() {
  const [days, setDays] = useState(90)
  const account = useAuthStore(s => s.user?.id)
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['customer-results', account, days],
    queryFn: () => analyticsApi.productEvidence(days),
    staleTime: 300_000,
    retry: false,
  })
  return <section aria-labelledby="results-heading" className="app-surface mb-6 space-y-4 p-4 text-xs leading-relaxed">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 id="results-heading" className="text-sm font-semibold">Results &amp; revenue</h2>
      <select aria-label="Results period" value={days} className="rounded-lg border bg-white p-2"
        onChange={event => setDays(Number(event.target.value))}>
        {[7,30,90].map(n => <option key={n} value={n}>Last {n} days</option>)}
      </select>
    </div>
    {isLoading ? <p role="status">Loading results…</p> : isError
      ? <p role="alert">Results unavailable. <button className="underline" onClick={()=>refetch()}>Retry</button></p>
      : data && <>
        <div>
          <h3 className="text-sm font-semibold">Editor activity after signup</h3>
          <p className="mt-1 text-neutral-600">Verified signups with an opted-in editor action in their first 24 hours. Each window must close and include at least {data.minimum} accounts. Scheduled jobs alone never count.</p>
        </div>
        <dl className="grid gap-3 md:grid-cols-3">
          {([['Result in 24 hours', data.usable], ['Editor return on day 7', data.day7], ['Editor return on day 30', data.day30]] as const).map(([label, value]) =>
            <div key={label} className="rounded-xl bg-neutral-50 p-3">
              <dt>{label}</dt><dd className="mt-1 text-base font-semibold tabular-nums">{ratio(value)}</dd>
            </div>)}
        </dl>
        <p className="text-neutral-600">A result means at least one second of video playback or a requested cinematic download with the file already in the browser. Saving to disk is unconfirmed. Returns count editor actions on the indicated UTC date.</p>
        <div className="rounded-xl border p-3">
          <h3 className="font-semibold">Campaigns and first payments</h3>
          <p className="my-2 text-neutral-600">Only verified local signups that opted in at registration. Payment rates use positive non-renewal invoices within 30 days among mature signups.</p>
          {!data.campaigns.length && <p>No campaign has enough verified signups yet.</p>}
          {data.campaigns.map(c => <div key={c.name} className="flex flex-wrap justify-between gap-2 border-t py-2">
            <strong className="capitalize">{c.name}</strong><span>{c.signups} signups</span><span>Paid · {ratio(c.paid)}</span>
          </div>)}
        </div>
        <div className="rounded-xl border p-3">
          <h3 className="font-semibold">Stripe payments · {data.live ? 'Live' : 'Test mode'}</h3>
          <p className="my-2 text-neutral-600">All received charge and refund records by creation date, including previous customers. Net subtracts successful refunds only. Fees, disputes and payouts are excluded.</p>
          {!data.money.length && <p>No payment records received for this period. Check webhook delivery before interpreting this as zero.</p>}
          {data.money.map(row => <dl key={row.currency} className="grid gap-3 border-t py-3 sm:grid-cols-2 lg:grid-cols-4">
            {([['Captured',row.gross],['Refunded',row.refunded],['Pending refunds',row.pending],['Net',row.net]] as const).map(([key,value]) =>
              <div key={key}><dt>{key}</dt><dd className="font-semibold tabular-nums">{amount(row.currency,value)}</dd></div>)}
          </dl>)}
        </div>
      </>}
  </section>
}
