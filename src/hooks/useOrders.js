import { useState, useCallback } from 'react'
import { supabase } from '../lib/supabase.js'
import { edgeErrorMessage } from '../utils/helpers.js'

function shapeMyOrder(order, eventsRef, userName = '') {
  const items = (order.order_items || []).map((item) => {
    const ev = eventsRef.find((e) => e.id === item.event_id)
    const tk = ev?.tickets.find((t) => t.id === item.ticket_type_id)
    return {
      id:         item.id,
      eventId:    item.event_id,
      eventTitle: ev?.title ?? 'Événement',
      ticketName: tk?.name  ?? 'Billet',
      price:      item.unit_price_cfa,
      qty:        item.quantity,
      checkedIn:      item.checked_in,
      checkedInCount: item.checked_in_count || 0,
      isResale:       item.is_resale || false,
      resold:         item.resold    || false,
    }
  })
  return {
    id:       order.id,
    userId:   order.user_id,
    userName: userName,
    date:     order.created_at,
    items,
    total:    order.total_cfa,
    method:   order.payment_method,
    status:   order.payment_status,
  }
}

// Buyer order history, organizer-facing order/attendee views, refunds, and
// check-in. Reads `events` as plain data (never a function) from the events
// domain — one-directional, no cycle.
export function useOrders({ user, events, loadEvents, loadMyEvents, setLoad, setErr }) {
  const [myOrders,        setMyOrders]        = useState([])
  const [organizerOrders, setOrganizerOrders] = useState([])
  const [organizerStats,  setOrganizerStats]  = useState(null)

  const resetLocalState = useCallback(() => {
    setMyOrders([])
    setOrganizerOrders([])
    setOrganizerStats(null)
  }, [])

  const loadMyOrders = useCallback(async (userId, eventsData, userName = '') => {
    if (!userId) return
    setLoad('orders', true)
    setErr('orders', null)

    const { data, error } = await supabase
      .from('orders')
      .select(`
        id, user_id, total_cfa, payment_method, payment_status, created_at,
        order_items (id, event_id, ticket_type_id, quantity, unit_price_cfa, checked_in, is_resale, resold)
      `)
      .eq('user_id', userId)
      .eq('payment_status', 'paid')
      .order('created_at', { ascending: false })

    setLoad('orders', false)

    if (error) {
      console.error('loadMyOrders:', error)
      setErr('orders', error.message)
      return
    }

    const src = eventsData || events
    setMyOrders((data || []).map((o) => shapeMyOrder(o, src, userName)))
  }, [events, setLoad, setErr])

  const loadOrganizerOrders = useCallback(async (userId, eventsData) => {
    if (!userId) return
    setLoad('orgOrders', true)
    setErr('orgOrders', null)

    const src = eventsData || events
    const myEventIds = src.filter((e) => e.organizer === userId).map((e) => e.id)

    if (!myEventIds.length) {
      setOrganizerOrders([])
      setLoad('orgOrders', false)
      return
    }

    const { data, error } = await supabase
      .from('organizer_attendees')
      .select('*')
      .in('event_id', myEventIds)
      .order('purchased_at', { ascending: false })

    setLoad('orgOrders', false)

    if (error) {
      console.error('loadOrganizerOrders:', error)
      setErr('orgOrders', error.message)
      return
    }

    const grouped = {}
    for (const row of data || []) {
      if (!grouped[row.order_id]) {
        grouped[row.order_id] = {
          id:        row.order_id,
          userId:    row.attendee_id,
          userName:  row.attendee_name  || 'Anonyme',
          userEmail: row.attendee_email || '',
          userPhone: row.attendee_phone || '',
          date:      row.purchased_at,
          method:    row.payment_method,
          status:    row.payment_status || 'paid',
          total:     0,
          items:     [],
        }
      }
      grouped[row.order_id].items.push({
        id:          row.item_id,
        eventId:     row.event_id,
        eventTitle:  row.event_title,
        ticketName:  row.ticket_type_name,
        price:       row.unit_price_cfa,
        qty:         row.quantity,
        checkedIn:      row.checked_in,
        checkedInCount: row.checked_in_count || 0,
        checkedInAt:    row.checked_in_at,
        isResale:       row.is_resale || false,
        resold:         row.resold    || false,
      })
      grouped[row.order_id].total += row.unit_price_cfa * row.quantity
    }

    setOrganizerOrders(Object.values(grouped))
  }, [events, setLoad, setErr])

  const loadOrganizerStats = useCallback(async (userId) => {
    if (!userId) return
    setLoad('stats', true)
    setErr('stats', null)

    const { data, error } = await supabase.rpc('organizer_stats', { org_id: userId })

    setLoad('stats', false)

    if (error) {
      console.error('loadOrganizerStats:', error)
      setErr('stats', error.message)
      return
    }

    setOrganizerStats(data)
  }, [setLoad, setErr])

  // An organizer can only REQUEST a refund; an admin approves it (see the
  // process-refund edge function). The order stays 'paid' until then.
  const refundOrder = useCallback(async (orderId, reason = '') => {
    const { data, error } = await supabase.functions.invoke('process-refund', {
      body: { action: 'request', orderId, reason },
    })
    if (error || data?.error) {
      return { ok: false, error: (await edgeErrorMessage(error, data)) || 'Impossible d’envoyer la demande.' }
    }
    return { ok: true }
  }, [])

  // ── CHECK-IN ───────────────────────────────────────────────
  const checkinPurchase = useCallback(async (purchaseId, eventId = null) => {
    const order = organizerOrders.find((p) => p.id === purchaseId)
    if (!order) return false

    const relevantItems = eventId
      ? order.items.filter((i) => i.eventId === eventId && !i.resold)
      : order.items.filter((i) => !i.resold)

    if (!relevantItems.length) return false

    // One conditional UPDATE in the database: two staff tapping the same
    // order at once can't both count it, and a refunded order is refused.
    const shouldCheckIn = !relevantItems.every((i) => i.checkedIn)
    const { data, error } = await supabase.rpc('checkin_order', {
      p_order: purchaseId, p_event: eventId, p_in: shouldCheckIn,
    })

    if (error || !data?.ok) { console.error('checkin:', error || data); return false }

    await loadOrganizerOrders(user?.id)
    await loadMyOrders(user?.id, undefined, user?.name)
    return true
  }, [organizerOrders, user, loadOrganizerOrders, loadMyOrders])

  // Partial check-in: validate `count` tickets for a specific order item
  const checkinPartial = useCallback(async (orderItemId, count) => {
    const order = organizerOrders.find(p => p.items.some(i => i.id === orderItemId))
    if (!order) return { error: 'Commande introuvable.' }
    const item = order.items.find(i => i.id === orderItemId)
    if (!item) return { error: 'Billet introuvable.' }

    // The database adds `count` to the CURRENT number (not this screen's copy)
    // and refuses to go past the quantity bought.
    const { data, error } = await supabase.rpc('checkin_item', { p_item: orderItemId, p_count: count })

    if (error) return { error: error.message }
    if (!data?.ok) {
      await loadOrganizerOrders(user?.id)
      if (data?.error === 'too_many') {
        const left = Math.max(0, (data.total ?? item.qty) - (data.newCount ?? 0))
        return { error: left > 0 ? `Il ne reste que ${left} entrée(s) sur ce billet.` : 'Tous ces billets ont déjà été validés.' }
      }
      return { error: data?.error === 'not_paid' ? 'Commande non payée ou remboursée.' : 'Validation impossible.' }
    }
    await loadOrganizerOrders(user?.id)
    await loadMyOrders(user?.id, undefined, user?.name)
    return { ok: true, validated: count, total: data.total, newCount: data.newCount }
  }, [organizerOrders, user, loadOrganizerOrders, loadMyOrders])

  // Lookup by QR payload or short ref, return order info without checking in
  const lookupByRef = useCallback((ref) => {
    // QR payload format: OUIMOOVE|<uuid>|<title>|<total>
    const clean = ref.includes('|') ? ref.split('|')[1] : ref.trim()
    const lower = clean.toLowerCase()
    const order = organizerOrders.find(p => p.id.toLowerCase().startsWith(lower) || p.id.toLowerCase() === lower)
    if (!order) return null
    return order
  }, [organizerOrders])

  // lookup order by short ref (first 8 chars of UUID) and check in (all at once)
  const checkinByRef = useCallback(async (ref, eventId = null) => {
    const lower = ref.trim().toLowerCase()
    const order = organizerOrders.find(p => p.id.toLowerCase().startsWith(lower))
    if (!order) return { error: 'Référence introuvable.' }

    const relevantItems = eventId
      ? order.items.filter(i => i.eventId === eventId && !i.resold)
      : order.items.filter(i => !i.resold)

    if (!relevantItems.length) return { error: 'Aucun billet valide pour cet événement.' }

    // "Already in?" is decided by the database at the moment of the scan,
    // not by this screen's copy — so the same QR scanned at two gates lets
    // the holder in once.
    const { data, error } = await supabase.rpc('checkin_order', { p_order: order.id, p_event: eventId, p_in: true })

    if (error) return { error: error.message }
    if (!data?.ok) {
      return { error: data?.error === 'not_paid' ? 'Commande non payée ou remboursée.' : 'Aucun billet valide pour cet événement.' }
    }
    if (data.already) {
      await loadOrganizerOrders(user?.id)
      return { already: true, order }
    }
    await loadOrganizerOrders(user?.id)
    await loadMyOrders(user?.id, undefined, user?.name)
    return { ok: true, order }
  }, [organizerOrders, user, loadOrganizerOrders, loadMyOrders])

  const refreshOrganizerData = useCallback(async () => {
    if (!user?.id) return
    await loadOrganizerOrders(user.id)
    await loadOrganizerStats(user.id)
    await loadMyEvents(user.id)
  }, [user, loadOrganizerOrders, loadOrganizerStats, loadMyEvents])

  return {
    myOrders, organizerOrders, organizerStats,
    resetLocalState,
    loadMyOrders, loadOrganizerOrders, loadOrganizerStats,
    refundOrder,
    checkinPurchase, checkinPartial, checkinByRef, lookupByRef,
    refreshOrganizerData,
  }
}
