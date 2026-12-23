import { useRef } from 'react'
import { Browser } from '@capacitor/browser'
import { isApp } from '../../utils/nativeApp.js'

// Cart/checkout/resale-purchase orchestration — shared by CartModal,
// CheckoutModal, EventDetailModal, ResaleMarketModal, and two of App.jsx's
// own effects (the FedaPay return handler and the justPaidOrder realtime
// listener), all of which need to "open a checkout URL" or "celebrate an
// order" the same way. Kept together rather than split further since every
// caller needs more than one of these functions and they share the
// celebratedOrders dedupe ref.
export function useCheckoutFlow(store, toast, { open, close }) {
  // Dedupe so a purchase completed via both the return-flow and the
  // realtime "just paid" event doesn't celebrate twice for the same order.
  const celebratedOrders = useRef(new Set())

  const celebrateOrder = (orderId, message = 'Paiement confirmé. Vos billets sont disponibles.') => {
    if (!orderId || celebratedOrders.current.has(orderId)) return
    celebratedOrders.current.add(orderId)
    // In the native app the FedaPay checkout is an in-app browser sheet on
    // top of the webview — dismiss it so the celebration is visible.
    if (isApp()) Browser.close().catch(() => {})
    toast(message, 'success')
    open('tickets')
  }

  // On the web, checkout navigates the tab to FedaPay and the return URL
  // brings the user back. Inside the Capacitor shell, navigating the webview
  // away would leave the app entirely — so open checkout in the in-app
  // browser instead. The order is celebrated by the justPaidOrder realtime
  // listener, or by checkPendingPayment when the buyer comes back to the app.
  const openCheckout = async (url) => {
    if (!isApp()) { window.location.href = url; return }
    await Browser.open({ url })
    close()
  }

  // Back in the app after the payment page: ask FedaPay how it went. The live
  // connection behind justPaidOrder often drops while the app is behind it.
  const toldPending = useRef(null)
  const checkPendingPayment = async () => {
    if (!sessionStorage.getItem('om_pending')) return
    const result = await store.verifyPaymentReturn()
    if (result.ok) celebrateOrder(result.orderId)
    else if (!result.pending) toast('Paiement annulé ou échoué.', 'error')
    else if (toldPending.current !== result.orderId) {
      toldPending.current = result.orderId
      toast('Paiement pas encore confirmé. S’il aboutit, vos billets apparaîtront dans « Mes billets ».', 'info')
    }
  }

  const handleAddToCart = (event, selections) => {
    const result = store.addToCart(event, selections)
    if (!result) { toast('Sélectionnez au moins 1 billet', 'error'); return false }
    if (result.error) { toast(result.error, 'error'); return false }
    // Straight to the cart: it confirms what was added, and paying is one tap away.
    open('cart')
    return true
  }

  const handlePurchase = async (method, phone, discountAmount = 0, promoCode = '') => {
    const result = await store.purchase(method, phone, discountAmount, promoCode)
    if (!result) { toast('Paiement impossible. Réessayez.', 'error'); return }
    if (result.error) { toast(result.error, 'error'); return }
    if (result.pdError) { toast(`Erreur de paiement : ${result.pdError}`, 'error'); return }
    if (result.redirect) {
      await openCheckout(result.redirect)
      return
    }
    close()
    celebrateOrder(result.orderId)
  }

  const handleBuyResale = async (listing, method, phone) => {
    const result = await store.buyResaleListing(listing, method, phone)
    if (!result) { toast('Achat impossible. Réessayez.', 'error'); return result }
    if (result.error) { toast(result.error, 'error'); return result }
    if (result.redirect) { await openCheckout(result.redirect); return result }
    celebrateOrder(result.orderId, 'Billet acheté. Il est disponible dans Mes Billets.')
    return result
  }

  return { celebrateOrder, checkPendingPayment, openCheckout, handleAddToCart, handlePurchase, handleBuyResale }
}
