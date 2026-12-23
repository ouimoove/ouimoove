import { useId, useState } from 'react'
import { ORGANIZER_FEE_PCT, organizerNet } from '../../../utils/helpers.js'
import { CATEGORIES, CITIES } from '../../../data/events.js'
import { inputStyle, labelStyle, groupStyle } from './shared.jsx'
import { Icon } from '../../Icon.jsx'
import styles from '../OrganizerModal.module.css'

const OTHER_CITY = '__other__'

// Shared by the "Créer" tab and MyEventsTab's inline edit view.
export function EventForm({ initial, submitLabel, onSubmit, onCancel, onUploadImage, onRequestCity, cities, toast }) {
  const allCities = cities?.length ? cities : CITIES

  const [title,       setTitle]       = useState(initial?.title       || '')
  const [category,    setCategory]    = useState(initial?.category    || CATEGORIES[0])
  const [date,        setDate]        = useState(initial?.date        || '')
  const [time,        setTime]        = useState(initial?.time        || '20:00')
  const [location,    setLocation]    = useState(initial?.location    || '')
  const initCity = initial?.city && allCities.includes(initial.city) ? initial.city : (initial?.city ? OTHER_CITY : allCities[0])
  const [citySelect,  setCitySelect]  = useState(initCity)
  const [customCity,  setCustomCity]  = useState(initial?.city && !allCities.includes(initial.city) ? initial.city : '')
  const [cityReqSent, setCityReqSent] = useState(false)
  const city = citySelect === OTHER_CITY ? customCity.trim() : citySelect
  const [desc,        setDesc]        = useState(initial?.desc        || '')
  const [emoji]                          = useState(initial?.emoji       || '')
  const [imageUrl,    setImageUrl]    = useState(initial?.imageUrl    || '')
  const [isPrivate,   setIsPrivate]   = useState(initial?.isPrivate   || false)
  const [ticketTypes, setTicketTypes] = useState(
    initial?.tickets?.length
      ? initial.tickets.map(t => ({ name: t.name, price: String(t.price), qty: String(t.total) }))
      : [{ name: '', price: '', qty: '100' }]
  )
  const [error,   setError]   = useState('')
  const uid = useId()
  const today = new Date().toISOString().slice(0, 10)
  const [loading, setLoading] = useState(false)

  const addTicketType    = () => setTicketTypes(tt => [...tt, { name: '', price: '', qty: '100' }])
  const removeTicketType = (i) => setTicketTypes(tt => tt.filter((_, idx) => idx !== i))
  const updateTicket     = (i, field, val) => setTicketTypes(tt => tt.map((t, idx) => idx === i ? { ...t, [field]: val } : t))

  const submit = async () => {
    if (!title.trim() || !date || !location.trim()) { setError('Titre, date et lieu sont requis.'); return }
    if (!city) { setError('Veuillez entrer le nom de la ville.'); return }
    const tickets = ticketTypes
      .filter(t => t.name.trim())
      .map(t => ({ name: t.name.trim(), price: parseInt(t.price) || 0, total: parseInt(t.qty) || 100, sold: 0 }))
    if (!tickets.length) { setError('Ajoutez au moins un type de billet avec un nom.'); return }
    setError(''); setLoading(true)
    await onSubmit({ title: title.trim(), category, date, time, location: location.trim(), city, desc: desc.trim(), emoji: emoji || '🎟️', imageUrl: imageUrl.trim() || null, isPrivate, tickets })
    setLoading(false)
  }

  return (
    <div>
      <div>
        <div style={groupStyle}>
          <label style={labelStyle} htmlFor={`${uid}-title`}>Titre *</label>
          <input id={`${uid}-title`} style={inputStyle} placeholder="Ex: Festival de Jazz de Lomé" value={title} onChange={e => setTitle(e.target.value)} maxLength={150} />
        </div>
      </div>

      <div className={styles.formGrid}>
        <div style={groupStyle}>
          <label style={labelStyle} htmlFor={`${uid}-cat`}>Catégorie</label>
          <select id={`${uid}-cat`} style={inputStyle} value={category} onChange={e => setCategory(e.target.value)}>
            {CATEGORIES.map(c => <option key={c}>{c}</option>)}
          </select>
        </div>
        <div style={groupStyle}>
          <label style={labelStyle} htmlFor={`${uid}-city`}>Ville</label>
          <select id={`${uid}-city`} style={inputStyle} value={citySelect} onChange={e => { setCitySelect(e.target.value); setCityReqSent(false) }}>
            {allCities.map(c => <option key={c} value={c}>{c}</option>)}
            <option value={OTHER_CITY}>Autre ville…</option>
          </select>
          {citySelect === OTHER_CITY && (
            <div style={{ marginTop: 8 }}>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  style={{ ...inputStyle, flex: 1 }}
                  placeholder="Nom de la ville"
                  value={customCity}
                  onChange={e => { setCustomCity(e.target.value); setCityReqSent(false) }}
                />
                <button
                  type="button"
                  disabled={!customCity.trim() || cityReqSent}
                  onClick={async () => {
                    const result = await onRequestCity?.(customCity)
                    if (result?.ok) { setCityReqSent(true); toast?.('Demande envoyée. Les admins l\'examineront.', 'success') }
                    else toast?.(result?.error || 'Erreur lors de la demande', 'error')
                  }}
                  style={{ flexShrink: 0, padding: '0 14px', borderRadius: 10, border: 'none', background: cityReqSent ? '#e9f4ed' : 'var(--plum)', color: cityReqSent ? 'var(--success)' : '#fff', fontSize: '0.82rem', fontWeight: 600, cursor: (!customCity.trim() || cityReqSent) ? 'not-allowed' : 'pointer', opacity: (!customCity.trim() || cityReqSent) ? 0.6 : 1 }}
                >
                  {cityReqSent ? '✓ Demandé' : 'Demander'}
                </button>
              </div>
              <p style={{ color: 'var(--muted)', fontSize: '0.75rem', marginTop: 5 }}>
                Votre événement sera publié. Les admins ajouteront la ville à la liste.
              </p>
            </div>
          )}
        </div>
      </div>

      <div className={styles.formGrid}>
        <div style={groupStyle}>
          <label style={labelStyle} htmlFor={`${uid}-date`}>Date *</label>
          <input id={`${uid}-date`} style={inputStyle} type="date" min={initial ? undefined : today} value={date} onChange={e => setDate(e.target.value)} />
        </div>
        <div style={groupStyle}>
          <label style={labelStyle} htmlFor={`${uid}-time`}>Heure</label>
          <input id={`${uid}-time`} style={inputStyle} type="time" value={time} onChange={e => setTime(e.target.value)} />
        </div>
      </div>

      <div style={groupStyle}>
        <label style={labelStyle} htmlFor={`${uid}-place`}>Lieu *</label>
        <input id={`${uid}-place`} style={inputStyle} placeholder="Palais des Congrès, Lomé" value={location} onChange={e => setLocation(e.target.value)} />
      </div>

      <div style={groupStyle}>
        <label style={labelStyle} htmlFor={`${uid}-desc`}>Description</label>
        <textarea id={`${uid}-desc`} style={{ ...inputStyle, resize: 'vertical' }} rows={3} placeholder="Décrivez votre événement…" value={desc} onChange={e => setDesc(e.target.value)} maxLength={5000} />
      </div>

      <div style={groupStyle}>
        <label style={labelStyle} htmlFor={`${uid}-img`}>Image de couverture</label>
        <div className={styles.photo}>
          <input id={`${uid}-img`} style={inputStyle} type="url" placeholder="Lien vers une image" value={imageUrl} onChange={e => setImageUrl(e.target.value)} />
          {onUploadImage && (
            <label className={styles.photoPick}>
              <Icon name="camera" /> Choisir une photo
              <input type="file" accept="image/*" onChange={async (e) => {
                const file = e.target.files?.[0]
                if (!file) return
                toast?.('Téléchargement…', 'info')
                const url = await onUploadImage(file)
                if (url) { setImageUrl(url); toast?.('Image téléchargée ✓', 'success') }
                else toast?.('Erreur lors du téléchargement', 'error')
              }} />
            </label>
          )}
        </div>
        {imageUrl && (
          <img src={imageUrl} alt="Aperçu"
            style={{ marginTop: 8, width: '100%', height: 160, objectFit: 'cover', borderRadius: 8, border: '1px solid var(--border)' }}
            onError={e => { e.currentTarget.style.display = 'none' }} />
        )}
      </div>

      <button type="button" role="switch" aria-checked={isPrivate} className={styles.switch} onClick={() => setIsPrivate(v => !v)}>
        <span>
          <b>Événement privé</b>
          <small>{isPrivate ? 'Visible uniquement par les personnes invitées' : 'Visible par tout le monde'}</small>
        </span>
        <i aria-hidden="true" />
      </button>

      <h3 className={styles.sectionTitle}>Types de billets</h3>
      {ticketTypes.map((t, i) => (
        <div key={i} className={styles.ticketType}>
          <label>Nom
            <input style={inputStyle} placeholder="Ex. Standard, VIP" value={t.name} onChange={e => updateTicket(i, 'name', e.target.value)} />
          </label>
          <label>Prix (FCFA)
            <input style={inputStyle} placeholder="0 = gratuit" type="number" inputMode="numeric" min="0" value={t.price} onChange={e => updateTicket(i, 'price', e.target.value)} />
          </label>
          <label>Quantité
            <input style={inputStyle} type="number" inputMode="numeric" min="1" value={t.qty} onChange={e => updateTicket(i, 'qty', e.target.value)} />
          </label>
          {ticketTypes.length > 1 && (
            <button type="button" className={styles.removeType} onClick={() => removeTicketType(i)} aria-label={`Supprimer le billet ${t.name || i + 1}`}><Icon name="trash" size={18} /></button>
          )}
        </div>
      ))}
      <button type="button" className={styles.addType} onClick={addTicketType}><Icon name="plus" size={18} /> Ajouter un type de billet</button>

      {/* Commission notice — what the organizer actually receives per ticket */}
      <div style={{ background: 'rgba(244,154,14,.08)', border: '1px solid rgba(244,154,14,.35)', borderRadius: 10, padding: '12px 16px', marginBottom: 20, fontSize: '0.875rem', lineHeight: 1.5 }}>
        <div style={{ fontWeight: 600, color: 'var(--text)' }}><Icon name="idea" /> Commission OuiMoove : {ORGANIZER_FEE_PCT} % par billet vendu</div>
        <div style={{ color: 'var(--text2)' }}>Prélevée sur vos recettes (frais de paiement inclus). Les billets gratuits ne sont pas facturés.</div>
        {ticketTypes.some(t => Number(t.price) > 0) && (
          <div style={{ marginTop: 6, color: 'var(--text)' }}>
            {ticketTypes.filter(t => Number(t.price) > 0).map((t, i) => (
              <div key={i}>{t.name || 'Billet'} : {Number(t.price).toLocaleString('fr-FR')} FCFA → <b>vous recevez {organizerNet(t.price).toLocaleString('fr-FR')} FCFA</b></div>
            ))}
          </div>
        )}
      </div>

      {error && <p role="alert" style={{ color: 'var(--danger)', fontSize: '0.9375rem', marginBottom: 12 }}>{error}</p>}

      <div className={styles.formActions}>
        {onCancel && <button type="button" className={styles.secondary} onClick={onCancel}>Annuler</button>}
        <button type="button" className={styles.primary} onClick={submit} disabled={loading}>{loading ? 'En cours…' : submitLabel}</button>
      </div>
    </div>
  )
}
