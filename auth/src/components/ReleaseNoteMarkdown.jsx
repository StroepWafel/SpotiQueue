import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { Link } from 'react-router-dom'

const linkClass = 'break-all text-primary underline underline-offset-2 hover:text-primary/80'

function MarkdownLink({ href, children }) {
  if (!href) return <span>{children}</span>

  if (/^https:\/\//i.test(href)) {
    return (
      <a href={href} className={linkClass} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    )
  }

  if (href.startsWith('mailto:')) {
    return (
      <a href={href} className={linkClass}>
        {children}
      </a>
    )
  }

  if (/^\/account(\/|$|\?|#)/.test(href)) {
    return (
      <Link to={href.slice('/account'.length) || '/'} className={linkClass}>
        {children}
      </Link>
    )
  }

  if (href.startsWith('#') || /^\/(?!\/)/.test(href)) {
    return (
      <a href={href} className={linkClass}>
        {children}
      </a>
    )
  }

  return <span className="underline underline-offset-2">{children}</span>
}

const components = {
  p: ({ children }) => <p className="mb-3 last:mb-0">{children}</p>,
  strong: ({ children }) => <strong className="font-semibold text-foreground">{children}</strong>,
  em: ({ children }) => <em className="italic">{children}</em>,
  del: ({ children }) => <del className="text-muted-foreground">{children}</del>,
  ul: ({ children, className }) => (
    <ul
      className={`mb-3 list-disc space-y-1 pl-6 last:mb-0 ${
        className?.includes('contains-task-list') ? 'list-none pl-2' : ''
      }`}
    >
      {children}
    </ul>
  ),
  ol: ({ children }) => <ol className="mb-3 list-decimal space-y-1 pl-6 last:mb-0">{children}</ol>,
  li: ({ children, className }) => {
    if (className?.includes('task-list-item')) {
      return <li className="list-none">{children}</li>
    }
    return <li className="[&>p]:mb-1">{children}</li>
  },
  input: ({ checked, disabled, type }) => {
    if (type !== 'checkbox') return null
    return (
      <input
        type="checkbox"
        checked={!!checked}
        disabled={disabled ?? true}
        readOnly
        className="mr-2 accent-primary"
      />
    )
  },
  a: MarkdownLink,
  code: ({ className, children }) => {
    const isBlock = className?.includes('language-')
    if (isBlock) {
      return <code className="block font-mono text-[13px] leading-6">{children}</code>
    }
    return (
      <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[0.9em] text-foreground">{children}</code>
    )
  },
  pre: ({ children }) => (
    <pre className="mb-3 overflow-x-auto rounded-md border border-border bg-muted/50 p-3 text-sm last:mb-0">
      {children}
    </pre>
  ),
  h1: ({ children }) => (
    <h4 className="mb-3 border-b border-border pb-2 font-display text-lg font-semibold text-foreground">
      {children}
    </h4>
  ),
  h2: ({ children }) => (
    <h4 className="mb-2 font-display text-base font-semibold text-foreground">{children}</h4>
  ),
  h3: ({ children }) => (
    <h4 className="mb-2 font-display text-sm font-semibold text-foreground">{children}</h4>
  ),
  blockquote: ({ children }) => (
    <blockquote className="mb-3 border-l-4 border-border pl-4 text-muted-foreground last:mb-0">
      {children}
    </blockquote>
  ),
  hr: () => <hr className="my-4 border-border" />,
  table: ({ children }) => (
    <div className="mb-3 overflow-x-auto last:mb-0">
      <table className="w-full border-collapse text-sm">{children}</table>
    </div>
  ),
  thead: ({ children }) => <thead className="border-b border-border">{children}</thead>,
  tbody: ({ children }) => <tbody>{children}</tbody>,
  tr: ({ children }) => <tr className="border-b border-border last:border-0">{children}</tr>,
  th: ({ children }) => <th className="px-3 py-2 text-left font-semibold text-foreground">{children}</th>,
  td: ({ children }) => <td className="px-3 py-2 align-top">{children}</td>
}

export default function ReleaseNoteMarkdown({ source }) {
  if (!source) return null
  return (
    <div className="release-note-markdown text-sm leading-relaxed text-muted-foreground">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {source}
      </ReactMarkdown>
    </div>
  )
}
