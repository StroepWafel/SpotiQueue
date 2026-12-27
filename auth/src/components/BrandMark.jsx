import logo from '@/assets/logo-solo.png'

/**
 * LogoSolo mark. Decorative when used next to a visible "SpotiQueue" wordmark.
 * @param {{ size?: 'sm' | 'md' | 'hero', className?: string, label?: boolean }} props
 */
export default function BrandMark({ size = 'sm', className = '', label = false }) {
  const px = size === 'hero' ? 40 : size === 'md' ? 28 : 22
  return (
    <img
      src={logo}
      width={px}
      height={px}
      alt={label ? 'SpotiQueue' : ''}
      draggable={false}
      className={`shrink-0 select-none rounded-md ${className}`.trim()}
      style={{ width: px, height: px }}
    />
  )
}
