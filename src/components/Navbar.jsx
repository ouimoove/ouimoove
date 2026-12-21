import { useState } from 'react'
import { clickable } from '../utils/helpers.js'
import styles from './Navbar.module.css'
import { Icon } from './Icon.jsx'

export function Navbar({
  user, cartCount, isOrganizer,
  onLogin, onSignup, onCart, onTickets,
  onFavorites, onProfile, onOrganizer, onLogout, onLogoClick, onMarket, onCreateEvent, onFeed, onWeddings,
}) {
  const [logoErr, setLogoErr] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)

  const close = (fn) => () => { setMenuOpen(false); fn?.() }

  return (
    <>
      <nav className={styles.nav}>
        <div className={styles.logo} {...(onLogoClick ? clickable(onLogoClick) : {})} aria-label={onLogoClick ? 'OuiMoove — retour en haut' : undefined} style={{ cursor: onLogoClick ? 'pointer' : 'default' }}>
          {!logoErr ? (
            <img
              src="/ouimoove-logo.png"
              alt="OuiMoove"
              onError={() => setLogoErr(true)}
            />
          ) : (
            <span className={styles.logoText}>Oui<span>Moove</span></span>
          )}
        </div>

        {/* Desktop nav */}
        <div className={styles.right}>
          {!user ? (
            <>
              <button className={styles.btnPrimary} onClick={onCreateEvent}><Icon name="plus" size={18} /> Créer un événement</button>
              <button className={styles.btnGhost} onClick={onWeddings}><Icon name="ring" size={18} /> Mariages</button>
              <button className={styles.btnGhost} onClick={onLogin}>Connexion</button>
              <button className={styles.btnOutline} onClick={onSignup}>Inscription</button>
            </>
          ) : (
            <>
              <button className={styles.btnPrimary} onClick={onCreateEvent}><Icon name="plus" size={18} /> <span className={styles.label}>Créer</span></button>
              <button className={styles.btnGhost} onClick={onFavorites}><Icon name="heart" size={18} /> <span className={styles.label}>Favoris</span></button>
              <button className={styles.btnGhost} onClick={onCart} style={{ position: 'relative' }}>
                <Icon name="cart" size={18} /> <span className={styles.label}>Panier</span>
                {cartCount > 0 && <span className={styles.badge}>{cartCount}</span>}
              </button>
              <button className={styles.btnGhost} onClick={onTickets}><Icon name="ticket" size={18} /> <span className={styles.label}>Mes billets</span></button>
              <button className={styles.btnGhost} onClick={onFeed}><Icon name="camera" size={18} /> <span className={styles.label}>Feed</span></button>
              <button className={styles.btnGhost} onClick={onMarket}><Icon name="store" size={18} /> <span className={styles.label}>Marché</span></button>
              <button className={styles.btnGhost} onClick={onWeddings}><Icon name="ring" size={18} /> <span className={styles.label}>Mariages</span></button>
              {isOrganizer && (
                <button className={styles.btnPurple} onClick={onOrganizer}><Icon name="chart" size={18} /> <span className={styles.label}>Dashboard</span></button>
              )}
              <button className={styles.btnGhost} onClick={onProfile}><Icon name="user" size={18} /> <span className={styles.label}>{user.name.split(' ')[0]}</span></button>
              <button className={styles.btnGhost} onClick={onLogout}>Sortir</button>
            </>
          )}
        </div>

        {/* Mobile: cart badge + hamburger */}
        <div className={styles.mobileRight}>
          {user && (
            <button className={styles.btnGhost} onClick={onCart} style={{ position: 'relative' }}>
              <Icon name="cart" size={18} />
              {cartCount > 0 && <span className={styles.badge}>{cartCount}</span>}
            </button>
          )}
          <button className={styles.hamburger} onClick={() => setMenuOpen(v => !v)} aria-label="Menu">
            <span className={menuOpen ? styles.barOpen1 : styles.bar} />
            <span className={menuOpen ? styles.barOpen2 : styles.bar} />
            <span className={menuOpen ? styles.barOpen3 : styles.bar} />
          </button>
        </div>
      </nav>

      {/* Mobile drawer */}
      {menuOpen && (
        <div className={styles.drawer}>
          {!user ? (
            <>
              <button className={styles.drawerBtn} onClick={close(onCreateEvent)}><Icon name="plus" size={18} /> Créer un événement</button>
              <button className={styles.drawerBtn} onClick={close(onWeddings)}><Icon name="ring" size={18} /> Ouimoove Weddings</button>
              <button className={styles.drawerBtn} onClick={close(onLogin)}><Icon name="key" size={18} /> Connexion</button>
              <button className={styles.drawerBtn} onClick={close(onSignup)}><Icon name="pencil" size={18} /> Inscription</button>
            </>
          ) : (
            <>
              <button className={styles.drawerBtnPrimary} onClick={close(onCreateEvent)}><Icon name="plus" size={18} /> Créer un événement</button>
              <button className={styles.drawerBtn} onClick={close(onFavorites)}><Icon name="heart" size={18} /> Favoris</button>
              <button className={styles.drawerBtn} onClick={close(onTickets)}><Icon name="ticket" size={18} /> Mes billets</button>
              <button className={styles.drawerBtn} onClick={close(onFeed)}><Icon name="camera" size={18} /> Feed</button>
              <button className={styles.drawerBtn} onClick={close(onMarket)}><Icon name="store" size={18} /> Marché de revente</button>
              <button className={styles.drawerBtn} onClick={close(onWeddings)}><Icon name="ring" size={18} /> Ouimoove Weddings</button>
              {isOrganizer && (
                <button className={styles.drawerBtnPurple} onClick={close(onOrganizer)}><Icon name="chart" size={18} /> Dashboard organisateur</button>
              )}
              <button className={styles.drawerBtn} onClick={close(onProfile)}><Icon name="user" size={18} /> Mon profil</button>
              <button className={styles.drawerBtnDanger} onClick={close(onLogout)}><Icon name="door" size={18} /> Se déconnecter</button>
            </>
          )}
        </div>
      )}
    </>
  )
}