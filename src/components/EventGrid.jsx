import { useMemo } from 'react'
import { EventCard } from './EventCard.jsx'
import { FeaturedRail } from './FeaturedRail.jsx'
import { minPrice, matchesSearch } from '../utils/helpers.js'
import styles from './EventGrid.module.css'
import { Icon } from './Icon.jsx'

export function EventGrid({
  events, favorites, search, filterCity, filterCategory, sortBy, maxPrice,
  onOpenEvent, onToggleFav, onClearFilters, loading, error, onRetry,
}) {
  const upcoming = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10)
    return events.filter((e) => e.date >= today).sort((a, b) => a.date.localeCompare(b.date))
  }, [events])

  const filtered = useMemo(() => {
    let evs = upcoming.filter((e) => {
      const matchQ = matchesSearch(search, [e.title, e.desc, e.city, e.location, e.category, e.organizerName])
      const matchCat  = !filterCategory || e.category === filterCategory
      const matchCity = !filterCity || e.city === filterCity
      const matchPrice = maxPrice == null || minPrice(e) <= maxPrice
      return matchQ && matchCat && matchCity && matchPrice
    })
    if (sortBy === 'price-asc')  evs = [...evs].sort((a, b) => minPrice(a) - minPrice(b))
    else if (sortBy === 'price-desc') evs = [...evs].sort((a, b) => minPrice(b) - minPrice(a))
    else if (sortBy === 'name')  evs = [...evs].sort((a, b) => a.title.localeCompare(b.title))
    return evs   // already ordered by date otherwise
  }, [upcoming, search, filterCity, filterCategory, sortBy, maxPrice])

  const filtersActive = !!(search || filterCity || filterCategory || maxPrice != null)

  if (loading) {
    return (
      <section className={styles.section} id="evenements" aria-busy="true">
        <p className={styles.loadingText} role="status">Chargement des événements…</p>
        <div className={styles.grid} aria-hidden="true">
          {[0, 1, 2].map((i) => <div key={i} className={styles.ghost}><i /><b /><b /><b /></div>)}
        </div>
      </section>
    )
  }

  if (error) {
    return (
      <div className={styles.state} id="evenements">
        <div className={styles.stateIcon}><Icon name="alert" /></div>
        <p style={{ color: 'var(--danger)' }}>{error}</p>
        {onRetry && (
          <button onClick={onRetry} className={styles.retry}>
            <Icon name="undo" /> Réessayer
          </button>
        )}
      </div>
    )
  }

  return (
    <>
      {!filtersActive && upcoming.length >= 3 && (
        <FeaturedRail events={upcoming.slice(0, 8)} onOpen={onOpenEvent} />
      )}

      <section className={styles.section} id="evenements">
        <div className={styles.head}>
          <div>
            <span className={styles.eyebrow}>Événements</span>
            <h2 className={styles.title}>{filtersActive ? 'Résultats' : 'Tous les événements'}</h2>
          </div>
          <div className={styles.headEnd}>
            <span className={styles.count} role="status">
              {filtered.length} événement{filtered.length > 1 ? 's' : ''}
            </span>
            {filtersActive && filtered.length > 0 && (
              <button type="button" className={styles.reset} onClick={onClearFilters}>Effacer les filtres</button>
            )}
          </div>
        </div>

        {!filtered.length ? (
          <div className={styles.empty}>
            <div className={styles.stateIcon}><Icon name="search" /></div>
            <p>Aucun événement trouvé</p>
            {filtersActive && (
              <>
                <small>Essayez une autre ville, une autre catégorie ou un budget plus large.</small>
                <button type="button" className={styles.retry} onClick={onClearFilters}>Voir tous les événements</button>
              </>
            )}
          </div>
        ) : (
          <div className={styles.grid}>
            {filtered.map((e, i) => (
              <EventCard
                key={e.id}
                index={i}
                event={e}
                isFav={favorites.includes(e.id)}
                onOpen={onOpenEvent}
                onToggleFav={onToggleFav}
              />
            ))}
          </div>
        )}
      </section>
    </>
  )
}
