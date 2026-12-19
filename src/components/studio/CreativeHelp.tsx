import { useState } from 'react'
import { kidsApi } from '@api/services'
import { apiErrorMessage } from '@lib/apiError'

type CreativeDraft = Parameters<typeof kidsApi.draftCreativeField>[0]

export function CreativeHelp({field, value, context, projectId, onApply, disabled}: {
  field: CreativeDraft['field']
  value: string
  context: string
  projectId?: string
  onApply: (value: string) => void
  disabled?: boolean
}) {
  const [proposal, setProposal] = useState<{before: string; after: string; context: string}>()
  const [undo, setUndo] = useState<{before: string; after: string}>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const current = proposal?.before === value && proposal.context === context ? proposal : undefined

  async function draft(action: CreativeDraft['action']) {
    setBusy(true)
    setError('')
    try {
      const result = await kidsApi.draftCreativeField({
        field, action, text: value, context: context.slice(0, 4000), project_id: projectId,
      })
      setProposal({before: value, after: result.text, context})
    } catch (error) {
      setError(apiErrorMessage(error, 'Could not generate a suggestion.'))
    } finally {
      setBusy(false)
    }
  }

  return <div role="group" aria-label={`${field} AI assistance`} className="space-y-2 text-xs">
    <div className="flex flex-wrap gap-2">
      <button type="button" className="rounded border px-2 py-1" disabled={busy || disabled}
        onClick={() => void draft(value.trim() ? 'improve' : 'draft')}>
        {busy ? 'Writing…' : `${value.trim() ? 'Improve' : 'Draft'} with AI · 1 credit`}
      </button>
      {value.trim() && <button type="button" disabled={busy || disabled}
        onClick={() => void draft('shorten')}>Shorten · 1 credit</button>}
      {undo?.after === value && <button type="button" disabled={busy || disabled} onClick={() => {
        onApply(undo.before)
        setUndo(undefined)
      }}>Undo AI edit</button>}
    </div>
    {error && <p role="alert">{error}</p>}
    {current && <div className="space-y-2 rounded border bg-neutral-50 p-2">
      {current.before && <p className="whitespace-pre-wrap text-neutral-600">Current · {current.before}</p>}
      <p className="whitespace-pre-wrap">{current.after}</p>
      <div className="flex flex-wrap gap-3">
        <button type="button" disabled={busy || disabled} onClick={() => {
          onApply(current.after)
          setUndo(current)
          setProposal(undefined)
        }}>Apply suggestion</button>
        <button type="button" onClick={() => setProposal(undefined)}>Dismiss</button>
        <button type="button" disabled={busy || disabled}
          onClick={() => void draft('alternative')}>Try another · 1 credit</button>
      </div>
    </div>}
  </div>
}

