import confetti from 'canvas-confetti'
import { render, activeDeadline, awayLabel, watchable } from './board.mjs'
import { RoomConnection } from './connection.mjs'
import { GuessInput, receiptFor } from './input.mjs'
import { timerOptions } from '../shared/turn.mjs'

const $ = (id) => document.getElementById(id),
  game = $('game'),
  dialog = document.querySelector('dialog')
const read = (k) => {
  try {
    return localStorage.getItem('herd-' + k)
  } catch {
    return null
  }
}
const save = (k, v) => {
  try {
    localStorage.setItem('herd-' + k, v)
  } catch {}
}
const buttons = new Map(),
  prefs = {}
let input = new GuessInput()
let watching = null
let data = null,
  notice = '',
  noticeUntil = 0,
  offset = 0,
  connection = null,
  code = '',
  name = '',
  token = '',
  stamp = ''
const now = () => Date.now() + offset
const base = '/wordherd'
$('back').href = base
const invited = location.pathname
  .slice(base.length)
  .match(/^\/j\/([a-z]{4})\/?$/i)?.[1]
  .toUpperCase()
const path = (c) => base + '/j/' + c.toLowerCase()
const amHost = () => data?.host === data?.players[0]?.id
const online = () => connection?.online
const share = () => location.origin + path(code)
function show(id) {
  for (const key of ['home', 'game']) $(key).hidden = id !== key
}
function fail(message) {
  connection?.stop()
  input = new GuessInput()
  watching = null
  notice = ''
  if (dialog.open) dialog.close()
  show('home')
  data = null
  $('error').textContent = message
  $('join').disabled = $('create').disabled = false
}
function flash(message) {
  notice = message
  noticeUntil = now() + 2500
  paint()
}
function send(m) {
  if (!online()) {
    flash('Reconnecting…')
    return false
  }
  return connection.send(m)
}
for (const seconds of timerOptions) {
  $('seconds').add(new Option(seconds ? seconds + 's' : 'Off', String(seconds)))
}
function openSettings() {
  $('seconds').disabled = !amHost()
  dialog.showModal()
}
for (const key of ['hard', 'colorBlind', 'prefill']) {
  const el = $(key)
  const saved = read(key)
  el.checked = prefs[key] = saved === null ? el.defaultChecked : saved === 'yes'
  el.onchange = () => {
    prefs[key] = el.checked
    save(key, el.checked ? 'yes' : 'no')
    if (key === 'prefill' && online()) send({ type: 'prefill', enabled: el.checked })
    paint()
  }
}
$('seconds').onchange = () => send({ type: 'timer', seconds: Number($('seconds').value) })
$('close').onclick = () => dialog.close()
$('leave').onclick = () => {
  if (online()) send({ type: 'leave' })
  connection?.stop()
  rememberReceipt(null)
  save(code, '')
  location.assign(base)
}
async function copy() {
  try {
    await navigator.clipboard.writeText(share())
    flash('Invite link copied')
  } catch {
    window.prompt('Copy invite link', share())
  }
}
function kick(id) {
  const p = data.players.find((a) => a.id === id)
  if (p?.offline && confirm('Remove ' + p.name + ' from this room?')) send({ type: 'kick', id })
}
const canType = () => online() && input.editable
const inputKey = (action) => action.length === 1 || ['Enter', 'Backspace', 'Reset'].includes(action)
function paintStandings(top) {
  const scores = $('scores')
  scores.hidden = top === undefined || !data.standings
  if (scores.hidden) return
  scores.style.top = top + 'px'
  const body = scores.querySelector('tbody')
  const rows = data.standings.map((entry) => {
    const row = document.createElement('tr')
    if (entry.id === data.players[0].id) row.setAttribute('aria-current', 'true')
    const average = entry.solved ? (entry.guesses / entry.solved).toFixed(1) : '—'
    for (const value of [entry.name, entry.wins, entry.solved + '/' + entry.played, average]) {
      row.insertCell().textContent = value
    }
    return row
  })
  body.replaceChildren(...rows)
}

function paint() {
  if (!data) return
  const w = game.clientWidth,
    h = game.clientHeight
  const draft = input.draft
  const art = render(w, h, { ...data, ...prefs, draft, notice, noticeUntil, watching }, now())
  const svg = game.querySelector('svg')
  svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h)
  svg.innerHTML = art.svg
  paintStandings(art.scoresTop)
  const active = new Set()
  for (const { action, name, x, y, width, height } of art.controls) {
    active.add(action)
    if (!buttons.has(action)) {
      const b = document.createElement('button')
      b.onclick = () => press(action)
      $('controls').append(b)
      buttons.set(action, b)
    }
    const b = buttons.get(action)
    b.setAttribute('aria-label', name)
    b.disabled = inputKey(action) && !canType()
    Object.assign(b.style, {
      left: x + 'px',
      top: y + 'px',
      width: width + 'px',
      height: height + 'px',
    })
  }
  for (const [action, b] of buttons)
    if (!active.has(action)) {
      b.remove()
      buttons.delete(action)
    }
  const contents = {
    summary: art.descriptions.join(' '),
    timer: art.remaining === null ? '' : art.remaining + ' seconds left',
    live: [
      art.message,
      art.message === 'GOD MODE' && art.waiting,
      draft && 'Current guess ' + draft.split('').join(' '),
      art.descriptions[0],
    ]
      .filter(Boolean)
      .join('. '),
  }
  for (const [id, text] of Object.entries(contents))
    if ($(id).textContent !== text) $(id).textContent = text
}
function press(key) {
  if (!data) return
  if (key === 'copy') return copy()
  if (key === 'settings') return openSettings()
  if (key === 'next') return send({ type: 'start', game: data.game })
  if (key.startsWith('watch-')) {
    const id = key.slice(6)
    watching = id === watching || id === data.players[0].id ? null : id
    return paint()
  }
  if (key.startsWith('kick-')) return kick(key.slice(5))
  if (!canType()) return
  notice = ''
  if (key === 'Enter') {
    const guess = input.submit(prefs.hard)
    if (!guess) return flash('Enter five letters')
    if (!send(guess)) input.reject()
  } else input.edit(key)
  paint()
}
function celebrate() {
  confetti({
    particleCount: 100,
    spread: 70,
    origin: { y: 0.6 },
    colors: ['#63dfa1', '#ffec80', '#f5f7fc', '#63baff', '#ffa3ae'],
    disableForReducedMotion: true,
  })
}

// One pending guess per tab. Never persist a draft or another player's word.
let receipt = null
function rememberReceipt(next) {
  if (receipt === next) return
  receipt = next
  try {
    if (next) sessionStorage.setItem('herd-submitted', JSON.stringify(next))
    else sessionStorage.removeItem('herd-submitted')
  } catch {}
}
try {
  receipt = JSON.parse(sessionStorage.getItem('herd-submitted'))
} catch {}
function receive(msg, first) {
  if (msg.error) {
    if (!msg.action || msg.action === 'guess') input.reject()
    flash(msg.error)
    return
  }
  const me = msg.players[0],
    fresh = data?.game !== msg.game
  if (fresh || !msg.players.some((p) => p.id === watching && watchable(msg, p))) watching = null
  rememberReceipt(receiptFor(msg, receipt, input.request()))
  input.observe(msg)
  if (fresh) {
    confetti.reset()
    $('scores').scrollTop = 0
  }
  if (first || fresh || data.players[0].words.length !== me.words.length || me.pending) notice = ''
  const retry = first && input.request()
  if (retry) connection.send(retry)
  const timedOut = !fresh && me.auto !== data.players[0].auto && me.auto === me.words.length - 1
  const won = !fresh && me.solved && !data.players[0].solved
  data = msg
  offset = msg.serverNow - Date.now()
  if (timedOut && me.words.length > 0 && msg.stage === 'playing') {
    notice = 'Timed out · ' + me.words.at(-1)
    noticeUntil = now() + 2500
  }
  if (read(code) !== token) save(code, token)
  if (read('name') !== me.name) save('name', me.name)
  $('seconds').value = String(data.seconds)
  $('seconds').disabled = !amHost()
  document.title = 'Word Herd · ' + code
  if (location.protocol !== 'file:' && location.pathname !== path(code))
    history.replaceState(null, '', path(code))
  show('game')
  paint()
  if (won) celebrate()
}
function connect(resume) {
  connection?.stop()
  $('join').disabled = $('create').disabled = true
  connection = new RoomConnection({
    url:
      (location.protocol === 'https:' ? 'wss://' : 'ws://') +
      location.host +
      base +
      '/api/room/' +
      code,
    join: () => ({
      type: 'join',
      name,
      token,
      resume: !!data || resume,
      prefill: prefs.prefill,
      receipt: receipt?.room === code ? receipt : undefined,
    }),
    retrying: () => flash('Reconnecting…'),
    fail: (reason, status) => {
      if (status === 4003 || status === 4004) save(code, '')
      fail(reason)
    },
    receive,
  })
  connection.connect()
}
$('name').value = read('name') || ''
$('code').oninput = () => {
  $('code').value = $('code')
    .value.toUpperCase()
    .replace(/[^A-Z]/g, '')
}
$('code').onkeydown = (e) => {
  if (e.key !== 'Enter' || e.isComposing) return
  e.preventDefault()
  if (!e.repeat && !$('join').disabled) $('entry').requestSubmit($('join'))
}
$('entry').onsubmit = async (e) => {
  e.preventDefault()
  if ($('join').disabled) return
  name = $('name').value.trim()
  if (!name) return fail('Enter your name.')
  const create = e.submitter === $('create') && !invited
  code = $('code').value.toUpperCase()
  if (!create && !/^[A-Z]{4}$/.test(code)) return fail('Enter a four-letter code.')
  $('error').textContent = 'Connecting…'
  $('join').disabled = $('create').disabled = true
  try {
    if (create) {
      const result = await fetch(base + '/api/create', { method: 'POST' })
      if (!result.ok) throw Error()
      code = (await result.json()).code
    }
    token = read(code) || crypto.randomUUID()
    connect(false)
  } catch {
    fail('Unable to connect. Please try again.')
  }
}
if (invited) {
  $('intro').textContent = 'You’re invited to room ' + invited + '.'
  $('create').hidden = $('divider').hidden = true
  $('back').hidden = false
  $('code').value = code = invited
  token = read(code)
  if (token) {
    name = $('name').value
    $('error').textContent = 'Rejoining…'
    connect(true)
  }
}
document.addEventListener('keydown', (e) => {
  if (game.hidden || dialog.open || e.ctrlKey || e.metaKey || e.altKey) return
  if (e.key === 'Enter' && e.target.matches('button:focus-visible')) return
  if (['Enter', 'Backspace'].includes(e.key) || /^[a-z]$/i.test(e.key)) {
    e.preventDefault()
    press(e.key.length === 1 ? e.key.toUpperCase() : e.key)
  }
})
new ResizeObserver(paint).observe(game)
setInterval(() => {
  if (!data) return
  const t = now(),
    deadline = activeDeadline(data, t)
  const away =
    data.stage === 'playing'
      ? data.players
          .filter((p) => p.offline)
          .map((p) => awayLabel(p, t))
          .join()
      : ''
  const next =
    (deadline ? Math.max(0, Math.ceil((deadline - t) / 1000)) : 'off') +
    ':' +
    (noticeUntil > t) +
    away
  if (next !== stamp) {
    stamp = next
    if (deadline || notice || away) paint()
  }
}, 250)
setInterval(() => connection?.heartbeat(), 15000)
window.addEventListener('pagehide', () => connection?.suspend())
window.addEventListener('pageshow', () => connection?.resume())
