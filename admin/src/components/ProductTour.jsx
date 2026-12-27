import { useEffect, useState } from 'react'
import { getTourSteps, markTourCompleted, tourCompleted } from '@/lib/productTour'
import { Button } from './ui/button'

export default function ProductTour({ onJumpToTab }) {
  const [open, setOpen] = useState(false)
  const [index, setIndex] = useState(0)
  const steps = getTourSteps()

  useEffect(() => {
    if (!tourCompleted()) setOpen(true)
  }, [])

  if (!open) return null

  const step = steps[index]

  function close(done) {
    if (done) markTourCompleted()
    setOpen(false)
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-4 bg-black/40">
      <div className="w-full max-w-md rounded-xl border bg-background p-5 shadow-lg">
        <p className="text-xs text-muted-foreground mb-1">Admin tour · {index + 1} / {steps.length}</p>
        <h2 className="text-lg font-semibold mb-2">{step.title}</h2>
        <p className="text-sm text-muted-foreground mb-4">{step.body}</p>
        <div className="flex flex-wrap gap-2 justify-end">
          <Button variant="ghost" size="sm" onClick={() => close(true)}>Skip tour</Button>
          {index > 0 && (
            <Button variant="outline" size="sm" onClick={() => setIndex((i) => i - 1)}>Back</Button>
          )}
          <Button
            size="sm"
            onClick={() => {
              onJumpToTab?.(step.tab)
              if (index >= steps.length - 1) close(true)
              else setIndex((i) => i + 1)
            }}
          >
            {index >= steps.length - 1 ? 'Finish' : 'Next'}
          </Button>
        </div>
      </div>
    </div>
  )
}