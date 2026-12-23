import { formatDate } from '../../../utils/helpers.js'
import { Spinner, ErrorBanner } from './shared.jsx'
import { Icon } from '../../Icon.jsx'
import { DateStub } from '../../DateStub.jsx'
import styles from '../OrganizerModal.module.css'

export function MyEventsTab({ myEvents, onDelete, onEdit, loading, errors }) {
  if (loading.orgOrders) return <Spinner />
  if (errors.orgOrders) return <ErrorBanner msg={errors.orgOrders} />
  if (!myEvents.length) return (
    <div className={styles.state}>
      <div className={styles.stateIcon}><Icon name="calendar" /></div>
      Aucun événement créé. Utilisez l'onglet <b>Créer</b>.
    </div>
  )

  const today = new Date().toISOString().slice(0, 10)

  return (
    <div className={styles.eventList}>
      {myEvents.map((e) => {
        const isPast = e.date < today
        const total = e.tickets.reduce((a, t) => a + (t.total || 0), 0)
        const sold = e.tickets.reduce((a, t) => a + (t.sold || 0), 0)
        const pct = total ? Math.min(100, Math.round((sold / total) * 100)) : 0
        return (
          <div key={e.id} className={[styles.eventRow, isPast ? styles.eventPast : ''].join(' ')}>
            <DateStub date={e.date} size="sm" className={styles.eventTile} />
            <div className={styles.eventInfo}>
              <div className={styles.eventTop}>
                <span className={styles.eventTitle}>{e.title}</span>
                {e.status === 'pending' && <span className={`${styles.pill} ${styles.pillPending}`}>En attente de validation</span>}
                {isPast && <span className={`${styles.pill} ${styles.pillDone}`}>Terminé</span>}
              </div>
              <div className={styles.eventMeta}>
                {formatDate(e.date)} · {e.city} · {e.tickets.map(t => `${t.name}: ${t.sold}/${t.total}`).join(' · ')}
              </div>
              <div className={styles.sold} title={`${pct}% vendus`}><i style={{ width: `${pct}%` }} /></div>
            </div>
            <div className={styles.rowActs}>
              <button className={styles.rowBtn} onClick={() => onEdit(e)} aria-label={`Modifier ${e.title}`}><Icon name="pencil" /> Modifier</button>
              <button
                className={`${styles.rowBtn} ${styles.rowDanger}`}
                onClick={() => { if (window.confirm(`Supprimer « ${e.title} » ?`)) onDelete(e.id) }}
                aria-label={`Supprimer ${e.title}`}
              ><Icon name="trash" /> Supprimer</button>
            </div>
          </div>
        )
      })}
    </div>
  )
}
