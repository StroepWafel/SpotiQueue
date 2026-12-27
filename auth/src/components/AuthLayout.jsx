import AuthBrand from './AuthBrand'

export default function AuthLayout({ title, description, children, footer, brandSize = 'hero' }) {
  return (
    <main className="auth-shell auth-center">
      <div className="w-full max-w-md panel-enter">
        <AuthBrand size={brandSize} className="mb-3" />
        <h1 className={`font-display text-2xl text-fg ${description ? 'mb-2' : 'mb-6'}`}>{title}</h1>
        {description ? <p className="mb-6 text-sm text-fg/60">{description}</p> : null}
        {children}
        {footer ? <div className="mt-6 text-center text-sm text-fg/60">{footer}</div> : null}
      </div>
    </main>
  )
}
