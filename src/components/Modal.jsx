import { createContext, useContext, useEffect, useId, useRef } from 'react'
import styles from './Modal.module.css'
import { Icon } from './Icon.jsx'

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

// Lets ModalHeader name the dialog it sits in for screen readers.
const TitleId = createContext(undefined)

// The page behind an open window must not scroll. Counted, because one window
// can open another (weddings) or replace it (login -> signup).
let locks = 0
function lockPage() {
  const root = document.documentElement
  if (locks++ === 0) {
    // Keep the scrollbar's width so the page doesn't shift sideways.
    const gap = window.innerWidth - root.clientWidth
    root.style.overflow = 'hidden'
    if (gap > 0) document.body.style.paddingRight = `${gap}px`
  }
  return () => {
    if (--locks > 0) return
    root.style.overflow = ''
    document.body.style.paddingRight = ''
  }
}

// On a phone or tablet, focusing a field opens the keyboard over the window
// before the visitor has read it.
const isTouch = () => !!window.matchMedia?.('(pointer: coarse)')?.matches

// size: md | lg | xl (two columns) | app (organizer workspace, full screen on phones)
// label: names the dialog when it has no ModalHeader.
export function Modal({ open, onClose, children, size = 'md', label }) {
  const dialogRef = useRef(null)
  const scrollRef = useRef(null)
  const titleId = useId()
  // Callers pass a fresh onClose every render; hold it in a ref so the focus
  // logic below runs only when the modal opens/closes, not on every re-render
  // (which would yank focus out of whatever the user is typing in).
  const onCloseRef = useRef(onClose)
  useEffect(() => { onCloseRef.current = onClose })

  useEffect(() => (open ? lockPage() : undefined), [open])

  useEffect(() => {
    if (!open) return
    const dialog = dialogRef.current
    if (scrollRef.current) scrollRef.current.scrollTop = 0
    const previouslyFocused = document.activeElement

    // Move focus into the dialog so keyboard/screen-reader users land in it.
    // (The close button is first in the DOM; prefer the first form field if any.)
    const first = isTouch() ? dialog : dialog?.querySelector('input, select, textarea') || dialog?.querySelector(FOCUSABLE)
    first?.focus({ preventScroll: true })

    const handler = (e) => {
      if (e.key === 'Escape') { onCloseRef.current(); return }
      if (e.key !== 'Tab' || !dialog) return
      // Keep Tab cycling inside the open dialog.
      const items = [...dialog.querySelectorAll(FOCUSABLE)].filter((el) => el.offsetParent !== null)
      if (!items.length) return
      const firstEl = items[0]
      const lastEl = items[items.length - 1]
      if (e.shiftKey && (document.activeElement === firstEl || document.activeElement === dialog)) { e.preventDefault(); lastEl.focus() }
      else if (!e.shiftKey && document.activeElement === lastEl) { e.preventDefault(); firstEl.focus() }
    }
    window.addEventListener('keydown', handler)
    return () => {
      window.removeEventListener('keydown', handler)
      // Give focus back to whatever opened the dialog.
      if (previouslyFocused instanceof HTMLElement) previouslyFocused.focus({ preventScroll: true })
    }
  }, [open])

  return (
    <div
      className={[styles.overlay, open ? styles.active : ''].join(' ')}
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
      aria-hidden={!open}
    >
      <div
        ref={dialogRef} className={[styles.modal, styles[size]].join(' ')} role="dialog" aria-modal="true" tabIndex={-1}
        aria-label={label} aria-labelledby={label ? undefined : titleId}
      >
        <button className={styles.close} onClick={onClose} aria-label="Fermer"><Icon name="x" size="1.15rem" /></button>
        <div ref={scrollRef} className={styles.scroll} data-window-scroll>
          <TitleId.Provider value={titleId}>{children}</TitleId.Provider>
        </div>
      </div>
    </div>
  )
}

export function ModalHeader({ title, subtitle }) {
  const id = useContext(TitleId)
  return (
    <div className={styles.header}>
      <h2 id={id} className={styles.title}>{title}</h2>
      {subtitle && <p className={styles.sub}>{subtitle}</p>}
    </div>
  )
}

export function ModalBody({ children }) {
  return <div className={styles.body}>{children}</div>
}

// Last child of ModalBody: keeps the main action visible while the body scrolls.
export function ModalFooter({ children }) {
  return <div className={styles.footer}>{children}</div>
}
