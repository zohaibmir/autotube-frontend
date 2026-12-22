import { useEffect, useState } from 'react'

import { Copy, CheckCheck, Loader2, RefreshCw, X, Plus } from 'lucide-react'
import { useMutation, useQuery } from '@tanstack/react-query'

import { aiApi, channelOpsApi } from '@api/services'
import { useToast } from '@components/Toast'
import { useChannels } from '@hooks/useJobs'

// ─── Types ────────────────────────────────────────────────────────────────────

interface SeoResult {
  titles:           string[]
  selectedTitle:    string
  description:      string
  tags:             string[]
  uploadTimingHint: string
  chapters:         { time: string; label: string }[]
}

const REGIONS   = ['Global', 'US', 'UK', 'CA', 'AU', 'IN', 'PK', 'AE']
// Fallback only, used until YouTube answers. The real list comes from /api/channel/video-categories,
// because the assignable set differs by region — Sweden, for example, has no Nonprofits category.
const CATEGORY_FALLBACK = [
  { id: '27', title: 'Education' },
  { id: '24', title: 'Entertainment' },
  { id: '28', title: 'Science & Technology' },
  { id: '15', title: 'Pets & Animals' },
  { id: '22', title: 'People & Blogs' },
]

// ─── Tag chip ─────────────────────────────────────────────────────────────────

function TagChip({ tag, onRemove }: { tag: string; onRemove?: () => void }) {
  return (
    <span className="inline-flex items-center gap-1 h-6 px-2 bg-[#F5F5F5] border border-[#E5E5E5] text-[11px] text-[#525252] rounded">
      {tag}
      {onRemove && (
        <button onClick={onRemove} className="text-[#A3A3A3] hover:text-[#DC2626] transition-colors ml-0.5">
          <X size={9} strokeWidth={2} />
        </button>
      )}
    </span>
  )
}

// ─── SEO Page ─────────────────────────────────────────────────────────────────

export default function SeoGeneratorPage() {
  const toast    = useToast()
  const [topicInput, setTopicInput] = useState('')
  const [scriptInput, setScriptInput] = useState('')
  const { data: channels = [] } = useChannels()
  const [channelSlug, setChannelSlug] = useState('')

  const [region,    setRegion]    = useState('Global')
  const [categoryId, setCategoryId] = useState<string>('')
  const [result,    setResult]    = useState<SeoResult | null>(null)
  const [newTag,    setNewTag]    = useState('')
  const [copied,    setCopied]    = useState<Record<string, boolean>>({})

  // Real categories for the channel's region, plus the default this channel already saves for uploads.
  // The default is what makes this page agree with the channel's Setup tab instead of always saying
  // "Education".
  const { data: categoryData } = useQuery({
    queryKey: ['video-categories', channelSlug || 'default'],
    queryFn: () => channelOpsApi.videoCategories(channelSlug || undefined),
    staleTime: 60 * 60 * 1000,
  })
  const categories = categoryData?.categories?.length ? categoryData.categories : CATEGORY_FALLBACK

  useEffect(() => {
    if (!categoryId && categoryData) {
      setCategoryId(categoryData.default_id || categories[0]?.id || '')
    }
  }, [categoryData, categoryId, categories])

  const category = categories.find((c) => c.id === categoryId)?.title || 'Education'

  const copy = (key: string, text: string) => {
    navigator.clipboard.writeText(text)
    setCopied((p) => ({ ...p, [key]: true }))
    setTimeout(() => setCopied((p) => ({ ...p, [key]: false })), 2000)
  }

  const generateMutation = useMutation({
    // No offline fallback, deliberately. This used to return a fabricated package -- three invented
    // titles, an invented description, invented tags, and an `uploadTimingHint` that claimed to know
    // the viewer's best upload windows -- whenever the request produced no HTTP response at all.
    // Nothing labelled it, so it was indistinguishable from real output, and the creator's very next
    // step is to paste it into YouTube. A network failure is a network failure: say so, let them retry.
    mutationFn: async () => {
      const data = await aiApi.seo({
        topic:    topicInput.trim(),
        script:   scriptInput.trim() || undefined,
        region:   region !== 'Global' ? region : undefined,
        category,
        channel_slug: channelSlug || undefined,
      })
      return data as SeoResult
    },
    onSuccess: (data) => {
      setResult(data)
    },
    onError: (err: any) => {
      const detail = err?.response?.data?.detail
      toast.error(typeof detail === 'string' ? detail : 'SEO generation failed')
    },
  })

  const handleGenerate = () => {
    if (!topicInput.trim()) {
      toast.error('Enter a video topic first')
      return
    }
    generateMutation.mutate()
  }

  const removeTag = (tag: string) => {
    if (!result) return
    setResult({ ...result, tags: result.tags.filter((t) => t !== tag) })
  }

  const addTag = () => {
    if (!newTag.trim() || !result) return
    setResult({ ...result, tags: [...result.tags, newTag.trim()] })
    setNewTag('')
  }

  return (
    <div className="max-w-[900px] mx-auto px-6 py-6">
      {/* Header */}
      <div className="mb-5 flex items-start justify-between">
        <div>
          <h1 className="text-[18px] font-semibold text-[#0A0A0A]">SEO</h1>
          {topicInput.trim() && (
            <p className="text-[13px] text-[#525252] mt-0.5 max-w-lg truncate" title={topicInput}>
              {topicInput}
            </p>
          )}
        </div>
      </div>

      <div className="space-y-3 mb-5 p-4 bg-white border border-[#E5E5E5] rounded-lg">
        <label htmlFor="seo-channel" className="block text-[11px] font-medium text-[#525252]">Channel publishing defaults
          <select id="seo-channel" value={channelSlug} onChange={event => { setChannelSlug(event.target.value); setCategoryId(''); setResult(null) }}
            disabled={generateMutation.isPending} className="mt-1 block w-full h-9 px-3 text-[13px] bg-white border border-[#E5E5E5] rounded">
            <option value="">General SEO (no channel)</option>
            {channels.map(channel => <option key={channel.slug} value={channel.slug}>{channel.name || channel.slug}</option>)}
          </select>
        </label>
        <label className="block text-[11px] font-medium text-[#525252]" htmlFor="seo-topic">
          Video topic <span className="text-[#DC2626]">*</span>
          <input
            id="seo-topic"
            type="text"
            value={topicInput}
            onChange={(e) => setTopicInput(e.target.value)}
            placeholder="What is your video about?"
            maxLength={200}
            className="mt-1 block w-full h-9 px-3 text-[13px] font-normal text-[#0A0A0A] bg-[#FAFAFA] border border-[#E5E5E5] rounded focus:outline-none focus:border-[#0A0A0A] transition-colors placeholder:text-[#A3A3A3]"
          />
        </label>
        <label className="block text-[11px] font-medium text-[#525252]" htmlFor="seo-script">
          Script <span className="font-normal text-[#A3A3A3]">(optional)</span>
          <textarea
            id="seo-script"
            value={scriptInput}
            onChange={(e) => setScriptInput(e.target.value)}
            rows={4}
            placeholder="Paste your script to tailor the description and chapters."
            className="mt-1 block w-full px-3 py-2 text-[13px] font-normal leading-relaxed text-[#0A0A0A] bg-[#FAFAFA] border border-[#E5E5E5] rounded resize-y focus:outline-none focus:border-[#0A0A0A] transition-colors placeholder:text-[#A3A3A3]"
          />
        </label>
      </div>

      {/* Config row */}
      <div className="flex flex-wrap items-center gap-3 mb-5 p-4 bg-white border border-[#E5E5E5] rounded-lg">
        <div className="flex items-center gap-2">
          <label htmlFor="seo-region" className="text-[11px] font-medium text-[#A3A3A3] uppercase tracking-widest">Region</label>
          <select
            id="seo-region"
            value={region}
            onChange={(e) => setRegion(e.target.value)}
            className="h-7 pl-2 pr-6 text-[12px] bg-[#FAFAFA] border border-[#E5E5E5] rounded focus:outline-none focus:border-[#0A0A0A] transition-colors appearance-none"
          >
            {REGIONS.map((r) => <option key={r}>{r}</option>)}
          </select>
        </div>
        <div className="w-px h-5 bg-[#E5E5E5]" />
        <div className="flex items-center gap-2">
          <label htmlFor="seo-category" className="text-[11px] font-medium text-[#A3A3A3] uppercase tracking-widest">Category</label>
          <select
            id="seo-category"
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            className="h-7 pl-2 pr-6 text-[12px] bg-[#FAFAFA] border border-[#E5E5E5] rounded focus:outline-none focus:border-[#0A0A0A] transition-colors appearance-none"
          >
            {categories.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
          </select>
        </div>
        <button
          onClick={handleGenerate}
          disabled={generateMutation.isPending}
          className="ml-auto flex items-center gap-1.5 h-7 px-3 bg-[#0A0A0A] text-white text-[11px] font-medium rounded hover:bg-[#262626] transition-colors disabled:opacity-40"
        >
          {generateMutation.isPending
            ? <><Loader2 size={11} strokeWidth={1.5} className="animate-spin" /> Generating…</>
            : <><RefreshCw size={11} strokeWidth={1.5} /> {result ? 'Regenerate' : 'Generate SEO'}</>}
        </button>
      </div>

      {/* Empty state */}
      {!result && !generateMutation.isPending && (
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <p className="text-[14px] font-semibold text-[#0A0A0A] mb-1">Generate your SEO package</p>
          <p className="text-[12px] text-[#A3A3A3] mb-6">
            Add a video topic, then choose your region and category.
          </p>
          <button
            onClick={handleGenerate}
            className="h-9 px-5 bg-[#0A0A0A] text-white text-[13px] font-medium rounded hover:bg-[#262626] transition-colors"
          >
            Generate SEO
          </button>
        </div>
      )}

      {/* Loading skeleton */}
      {generateMutation.isPending && (
        <div className="space-y-4">
          {[120, 80, 200, 60].map((h, i) => (
            <div key={i} className="bg-white border border-[#E5E5E5] rounded-lg p-5 animate-pulse">
              <div className="h-3 w-24 bg-[#F5F5F5] rounded mb-3" />
              <div className={`bg-[#F5F5F5] rounded`} style={{ height: h }} />
            </div>
          ))}
        </div>
      )}

      {/* Results */}
      {result && !generateMutation.isPending && (
        <div className="space-y-4">

          {/* A/B Titles */}
          <div className="bg-white border border-[#E5E5E5] rounded-lg p-5">
            <div className="flex items-center justify-between mb-3">
              <p className="text-[11px] font-medium text-[#A3A3A3] uppercase tracking-widest">Title (A/B Options)</p>
              <button
                onClick={() => copy('titles', result.titles.join('\n'))}
                className="flex items-center gap-1 text-[11px] text-[#A3A3A3] hover:text-[#0A0A0A] transition-colors"
              >
                {copied.titles ? <CheckCheck size={11} strokeWidth={1.5} className="text-[#16A34A]" /> : <Copy size={11} strokeWidth={1.5} />}
                Copy all
              </button>
            </div>
            <div className="space-y-2">
              {result.titles.map((title, i) => (
                <label
                  key={i}
                  className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-colors ${
                    result.selectedTitle === title
                      ? 'border-[#0A0A0A] bg-[#FAFAFA]'
                      : 'border-[#E5E5E5] hover:border-[#D4D4D4]'
                  }`}
                >
                  <input
                    type="radio"
                    name="title"
                    checked={result.selectedTitle === title}
                    onChange={() => setResult({ ...result, selectedTitle: title })}
                    className="mt-0.5 accent-[#0A0A0A]"
                  />
                  <span className="text-[13px] text-[#0A0A0A] leading-snug flex-1">{title}</span>
                  <span className="text-[10px] text-[#A3A3A3] flex-shrink-0">{title.length} chars</span>
                </label>
              ))}
            </div>
          </div>

          {/* Description */}
          <div className="bg-white border border-[#E5E5E5] rounded-lg p-5">
            <div className="flex items-center justify-between mb-3">
              <p className="text-[11px] font-medium text-[#A3A3A3] uppercase tracking-widest">Description</p>
              <button
                onClick={() => copy('desc', result.description)}
                className="flex items-center gap-1 text-[11px] text-[#A3A3A3] hover:text-[#0A0A0A] transition-colors"
              >
                {copied.desc ? <CheckCheck size={11} strokeWidth={1.5} className="text-[#16A34A]" /> : <Copy size={11} strokeWidth={1.5} />}
                Copy
              </button>
            </div>
            <textarea
              value={result.description}
              onChange={(e) => setResult({ ...result, description: e.target.value })}
              rows={6}
              className="w-full text-[13px] text-[#0A0A0A] leading-relaxed bg-[#FAFAFA] border border-[#E5E5E5] rounded p-3 resize-none focus:outline-none focus:border-[#0A0A0A] transition-colors"
            />
          </div>

          {/* Tags */}
          <div className="bg-white border border-[#E5E5E5] rounded-lg p-5">
            <div className="flex items-center justify-between mb-3">
              <p className="text-[11px] font-medium text-[#A3A3A3] uppercase tracking-widest">
                Tags <span className="normal-case text-[#D4D4D4] ml-1">({result.tags.length})</span>
              </p>
              <button
                onClick={() => copy('tags', result.tags.join(', '))}
                className="flex items-center gap-1 text-[11px] text-[#A3A3A3] hover:text-[#0A0A0A] transition-colors"
              >
                {copied.tags ? <CheckCheck size={11} strokeWidth={1.5} className="text-[#16A34A]" /> : <Copy size={11} strokeWidth={1.5} />}
                Copy all
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5 mb-3">
              {result.tags.map((tag) => (
                <TagChip key={tag} tag={tag} onRemove={() => removeTag(tag)} />
              ))}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={newTag}
                onChange={(e) => setNewTag(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && addTag()}
                placeholder="Add tag…"
                className="h-6 px-2 text-[11px] bg-[#FAFAFA] border border-[#E5E5E5] rounded focus:outline-none focus:border-[#0A0A0A] transition-colors placeholder:text-[#D4D4D4] flex-1 max-w-[160px]"
              />
              <button
                onClick={addTag}
                disabled={!newTag.trim()}
                className="h-6 w-6 flex items-center justify-center text-[#A3A3A3] hover:text-[#0A0A0A] border border-[#E5E5E5] rounded transition-colors disabled:opacity-40"
              >
                <Plus size={11} strokeWidth={1.5} />
              </button>
            </div>
          </div>

          {/* Upload timing + Chapters */}
          <div className="grid grid-cols-2 gap-4">
            <div className="bg-white border border-[#E5E5E5] rounded-lg p-5">
              <p className="text-[11px] font-medium text-[#A3A3A3] uppercase tracking-widest mb-3">Upload Timing</p>
              <p className="text-[13px] text-[#0A0A0A] leading-relaxed">{result.uploadTimingHint}</p>
            </div>
            <div className="bg-white border border-[#E5E5E5] rounded-lg p-5">
              <div className="flex items-center justify-between mb-3">
                <p className="text-[11px] font-medium text-[#A3A3A3] uppercase tracking-widest">Chapters</p>
                <button
                  onClick={() => copy('chapters', result.chapters.map((c) => `${c.time} ${c.label}`).join('\n'))}
                  className="flex items-center gap-1 text-[11px] text-[#A3A3A3] hover:text-[#0A0A0A] transition-colors"
                >
                  {copied.chapters ? <CheckCheck size={11} strokeWidth={1.5} className="text-[#16A34A]" /> : <Copy size={11} strokeWidth={1.5} />}
                  Copy
                </button>
              </div>
              <div className="space-y-1">
                {result.chapters.map((ch, i) => (
                  <div key={i} className="flex items-center gap-3 text-[12px]">
                    <span className="font-mono text-[#A3A3A3] w-10 flex-shrink-0">{ch.time}</span>
                    <span className="text-[#0A0A0A]">{ch.label}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

        </div>
      )}
    </div>
  )
}
