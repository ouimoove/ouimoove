import { useState, useEffect, useRef } from 'react'
import { Modal, ModalBody, ModalFooter } from '../Modal.jsx'
import { formatDate, fmtPrice, minPrice, eventShareUrl } from '../../utils/helpers.js'
import styles from './EventDetailModal.module.css'
import { Icon, categoryIcon } from '../Icon.jsx'

export function EventDetailModal({ open, event, onClose, onAddToCart, toast }) {
  const [selections, setSelections] = useState({})

  const ticketsRef = useRef(null)

  // Kept while the window is closed: signing in halfway doesn't lose the choice.
  useEffect(() => { setSelections({}) }, [event?.id])

  if (!event) return null

  const isPast = event.date < new Date().toISOString().slice(0, 10)

  const shareUrl = eventShareUrl(event)
  const shareText = `${event.title} · ${formatDate(event.date)} · ${event.city}`

  const shareWhatsapp = () => window.open(`https://wa.me/?text=${encodeURIComponent(`${shareText}\n${shareUrl}`)}`, '_blank', 'noopener')
  const shareFacebook = () => window.open(`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}`, '_blank', 'noopener')
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl)
      toast?.('Lien copié ✓', 'success')
    } catch {
      toast?.('Impossible de copier le lien', 'error')
    }
  }
  const nativeShare = async () => {
    try {
      await navigator.share({ title: event.title, text: shareText, url: shareUrl })
    } catch { /* user cancelled — no-op */ }
  }

  const changeQty = (idx, delta) => {
    if (isPast) return
    const key = `${event.id}_${idx}`
    const avail = event.tickets[idx].total - event.tickets[idx].sold
    const cur = selections[key] ?? 0
    const next = Math.max(0, Math.min(cur + delta, avail))
    setSelections(s => ({ ...s, [key]: next }))
  }

  const total = event.tickets.reduce((sum, t, i) => {
    const qty = selections[`${event.id}_${i}`] ?? 0
    return sum + qty * t.price
  }, 0)

  const count = Object.values(selections).reduce((sum, qty) => sum + qty, 0)
  const soldOut = event.tickets.every((t) => t.total - t.sold <= 0)

  const add = () => {
    if (!count) { ticketsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); return }
    if (onAddToCart(selections)) setSelections({})
  }

  return (
    <Modal open={open} onClose={onClose} size="xl" label={event.title}>
      <ModalBody>
        {event.imageUrl ? (
          <img
            src={event.imageUrl}
            alt={event.title}
            className={styles.coverImg}
            onError={(e) => { e.currentTarget.style.display = 'none'; e.currentTarget.nextSibling.style.display = 'flex' }}
          />
        ) : null}
        <div className={styles.imgPlaceholder} style={event.imageUrl ? { display: 'none' } : {}}><Icon name={categoryIcon(event.category)} /></div>

        <div className={styles.cols}>
        <div className={styles.about}>
        <div className={styles.categoryBadge}>{event.category}</div>
        <h2 className={styles.title}>{event.title}</h2>
        {event.organizerName && (
          <p className={styles.organizer}>Organisé par <b>{event.organizerName}</b></p>
        )}

        <div className={styles.meta}>
          <span className={styles.metaChip}><Icon name="calendar" /> <span><b>{formatDate(event.date)}</b>{event.time ? ` à ${event.time}` : ''}</span></span>
          <span className={styles.metaChip}><Icon name="pin" /> <span>{[event.location, event.city].filter(Boolean).join(', ')}</span></span>
        </div>

        <p className={styles.desc}>{event.desc}</p>

        <div className={styles.shareRow}>
          <button onClick={shareWhatsapp} className={styles.shareBtn} aria-label="Partager sur WhatsApp"><Icon name="chat" /> WhatsApp</button>
          <button onClick={shareFacebook} className={[styles.shareBtn, styles.shareWide].join(' ')} aria-label="Partager sur Facebook"><Icon name="globe" /> Facebook</button>
          <button onClick={copyLink} className={styles.shareBtn} aria-label="Copier le lien"><Icon name="link" /> Copier le lien</button>
          {typeof navigator !== 'undefined' && navigator.share && (
            <button onClick={nativeShare} className={styles.shareBtn} aria-label="Partager"><Icon name="send" /> Partager</button>
          )}
        </div>

        </div>

        <div className={styles.buy} ref={ticketsRef}>
        <h3 className={styles.sectionTitle}>Billets</h3>

        {event.tickets.map((t, i) => {
          const avail = t.total - t.sold
          const qty = selections[`${event.id}_${i}`] ?? 0
          return (
            <div key={i} className={[styles.ticketRow, qty > 0 ? styles.ticketOn : '', avail <= 0 ? styles.ticketOut : ''].join(' ')}>
              <div className={styles.ticketInfo}>
                <div className={styles.ticketName}>{t.name}</div>
                <div className={styles.ticketPrice}>{fmtPrice(t.price)}</div>
                <div className={styles.ticketLeft}>{avail <= 0 ? 'Épuisé' : `${avail} restant${avail > 1 ? 's' : ''}`}</div>
              </div>
              {avail > 0 && <div className={styles.qtyCtrl}>
                <button className={styles.qtyBtn} onClick={() => changeQty(i, -1)} disabled={isPast || qty <= 0} aria-label={`Retirer un billet ${t.name}`}><Icon name="minus" size="1rem" /></button>
                <span className={styles.qtyVal} aria-live="polite">{qty}</span>
                <button className={styles.qtyBtn} onClick={() => changeQty(i, +1)} disabled={isPast || qty >= avail} aria-label={`Ajouter un billet ${t.name}`}><Icon name="plus" size="1rem" /></button>
              </div>}
            </div>
          )
        })}

        </div>
        </div>

        <ModalFooter>
          {isPast || soldOut ? (
            <div className={styles.pastNotice}>{isPast ? 'Cet événement est terminé, les billets ne sont plus en vente.' : 'Tous les billets sont vendus.'}</div>
          ) : (
            <div className={styles.buyBar}>
              <div className={styles.totals} role="status">
                <span className={styles.totalLabel}>{count ? `${count} billet${count > 1 ? 's' : ''}` : 'À partir de'}</span>
                <span className={styles.totalVal}>{fmtPrice(count ? total : minPrice(event))}</span>
              </div>
              <button type="button" className={styles.addBtn} onClick={add}>
                {count ? <>Ajouter au panier <Icon name="cart" /></> : 'Choisir mes billets'}
              </button>
            </div>
          )}
        </ModalFooter>
      </ModalBody>
    </Modal>
  )
}
