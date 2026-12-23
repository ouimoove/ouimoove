// Everything Ati asks of Supabase. The rules that keep a tree private live in
// supabase/migrations/*_ati_*.sql, not here.
import { createClient } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase.js'
import { isApp, startGoogleInApp } from '../utils/nativeApp.js'

const BUCKET = 'ati-photos'
const must = ({ data, error }) => { if (error) throw error; return data }
const rpc = async (fn, args) => must(await supabase.rpc(fn, args))
const person = (u) => (u ? { id: u.id, email: u.email, name: u.user_metadata?.full_name || u.user_metadata?.name || u.email } : null)

export const auth = {
  // cb(user | null, event); the first call carries the restored session.
  // Deferred: Supabase must not be called from inside its own callback.
  watch: (cb) => supabase.auth.onAuthStateChange((event, s) => setTimeout(() => cb(person(s?.user), event))),
  signIn: async (email, password) => must(await supabase.auth.signInWithPassword({ email, password })),
  signUp: async (name, email, password, emailRedirectTo) => must(await supabase.auth.signUp({
    email, password, options: { emailRedirectTo, data: { full_name: name, account_type: 'personal' } },
  })),
  google: async (redirectTo) => (isApp() ? startGoogleInApp() : must(await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo } }))),
  forgot: async (email, redirectTo) => must(await supabase.auth.resetPasswordForEmail(email, { redirectTo })),
  setPassword: async (password) => must(await supabase.auth.updateUser({ password })),
  signOut: () => supabase.auth.signOut({ scope: 'local' }),
  // The whole Ouimoove account. Returns why not, or null when it is gone.
  remove: async () => {
    const { data, error } = await supabase.functions.invoke('delete-account', { body: {} })
    if (error || data?.error) {
      const said = data || await error.context?.json?.().catch(() => null) // the reason, when the server gave one
      return said?.error || 'delete-account'
    }
    await supabase.auth.signOut({ scope: 'local' })
    return null
  },
}

export async function listTrees() {
  const rows = must(await supabase.from('ati_members').select('role, person_id, joined_at, tree:ati_trees(id, name)').order('joined_at'))
  return rows.filter((r) => r.tree).map((r) => ({ id: r.tree.id, name: r.tree.name, role: r.role, me: r.person_id }))
}
export const createTree = (name) => rpc('ati_create_tree', { p_name: name })
export const renameTree = async (id, name) => must(await supabase.from('ati_trees').update({ name }).eq('id', id))
export async function deleteTree(id) {
  for (;;) { // photos first: once the tree is gone nobody may reach them
    const files = must(await supabase.storage.from(BUCKET).list(id, { limit: 100 }))
    if (!files.length) break
    const gone = must(await supabase.storage.from(BUCKET).remove(files.map((f) => `${id}/${f.name}`)))
    if (!gone.length) throw new Error('photos not removed')
  }
  must(await supabase.from('ati_trees').delete().eq('id', id))
}

export async function loadPeople(tree) {
  const out = {}
  for (let from = 0; ; from += 1000) {
    const rows = must(await supabase.from('ati_people').select('id, data').eq('tree_id', tree).order('id').range(from, from + 999))
    rows.forEach((r) => { out[r.id] = r.data })
    if (rows.length < 1000) return out
  }
}
export function watchPeople(tree, onRow, onLive) {
  const ch = supabase.channel(`ati-${tree}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'ati_people', filter: `tree_id=eq.${tree}` }, (p) => {
      if (p.eventType === 'DELETE') { if (p.old?.tree_id === tree) onRow(p.old.id, null) } else onRow(p.new.id, p.new.data)
    })
    .subscribe((s) => { if (s === 'SUBSCRIBED') onLive() })
  return () => { supabase.removeChannel(ch) }
}
export const addPerson = async (tree, id, data) => must(await supabase.from('ati_people').insert({ tree_id: tree, id, data }))
export async function patchPerson(tree, id, patch) {
  if (!await rpc('ati_patch_person', { p_tree: tree, p_id: id, p_patch: patch })) throw new Error('ati_not_allowed')
}
export async function deletePerson(tree, id) {
  if (!must(await supabase.from('ati_people').delete().eq('tree_id', tree).eq('id', id).select('id')).length) throw new Error('ati_not_allowed')
}
export const setMe = (tree, id) => rpc('ati_set_me', { p_tree: tree, p_person: id })

export async function uploadPhoto(tree, blob) {
  const path = `${tree}/${crypto.randomUUID()}.jpg`
  must(await supabase.storage.from(BUCKET).upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000' }))
  return path
}
// Without an account, the invitation link's token opens that tree's photos.
const linkClient = (token) => createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'ati-link' },
  global: { headers: { 'x-ati-link': token } },
})
export async function photoUrls(paths, token) {
  const files = (token ? linkClient(token) : supabase).storage.from(BUCKET)
  const out = {}
  for (let i = 0; i < paths.length; i += 200) {
    const rows = must(await files.createSignedUrls(paths.slice(i, i + 200), 7200))
    rows.forEach((r) => { if (r.signedUrl) out[r.path] = r.signedUrl })
  }
  return out
}
export const deletePhotos = async (paths) => { if (paths.length) must(await supabase.storage.from(BUCKET).remove(paths)) }

export const members = (tree) => rpc('ati_list_members', { p_tree: tree })
export const setRole = (tree, user, role) => rpc('ati_set_role', { p_tree: tree, p_user: user, p_role: role })
export const removeMember = (tree, user) => rpc('ati_remove_member', { p_tree: tree, p_user: user })
export const createInvite = (tree, role) => rpc('ati_create_invite', { p_tree: tree, p_role: role })
export const inviteInfo = async (token) => (await rpc('ati_invite_info', { p_token: token }))[0] || null
// { id, name, role, people } for whoever holds the link, or null. Read only.
export const viewTree = (token) => rpc('ati_view_tree', { p_token: token })
// People this account added, and a link meant for one person's profile.
export const mine = (tree) => rpc('ati_mine', { p_tree: tree })
export const shareProfile = (tree, person) => rpc('ati_share_profile', { p_tree: tree, p_person: person })
export const claims = (tree) => rpc('ati_claims', { p_tree: tree })
export const release = (tree, person) => rpc('ati_release', { p_tree: tree, p_person: person })
export const acceptInvite = (token) => rpc('ati_accept_invite', { p_token: token })
