import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import apiClient from '@api/client'
import { apiErrorMessage } from '@lib/apiError'

type Item = {
  id: string; user_id: string; estimated_usd: number; actual_usd: number | null
  status: string; sample_status: string | null; credit_status: string | null
  provider: string | null; model: string | null; task: string | null
  actor_id: string | null; outcome: string | null; reference: string | null
  charged_at: string | null; resolved_at: string | null
}
type Review = { items: Item[]; has_more: boolean }
const path = '/api/admin/cinematic-budget'
const key = ['admin', 'cinematic-budget']
const input = 'mt-1 block w-full rounded-md border border-neutral-300 bg-white p-2 text-sm'

export default function CinematicBudget() {
  const cache = useQueryClient()
  const [state, setState] = useState<'uncertain' | 'resolved'>('uncertain')
  const [offset, setOffset] = useState(0)
  const [selected, setSelected] = useState('')
  const [message, setMessage] = useState('')
  const query = useQuery({
    queryKey: [...key, state, offset],
    queryFn: async () => (await apiClient.get<Review>(path, { params: { state, offset, limit: 20 } })).data,
  })
  return <section className="app-surface p-5 space-y-4 text-sm" aria-label="Cinematic budget reconciliation">
    <h2 className="font-semibold text-base">Cinematic budget reconciliation</h2>
    <p>Review provider task history and invoices before releasing uncertain platform exposure.
      This never refunds or charges customer credits, retries a render, or updates the usage ledger.</p>
    <p>Use only an invoice or task reference as evidence. Do not enter API keys, payment details or customer personal data.</p>
    <div className="flex flex-wrap items-center gap-3">
      <label>Review status<select className={input} value={state} onChange={e => {
        setState(e.target.value as 'uncertain' | 'resolved'); setOffset(0); setSelected('')
      }}><option value="uncertain">Needs review</option><option value="resolved">Resolved</option></select></label>
      <button className="min-h-11 underline" onClick={() => query.refetch()}>Refresh budget review</button>
    </div>
    {query.isPending && <p role="status">Loading budget review...</p>}
    {query.isError && <p role="alert">{apiErrorMessage(query.error, 'Could not load budget review. Refresh to retry.')}</p>}
    {message && <p role="status">{message}</p>}
    {query.data && <>
      {!query.data.items.length && <p role="status">No {state === 'uncertain' ? 'uncertain commitments on this page' : 'resolved commitments on this page'}.</p>}
      <div className="space-y-3">{query.data.items.map(item => <article key={item.id} className="rounded-lg border p-4 space-y-2">
        <h3 className="font-semibold break-all">{item.model ?? 'Unknown model'} - {item.id}</h3>
        <p className="break-all">Account: {item.user_id}. Provider: {item.provider ?? 'unknown'}. Task: {item.task ?? 'not recorded'}.</p>
        <p>Reserved estimate: ${item.estimated_usd.toFixed(6)}. Take: {item.sample_status ?? 'missing'}.
          Customer reservation: {item.credit_status ?? 'missing'}.</p>
        {item.outcome ? <div className="space-y-1">
          <p>Decision: {item.outcome === 'no_charge' ? 'No provider charge' : `Confirmed charge: $${item.actual_usd?.toFixed(6)}`}.
            {item.charged_at && ` Charged: ${new Date(item.charged_at).toLocaleString()}.`}</p>
          <p className="break-all">Evidence: {item.reference}</p>
          <p className="break-all">Resolved by {item.actor_id} at {item.resolved_at && new Date(item.resolved_at).toLocaleString()}.</p>
        </div> : <>
          <button className="min-h-11 underline disabled:opacity-50"
            disabled={item.sample_status !== 'failed' || item.credit_status !== 'released'}
            onClick={() => setSelected(selected === item.id ? '' : item.id)}>Review commitment {item.id}</button>
          {(item.sample_status !== 'failed' || item.credit_status !== 'released') &&
            <p>Wait for a failed take and a released customer reservation before resolving exposure.</p>}
          {selected === item.id && <Decision key={item.id} item={item} done={() => {
            setSelected(''); setMessage('Budget reconciliation recorded. Customer credits were not changed.')
            cache.invalidateQueries({ queryKey: key })
          }} />}
        </>}
      </article>)}</div>
      <div className="flex gap-4">
        <button className="min-h-11 underline disabled:opacity-50" disabled={offset === 0 || query.isFetching}
          onClick={() => { setOffset(offset - 20); setSelected('') }}>Previous commitments</button>
        <button className="min-h-11 underline disabled:opacity-50" disabled={!query.data.has_more || query.isFetching}
          onClick={() => { setOffset(offset + 20); setSelected('') }}>Next commitments</button>
      </div>
    </>}
  </section>
}

function Decision({ item, done }: { item: Item; done: () => void }) {
  const [outcome, setOutcome] = useState('no_charge')
  const [reference, setReference] = useState('')
  const [amount, setAmount] = useState('')
  const [chargedAt, setChargedAt] = useState('')
  const mutation = useMutation({
    mutationFn: async () => apiClient.post(path + '/' + encodeURIComponent(item.id) + '/reconcile', {
      outcome, reference: reference.trim(), cost_usd: outcome === 'charged' ? amount : '0',
      charged_at: outcome === 'charged' ? new Date(chargedAt).toISOString() : null, confirmed: true,
    }),
    onSuccess: done,
  })
  const valid = reference.trim().length >= 5 && (outcome === 'no_charge' ||
    (/^\d+(\.\d{1,6})?$/.test(amount) && Number(amount) > 0 && Number(amount) < 100_000_000 &&
      !!chargedAt && Number.isFinite(new Date(chargedAt).getTime()) && new Date(chargedAt).getTime() <= Date.now()))
  return <form className="space-y-3 border-t pt-3" onSubmit={e => {
    e.preventDefault()
    if (valid && !mutation.isPending && confirm(`Record ${outcome === 'no_charge' ? 'no provider charge' : '$' + amount + ' charged'} for ${item.id}? This audited decision cannot be edited here. Customer credits will not change.`)) mutation.mutate()
  }}>
    <fieldset disabled={mutation.isPending} className="space-y-3">
      <label>Provider outcome<select className={input} value={outcome} onChange={e => { setOutcome(e.target.value); mutation.reset() }}>
        <option value="no_charge">Verified no charge</option><option value="charged">Verified charged</option>
      </select></label>
      {outcome === 'charged' && <div className="grid gap-3 sm:grid-cols-2">
        <label>Actual provider cost ($)<input className={input} type="number" min="0.000001" step="0.000001" value={amount} onChange={e => setAmount(e.target.value)} required /></label>
        <label>Provider charge date/time (your timezone)<input className={input} type="datetime-local" value={chargedAt} onChange={e => setChargedAt(e.target.value)} required /></label>
      </div>}
      <label>Invoice or task evidence reference<input className={input} minLength={5} maxLength={500} value={reference} onChange={e => setReference(e.target.value)} required /></label>
      <p>Record the provider's confirmed charge date, not the review date. A larger actual charge can pause future admissions.</p>
      <button className="min-h-11 rounded-md bg-black px-4 py-2 text-white disabled:opacity-50" disabled={!valid}>Confirm budget reconciliation</button>
    </fieldset>
    {mutation.isError && <p role="alert">{apiErrorMessage(mutation.error, 'Could not confirm reconciliation. Refresh before retrying.')}</p>}
  </form>
}
