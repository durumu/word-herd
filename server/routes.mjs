// Only own the landing page and the game. Pass other site paths to the origin.
export function route(request) {
  const url = new URL(request.url)
  const path = url.pathname
  const game = path === '/wordherd' || path.startsWith('/wordherd/')
  if (path !== '/' && !game) return { kind: 'origin' }
  if (url.hostname === 'www.presley.dev') {
    url.hostname = 'presley.dev'
    url.protocol = 'https:'
    return { kind: 'redirect', url }
  }
  if (!game) {
    url.pathname = '/landing'
    return { kind: 'asset', url }
  }
  url.pathname = path.slice('/wordherd'.length) || '/'
  const invite = url.pathname.match(/^\/j\/([a-z]{4})\/?$/i)
  if (url.pathname === '/' || invite) return { kind: 'game', code: invite?.[1].toUpperCase() }
  if (url.pathname.startsWith('/api/')) return { kind: 'api', url }
  return { kind: 'asset', url }
}
