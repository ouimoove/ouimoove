import { Modal, ModalHeader, ModalBody } from '../Modal.jsx'
import { formatDate } from '../../utils/helpers.js'
import styles from './FavoritesModal.module.css'
import { Icon } from '../Icon.jsx'
import { DateStub } from '../DateStub.jsx'

export function FavoritesModal({ open, events, favorites, onClose, onBrowse, onOpenEvent, onToggleFav }) {
  const favEvents = events.filter((e) => favorites.includes(e.id))

  return (
    <Modal open={open} onClose={onClose} size="lg">
      <ModalHeader
        title="Favoris"
        subtitle={favEvents.length ? `${favEvents.length} événement${favEvents.length > 1 ? 's' : ''} sauvegardé${favEvents.length > 1 ? 's' : ''}` : undefined}
      />
      <ModalBody>
        {favEvents.length === 0 ? (
          <div className={styles.empty}>
            <div className={styles.emptyIcon}><Icon name="heart" /></div>
            <p>Aucun favori pour le moment</p>
            <p className={styles.emptySub}>Touchez <Icon name="heart" /> sur un événement pour le sauvegarder</p>
            <button type="button" className={styles.browseBtn} onClick={onBrowse}>Voir les événements</button>
          </div>
        ) : (
          <div className={styles.list}>
            {favEvents.map((e, i) => (
              <div key={e.id} className={styles.row} style={{ '--i': i }}>
                <DateStub date={e.date} size="sm" className={styles.stub} />
                <div className={styles.info}>
                  <div className={styles.title}>{e.title}</div>
                  <div className={styles.meta}>
                    <span><Icon name="calendar" /> {formatDate(e.date)}</span>
                    <span><Icon name="pin" /> {e.city}</span>
                    <span className={styles.cat}>{e.category}</span>
                  </div>
                </div>
                <div className={styles.actions}>
                  <button className={styles.viewBtn} onClick={() => { onClose(); onOpenEvent(e.id) }}>Voir <Icon name="arrow" size={16} /></button>
                  <button className={styles.removeBtn} onClick={() => onToggleFav(e.id)} aria-label="Retirer des favoris"><Icon name="x" size="0.95rem" /></button>
                </div>
              </div>
            ))}
          </div>
        )}
      </ModalBody>
    </Modal>
  )
}
