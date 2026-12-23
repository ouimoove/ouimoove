import { useState } from 'react'
import { QRScanner } from '../../QRScanner.jsx'
import { Spinner, ErrorBanner, inputStyle } from './shared.jsx'
import { CheckinDialog } from './CheckinDialog.jsx'
import { Icon } from '../../Icon.jsx'
import styles from '../OrganizerModal.module.css'

export function AttendeesTab({ myEvents, organizerOrders, onCheckin, onCheckinByRef, onCheckinPartial, onLookupByRef, onRefund, loading, errors, onRefresh }) {
  const [selectedId,  setSelectedId]  = useState(myEvents[0]?.id ?? '')
  const [search,      setSearch]      = useState('')
  const [scanRef,     setScanRef]     = useState('')
  const [scanResult,  setScanResult]  = useState(null)
  const [scanning,    setScanning]    = useState(false)
  const [showCamera,  setShowCamera]  = useState(false)
  const [confirmOrder, setConfirmOrder] = useState(null)

  const attendees = organizerOrders.filter(p => p.items.some(i => i.eventId === selectedId))
  const filtered  = search.trim()
    ? attendees.filter(p =>
        p.userName.toLowerCase().includes(search.toLowerCase()) ||
        p.userEmail.toLowerCase().includes(search.toLowerCase()) ||
        p.id.toLowerCase().startsWith(search.toLowerCase()))
    : attendees

  const totalTickets   = attendees.reduce((s, p) => s + p.items.filter(i => i.eventId === selectedId).reduce((ss, i) => ss + i.qty, 0), 0)
  const validatedCount = attendees.reduce((s, p) => s + p.items.filter(i => i.eventId === selectedId).reduce((ss, i) => ss + (i.checkedInCount || 0), 0), 0)
  const pct = totalTickets > 0 ? Math.round((validatedCount / totalTickets) * 100) : 0

  const handleManualScan = async () => {
    if (!scanRef.trim()) return
    setScanning(true)
    setScanResult(null)
    const order = onLookupByRef(scanRef.trim())
    setScanning(false)
    if (!order) { setScanResult({ error: 'Référence introuvable.' }); return }
    setScanRef('')
    setConfirmOrder(order)
  }

  const handleCameraScan = (data) => {
    setShowCamera(false)
    const order = onLookupByRef(data)
    if (!order) { setScanResult({ error: 'Billet non reconnu ou non lié à cet événement.' }); return }
    setConfirmOrder(order)
  }

  if (loading.orgOrders) return <Spinner />

  return (
    <div>
      {/* ── Camera scanner fullscreen ── */}
      {showCamera && <QRScanner onScan={handleCameraScan} onClose={() => setShowCamera(false)} />}

      {/* ── Confirm dialog ── */}
      {confirmOrder && (
        <CheckinDialog
          order={confirmOrder}
          eventId={selectedId}
          onConfirm={onCheckinPartial}
          onClose={() => { setConfirmOrder(null); setScanResult(null) }}
        />
      )}

      {/* ── Scan buttons ── */}
      <button type="button" className={[styles.primary, styles.scan].join(' ')} onClick={() => setShowCamera(true)}>
        <Icon name="camera" /> Scanner un billet
      </button>

      {/* ── Manual ref lookup ── */}
      <div style={{ background: 'var(--bg3)', border: '1px solid var(--border)', borderRadius: 12, padding: '12px 14px', marginBottom: 16 }}>
        <label htmlFor="scan-ref" style={{ display: 'block', fontSize: '0.875rem', color: 'var(--text2)', marginBottom: 8 }}>Ou saisissez la référence du billet</label>
        <div style={{ display: 'flex', gap: 8 }}>
          <input
            id="scan-ref"
            autoCapitalize="characters"
            autoComplete="off"
            style={{ ...inputStyle, flex: 1, minWidth: 0, fontFamily: 'monospace', textTransform: 'uppercase' }}
            placeholder="Ex: A3F7B2C1"
            value={scanRef}
            onChange={e => { setScanRef(e.target.value.toUpperCase()); setScanResult(null) }}
            onKeyDown={e => e.key === 'Enter' && handleManualScan()}
          />
          <button
            onClick={handleManualScan}
            disabled={scanning || !scanRef.trim()}
            style={{ padding: '0 16px', borderRadius: 10, border: '1px solid var(--border)', background: 'var(--bg2)', color: 'var(--text)', fontWeight: 500, cursor: 'pointer', fontSize: '0.9375rem', opacity: scanning || !scanRef.trim() ? 0.5 : 1 }}
          >
            {scanning ? '…' : 'Chercher'}
          </button>
        </div>
        {scanResult?.error && (
          <div style={{ marginTop: 8, color: 'var(--danger)', fontSize: '0.82rem' }}><Icon name="xCircle" /> {scanResult.error}</div>
        )}
      </div>

      {/* ── Progress bar ── */}
      {totalTickets > 0 && (
        <div style={{ marginBottom: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', color: 'var(--muted)', marginBottom: 6 }}>
            <span><b style={{ color: 'var(--success)' }}>{validatedCount}</b> / {totalTickets} billets validés</span>
            <span style={{ color: 'var(--text)', fontWeight: 600 }}>{pct}%</span>
          </div>
          <div style={{ height: 8, background: 'var(--bg3)', borderRadius: 4, overflow: 'hidden' }}>
            <div style={{ height: '100%', width: `${pct}%`, background: 'var(--success)', borderRadius: 4, transition: 'width .4s' }} />
          </div>
        </div>
      )}

      {/* ── Event + search filters ── */}
      <div style={{ display: 'flex', gap: 10, marginBottom: 14, flexWrap: 'wrap' }}>
        <select aria-label="Événement" style={{ ...inputStyle, flex: '2 1 220px', width: 'auto', minWidth: 0 }} value={selectedId} onChange={e => { setSelectedId(e.target.value); setScanResult(null) }}>
          {myEvents.map(e => <option key={e.id} value={e.id}>{e.title}</option>)}
          {!myEvents.length && <option value="">Aucun événement</option>}
        </select>
        <input type="search" aria-label="Chercher un participant" style={{ ...inputStyle, flex: '2 1 220px', width: 'auto', minWidth: 0 }} placeholder="Nom ou email" value={search} onChange={e => setSearch(e.target.value)} />
      </div>

      {errors.orgOrders && <ErrorBanner msg={errors.orgOrders} onRetry={onRefresh} />}

      {/* ── Attendee list ── */}
      {!filtered.length ? (
        <p style={{ color: 'var(--muted)', fontSize: '0.85rem', textAlign: 'center', padding: '24px 0' }}>
          {search ? 'Aucun résultat.' : 'Aucun participant pour cet événement.'}
        </p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          {filtered.map(p => {
            const eventItems   = p.items.filter(i => i.eventId === selectedId)
            const totalQty     = eventItems.reduce((s, i) => s + i.qty, 0)
            const validatedQty = eventItems.reduce((s, i) => s + (i.checkedInCount || 0), 0)
            const fullyIn      = validatedQty >= totalQty && totalQty > 0
            const partialIn    = validatedQty > 0 && !fullyIn
            const isRefunded   = p.status === 'refunded'

            return (
              <div key={p.id} className={styles.person} style={isRefunded ? { opacity: 0.6 } : undefined}>
                <div className={[styles.initial, fullyIn ? styles.initialIn : ''].join(' ')} aria-hidden="true">
                  {fullyIn ? <Icon name="check" /> : (p.userName || '?')[0].toUpperCase()}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className={styles.personName}>{p.userName || 'Anonyme'}</div>
                  <div className={styles.personMeta}>
                    {eventItems.map(i => `${i.ticketName} × ${i.qty}`).join(', ')}
                    {' · '}
                    <span style={{ color: fullyIn ? 'var(--success)' : partialIn ? 'var(--orange-ink)' : undefined, fontWeight: 500 }}>
                      {isRefunded ? 'Remboursé' : `${validatedQty}/${totalQty} validé${validatedQty > 1 ? 's' : ''}`}
                    </span>
                  </div>
                </div>
                {!isRefunded && (
                  <div className={styles.personActs}>
                    {!fullyIn && (
                      <button type="button" className={styles.check} onClick={() => setConfirmOrder(p)}>Valider l'entrée</button>
                    )}
                    <button
                      type="button"
                      className={`${styles.rowBtn} ${styles.rowDanger}`}
                      aria-label={`Demander le remboursement de ${p.userName || 'ce participant'}`}
                      onClick={() => {
                        if (!window.confirm(`Demander le remboursement de ${p.userName} ? Un administrateur devra l’approuver.`)) return
                        const reason = window.prompt('Motif du remboursement (optionnel) :') ?? ''
                        onRefund(p.id, reason)
                      }}
                    >
                      <Icon name="undo" /> Rembourser
                    </button>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
