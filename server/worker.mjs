import { route } from './routes.mjs'
import { DurableObject } from 'cloudflare:workers'
import { deliver, generateKeys } from './push.mjs'
import { RoomSession } from './session.mjs'
// This internal name cannot be reached through a four-letter room route.
const signer = (env) => env.ROOMS.getByName('word-herd-push-keys')
const fail = (text, status = 400) => new Response(text, { status })

// Link previews come from the invite URL alone, without opening the room.
async function gamePage(req, env, code) {
  const url = new URL(req.url)
  const asset = await env.ASSETS.fetch(new URL('/', url).href, { method: req.method })
  if (asset.status !== 200 || req.method === 'HEAD') return asset
  const title = code ? `Join Word Herd · ${code}` : 'Word Herd'
  // The script is a single bundle. Tie it and the stylesheet to this deployment.
  const versioned = (attr) => ({
    element(el) {
      const path = el.getAttribute(attr)
      el.setAttribute(attr, path + '?v=' + env.VERSION.id)
    },
  })
  const page = new HTMLRewriter()
    .on('link[rel="stylesheet"]', versioned('href'))
    .on('script[type="module"][src]', versioned('src'))
    .on('title', {
      element(el) {
        el.setInnerContent(title)
      },
    })
    .on('meta[property="og:title"]', {
      element(el) {
        el.setAttribute('content', title)
      },
    })
    .on('meta[property="og:url"]', {
      element(el) {
        el.setAttribute('content', url.origin + url.pathname)
      },
    })
    .on('meta[property="og:image"]', {
      element(el) {
        el.setAttribute('content', new URL(el.getAttribute('content'), url).href)
      },
    })
    .transform(asset)
  page.headers.delete('ETag')
  page.headers.set('Cache-Control', 'no-store')
  return page
}

export default {
  async fetch(req, env) {
    const { kind, url, code } = route(req)
    if (kind === 'redirect') return Response.redirect(url.href, 308)
    if (kind === 'origin') return fetch(req)
    if (kind === 'asset') {
      const asset = await env.ASSETS.fetch(new Request(url, req))
      if (url.pathname !== '/sw.js') return asset
      // Include the game home without the trailing slash, but not the site landing page.
      const response = new Response(asset.body, asset)
      response.headers.set('Service-Worker-Allowed', '/wordherd')
      response.headers.set('Cache-Control', 'no-cache')
      return response
    }
    if (kind === 'game') return gamePage(req, env, code)
    const room = (code) => env.ROOMS.get(env.ROOMS.idFromName(code))
    if (req.method === 'GET' && url.pathname === '/api/push-key') {
      return Response.json({ publicKey: await signer(env).pushPublicKey() })
    }
    if (req.headers.get('Origin') !== url.origin) return fail('Invalid origin', 403)
    if (req.method === 'POST' && url.pathname === '/api/create') {
      for (let i = 0; i < 12; i++) {
        const code = Array.from({ length: 4 }, () =>
          String.fromCharCode(65 + Math.floor(Math.random() * 26))
        ).join('')
        const response = await room(code).fetch('https://room/create/' + code, { method: 'POST' })
        if (response.ok) return Response.json({ code })
        if (response.status !== 409) return response
      }
      return fail('Try again shortly', 503)
    }
    const match = url.pathname.match(/^\/api\/room\/([A-Za-z]{4})$/)
    if (match && req.headers.get('Upgrade')?.toLowerCase() === 'websocket')
      return room(match[1].toUpperCase()).fetch(req)
    return fail('Not found', 404)
  },
}
export class HerdRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    this.session = new RoomSession(
      ctx,
      env.ROOM_STORAGE,
      (event) => console.log(event),
      (target, data) => signer(env).sendNotification(target, data)
    )
    ctx.blockConcurrencyWhile(() => this.session.load())
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
  }
  async #keys() {
    if (this.keys) return this.keys
    return this.ctx.blockConcurrencyWhile(async () => {
      const stored = await this.ctx.storage.get('vapid')
      if (stored) return (this.keys = stored)
      const keys = await generateKeys()
      await this.ctx.storage.put('vapid', keys)
      return (this.keys = keys)
    })
  }
  async pushPublicKey() {
    return (await this.#keys()).publicKey
  }
  async sendNotification(target, data) {
    return deliver(await this.#keys(), target, data)
  }
  async fetch(req) {
    const now = Date.now()
    if (req.method === 'POST') {
      if (this.session.room && this.session.room.expires > now) return fail('Taken', 409)
      await this.session.create(new URL(req.url).pathname.split('/').pop(), now)
      return new Response('Created')
    }
    if (this.ctx.getWebSockets().length >= 18) return fail('Busy', 429)
    const [client, server] = Object.values(new WebSocketPair())
    this.ctx.acceptWebSocket(server)
    if (!this.session.room || this.session.room.expires <= now)
      server.close(4004, 'Room not found. Check your code.')
    return new Response(null, { status: 101, webSocket: client })
  }
  webSocketMessage(ws, raw) {
    return this.session.message(ws, raw, Date.now())
  }
  webSocketClose(ws) {
    return this.session.close(ws, Date.now())
  }
  webSocketError(ws) {
    return this.session.close(ws, Date.now())
  }
  alarm() {
    return this.session.alarm(Date.now())
  }
}
