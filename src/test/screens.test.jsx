import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import { render, screen, within, waitFor, cleanup, fireEvent } from '@testing-library/react'
import { matchesSearch } from '../utils/helpers.js'

// Renders the real app (sample events, no network) and uses it the way a
// visitor does: search, open an event, sign in halfway, go Back.

vi.mock('../lib/supabase.js', () => {
  const query = () => {
    const result = { data: [], error: null }
    const q = new Proxy(function () {}, {
      get: (_, k) => {
        if (k === 'then') return (ok) => Promise.resolve(result).then(ok)
        if (k === 'single' || k === 'maybeSingle') return () => Promise.resolve({ data: null, error: null })
        return () => q
      },
    })
    return q
  }
  const user = { id: 'u1', email: 'ama@example.com', user_metadata: { full_name: 'Ama Test' } }
  return {
    supabase: {
      from: query, rpc: query, channel: query, removeChannel: () => {},
      functions: { invoke: async () => ({ data: null, error: null }) },
      storage: { from: query },
      auth: {
        getSession: async () => ({ data: { session: null } }),
        getUser: async () => ({ data: { user: null } }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
        signInWithPassword: async () => ({ data: { user }, error: null }),
        signOut: async () => ({ error: null }),
      },
    },
  }
})

// Each window's code loads the first time it opens, which is slow here too.
vi.setConfig({ testTimeout: 20000 })
let App
const visit = async (query = '?demo') => {
  window.history.pushState(null, '', '/' + query)
  render(<App />)
  await screen.findByRole('button', { name: 'Voir Lomé Tech Meetup', hidden: true }, { timeout: 5000 })   // events loaded
}
// Loading the whole app takes seconds on a slow computer; it must not count
// against the first test's time limit.
beforeAll(async () => { App = (await import('../App.jsx')).default }, 60000)
const dialog = (options) => screen.findByRole('dialog', options, { timeout: 15000 })
const eventInUrl = () => new URLSearchParams(window.location.search).get('event')

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('om_onboarded', '1')
  window.scrollTo = vi.fn()
  Element.prototype.scrollIntoView = vi.fn()
  Element.prototype.scrollTo = vi.fn()
  globalThis.IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} }
})
afterEach(cleanup)

describe('search', () => {
  it('forgives accents, capitals and word order', () => {
    const fields = ['Soirée Jazz', 'Lomé']
    expect(matchesSearch('LOME jazz', fields)).toBe(true)
    expect(matchesSearch('  ', fields)).toBe(true)
    expect(matchesSearch('jazz accra', fields)).toBe(false)
  })
})

describe('home page', () => {
  it('finds events by place and can clear the search', async () => {
    await visit()
    const box = screen.getByRole('searchbox', { name: 'Rechercher un événement' })
    const events = document.getElementById('evenements')
    fireEvent.change(box, { target: { value: 'kegue' } })
    expect(within(events).getAllByRole('heading', { level: 3 })).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Effacer les filtres' }))
    expect(box).toHaveValue('')
    expect(within(events).getAllByRole('heading', { level: 3 }).length).toBeGreaterThan(1)
  })

  it('shows the events before the other services', async () => {
    await visit()
    const events = document.getElementById('evenements')
    const tiles = screen.getByRole('region', { name: 'Autres services' })
    expect(events.compareDocumentPosition(tiles) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getAllByRole('main')).toHaveLength(1)
  })

  it('opens and closes the menu from the keyboard', async () => {
    await visit()
    const opener = screen.getByRole('button', { name: 'Menu' })
    fireEvent.click(opener)
    expect(opener).toHaveAttribute('aria-expanded', 'true')
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(opener).toHaveAttribute('aria-expanded', 'false')
    expect(opener).toHaveFocus()
  })
})

describe('Back button', () => {
  it('closes the event instead of leaving the site', async () => {
    await visit()
    fireEvent.click(screen.getByRole('button', { name: 'Voir Lomé Tech Meetup' }))
    await dialog({ name: 'Lomé Tech Meetup' })
    expect(eventInUrl()).toBe('demo-3')
    window.history.back()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(eventInUrl()).toBeNull()
    expect(window.location.search).toContain('demo')
  })

  it('adds one history entry however many windows are opened', async () => {
    await visit()
    const before = window.history.length
    for (const title of ['Lomé Tech Meetup', 'Festival Afrobeats Lomé', 'Exposition Art & Culture']) {
      fireEvent.click(screen.getAllByRole('button', { name: `Voir ${title}` })[0])
      const box = await dialog({ name: title })
      fireEvent.click(within(box).getByRole('button', { name: 'Fermer' }))
      expect(eventInUrl()).toBeNull()
    }
    expect(window.history.length - before).toBeLessThanOrEqual(1)
  })
})

describe('buying a ticket', () => {
  it('keeps the chosen tickets when the visitor has to sign in first', async () => {
    await visit()
    fireEvent.click(screen.getAllByRole('button', { name: 'Voir Festival Afrobeats Lomé' })[0])   // the banner and the card
    let box = await dialog({ name: 'Festival Afrobeats Lomé' })
    fireEvent.click(within(box).getByRole('button', { name: 'Choisir mes billets' }))
    fireEvent.click(within(box).getByRole('button', { name: 'Ajouter un billet VIP' }))
    fireEvent.click(within(box).getByRole('button', { name: 'Ajouter au panier' }))

    const email = await screen.findByLabelText('Email', {}, { timeout: 5000 })
    fireEvent.change(email, { target: { value: 'ama@example.com' } })
    fireEvent.change(screen.getByLabelText('Mot de passe'), { target: { value: 'secret1' } })
    fireEvent.keyDown(screen.getByLabelText('Mot de passe'), { key: 'Enter' })

    box = await dialog({ name: 'Festival Afrobeats Lomé' })
    fireEvent.click(within(box).getByRole('button', { name: 'Ajouter au panier' }))
    box = await dialog({ name: 'Panier' })
    expect(within(box).getByText(/VIP/)).toBeInTheDocument()
    fireEvent.click(within(box).getByRole('button', { name: /Passer au paiement/ }))
    await dialog({ name: 'Paiement' })
  }, 20000)
})

describe('every window', () => {
  it.each([
    'login', 'signup', 'forgot', 'cart', 'tickets', 'favorites', 'profile', 'organizer', 'market', 'feed', 'faq', 'contact', 'terms', 'privacy',
  ])('%s has a name, and a label on each field', async (name) => {
    await visit(`?demo&modal=${name}`)
    const box = await dialog()
    expect(box).toHaveAccessibleName()
    for (const field of box.querySelectorAll('input:not([type=file]), select, textarea')) expect(field).toHaveAccessibleName()
  }, 20000)

  it('the event form labels every field', async () => {
    await visit('?demo&modal=organizer')
    const box = await dialog()
    fireEvent.click(within(box).getByRole('tab', { name: 'Créer' }))
    await within(box).findByLabelText('Titre *')
    for (const field of box.querySelectorAll('input:not([type=file]), select, textarea')) expect(field).toHaveAccessibleName()
    const toggle = within(box).getByRole('switch')
    const was = toggle.getAttribute('aria-checked')
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-checked')).not.toBe(was)
  }, 20000)
})

describe('payment made in the Android app', () => {
  it('ends on a page that says how it went, not on the bare home page', async () => {
    sessionStorage.clear()
    window.history.pushState(null, '', '/paiement?id=42&status=approved')
    render(<App />)
    // No answer from the server (mocked): never announce a failure.
    const box = await dialog({ name: 'Paiement en attente' })
    expect(within(box).getByRole('button', { name: 'Voir mes billets sur le site' })).toBeTruthy()
    expect(window.location.pathname).toBe('/')
  })

  it('says so when the payment was cancelled', async () => {
    sessionStorage.clear()
    window.history.pushState(null, '', '/paiement?id=42&status=canceled')
    render(<App />)
    await dialog({ name: 'Paiement non abouti' })
  })
})
