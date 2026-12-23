import { useState, useEffect, useMemo, useRef, lazy, Suspense } from 'react'
import { useStore } from './hooks/useStore.js'
import { useToast } from './hooks/useToast.js'
import { useCheckoutFlow } from './hooks/actions/useCheckoutFlow.js'
import { useAuthActions } from './hooks/actions/useAuthActions.js'
import { useOrganizerActions } from './hooks/actions/useOrganizerActions.js'
import { useProfileActions } from './hooks/actions/useProfileActions.js'
import { useTicketActions } from './hooks/actions/useTicketActions.js'
import { useInvitationFlow } from './hooks/actions/useInvitationFlow.js'
import { Navbar } from './components/Navbar.jsx'
import { Hero, EntryTiles } from './components/Hero.jsx'
import { EventGrid } from './components/EventGrid.jsx'
import { Footer } from './components/Footer.jsx'
import { HowItWorks, FaqSection, CtaBand } from './components/HomeSections.jsx'
import { Toast } from './components/Toast.jsx'
import { DEMO } from './data/demoEvents.js'
import { navigate } from './weddings/router.js'
import { openWindowEntry, closeWindowEntry, onBackFromWindow } from './utils/windowHistory.js'
import { onAppResume, onAppSignIn } from './utils/nativeApp.js'

// Every modal below is code-split: none of it is needed for first paint
// (Navbar/Hero/EventGrid above stay eagerly bundled since that's the page
// every visitor sees immediately), and most visitors will only ever open a
// handful of these. Each chunk loads the first time its modal is opened —
// see `openedModals` below for how a modal, once opened, stays mounted
// exactly as it did before this split (so closing it doesn't lose its
// internal state, e.g. OrganizerModal's selected tab).
const OnboardingModal   = lazy(() => import('./components/modals/InfoModals.jsx').then(m => ({ default: m.OnboardingModal })))
const FaqModal          = lazy(() => import('./components/modals/InfoModals.jsx').then(m => ({ default: m.FaqModal })))
const ContactModal      = lazy(() => import('./components/modals/InfoModals.jsx').then(m => ({ default: m.ContactModal })))
const TermsModal        = lazy(() => import('./components/modals/InfoModals.jsx').then(m => ({ default: m.TermsModal })))
const PrivacyModal      = lazy(() => import('./components/modals/InfoModals.jsx').then(m => ({ default: m.PrivacyModal })))
const DeleteAccountModal = lazy(() => import('./components/modals/DeleteAccountModal.jsx').then(m => ({ default: m.DeleteAccountModal })))
const AuthModal         = lazy(() => import('./components/modals/AuthModal.jsx').then(m => ({ default: m.AuthModal })))
const EventDetailModal  = lazy(() => import('./components/modals/EventDetailModal.jsx').then(m => ({ default: m.EventDetailModal })))
const CartModal         = lazy(() => import('./components/modals/CartModal.jsx').then(m => ({ default: m.CartModal })))
const CheckoutModal     = lazy(() => import('./components/modals/CheckoutModal.jsx').then(m => ({ default: m.CheckoutModal })))
const MyTicketsModal    = lazy(() => import('./components/modals/MyTicketsModal.jsx').then(m => ({ default: m.MyTicketsModal })))
const FavoritesModal    = lazy(() => import('./components/modals/FavoritesModal.jsx').then(m => ({ default: m.FavoritesModal })))
const ProfileModal      = lazy(() => import('./components/modals/ProfileModal.jsx').then(m => ({ default: m.ProfileModal })))
const OrganizerModal    = lazy(() => import('./components/modals/OrganizerModal.jsx').then(m => ({ default: m.OrganizerModal })))
const ResaleMarketModal = lazy(() => import('./components/modals/ResaleMarketModal.jsx').then(m => ({ default: m.ResaleMarketModal })))
const FeedModal         = lazy(() => import('./components/modals/FeedModal.jsx').then(m => ({ default: m.FeedModal })))
const PaymentReturnModal = lazy(() => import('./components/modals/PaymentReturnModal.jsx').then(m => ({ default: m.PaymentReturnModal })))
const RSVPModal         = lazy(() => import('./components/modals/RSVPModal.jsx').then(m => ({ default: m.RSVPModal })))

// The address the visitor arrived on, read once before any effect tidies the
// URL (the payment return and invite handlers replace it with "/").
const LANDING = { path: window.location.pathname, params: new URLSearchParams(window.location.search) }

function App() {
  const store = useStore()
  // Dev only: http://localhost:5173/?demo swaps in sample events to review the homepage
  // with a full catalogue. Compiled out of the production build.
  const demo = DEMO && new URLSearchParams(window.location.search).has('demo')
  const catalog = useMemo(
    () => (demo ? DEMO.events() : store.events),
    [store.events],
  )
  const { toasts, toast } = useToast()

  const [modal,           setModal]           = useState(null)
  const [openedModals,    setOpenedModals]    = useState(() => new Set())
  const [selectedEventId, setSelectedEventId] = useState(null)
  const [paymentStatus,   setPaymentStatus]   = useState('checking')
  const [search,          setSearch]          = useState('')
  const [filterCity,      setFilterCity]      = useState('')
  const [filterCategory,  setFilterCategory]  = useState('')
  const [sortBy,          setSortBy]          = useState('date')
  const [maxPrice,        setMaxPrice]        = useState(null)   // null = no budget limit
  const [cities,          setCities]          = useState([])

  // Marks a modal as "ever opened" the first time, which both shows it
  // (via `modal`) and keeps its lazy chunk mounted from then on — closing
  // afterward only hides it (same as the pre-split always-mounted
  // components did), so no modal loses its internal state on close.
  // Each open window also gets a browser-history entry, so the phone's Back
  // button closes it instead of leaving the app (see utils/windowHistory.js).
  const open = (m, params) => {
    openWindowEntry(params)
    setModal(m)
    setOpenedModals((prev) => (prev.has(m) ? prev : new Set(prev).add(m)))
  }
  const close = () => {
    closeWindowEntry()
    setModal(null)
  }
  const modalRef = useRef(null)
  modalRef.current = modal

  // An event page left to sign in: come back to it (with the tickets already
  // chosen) instead of dropping the visitor on the home page.
  const resumeEvent = useRef(false)
  const closeAuth = () => {
    const back = resumeEvent.current && selectedEventId
    resumeEvent.current = false
    if (back) open('event', { event: selectedEventId })
    else close()
  }

  useEffect(() => onBackFromWindow(() => {
    if (modalRef.current === 'onboarding') localStorage.setItem('om_onboarded', '1')
    resumeEvent.current = false
    setModal(null)
  }), [])

  // ── Action hooks — each owns the toast-then-branch wiring for one modal
  // (or a small cluster of closely related modals) instead of it living
  // inline here. App.jsx's own job is routing: which modal is open, and
  // wiring URL/lifecycle events to the right handler below.
  const checkout   = useCheckoutFlow(store, toast, { open, close })
  const authActions = useAuthActions(store, toast, { close: closeAuth })
  const organizerActions = useOrganizerActions(store, toast, { setCities })
  const profileActions   = useProfileActions(store, toast, { close })
  const ticketActions    = useTicketActions(store, toast)
  const invitation = useInvitationFlow(store, toast, { open, close })

  // Fires "here are your tickets" the moment any of my orders gets marked
  // paid — including when it happens via the webhook, independent of
  // whether the browser ever made it back to the FedaPay return page.
  useEffect(() => {
    if (!store.justPaidOrder) return
    checkout.celebrateOrder(store.justPaidOrder.orderId)
  }, [store.justPaidOrder]) // eslint-disable-line react-hooks/exhaustive-deps

  // Android app only: back from the payment page, or signed in with Google
  // (both open in a browser sheet on top of the app).
  const inApp = useRef({})
  inApp.current = {
    resumed: checkout.checkPendingPayment,
    signedIn: (error) => {
      if (error) { toast('Connexion Google impossible. Réessayez.', 'error'); return }
      if (modal === 'login' || modal === 'signup') closeAuth()
      toast('Vous êtes connecté.', 'success')
    },
  }
  useEffect(() => {
    const stop = [onAppResume(() => inApp.current.resumed()), onAppSignIn((error) => inApp.current.signedIn(error))]
    return () => stop.forEach((off) => off())
  }, [])

  // Arrived from a password-reset email link: ask for the new password.
  useEffect(() => {
    if (store.recoveryMode) open('reset')
  }, [store.recoveryMode]) // eslint-disable-line react-hooks/exhaustive-deps

  // Dev only: /?demo&modal=tickets (or profile, cart, …) opens that popup for review.
  useEffect(() => {
    if (!demo) return
    const m = new URLSearchParams(window.location.search).get('modal')
    if (m) open(m)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Service worker + cities ────────────────────────────────
  useEffect(() => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(console.error)
    }
    store.loadCities().then(list => { if (list?.length) setCities(list) })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Return from FedaPay: /paiement?id=<transaction>&status=<…> ──
  // The status in the URL is only a hint; the real one is asked from FedaPay
  // (verify-fedapay-payment). Cancelling also goes through the check, so a
  // reserved resale ticket is released straight away.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)

    if (window.location.pathname === '/paiement') {
      const txId = params.get('id')
      const hintCancelled = params.get('status') === 'canceled' || params.get('status') === 'declined'
      // Not started in this browser tab: the buyer paid from the Android app.
      const elsewhere = !sessionStorage.getItem('om_pending')
      window.history.replaceState({}, '', '/')
      if (elsewhere) open('payment')
      ;(async () => {
        if (!hintCancelled && !elsewhere) toast('Vérification du paiement…', 'info')
        const result = await store.verifyPaymentReturn(txId)
        if (elsewhere) {
          setPaymentStatus(result?.ok ? 'paid' : result?.pending && !hintCancelled ? 'pending' : 'failed')
        } else if (result?.ok) {
          checkout.celebrateOrder(result.orderId)
        } else if (result?.pending) {
          toast('Paiement en cours de confirmation. Vos billets apparaîtront dans « Mes billets ».', 'info')
        } else {
          toast(hintCancelled ? 'Paiement annulé.' : 'Paiement annulé ou échoué.', hintCancelled ? 'info' : 'error')
        }
      })()
    } else if (params.get('invite')) {
      const token = params.get('invite')
      window.history.replaceState({}, '', window.location.pathname)
      if (!store.user) {
        sessionStorage.setItem('pending_invite', token)
        toast('Connectez-vous pour répondre à cette invitation.', 'info')
        open('login')
        return
      }
      invitation.loadInviteAndOpenRsvp(token)
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Show the RSVP prompt for a pending invite once the user is logged in
  useEffect(() => {
    if (!store.user) return
    const token = sessionStorage.getItem('pending_invite')
    if (!token) return
    sessionStorage.removeItem('pending_invite')
    invitation.loadInviteAndOpenRsvp(token)
  }, [store.user?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Shared event link (?event=<id>) ────────────────────────
  // Auto-opens the event detail modal once events have loaded, so links
  // shared to WhatsApp/Facebook/etc. land straight on the right event.
  useEffect(() => {
    if (modal) return
    const id = new URLSearchParams(window.location.search).get('event')
    if (!id || !catalog.length) return
    const found = catalog.find((e) => e.id === id || e.slug === id)
    if (!found) return
    setSelectedEventId(found.id)
    open('event', { event: id })
  }, [catalog.length]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── First-visit onboarding ─────────────────────────────────
  useEffect(() => {
    const params = LANDING.params
    const hasFlow = LANDING.path === '/paiement' || params.get('invite') || params.get('event')
    if (hasFlow) return
    if (!localStorage.getItem('om_onboarded')) {
      const t = setTimeout(() => {
        if (!modalRef.current) open('onboarding')
      }, 600)
      return () => clearTimeout(t)
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const closeOnboarding = () => {
    localStorage.setItem('om_onboarded', '1')
    close()
  }

  const requireAuth = (then) => {
    if (!store.user) {
      resumeEvent.current = modal === 'event'
      open('login')
      return false
    }
    then()
    return true
  }

  const openFeed = () => requireAuth(() => { store.loadFeedPosts(); open('feed') })

  const openEvent = (id) => {
    setSelectedEventId(id)
    open('event', { event: id })
  }

  const handleToggleFav = async (eventId) => {
    if (!requireAuth(() => {})) return
    const wasFav = store.favorites.includes(eventId)
    const ok = await store.toggleFavorite(eventId)
    if (!ok) { toast('Impossible de mettre à jour les favoris', 'error'); return }
    toast(wasFav ? 'Retiré des favoris' : 'Ajouté aux favoris', wasFav ? 'info' : 'success')
  }

  const handleCreateEvent = async () => {
    if (!store.user) { open('login'); return }
    if (!store.isOrganizer) {
      const ok = await store.becomeOrganizer()
      if (!ok) { toast('Impossible d\'activer le mode organisateur. Réessayez.', 'error'); return }
    }
    open('organizer')
  }

  // Ouimoove Weddings is its own area of the app (see main.jsx).
  const openWeddings = () => navigate('/mariage')

  const clearFilters = () => {
    setSearch('')
    setFilterCity('')
    setFilterCategory('')
    setMaxPrice(null)
  }

  const handleLogoClick = () => {
    clearFilters()
    setSortBy('date')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  // From an empty cart, ticket list or favourites: straight to what's on.
  const browseEvents = () => {
    close()
    // after the window has closed, once the page can scroll again
    setTimeout(() => document.getElementById('evenements')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50)
  }

  // My listings (to show "en vente" badge on tickets)
  const myListings = store.resaleListings.filter(l => l.seller_id === store.user?.id)

  const selectedEvent = catalog.find((e) => e.id === selectedEventId)

  return (
    <>
      <a className="skip" href="#contenu">Aller au contenu</a>

      <Navbar
        user={store.user}
        cartCount={store.cartCount}
        isOrganizer={store.isOrganizer}
        onLogin={() => open('login')}
        onSignup={() => open('signup')}
        onCart={() => open('cart')}
        onTickets={() => requireAuth(() => open('tickets'))}
        onFeed={openFeed}
        onFavorites={() => requireAuth(() => open('favorites'))}
        onProfile={() => requireAuth(() => open('profile'))}
        onOrganizer={() => requireAuth(() => open('organizer'))}
        onLogout={authActions.logoutFromNavbar}
        onLogoClick={handleLogoClick}
        onMarket={() => open('market')}
        onCreateEvent={handleCreateEvent}
        onWeddings={openWeddings}
      />

      <main id="contenu" tabIndex={-1}>
      <Hero
        search={search}           setSearch={setSearch}
        filterCity={filterCity}   setFilterCity={setFilterCity}
        filterCategory={filterCategory} setFilterCategory={setFilterCategory}
        sortBy={sortBy}           setSortBy={setSortBy}
        events={catalog}
        maxPrice={maxPrice}       setMaxPrice={setMaxPrice}
        onOpenEvent={openEvent}
        onCreateEvent={handleCreateEvent}
      />

      <EventGrid
        events={catalog}
        maxPrice={maxPrice}
        favorites={store.favorites}
        loading={store.loading.events}
        error={store.errors.events}
        onRetry={() => store.loadEvents()}
        search={search}
        filterCity={filterCity}
        filterCategory={filterCategory}
        sortBy={sortBy}
        onOpenEvent={openEvent}
        onToggleFav={handleToggleFav}
        onClearFilters={clearFilters}
      />

      <EntryTiles onCreateEvent={handleCreateEvent} onWeddings={openWeddings} />

      <Suspense fallback={null}>
        {/* ── Auth ── */}
        {['login', 'signup', 'forgot', 'reset'].some((m) => openedModals.has(m)) && (
          <AuthModal
            mode={['login', 'signup', 'forgot', 'reset'].includes(modal) ? modal : null}
            reason={resumeEvent.current ? 'Pour acheter vos billets. Votre sélection est gardée.' : undefined}
            onClose={closeAuth}
            onSwitch={(m) => open(m)}
            onLogin={authActions.onLogin}
            onSignup={authActions.onSignup}
            onGoogle={authActions.onGoogle}
            onForgot={authActions.onForgot}
            onReset={authActions.onReset}
          />
        )}

        {/* ── Event detail ── */}
        {openedModals.has('event') && (
          <EventDetailModal
            open={modal === 'event'}
            event={selectedEvent}
            onClose={close}
            onAddToCart={(selections) => {
              let added = false
              requireAuth(() => { added = checkout.handleAddToCart(selectedEvent, selections) })
              return added
            }}
            toast={toast}
          />
        )}

        {/* ── Cart ── */}
        {openedModals.has('cart') && (
          <CartModal
            open={modal === 'cart'}
            cart={store.cart}
            cartTotal={store.cartTotal}
            onClose={close}
            onRemove={(id) => { store.removeFromCart(id); toast('Retiré du panier', 'info') }}
            onBrowse={browseEvents}
            onCheckout={() => open('checkout')}
          />
        )}

        {/* ── Checkout ── */}
        {openedModals.has('checkout') && (
          <CheckoutModal
            open={modal === 'checkout'}
            cart={store.cart}
            cartTotal={store.cartTotal}
            onClose={close}
            onConfirm={checkout.handlePurchase}
          />
        )}

        {/* ── Back from a payment made in the Android app ── */}
        {openedModals.has('payment') && (
          <PaymentReturnModal
            open={modal === 'payment'}
            status={paymentStatus}
            onClose={close}
            onTickets={() => requireAuth(() => open('tickets'))}
          />
        )}

        {/* ── My Tickets ── */}
        {openedModals.has('tickets') && (
          <MyTicketsModal
            open={modal === 'tickets'}
            purchases={demo ? DEMO.purchases() : store.myPurchases}
            onBrowse={browseEvents}
            myListings={myListings}
            onClose={close}
            toast={toast}
            onListForResale={ticketActions.onListForResale}
            onCancelListing={ticketActions.onCancelListing}
          />
        )}

        {/* ── Favorites ── */}
        {openedModals.has('favorites') && (
          <FavoritesModal
            open={modal === 'favorites'}
            events={catalog}
            favorites={demo ? DEMO.favorites : store.favorites}
            onBrowse={browseEvents}
            onClose={close}
            onOpenEvent={openEvent}
            onToggleFav={handleToggleFav}
          />
        )}

        {/* ── Profile ── */}
        {openedModals.has('profile') && (
          <ProfileModal
            open={modal === 'profile'}
            user={demo ? DEMO.user : store.user}
            userNumber={store.userNumber}
            isVerified={store.isVerified}
            isOrganizer={store.isOrganizer}
            onClose={close}
            onSave={profileActions.onSave}
            onLogout={authActions.logoutFromProfile}
            onDeleteAccount={() => open('deleteAccount')}
            onApply={store.applyForOrganizer}
            onSubscribePush={profileActions.onSubscribePush}
            onUnsubscribePush={profileActions.onUnsubscribePush}
            onSubmitVerification={profileActions.onSubmitVerification}
            onLoadVerificationStatus={store.loadVerificationStatus}
          />
        )}

        {/* ── Organizer Dashboard ── */}
        {openedModals.has('organizer') && (
          <OrganizerModal
            open={modal === 'organizer'}
            user={demo ? DEMO.user : store.user}
            isAdmin={store.isAdmin}
            isSuperAdmin={store.isSuperAdmin}
            myEvents={demo ? catalog.slice(0, 4) : store.myEvents}
            purchases={store.purchases}
            organizerOrders={store.organizerOrders}
            organizerStats={demo ? DEMO.stats() : store.organizerStats}
            applications={store.applications}
            loading={store.loading}
            errors={store.errors}
            onClose={close}
            onCreate={organizerActions.onCreate}
            onUpdate={organizerActions.onUpdate}
            onDelete={organizerActions.onDelete}
            onRefund={organizerActions.onRefund}
            onCheckin={organizerActions.onCheckin}
            onCheckinByRef={store.checkinByRef}
            onCheckinPartial={store.checkinPartial}
            onLookupByRef={store.lookupByRef}
            onRefresh={store.refreshOrganizerData}
            onPromote={organizerActions.onPromote}
            onReject={organizerActions.onReject}
            onLoadAdmins={store.loadAdmins}
            onPromoteAdmin={organizerActions.onPromoteAdmin}
            onDemoteAdmin={organizerActions.onDemoteAdmin}
            onLoadRefundRequests={store.loadRefundRequests}
            onApproveRefund={organizerActions.onApproveRefund}
            onRejectRefund={organizerActions.onRejectRefund}
            onFinalizeRefund={organizerActions.onFinalizeRefund}
            onLoadApplications={store.loadApplications}
            onUploadImage={store.uploadEventImage}
            onInvite={store.inviteToEvent}
            onLoadInvitations={store.loadInvitations}
            cities={cities}
            onRequestCity={organizerActions.onRequestCity}
            onLoadCityRequests={store.loadCityRequests}
            onApproveCityRequest={organizerActions.onApproveCityRequest}
            onDenyCityRequest={organizerActions.onDenyCityRequest}
            onLoadVerifRequests={store.loadVerificationRequests}
            onApproveVerif={organizerActions.onApproveVerif}
            onDenyVerif={organizerActions.onDenyVerif}
            onLoadPendingEvents={store.loadPendingEvents}
            onApproveEvent={organizerActions.onApproveEvent}
            onRejectEvent={organizerActions.onRejectEvent}
            toast={toast}
          />
        )}

        {/* ── Resale Market ── */}
        {openedModals.has('market') && (
          <ResaleMarketModal
            open={modal === 'market'}
            listings={demo ? DEMO.listings() : store.resaleListings}
            currentUserId={demo ? DEMO.user.id : store.user?.id}
            loading={demo ? false : store.loading.resale}
            onClose={close}
            onBuy={async (listing, method, phone) => {
              if (!store.user) { open('login'); return null }
              return await checkout.handleBuyResale(listing, method, phone)
            }}
          />
        )}

        {/* ── Feed ── */}
        {openedModals.has('feed') && (
          <FeedModal
            open={modal === 'feed'}
            posts={store.feedPosts}
            events={store.events}
            loading={store.loading.feed}
            currentUserId={store.user?.id}
            onClose={close}
            onCreate={store.createFeedPost}
            onDelete={async (postId) => {
              const ok = await store.deleteFeedPost(postId)
              if (ok) toast('Moment supprimé', 'info')
              else toast('Impossible de supprimer ce moment', 'error')
            }}
            toast={toast}
          />
        )}

        {/* ── Onboarding / How it works ── */}
        {openedModals.has('onboarding') && (
          <OnboardingModal open={modal === 'onboarding'} onClose={closeOnboarding} />
        )}

        {/* ── FAQ ── */}
        {openedModals.has('faq') && (
          <FaqModal
            open={modal === 'faq'}
            onClose={close}
            onContact={() => open('contact')}
          />
        )}

        {/* ── Contact ── */}
        {openedModals.has('contact') && (
          <ContactModal
            open={modal === 'contact'}
            onClose={close}
            user={store.user}
            toast={toast}
            onSubmit={store.submitContact}
          />
        )}

        {/* ── Terms ── */}
        {openedModals.has('terms') && (
          <TermsModal open={modal === 'terms'} onClose={close} />
        )}

        {/* ── Privacy Policy ── */}
        {openedModals.has('privacy') && (
          <PrivacyModal
            open={modal === 'privacy'}
            onClose={close}
            onDeleteAccount={store.user ? () => open('deleteAccount') : null}
          />
        )}

        {/* ── Delete Account ── */}
        {openedModals.has('deleteAccount') && (
          <DeleteAccountModal
            open={modal === 'deleteAccount'}
            onClose={close}
            onConfirm={store.deleteAccount}
            toast={toast}
          />
        )}

        {/* ── Event invitation RSVP ── */}
        {openedModals.has('rsvp') && (
          <RSVPModal
            open={modal === 'rsvp'}
            onClose={close}
            invite={invitation.pendingInvite}
            onRespond={invitation.respondToInvite}
          />
        )}
      </Suspense>

      <HowItWorks />
      <FaqSection onContact={() => open('contact')} />
      <CtaBand onCreateEvent={handleCreateEvent} onWeddings={openWeddings} />
      </main>

      <Footer
        onHowItWorks={() => open('onboarding')}
        onFaq={() => open('faq')}
        onContact={() => open('contact')}
        onTerms={() => open('terms')}
        onPrivacy={() => open('privacy')}
        onMarket={() => open('market')}
        onCreateEvent={handleCreateEvent}
        onWeddings={openWeddings}
      />

      <Toast toasts={toasts} />
    </>
  )
}

export default App
