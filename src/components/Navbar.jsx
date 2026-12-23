import { useEffect, useRef, useState } from 'react'
import styles from './Navbar.module.css'
import { Icon } from './Icon.jsx'
import { openWindowEntry, closeWindowEntry, onBackFromWindow } from '../utils/windowHistory.js'

const isPhone = () => !!window.matchMedia?.('(max-width: 767px)')?.matches
const cx = (...c) => c.filter(Boolean).join(' ')

// Phones: logo on top, a tab bar at the bottom, the rest in a sheet.
// Tablets and computers: one labelled bar, the rest under the account button.
// Both open the same menu, so nothing lives in only one place.
export function Navbar({
  user, cartCount, isOrganizer,
  onLogin, onSignup, onCart, onTickets,
  onFavorites, onProfile, onOrganizer, onLogout, onLogoClick, onMarket, onCreateEvent, onFeed, onWeddings,
}) {
  const [logoErr, setLogoErr] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef(null)
  const openerRef = useRef(null)

  useEffect(() => {
    if (!menuOpen) return
    menuRef.current?.querySelector('button')?.focus({ preventScroll: true })
    const onKey = (e) => {
      if (e.key !== 'Escape') return
      closeMenu()
      openerRef.current?.focus()
    }
    const onDown = (e) => {
      if (!menuRef.current?.contains(e.target) && !openerRef.current?.contains(e.target)) closeMenu()
    }
    window.addEventListener('keydown', onKey)
    // Capture: the menu closes before the button that was tapped opens its window.
    window.addEventListener('click', onDown, true)
    const offBack = onBackFromWindow(() => setMenuOpen(false))
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('click', onDown, true)
      offBack()
    }
  }, [menuOpen])

  // On a phone the menu is a sheet over the page, so Back closes it like any window.
  const toggleMenu = (e) => {
    openerRef.current = e.currentTarget
    if (menuOpen) { closeMenu(); return }
    if (isPhone()) openWindowEntry()
    setMenuOpen(true)
  }
  const closeMenu = () => { setMenuOpen(false); closeWindowEntry() }
  const pick = (fn) => () => { closeMenu(); fn?.() }

  const firstName = user?.name?.split(' ')[0] || 'Compte'
  const cartLabel = cartCount > 0 ? `Panier, ${cartCount} billet${cartCount > 1 ? 's' : ''}` : 'Panier'
  const badge = cartCount > 0 && <span className={styles.badge} aria-hidden="true">{cartCount}</span>

  // `wide`: already in the bar on large screens, so hidden from the menu there.
  const items = user
    ? [
        isOrganizer && { icon: 'chart', label: 'Espace organisateur', fn: onOrganizer },
        { icon: 'user', label: 'Mon profil', fn: onProfile },
        { icon: 'heart', label: 'Favoris', fn: onFavorites, bar: true },
        { icon: 'store', label: 'Marché de revente', fn: onMarket, wide: true },
        { icon: 'camera', label: 'Moments partagés', fn: onFeed },
        { icon: 'ring', label: 'Mariages', fn: onWeddings, wide: true },
      ].filter(Boolean)
    : [
        { icon: 'key', label: 'Connexion', fn: onLogin },
        { icon: 'pencil', label: 'Créer un compte', fn: onSignup },
        { icon: 'store', label: 'Marché de revente', fn: onMarket },
        { icon: 'ring', label: 'Mariages', fn: onWeddings },
      ]

  const menuProps = { 'aria-expanded': menuOpen, 'aria-controls': 'nav-menu' }

  return (
    <>
      <header className={styles.nav}>
        <button type="button" className={styles.logo} onClick={onLogoClick} aria-label="OuiMoove, retour à l’accueil">
          {!logoErr ? (
            <img src="/ouimoove-logo.png" alt="" onError={() => setLogoErr(true)} />
          ) : (
            <span className={styles.logoText}>Oui<span>Moove</span></span>
          )}
        </button>

        {/* Tablet and desktop */}
        <nav className={styles.right} aria-label="Navigation principale">
          <button type="button" className={styles.btnPrimary} onClick={onCreateEvent}>
            <Icon name="plus" size={18} /> Créer<span className={user ? styles.wideOnly : ''}>&nbsp;un événement</span>
          </button>
          {!user ? (
            <>
              <button type="button" className={cx(styles.btnGhost, styles.wideOnly)} onClick={onMarket}><Icon name="store" size={18} /> Marché</button>
              <button type="button" className={styles.btnGhost} onClick={onWeddings}><Icon name="ring" size={18} /> Mariages</button>
              <button type="button" className={styles.btnGhost} onClick={onLogin}>Connexion</button>
              <button type="button" className={styles.btnOutline} onClick={onSignup}>Inscription</button>
            </>
          ) : (
            <>
              <button type="button" className={cx(styles.btnGhost, styles.wideOnly)} onClick={onMarket}><Icon name="store" size={18} /> Marché</button>
              <button type="button" className={cx(styles.btnGhost, styles.wideOnly)} onClick={onWeddings}><Icon name="ring" size={18} /> Mariages</button>
              <button type="button" className={styles.btnGhost} onClick={onTickets}><Icon name="ticket" size={18} /> Mes billets</button>
              <button type="button" className={styles.btnGhost} onClick={onFavorites}><Icon name="heart" size={18} /> Favoris</button>
              <button type="button" className={styles.btnGhost} onClick={onCart} aria-label={cartLabel}>
                <Icon name="cart" size={18} /> Panier{badge}
              </button>
              <button type="button" className={styles.account} onClick={toggleMenu} {...menuProps}>
                <span className={styles.avatar} aria-hidden="true">{firstName[0].toUpperCase()}</span>
                <span className={styles.accountName}>{firstName}</span>
                <Icon name="arrow" size={14} className={cx(styles.chevron, menuOpen && styles.chevronOpen)} />
              </button>
            </>
          )}
        </nav>

        {/* Phone: signing in stays one tap away */}
        {!user && <button type="button" className={cx(styles.btnOutline, styles.phoneOnly)} onClick={onLogin}>Connexion</button>}
      </header>

      {menuOpen && (
        <div className={styles.scrim}>
          <div className={styles.menu} id="nav-menu" ref={menuRef} role="group" aria-label="Menu">
            {user && <p className={styles.menuHead}><b>{user.name}</b>{user.email && <small>{user.email}</small>}</p>}
            {items.map((it) => (
              <button
                key={it.label} type="button" onClick={pick(it.fn)}
                className={cx(styles.menuItem, it.bar && styles.phoneOnly, it.wide && styles.notWide)}
              >
                <Icon name={it.icon} size={20} /> {it.label}
              </button>
            ))}
            {user && (
              <button type="button" className={cx(styles.menuItem, styles.menuOut)} onClick={pick(onLogout)}>
                <Icon name="door" size={20} /> Se déconnecter
              </button>
            )}
          </div>
        </div>
      )}

      {/* Phone tab bar */}
      <nav className={styles.tabbar} aria-label="Navigation principale">
        <button type="button" className={cx(styles.tab, !menuOpen && styles.tabOn)} onClick={pick(onLogoClick)}><Icon name="home" size={22} /> Accueil</button>
        <button type="button" className={styles.tab} onClick={pick(onTickets)}><Icon name="ticket" size={22} /> Billets</button>
        <button type="button" className={styles.tab} onClick={pick(onCreateEvent)}><span className={styles.tabCreate}><Icon name="plus" size={20} /></span> Créer</button>
        <button type="button" className={styles.tab} onClick={pick(onCart)} aria-label={cartLabel}><Icon name="cart" size={22} /> Panier{badge}</button>
        <button type="button" className={cx(styles.tab, menuOpen && styles.tabOn)} onClick={toggleMenu} {...menuProps}><Icon name="menu" size={22} /> Menu</button>
      </nav>
    </>
  )
}
