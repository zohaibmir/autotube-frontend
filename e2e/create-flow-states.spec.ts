import { expect, test } from '@playwright/test'
import { gotoAuthed } from './helpers'

const persistedDraft = {
  state: {
    step: 6,
    channelSlug: 'wild',
    contentType: 'longform',
    selectedTopic: { topic: 'Why octopuses have three hearts' },
    scriptContent: 'A complete narration that must survive a failed regeneration.',
    voiceId: '',
    shortsDurationSeconds: null,
    retentionScore: null,
    seoPackage: {
      titles: ['Three hearts, one octopus'],
      selectedTitle: 'Three hearts, one octopus',
      description: 'Description',
      tags: ['octopus'],
      uploadTimingHint: '',
      chapters: [],
    },
    thumbnailData: null,
    visualSource: 'stock',
    visualCustomVideoPath: null,
    artStyle: null,
    imageProvider: '',
    bgMusicPath: null,
  },
  version: 0,
}

test.describe('Create workflow states', () => {
  test.beforeEach(async ({ page }) => {
    await page.route('**/api/channel-profiles/wild', route => route.fulfill({ json: { ok: true, profile: { default_long_duration_minutes: 7, shorts_duration_seconds: 120 } } }))
  })
  test('a persisted draft from another user is not restored', async ({ page }) => {
    await page.addInitScript((draft) => {
      localStorage.setItem('yt-create-workspace', JSON.stringify({
        ...draft,
        state: { ...draft.state, ownerId: 'different-user' },
      }))
    }, persistedDraft)
    await page.route('**/api/channels**', (route) =>
      route.fulfill({ json: { ok: true, channels: [] } }),
    )

    await gotoAuthed(page, '/app/create/submit')
    await expect(page.getByText('Why octopuses have three hearts')).toHaveCount(0)
    await expect(page.getByRole('heading', { name: 'Submit' })).toBeVisible()
  })

  test('saved strategy remains visible and is handed to script generation', async ({ page }) => {
    const strategyDraft = {
      ...persistedDraft,
      state: {
        ...persistedDraft.state,
        step: 2,
        channelStrategy: {
          slug: 'wild',
          name: 'WildFacts',
          language: 'Urdu',
          niche: 'Wildlife science',
          audience: 'Curious adults in Pakistan',
          categoryId: '27',
          categoryTitle: 'Education',
          tone: 'clear and curious',
          voiceId: '',
          defaultFormat: 'longform',
        },
      },
    }
    let generatedPrompt = ''
    await page.addInitScript((draft) => {
      localStorage.setItem('yt-create-workspace', JSON.stringify(draft))
    }, strategyDraft)
    await page.route('**/api/channels**', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 500))
      await route.fulfill({ json: { ok: true, channels: [{
        slug: 'wild',
        name: 'WildFacts',
        language: 'Urdu',
        niche: 'Wildlife science',
        audience: 'Curious adults in Pakistan',
        category_id: '27',
        tone: 'clear and curious',
        default_format: 'longform',
      }] } })
    })
    await page.route('**/api/channel/video-categories**', (route) =>
      route.fulfill({ json: { ok: true, categories: [{ id: '27', title: 'Education' }] } }),
    )
    await page.route('**/api/ai/claude', async (route) => {
      generatedPrompt = String(route.request().postDataJSON()?.prompt || '')
      await route.fulfill({ json: { text: 'A generated strategy-aware script.', stop_reason: 'end_turn' } })
    })

    await gotoAuthed(page, '/app/create/script')
    await expect(page.getByText('WildFacts', { exact: true })).toBeVisible()
    await expect(page.getByText('Wildlife science', { exact: true }).first()).toBeVisible()
    await expect(page.getByText('Refreshing…')).toBeVisible()
    page.once('dialog', dialog => dialog.accept())
    await page.getByRole('button', { name: 'Regenerate' }).click()
    await expect.poll(() => generatedPrompt).toContain('Channel niche: Wildlife science')
    expect(generatedPrompt).toContain('Target audience: Curious adults in Pakistan')
    expect(generatedPrompt).toContain('Channel language: Urdu')
  })

  test('long-video duration inherits the channel target and supports an individual override', async ({ page }) => {
    await page.addInitScript((draft) => localStorage.setItem('yt-create-workspace', JSON.stringify({
      ...draft, state: { ...draft.state, step: 2, scriptContent: '', longDurationMinutes: null },
    })), persistedDraft)
    await page.route('**/api/channels**', route => route.fulfill({ json: { ok: true, channels: [{ slug: 'wild', name: 'WildFacts', language: 'english' }] } }))
    await page.route('**/api/channel-profiles/wild', route => route.fulfill({ json: { ok: true, profile: { default_long_duration_minutes: 9 } } }))
    let prompt = ''
    await page.route('**/api/ai/claude', async route => {
      prompt = route.request().postDataJSON().prompt
      await route.fulfill({ json: { text: 'A complete narration.', stop_reason: 'end_turn' } })
    })
    await gotoAuthed(page, '/app/create/script')
    const duration = page.getByLabel('Long-video length', { exact: true })
    await expect(duration.locator('option', { hasText: 'Channel default (9 min)' })).toHaveCount(1)
    await expect(duration).toHaveValue('')
    await duration.selectOption('20')
    await expect(duration.locator('option[value="3"]')).toHaveCount(1)
    await expect(duration.locator('option[value="21"]')).toHaveCount(0)
    await page.getByRole('button', { name: /Generate.*script/i }).first().click()
    await expect.poll(() => prompt).toContain('Duration: 20 minutes')
    await expect.poll(async () => page.evaluate(() => JSON.parse(localStorage.getItem('yt-create-workspace') || '{}').state?.longDurationMinutes)).toBe(20)
  })

  test('network failure preserves the creator script', async ({ page }) => {
    await page.addInitScript((draft) => {
      localStorage.setItem('yt-create-workspace', JSON.stringify({
        ...draft,
        state: { ...draft.state, step: 2 },
      }))
    }, persistedDraft)
    await page.route('**/api/ai/claude', (route) =>
      route.abort('internetdisconnected'),
    )
    await gotoAuthed(page, '/app/create/script')
    await expect(page.getByRole('textbox').last()).toHaveValue(
      'A complete narration that must survive a failed regeneration.',
    )
    page.once('dialog', dialog => dialog.accept())
    await page.getByRole('button', { name: 'Regenerate' }).click()
    await expect(page.getByText('Could not reach the AI service. Your existing script was left unchanged.')).toBeVisible()
    await expect(page.getByRole('textbox').last()).toHaveValue(
      'A complete narration that must survive a failed regeneration.',
    )
  })

  test('pasted script preparation formats narration without generating SEO', async ({ page }) => {
    const raw = 'क्या आपने यह रहस्य सुना है? कहानी यहीं से शुरू होती है।'
    const formatted = '[HOOK]\nक्या आपने यह रहस्य सुना है?\n\n[SCENE 2]\nकहानी यहीं से शुरू होती है।'
    await page.addInitScript((draft) => localStorage.setItem('yt-create-workspace', JSON.stringify({
      ...draft, state: { ...draft.state, step: 2, scriptContent: '', seoPackage: null },
    })), persistedDraft)
    await page.route('**/api/channels**', route => route.fulfill({ json: { ok: true, channels: [{ slug: 'wild', name: 'WildFacts', language: 'hindi' }] } }))
    let request: Record<string, unknown> | undefined
    await page.route('**/api/ai/prepare-script', async route => {
      request = route.request().postDataJSON()
      await route.fulfill({ json: { formatted_script: formatted } })
    })
    await gotoAuthed(page, '/app/create/script')
    await page.getByRole('button', { name: 'Write or paste my own script' }).click()
    await page.locator('textarea').fill(raw)
    await page.getByRole('button', { name: 'Prepare script with AI' }).click()
    await expect(page.locator('textarea')).toHaveValue(formatted)
    await expect(page.getByText('Script prepared. Your narration is preserved.')).toBeVisible()
    expect(request).toMatchObject({ script: raw, channel_slug: 'wild' })
    await expect.poll(async () => page.evaluate(() => JSON.parse(localStorage.getItem('yt-create-workspace') || '{}').state.seoPackage)).toBeNull()
  })

  test('successful run hands off to the exact job page', async ({ page }) => {
    let submitted: Record<string, unknown> | null = null
    await page.addInitScript((draft) => {
      localStorage.setItem('yt-create-workspace', JSON.stringify({
        ...draft,
        state: { ...draft.state, voiceId: 'voice-7' },
      }))
    }, persistedDraft)
    await page.route('**/api/channel-profiles/**', (route) =>
      route.fulfill({ json: { ok: true, profile: { shorts_duration_seconds: 120 } } }),
    )
    await page.route('**/api/channels**', (route) =>
      route.fulfill({ json: { ok: true, channels: [{
        slug: 'wild',
        name: 'WildFacts',
        is_default: true,
        language: 'english',
        niche: 'Wildlife science',
        audience: 'Curious adults',
        category_id: '27',
        preview_voice_id: 'voice-7',
      }] } }),
    )
    await page.route('**/api/billing/usage', (route) =>
      route.fulfill({ json: { credits_remaining: 1000, recipe_costs: { short_stock: 10 } } }),
    )
    await page.route('**/api/pipeline/quote', (route) =>
      route.fulfill({ json: {
        pricing: { credits: 20, affordable: true, credits_remaining: 1000, mode: 'fixed' },
        readiness: { ok: true, blockers: [], channel: 'wild' },
        publishing: { mode: 'render_only', channel: 'wild', render_ready: true },
      } }),
    )
    await page.route('**/api/pipeline/run', async (route) => {
      submitted = route.request().postDataJSON()
      await route.fulfill({ json: { ok: true, job_id: 'create-job-7' } })
    })
    await gotoAuthed(page, '/app/create/submit')
    const submit = page.getByRole('button', { name: 'Render preview', exact: true })
    await expect(submit).toBeEnabled()
    await submit.click({ force: true })
    await expect.poll(() => submitted).not.toBeNull()
    await expect(page.getByRole('button', { name: 'View Job' })).toBeVisible()
    await page.getByRole('button', { name: 'View Job' }).click()
    await expect(page).toHaveURL(/\/app\/jobs\/create-job-7$/)
    expect(submitted).toMatchObject({
      topic: 'Why octopuses have three hearts',
      channel_slug: 'wild',
      scriptText: 'A complete narration that must survive a failed regeneration.',
      language: 'english',
      voice_id: 'voice-7',
    })
  })

  test('queue submission retains the prepared Hindi script and Roman publishing metadata', async ({ page }) => {
    const formatted = '[HOOK]\nक्या आपने यह रहस्य सुना है?\n\n[OUTRO]\nकहानी यहीं से शुरू होती है।'
    const meta = { titles: ['Ek Anokha Raaz'], selectedTitle: 'Ek Anokha Raaz', description: 'Ek kahani with a mystery.', tags: ['raaz', 'रहस्य', 'mystery', 'راز'], uploadTimingHint: '', chapters: [] }
    await page.addInitScript((draft) => localStorage.setItem('yt-create-workspace', JSON.stringify(draft)), {
      ...persistedDraft, state: { ...persistedDraft.state, scriptContent: formatted, seoPackage: meta },
    })
    await page.route('**/api/channel-profiles/**', route => route.fulfill({ json: { ok: true, profile: { language: 'hindi', script_preparation: 'native_script', publishing_language: 'roman_hindi', shorts_duration_seconds: 120, default_companion_shorts_count: 2, default_companion_shorts_mode: 'separate' } } }))
    await page.route('**/api/channels**', route => route.fulfill({ json: { ok: true, channels: [{ slug: 'wild', name: 'WildFacts', language: 'hindi', niche: 'History', audience: 'Adults', category_id: '27' }] } }))
    await page.route('**/api/billing/usage', route => route.fulfill({ json: { credits_remaining: 1000 } }))
    await page.route('**/api/pipeline/quote', route => route.fulfill({ json: { pricing: { credits: 20, affordable: true, credits_remaining: 1000, mode: 'fixed' }, readiness: { ok: true, blockers: [] }, publishing: { mode: 'render_only', render_ready: true } } }))
    let queued: Record<string, unknown> | undefined
    await page.route('**/api/queue/add', async route => {
      queued = route.request().postDataJSON()
      await route.fulfill({ json: { ok: true, added: 1 } })
    })
    await gotoAuthed(page, '/app/create/submit')
    await page.getByRole('button', { name: /Add to Queue.*Queue for next scheduled slot/ }).click()
    await expect(page.getByRole('button', { name: '2 companion Shorts' })).toHaveAttribute('aria-pressed', 'true')
    await page.getByRole('button', { name: '0 companion Shorts' }).click()
    await page.getByRole('button', { name: 'Add to Queue', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Added to Queue' })).toBeVisible()
    expect(queued).toMatchObject({ channel_slug: 'wild', payload: { scriptText: formatted, language: 'hindi', shortsCount: 0, seoTitle: meta.selectedTitle, seoDescription: meta.description, seoTags: meta.tags.join(', ') } })
  })

  test('submission API error keeps the review page and draft', async ({ page }) => {
    await page.addInitScript((draft) => {
      localStorage.setItem('yt-create-workspace', JSON.stringify(draft))
    }, persistedDraft)
    await page.route('**/api/channel-profiles/**', (route) =>
      route.fulfill({ json: { ok: true, profile: { shorts_duration_seconds: 120 } } }),
    )
    await page.route('**/api/channels**', (route) =>
      route.fulfill({ json: { ok: true, channels: [{ slug: 'wild', name: 'WildFacts', is_default: true }] } }),
    )
    await page.route('**/api/billing/usage', (route) =>
      route.fulfill({ json: { credits_remaining: 1000, recipe_costs: { short_stock: 10 } } }),
    )
    await page.route('**/api/pipeline/quote', (route) =>
      route.fulfill({ json: {
        pricing: { credits: 20, affordable: true, credits_remaining: 1000, mode: 'fixed' },
        readiness: { ok: true, blockers: [], channel: 'wild' },
        publishing: { mode: 'render_only', channel: 'wild', render_ready: true },
      } }),
    )
    await page.route('**/api/pipeline/run', (route) =>
      route.fulfill({ status: 503, json: { detail: 'Renderer temporarily unavailable' } }),
    )
    await gotoAuthed(page, '/app/create/submit')
    const submit = page.getByRole('button', { name: 'Render preview', exact: true })
    await expect(submit).toBeEnabled()
    await submit.click({ force: true })
    await expect(page.getByText('Submission failed - try again')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Submit' })).toBeVisible()
    expect(await page.evaluate(() => localStorage.getItem('yt-create-workspace'))).toContain(
      'Why octopuses have three hearts',
    )
  })
})
