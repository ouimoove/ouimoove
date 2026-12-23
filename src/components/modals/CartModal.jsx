import { Modal, ModalHeader, ModalBody, ModalFooter } from '../Modal.jsx'
import styles from './CartModal.module.css'
import { Icon } from '../Icon.jsx'

export function CartModal({ open, cart, cartTotal, onClose, onRemove, onCheckout, onBrowse }) {
  return (
    <Modal open={open} onClose={onClose}>
      <ModalHeader title="Panier" />
      <ModalBody>
        {cart.length === 0 ? (
          <div className={styles.empty}>
            <div className={styles.emptyIcon}><Icon name="cart" /></div>
            <p>Votre panier est vide</p>
            <button type="button" className={styles.browseBtn} onClick={onBrowse}>Voir les événements</button>
          </div>
        ) : (
          <>
            <div className={styles.list}>
              {cart.map((item) => (
                <div key={item.id} className={styles.item}>
                  <div className={styles.info}>
                    <div className={styles.name}>{item.eventTitle}</div>
                    <div className={styles.detail}>{item.ticketName} × {item.qty}</div>
                  </div>
                  <div className={styles.right}>
                    <span className={styles.price}>{(item.price * item.qty).toLocaleString('fr-FR')} FCFA</span>
                    <button className={styles.removeBtn} onClick={() => onRemove(item.id)} aria-label={`Retirer ${item.ticketName}, ${item.eventTitle}`}><Icon name="x" size="0.95rem" /></button>
                  </div>
                </div>
              ))}
            </div>
            <button type="button" className={styles.addMore} onClick={onBrowse}><Icon name="plus" size={18} /> Ajouter d'autres billets</button>
            <ModalFooter>
              <div className={styles.totalRow}>
                <span>Total</span>
                <span className={styles.total}>{cartTotal.toLocaleString('fr-FR')} FCFA</span>
              </div>
              <button type="button" className={styles.checkoutBtn} onClick={onCheckout}>
                Passer au paiement <Icon name="arrow" size={18} />
              </button>
            </ModalFooter>
          </>
        )}
      </ModalBody>
    </Modal>
  )
}
