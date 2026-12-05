/** Reveal a rendered quote once, leaving an already visible row and subsequent scrolling alone. */
export function focusQuotedRow(pan: HTMLElement, id: string): boolean {
    const row = pan.querySelector<HTMLElement>('#' + CSS.escape(id))
    if (!row || !row.getClientRects().length) return false
    const viewport = pan.getBoundingClientRect()
    const rect = row.getBoundingClientRect()
    const header = pan.parentElement?.querySelector(':scope > .info')?.getBoundingClientRect()
    const footer = pan.parentElement?.querySelector(':scope > .more')?.getBoundingClientRect()
    const top = Math.max(viewport.top, header?.bottom ?? viewport.top)
    const bottom = Math.min(viewport.bottom, footer?.top ?? viewport.bottom)
    if (rect.bottom <= top || rect.top >= bottom) {
        const scale = viewport.height / pan.offsetHeight || 1
        const delta = rect.bottom <= top || rect.height >= bottom - top ? rect.top - top : rect.bottom - bottom
        pan.scrollTo({ top: Math.max(1, pan.scrollTop + delta / scale), behavior: 'instant' })
    }
    row.animate([{ backgroundColor: 'var(--color-card-2)' }, { backgroundColor: 'transparent' }], 850)
    return true
}
