import { Modal, ModalHeader, ModalBody } from '../Modal.jsx'
import { appLink } from '../../utils/nativeApp.js'
import styles from './PaymentReturnModal.module.css'

const TEXT = {
  checking: ['Vérification du paiement…', 'Cela prend quelques secondes.'],
  paid:     ['Paiement confirmé', 'Vos billets sont dans « Mes billets ».'],
  pending:  ['Paiement en attente', 'Si votre téléphone vous demande de valider le paiement, faites-le. Vos billets apparaîtront dans « Mes billets » dès qu’il sera confirmé.'],
  failed:   ['Paiement non abouti', 'Aucun billet n’a été émis. Vous pouvez réessayer.'],
}

// Shown when a payment started somewhere else ends on this page: nearly always
// the Android app, whose payment page opens in a browser sheet on top of it.
export function PaymentReturnModal({ open, status, onClose, onTickets }) {
  const [title, text] = TEXT[status] || TEXT.checking
  const android = /android/i.test(navigator.userAgent)
  return (
    <Modal open={open} onClose={onClose}>
      <ModalHeader title={title} />
      <ModalBody>
        <p className={styles.text} role="status">{text}</p>
        {status !== 'checking' && (
          <div className={styles.actions}>
            {android && <a className={styles.primary} href={appLink('paiement')}>Revenir à l’application</a>}
            <button type="button" className={android ? styles.secondary : styles.primary} onClick={status === 'failed' ? onClose : onTickets}>
              {status === 'failed' ? 'Continuer sur le site' : 'Voir mes billets sur le site'}
            </button>
          </div>
        )}
      </ModalBody>
    </Modal>
  )
}
