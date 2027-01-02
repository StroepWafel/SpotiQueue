import { Github, Heart } from 'lucide-react'
import { SPONSOR_URL } from '../../../shared/donation.js'

/** Guest queue footer. */
export function GuestFooter() {
  const link = 'inline-flex items-center gap-1.5 text-primary underline-offset-2 hover:underline'
  const dot = <span className="text-muted-foreground/60" aria-hidden>·</span>

  return (
    <footer className="mt-auto shrink-0 border-t border-border/60 px-4 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
      <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-center text-sm text-muted-foreground">
        <span>SpotiQueue is free to self-host.</span>
        <a href={SPONSOR_URL} target="_blank" rel="noopener noreferrer" className={link}>
          <Heart className="h-3.5 w-3.5" aria-hidden />
          Donate
        </a>
        {dot}
        <a href={SPONSOR_URL} target="_blank" rel="noopener noreferrer" className={link}>
          Support this project
        </a>
        {dot}
        <a href="https://github.com/stroepwafel/spotiqueue" target="_blank" rel="noopener noreferrer" className={link}>
          <Github className="h-3.5 w-3.5" aria-hidden />
          GitHub
        </a>
      </div>
    </footer>
  )
}
