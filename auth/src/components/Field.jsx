import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'

/** Field error state plus a counter that replays the shake on each failed submit. */
export function useFieldErrors() {
  const [errors, setErrors] = useState({})
  const [attempt, setAttempt] = useState(0)
  const fail = useCallback((next) => {
    const clean = Object.fromEntries(Object.entries(next).filter(([, v]) => v))
    setErrors(clean)
    if (Object.keys(clean).length) setAttempt((n) => n + 1)
    return Object.keys(clean).length > 0
  }, [])
  const clear = useCallback((name) => {
    setErrors((prev) => {
      if (!prev[name]) return prev
      const { [name]: _removed, ...rest } = prev
      return rest
    })
  }, [])
  const reset = useCallback(() => setErrors({}), [])
  return { errors, attempt, fail, clear, reset }
}

export default function Field({
  label,
  error,
  hint,
  attempt = 0,
  variant = 'themed',
  type = 'text',
  prefix,
  labelAside,
  className = '',
  inputClassName = '',
  ...inputProps
}) {
  const id = useId()
  const wrapRef = useRef(null)
  const [visible, setVisible] = useState(false)
  const ink = variant === 'ink'
  const isPassword = type === 'password'

  useEffect(() => {
    const el = wrapRef.current
    if (!el || !error || !attempt) return
    el.classList.remove('field-shake')
    void el.offsetWidth
    el.classList.add('field-shake')
  }, [attempt, error])

  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined

  return (
    <div className={className}>
      <div className="mb-1.5 flex items-baseline justify-between gap-3">
        <label htmlFor={id} className={`text-sm ${ink ? 'text-fg/75' : 'font-medium text-foreground'}`}>
          {label}
        </label>
        {labelAside}
      </div>
      <div ref={wrapRef} className="relative flex items-center gap-2">
        {prefix ? <span className={`shrink-0 text-sm ${ink ? 'text-fg/50' : 'text-muted-foreground'}`}>{prefix}</span> : null}
        <input
          id={id}
          type={isPassword && visible ? 'text' : type}
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={describedBy}
          className={`${ink ? 'auth-input' : 'field-input'} ${isPassword ? 'pr-12' : ''} ${inputClassName}`}
          {...inputProps}
        />
        {isPassword ? (
          <button
            type="button"
            onClick={() => setVisible((v) => !v)}
            aria-label={visible ? 'Hide password' : 'Show password'}
            aria-pressed={visible}
            className={`absolute right-1 inline-flex h-10 w-10 items-center justify-center rounded-md ${
              ink ? 'text-fg/50 hover:text-fg' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            {visible ? <EyeOff className="h-4 w-4" aria-hidden /> : <Eye className="h-4 w-4" aria-hidden />}
          </button>
        ) : null}
      </div>
      {error ? (
        <p id={`${id}-error`} role="alert" className={`mt-1.5 text-sm ${ink ? 'text-red-300' : 'text-red-600 dark:text-red-400'}`}>
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className={`mt-1.5 text-xs ${ink ? 'text-fg/50' : 'text-muted-foreground'}`}>
          {hint}
        </p>
      ) : null}
    </div>
  )
}
