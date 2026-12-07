import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'

// ─── Types ────────────────────────────────────────────────────────────────────

export type ContentType = 'longform' | 'short' | 'kids'
export type CreateStep  = 1 | 2 | 3 | 4 | 5 | 6

// Visual Formats — creation wizard "Visuals" step (see VISUAL_FORMATS_COMPETITOR_ANALYSIS.md §10.2).
export type VisualSource = 'stock' | 'custom_video' | 'ai_image'
export type ArtStyle = 'anime' | 'comic' | 'watercolor' | 'photorealistic' | 'storybook' | 'gothic'
// AI image provider for the "ai_image" visual source. Empty string = platform default.
export type ImageProvider = '' | 'openai' | 'replicate' | 'pollinations'

export interface TopicIdea {
  id: string
  topic: string
  score: number
  type: 'viral' | 'evergreen' | 'news' | 'custom'
  angle: string
  hook: string
  thumbnailText: string
  shortsAngle: string
  cpmEstimate: string
  competition: 'low' | 'medium' | 'high'
}

export interface SeoPackage {
  titles: string[]           // A/B options, first is selected
  selectedTitle: string
  description: string
  tags: string[]
  uploadTimingHint: string
  chapters: { time: string; label: string }[]
  thumbnailText?: string
  thumbnailTextEnglish?: string
  thumbnailTextBilingual?: string
}

export interface CreateState {
  step: CreateStep
  channelSlug: string
  contentType: ContentType
  selectedTopic: TopicIdea | null
  scriptContent: string
  voiceId: string
  shortsDurationSeconds: number | null
  retentionScore: number | null
  seoPackage: SeoPackage | null
  thumbnailData: Record<string, unknown> | null
  visualSource: VisualSource
  visualCustomVideoPath: string | null
  artStyle: ArtStyle | null
  imageProvider: ImageProvider
  bgMusicPath: string | null
  musicMode: 'inherit' | 'none' | 'platform' | 'upload' | 'generate'
  musicTrackId: string | null
  musicAssetId: string | null
  musicVolumeDb: number | null

  // Actions
  setStep: (step: CreateStep) => void
  setChannel: (slug: string) => void
  setContentType: (type: ContentType) => void
  selectTopic: (topic: TopicIdea) => void
  setScript: (content: string) => void
  setVoiceId: (voiceId: string) => void
  setShortsDurationSeconds: (seconds: number | null) => void
  setRetentionScore: (score: number) => void
  setSeoPackage: (pkg: SeoPackage) => void
  setThumbnailData: (data: Record<string, unknown>) => void
  setVisualSource: (source: VisualSource) => void
  setVisualCustomVideoPath: (path: string | null) => void
  setArtStyle: (style: ArtStyle | null) => void
  setImageProvider: (provider: ImageProvider) => void
  setBgMusicPath: (path: string | null) => void
  setMusicSelection: (
    mode: 'inherit' | 'none' | 'platform' | 'upload' | 'generate',
    id?: string | null,
  ) => void
  setMusicVolumeDb: (volumeDb: number | null) => void
  reset: () => void
}

// ─── Store ────────────────────────────────────────────────────────────────────

export const useCreateStore = create<CreateState>()(
  persist(
    (set) => ({
      step:           1,
      channelSlug:    '',
      contentType:    'longform',
      selectedTopic:  null,
      scriptContent:  '',
      voiceId:        '',
      shortsDurationSeconds: null,
      retentionScore: null,
      seoPackage:     null,
      thumbnailData:  null,
      visualSource:   'stock',
      visualCustomVideoPath: null,
      artStyle:       null,
      imageProvider:  '',
      bgMusicPath:    null,
      musicMode:     'inherit',
      musicTrackId:  null,
      musicAssetId:  null,
      musicVolumeDb: null,

      setStep:           (step)    => set({ step }),
      setChannel: (slug) => set((state) => {
        if (slug === state.channelSlug) return state
        return {
          channelSlug: slug,
          step: 1,
          scriptContent: '',
          voiceId: '',
          shortsDurationSeconds: null,
          retentionScore: null,
          seoPackage: null,
          thumbnailData: null,
          visualSource: 'stock',
          visualCustomVideoPath: null,
          artStyle: null,
          imageProvider: '',
          bgMusicPath: null,
          musicMode: 'inherit',
          musicTrackId: null,
          musicAssetId: null,
          musicVolumeDb: null,
        }
      }),
      setContentType:    (type)    => set({ contentType: type }),
      // Picking a topic must also clear any leftover script/SEO/thumbnail/
      // retention data from a PREVIOUS topic's draft - otherwise a stale
      // script from an old, never-fully-reset draft can silently get attached
      // to this new topic and the pipeline renders/uploads the wrong video.
      selectTopic:       (topic)   => set({
        selectedTopic: topic, step: 2,
        scriptContent: '', seoPackage: null, thumbnailData: null, retentionScore: null,
        visualSource: 'stock', visualCustomVideoPath: null, artStyle: null, imageProvider: '', bgMusicPath: null,
        musicMode: 'inherit', musicTrackId: null, musicAssetId: null,
        musicVolumeDb: null,
      }),
      setScript:         (content) => set({ scriptContent: content }),
      setVoiceId:        (voiceId) => set({ voiceId }),
      setShortsDurationSeconds: (seconds) => set({ shortsDurationSeconds: seconds }),
      setRetentionScore: (score)   => set({ retentionScore: score }),
      setSeoPackage:     (pkg)     => set({ seoPackage: pkg }),
      setThumbnailData:  (data)    => set({ thumbnailData: data }),
      setVisualSource:   (source)  => set({ visualSource: source }),
      setVisualCustomVideoPath: (path) => set({ visualCustomVideoPath: path }),
      setArtStyle:       (style)   => set({ artStyle: style }),
      setImageProvider:  (provider) => set({ imageProvider: provider }),
      setBgMusicPath:    (path)    => set({ bgMusicPath: path }),
      setMusicSelection: (mode, id = null) => set({
        musicMode: mode,
        musicTrackId: mode === 'platform' ? id : null,
        musicAssetId: mode === 'upload' ? id : null,
        bgMusicPath: null,
      }),
      setMusicVolumeDb: (musicVolumeDb) => set({ musicVolumeDb }),
      reset: () => set({
        step: 1, channelSlug: '', contentType: 'longform',
        selectedTopic: null, scriptContent: '', voiceId: '', retentionScore: null, shortsDurationSeconds: null,
        seoPackage: null, thumbnailData: null,
        visualSource: 'stock', visualCustomVideoPath: null, artStyle: null, imageProvider: '', bgMusicPath: null,
        musicMode: 'inherit', musicTrackId: null, musicAssetId: null,
        musicVolumeDb: null,
      }),
    }),
    {
      name:    'yt-create-workspace',
      // localStorage (not sessionStorage) so a draft survives closing the tab —
      // IdeasPage shows a "Resume draft" prompt when a prior selectedTopic exists.
      storage: createJSONStorage(() => localStorage),
    },
  ),
)
