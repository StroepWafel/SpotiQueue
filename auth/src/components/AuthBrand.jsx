import BrandMark from './BrandMark'

/**
 * Auth ink-shell brand row: LogoSolo + SpotiQueue wordmark.
 * @param {{ size?: 'sm' | 'hero', className?: string, textClassName?: string }} props
 */
export default function AuthBrand({
  size = 'hero',
  className = '',
  textClassName = '',
}) {
  const isHero = size === 'hero'
  const text =
    textClassName ||
    (isHero
      ? 'font-display text-3xl font-bold tracking-tight text-brand'
      : 'font-display text-sm font-semibold tracking-tight text-brand')

  return (
    <div className={`flex items-center gap-2.5 ${className}`.trim()}>
      <BrandMark size={isHero ? 'hero' : 'sm'} />
      <span className={text}>SpotiQueue</span>
    </div>
  )
}
