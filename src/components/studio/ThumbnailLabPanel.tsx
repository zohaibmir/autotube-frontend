import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Beaker, CheckCircle2, Loader2, Maximize2, RefreshCw, Smartphone, Timer } from 'lucide-react'
import { thumbnailLabApi, type ThumbnailLabSample } from '@api/services'
import { apiErrorMessage } from '@lib/apiError'

type PreviewKind = 'original' | 'improved' | 'mobile' | 'safe'

function ThumbnailImage({ sample, kind, label }: {
  sample: ThumbnailLabSample
  kind: PreviewKind
  label: string
}) {
  const [url, setUrl] = useState<string | null>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    let active = true
    let objectUrl: string | null = null
    thumbnailLabApi.image(sample.images[kind])
      .then((value) => {
        if (!active) {
          URL.revokeObjectURL(value)
          return
        }
        objectUrl = value
        setUrl(value)
      })
      .catch(() => setError(true))
    return () => {
      active = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [sample.id, kind])

  if (error) return <div className="aspect-video bg-red-50 text-red-700 text-xs flex items-center justify-center">Preview unavailable</div>
  if (!url) return <div className="aspect-video bg-[#F5F5F5] flex items-center justify-center"><Loader2 size={16} className="animate-spin text-[#A3A3A3]" /></div>
  return <img src={url} alt={label} className="w-full h-full object-contain bg-[#F5F5F5]" />
}

export function ThumbnailLabPanel() {
  const [selected, setSelected] = useState<string | null>(null)
  const query = useQuery({
    queryKey: ['thumbnail-lab-samples'],
    queryFn: () => thumbnailLabApi.samples(),
    staleTime: 60_000,
  })

  const selectedSample = query.data?.samples.find((sample) => sample.id === selected)

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-[#E5E5E5] bg-white p-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Beaker size={16} />
              <h2 className="text-sm font-semibold text-[#0A0A0A]">Thumbnail Lab</h2>
              <span className="rounded-full bg-amber-100 text-amber-800 px-2 py-0.5 text-[10px] font-semibold">ISOLATED</span>
            </div>
            <p className="text-xs text-[#737373] mt-1">
              Four real examples only. These files do not feed the production pipeline or upload to YouTube.
            </p>
          </div>
          <button
            onClick={() => query.refetch()}
            disabled={query.isFetching}
            className="h-8 px-3 border border-[#E5E5E5] rounded text-xs flex items-center gap-1.5"
          >
            <RefreshCw size={12} className={query.isFetching ? 'animate-spin' : ''} />
            Refresh
          </button>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-4">
          <div className="rounded border border-[#E5E5E5] p-3">
            <p className="text-lg font-semibold">2</p>
            <p className="text-[10px] text-[#737373] uppercase tracking-wide">Long-form</p>
          </div>
          <div className="rounded border border-[#E5E5E5] p-3">
            <p className="text-lg font-semibold">2</p>
            <p className="text-[10px] text-[#737373] uppercase tracking-wide">Shorts</p>
          </div>
          <div className="rounded border border-[#E5E5E5] p-3">
            <p className="text-lg font-semibold">4</p>
            <p className="text-[10px] text-[#737373] uppercase tracking-wide">Distinct concepts</p>
          </div>
          <div className="rounded border border-[#E5E5E5] p-3">
            <p className="text-lg font-semibold text-emerald-700">0</p>
            <p className="text-[10px] text-[#737373] uppercase tracking-wide">Production changes</p>
          </div>
        </div>
      </div>

      {query.isError && (
        <div className="rounded border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          {apiErrorMessage(query.error, 'Could not build the thumbnail lab samples.')}
        </div>
      )}

      <div className="grid lg:grid-cols-2 gap-4">
        {query.data?.samples.map((sample) => (
          <button
            key={sample.id}
            type="button"
            onClick={() => setSelected(sample.id)}
            className={[
              'text-left rounded-xl border bg-white overflow-hidden transition-colors',
              selected === sample.id ? 'border-[#0A0A0A]' : 'border-[#E5E5E5] hover:border-[#A3A3A3]',
            ].join(' ')}
          >
            <div className="grid grid-cols-2">
              <div className="p-2 border-r border-[#E5E5E5]">
                <p className="text-[9px] font-semibold uppercase tracking-wide text-[#A3A3A3] mb-1.5">Current</p>
                <div className={sample.format === 'short' ? 'aspect-[9/16] max-h-[260px]' : 'aspect-video'}>
                  <ThumbnailImage sample={sample} kind="original" label={`${sample.topic} current thumbnail`} />
                </div>
              </div>
              <div className="p-2">
                <p className="text-[9px] font-semibold uppercase tracking-wide text-emerald-700 mb-1.5">Lab concept</p>
                <div className={sample.format === 'short' ? 'aspect-[9/16] max-h-[260px]' : 'aspect-video'}>
                  <ThumbnailImage sample={sample} kind="improved" label={`${sample.topic} improved thumbnail`} />
                </div>
              </div>
            </div>
            <div className="p-3 border-t border-[#E5E5E5]">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[#0A0A0A]">{sample.topic}</p>
                <span className="text-[10px] rounded bg-[#F5F5F5] px-2 py-0.5 text-[#525252]">{sample.format}</span>
              </div>
              <p className="text-[11px] text-[#737373] mt-1">{sample.template.replace(/_/g, ' ')} · “{sample.headline}”</p>
            </div>
          </button>
        ))}
      </div>

      {selectedSample && (
        <div className="rounded-xl border border-[#E5E5E5] bg-white p-5">
          <div className="flex items-center gap-2 mb-4">
            <CheckCircle2 size={15} className="text-emerald-700" />
            <h3 className="text-sm font-semibold">{selectedSample.topic}</h3>
          </div>
          <div className="grid md:grid-cols-3 gap-3">
            {[
              ['Actual size', 'improved', <Maximize2 size={13} />],
              ['Mobile readability', 'mobile', <Smartphone size={13} />],
              ['Duration-safe zone', 'safe', <Timer size={13} />],
            ].map(([label, kind, icon]) => (
              <div key={String(kind)} className="border border-[#E5E5E5] rounded-lg overflow-hidden">
                <div className="px-3 py-2 text-[11px] font-medium flex items-center gap-1.5">
                  {icon}{label}
                </div>
                <div className={selectedSample.format === 'short' ? 'aspect-[9/16]' : 'aspect-video'}>
                  <ThumbnailImage sample={selectedSample} kind={kind as PreviewKind} label={`${selectedSample.topic} ${label}`} />
                </div>
              </div>
            ))}
          </div>
          <div className="grid sm:grid-cols-2 gap-3 mt-4 text-xs">
            <div className="rounded bg-[#FAFAFA] p-3">
              <p className="font-medium mb-1">Exact rendered copy</p>
              <p className="text-[#525252]">{selectedSample.headline}</p>
              <p className="text-[#737373]">{selectedSample.subheadline}</p>
            </div>
            <div className="rounded bg-[#FAFAFA] p-3">
              <p className="font-medium mb-1">Isolation and safety</p>
              <p className="text-[#525252]">Uses existing local run frames. Exact text is rendered locally.</p>
              <p className="text-[#737373] mt-1">Production pipeline flag: false. No upload action is available.</p>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
