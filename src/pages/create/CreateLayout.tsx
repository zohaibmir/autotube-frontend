import React from 'react'
import { Outlet, useNavigate } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { useCreateStore, type CreateStep } from '@store/create'
import { useCreateChannelStrategy } from '@hooks/useJobs'

// ─── Step config ──────────────────────────────────────────────────────────────

const STEPS: { id: CreateStep; label: string; path: string }[] = [
  { id: 1, label: 'Ideas',     path: '/app/create/ideas'     },
  { id: 2, label: 'Script',    path: '/app/create/script'    },
  { id: 3, label: 'Visuals',   path: '/app/create/visuals'   },
  { id: 4, label: 'SEO',       path: '/app/create/seo'       },
  { id: 5, label: 'Thumbnail', path: '/app/create/thumbnail' },
  { id: 6, label: 'Submit',    path: '/app/create/submit'    },
]

// ─── Stepper ──────────────────────────────────────────────────────────────────

function Stepper() {
  const step = useCreateStore((s) => s.step)

  return (
    <nav className="flex items-center gap-0 min-w-max" aria-label="Create steps">
      {STEPS.map((s, i) => {
        const done   = s.id < step
        const active = s.id === step

        return (
          <React.Fragment key={s.id}>
            {i > 0 && (
              <span className="w-6 h-px bg-[#E5E5E5] mx-1 flex-shrink-0" />
            )}
            <div
              className={[
                'pb-0.5 text-[12px] transition-colors select-none whitespace-nowrap border-b',
                active
                  ? 'border-[#0A0A0A] text-[#0A0A0A] font-semibold'
                  : done
                  ? 'border-transparent text-[#A3A3A3] cursor-default'
                  : 'border-transparent text-[#D4D4D4] cursor-default',
              ].join(' ')}
              aria-current={active ? 'step' : undefined}
            >
              {s.label}
            </div>
          </React.Fragment>
        )
      })}
    </nav>
  )
}

// ─── Layout ───────────────────────────────────────────────────────────────────

export default function CreateLayout() {
  const navigate  = useNavigate()
  const { step, reset } = useCreateStore()
  const { strategy, incompleteFields, channelsRefreshing } = useCreateChannelStrategy()

  const handleBack = () => {
    if (step <= 1) {
      navigate('/app')
    } else {
      const prev = STEPS.find((s) => s.id === step - 1)
      if (prev) navigate(prev.path)
    }
  }

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Top bar */}
      <div className="h-12 flex-shrink-0 flex items-center justify-between gap-2 px-3 sm:px-6 border-b border-[#E5E5E5] bg-white">
        <button
          onClick={handleBack}
          className="flex flex-shrink-0 items-center gap-1.5 text-[12px] text-[#A3A3A3] hover:text-[#0A0A0A] transition-colors"
        >
          <ArrowLeft size={13} strokeWidth={1.5} />
          {step <= 1 ? 'Dashboard' : STEPS.find((s) => s.id === step - 1)?.label}
        </button>

        <div className="min-w-0 overflow-x-auto" tabIndex={0} aria-label="Create workflow steps">
          <Stepper />
        </div>

        <button
          onClick={() => { reset(); navigate('/app/create/ideas') }}
          className="flex-shrink-0 text-[11px] text-[#A3A3A3] hover:text-[#DC2626] transition-colors"
        >
          Reset
        </button>
      </div>

      {/* Page content */}
      <div className="flex-1 overflow-auto bg-[#FAFAFA]">
        {strategy && (
          <div className="border-b border-[#E5E5E5] bg-white px-4 py-2">
            <div className="max-w-[1200px] mx-auto flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#525252]">
              <strong className="font-medium text-[#0A0A0A]">{strategy.name}</strong>
              <span>{strategy.language || 'Language missing'}</span>
              <span>{strategy.niche || 'Niche missing'}</span>
              <span>{strategy.audience || 'Audience missing'}</span>
              {strategy.categoryTitle && <span>{strategy.categoryTitle}</span>}
              {channelsRefreshing && <span className="text-[#A3A3A3]">Refreshing…</span>}
              {incompleteFields.length > 0 && (
                <button
                  onClick={() => navigate(`/app/create/setup?channel=${encodeURIComponent(strategy.slug)}`)}
                  className="ml-auto font-medium text-[#B45309] underline"
                >
                  Complete {incompleteFields.join(', ')}
                </button>
              )}
            </div>
          </div>
        )}
        <Outlet />
      </div>
    </div>
  )
}
