import { clsx } from 'clsx'

// Sizes are explicit pixels: tailwind.config.js doubles spacing keys 0-16, so `w-7` would render 56px.
type Variant = 'dark' | 'light'

type LogoMarkProps = {
  /** Rendered square size in px. 28 in the header, 32 in the footer. */
  size?: number
  /** `dark` for light backgrounds; `light` for navy backgrounds. */
  variant?: Variant
  className?: string
}

export function LogoMark({ size = 28, variant = 'dark', className }: LogoMarkProps) {
  return (
    <span
      className={clsx('inline-flex flex-shrink-0 items-center justify-center', className)}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <img src={variant === 'light' ? '/plotfinch-mark-white.png' : '/plotfinch-mark.png'} width={size} height={size} alt="" />
    </span>
  )
}

type LogoProps = LogoMarkProps & {
  /** Font size of the "Plotfinch" wordmark in px. */
  wordmarkSize?: number
  className?: string
  /** Override the wordmark colour, e.g. on a tinted surface. */
  wordmarkClassName?: string
}

export function Logo({ size = 28, variant = 'dark', wordmarkSize = 17, className, wordmarkClassName }: LogoProps) {
  return (
    <span className={clsx('inline-flex items-center gap-2.5', className)}>
      <LogoMark size={size} variant={variant} />
      <span
        className={clsx(
          'font-semibold leading-none tracking-[-0.02em]',
          variant === 'dark' ? 'text-navy-600' : 'text-white',
          wordmarkClassName,
        )}
        style={{ fontSize: wordmarkSize }}
      >
        Plotfinch
      </span>
    </span>
  )
}

export default Logo
