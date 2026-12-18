'use client'

import { useState } from 'react'
import { Check, Link2, Printer } from 'lucide-react'

/**
 * Print and Copy link for the rulebook. The link is this page's own URL:
 * members-only, so whoever opens it signs in and must be in the league.
 */
export default function RulebookActions() {
  const [copied, setCopied] = useState(false)

  async function copyLink() {
    const url = window.location.href.split('#')[0]
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      // Clipboard can be blocked (insecure context, permissions). Fall back
      // to selecting the address bar's text: nothing to do but leave the URL.
      window.prompt('Copy this link', url)
    }
  }

  return (
    <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row print:hidden">
      <button
        type="button"
        onClick={copyLink}
        className="inline-flex w-full items-center justify-center rounded-lg border border-border bg-card px-4 py-2 text-sm font-medium text-foreground hover:bg-muted sm:w-auto"
      >
        {copied ? <Check className="mr-2 h-4 w-4" /> : <Link2 className="mr-2 h-4 w-4" />}
        {copied ? 'Link copied' : 'Copy link'}
      </button>
      <button
        type="button"
        onClick={() => window.print()}
        className="inline-flex w-full items-center justify-center rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 sm:w-auto"
      >
        <Printer className="mr-2 h-4 w-4" />
        Print or save PDF
      </button>
    </div>
  )
}
