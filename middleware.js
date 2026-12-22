// ati.ouimoove.app shows Ati's own page at "/". This has to be middleware:
// vercel.json rewrites only run after static files, and "/" already matches
// the events app's index.html. Every other address is left alone.
export const config = { matcher: '/' }

export default function middleware(request) {
  const url = new URL(request.url)
  const headers = url.hostname === 'ati.ouimoove.app'
    ? { 'x-middleware-rewrite': new URL('/ati/index.html', url).href }
    : { 'x-middleware-next': '1' }
  return new Response(null, { headers })
}
