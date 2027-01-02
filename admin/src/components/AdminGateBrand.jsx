import BrandMark from './BrandMark'

/** Centered brand row for the instance admin sign-in gate. */
export default function AdminGateBrand({ className = '' }) {
  return (
    <div className={`flex flex-col items-center gap-2 ${className}`.trim()}>
      <div className="flex items-center justify-center gap-3">
        <BrandMark size="hero" />
        <span className="font-display text-3xl font-bold tracking-tight text-primary">SpotiQueue</span>
      </div>
      <p className="text-sm font-medium text-muted-foreground">Admin</p>
    </div>
  )
}
