import { setupNotifications } from './notifications.mjs'
import { createElement, Trophy, Settings, SmilePlus } from 'lucide'
import { BoardEffects, newlySolved, gameResults } from './effects.mjs'
import { reactions } from '../shared/reactions.mjs'
import { showScores } from './scoreboard.mjs'
import confetti from 'canvas-confetti'
import { render, activeDeadline, awayLabel, watchable } from './board.mjs'
import { RoomConnection } from './connection.mjs'
import { GuessInput, receiptFor } from './input.mjs'
import { timerOptions, inactivityOptions, defaultIdleSeconds } from '../shared/turn.mjs'

const $ = (id) => document.getElementById(id),
  game = $('game'),
  board = $('board'),
  sheep = board.querySelector('.sheep-mark'),
  dialog = $('settings'),
  scores = $('scores')
const rename = $('rename'),
  nameField = $('new-name'),
  picker = $('reactions')
const effects = new BoardEffects($('effects'))
const icons = { scores: Trophy, settings: Settings, react: SmilePlus }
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
let miss = null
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
const registration =
  'serviceWorker' in navigator
    ? navigator.serviceWorker
        .register(base + '/sw.js', { scope: base })
        .then(() => navigator.serviceWorker.ready)
        .catch(() => null)
    : null
const notifications = setupNotifications(
  $('notifications'),
  $('notification-note'),
  send,
  registration
)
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
  effects.clear()
  closeRename()
  for (const el of [dialog, scores, picker]) if (el.open) el.close()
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
function flashMiss(row) {
  miss = { row, start: performance.now(), duration: 350 }
}
function send(m) {
  if (!online()) {
    paint()
    return false
  }
  return connection.send(m)
}
function setupTimer(id, type, options) {
  const field = $(id)
  for (const seconds of options) {
    const minutes = type === 'inactivity' && seconds % 60 === 0
    const label = minutes ? seconds / 60 + ' min' : seconds + 's'
    field.add(new Option(seconds ? label : 'Off', String(seconds)))
  }
  field.onchange = () => send({ type, seconds: Number(field.value) })
}
setupTimer('seconds', 'timer', timerOptions)
setupTimer('idleSeconds', 'inactivity', inactivityOptions)
for (const panel of document.querySelectorAll('dialog')) {
  // Backdrop events target the dialog itself, just like taps on its padding.
  const outside = (event) => {
    if (event.target !== panel) return false
    const { left, right, top, bottom } = panel.getBoundingClientRect()
    const { clientX: x, clientY: y } = event
    return x < left || x > right || y < top || y > bottom
  }
  let startedOutside = false
  panel.addEventListener('pointerdown', (event) => {
    startedOutside = outside(event)
  })
  panel.addEventListener('click', (event) => {
    if (startedOutside && outside(event)) panel.close()
  })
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
$('close').onclick = () => dialog.close()
$('close-scores').onclick = () => scores.close()
// Keep the native editor outside the SVG so redraws preserve the caret.
function openRename() {
  nameField.value = data.players[0].name
  rename.hidden = false
  nameField.focus({ preventScroll: true })
  nameField.select()
}
function closeRename() {
  rename.hidden = true
  nameField.blur()
  nameField.readOnly = false
  $('rename-error').textContent = ''
}
function saveRename() {
  if (rename.hidden || nameField.readOnly) return
  const nextName = nameField.value.trim().replace(/\s+/g, ' ')
  if (!nextName || nextName === data.players[0].name) return closeRename()
  if (!send({ type: 'rename', name: nextName })) return closeRename()
  nameField.readOnly = true
}
nameField.oninput = () => {
  $('rename-error').textContent = ''
}
nameField.onblur = () => {
  if (rename.hidden) return
  if (!$('rename-error').textContent) saveRename()
  closeRename()
}
nameField.onkeydown = (e) => {
  if (e.isComposing || !['Escape', 'Enter'].includes(e.key)) return
  e.preventDefault()
  e.stopPropagation()
  if (e.key === 'Escape') closeRename()
  else saveRename()
}
$('cancel-reaction').onclick = () => picker.close()
for (const [emoji, description] of reactions) {
  const b = document.createElement('button')
  b.textContent = emoji
  b.setAttribute('aria-label', description)
  b.onclick = () => {
    picker.close()
    if (data) send({ type: 'reaction', game: data.game, emoji })
  }
  $('choices').append(b)
}
// Keep the same private token for a future join, without auto-resuming a vacated seat.
function markLeft() {
  if (token) save(code, 'left:' + token)
}
$('leave').onclick = () => {
  if (online()) send({ type: 'leave' })
  connection?.stop()
  rememberReceipt(null)
  markLeft()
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
function paint() {
  if (!data) return
  const w = game.clientWidth,
    h = game.clientHeight
  const draft = input.draft
  // Repainting replaces the tiles. Resume the pulse instead of replaying it.
  const elapsed = miss && performance.now() - miss.start
  const pulse = miss && elapsed < miss.duration ? { ...miss, elapsed } : null
  const t = now()
  if (watching && !data.players.some((p) => p.id === watching && watchable(data, p, t)))
    watching = null
  const art = render(
    w,
    h,
    { ...data, ...prefs, draft, pulse, notice, noticeUntil, watching, reconnecting: !online() },
    t
  )
  const me = data.players[0]
  const warn = online() && data.stage === 'playing' && !me.pending && !me.solved
  effects.updateTimer(data.clock?.deadline, warn ? art.remaining : null)
  effects.place(art.stats)
  if (!online()) {
    if (picker.open) picker.close()
    closeRename()
  }
  // Recreating an external SVG <use> can leave it blank for a frame.
  // Keep the sheep mounted and reposition it only when the board resizes.
  const viewBox = `0 0 ${w} ${h}`
  if (board.getAttribute('viewBox') !== viewBox) {
    board.setAttribute('viewBox', viewBox)
    sheep.setAttribute('transform', art.sheepTransform)
  }
  $('board-art').innerHTML = art.svg
  const active = new Set()
  for (const { action, name, x, y, width, height, labeled } of art.controls) {
    active.add(action)
    if (action === 'rename') {
      const editorWidth = Math.max(160, Math.min(width, 260))
      Object.assign(rename.style, {
        left: Math.max(4, Math.min(w - editorWidth - 4, x + (width - editorWidth) / 2)) + 'px',
        top: y + 'px',
        width: editorWidth + 'px',
        height: height + 'px',
        fontSize: height > 32 ? '20px' : '16px',
      })
    }
    if (!buttons.has(action)) {
      const b = document.createElement('button')
      if (action === 'copy' || action === 'rename') b.className = action + '-button'
      if (icons[action]) {
        b.className = 'icon-button'
        const face = document.createElement('span')
        face.append(createElement(icons[action], { 'aria-hidden': 'true' }))
        if (action === 'scores' || action === 'settings') {
          const label = document.createElement('span')
          label.textContent = name
          face.append(label)
        }
        b.append(face)
      }
      b.onclick = () => press(action)
      $('controls').append(b)
      buttons.set(action, b)
    }
    const b = buttons.get(action)
    if (icons[action]) {
      b.classList.toggle('labeled', labeled)
      b.title = labeled ? '' : name
    }
    b.setAttribute('aria-label', name)
    b.disabled = inputKey(action) ? !canType() : !online() && ['rename', 'next'].includes(action)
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
      art.subline,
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
  if (key === 'rename') return openRename()
  if (key === 'react') return picker.showModal()
  if (key === 'copy') return copy()
  if (key === 'settings') return dialog.showModal()
  if (key === 'scores') return showScores(scores, data)
  if (key === 'next') return send({ type: 'start', game: data.game })
  if (key.startsWith('watch-')) {
    const id = key.slice(6)
    watching = id === watching || id === data.players[0].id ? null : id
    return paint()
  }
  if (key.startsWith('kick-')) return kick(key.slice(5))
  if (!canType()) return
  if (miss) {
    miss = null
    effects.clearClue()
  }
  notice = ''
  if (key === 'Enter') {
    const guess = input.submit(prefs.hard)
    if (!guess) return flash('Enter five letters')
    if (!send(guess)) input.reject()
  } else input.edit(key)
  paint()
}
function celebrate() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  navigator.vibrate?.([35, 45, 65])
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
  if (msg.type === 'notifications' || msg.action === 'notifications')
    return notifications?.acknowledge(msg)
  if (msg.action === 'visibility') return
  if (msg.type === 'reaction') {
    if (!data || msg.game !== data.game) return
    const sender = data.players.find((p) => p.id === msg.id)
    if (sender) {
      effects.show(sender, { emoji: msg.emoji })
      paint()
    }
    return
  }
  if (msg.error) {
    if (msg.action === 'rename') {
      if (rename.hidden) return flash(msg.error)
      nameField.readOnly = false
      nameField.select()
      $('rename-error').textContent = msg.error
      return
    }
    if (!msg.action || msg.action === 'guess') {
      const guess = input.request()
      input.reject()
      if (guess && msg.invalidGuess) {
        flashMiss(guess.round)
        if (msg.invalidGuess === 'clue') {
          effects.showClue(msg.error)
          return paint()
        }
      }
    }
    flash(msg.error)
    return
  }
  const me = msg.players[0],
    fresh = data?.game !== msg.game
  if (fresh) watching = null
  rememberReceipt(receiptFor(msg, receipt, input.request()))
  input.observe(msg)
  if (fresh) {
    miss = null
    effects.clear()
    if (picker.open) picker.close()
    confetti.reset()
    if (scores.open) scores.close()
  }
  if (first || fresh || data.players[0].words.length !== me.words.length || me.pending) notice = ''
  const retry = first && input.request()
  if (retry) connection.send(retry)
  const timedOut = !fresh && me.auto !== data.players[0].auto && me.auto === me.words.length - 1
  if (miss && (me.words.length !== miss.row || me.pending || msg.stage === 'over')) {
    miss = null
    effects.clearClue()
  }
  if (first || me.name !== data?.players[0].name) {
    closeRename()
    name = $('name').value = me.name
  }
  const solved = newlySolved(data, msg)
  const results = gameResults(data, msg)
  for (const player of solved) {
    if (player !== me && !results?.winners.includes(player)) effects.show(player)
  }
  if (results) effects.showResults(results, me)
  const justSolved = solved.includes(me)
  // The Worker sends totals at join, rename and game completion, not on each guess.
  msg.standings ??= data?.standings ?? []
  data = msg
  if (first) notifications?.connected()
  if (scores.open) showScores(scores, data)
  offset = msg.serverNow - Date.now()
  if (timedOut && me.words.length > 0 && msg.stage === 'playing') {
    notice = 'Timed out · ' + me.words.at(-1)
    noticeUntil = now() + 2500
  }
  if (read(code) !== token) save(code, token)
  if (read('name') !== me.name) save('name', me.name)
  $('seconds').value = String(data.seconds)
  $('idleSeconds').value = String(data.idleSeconds ?? (data.seconds ? defaultIdleSeconds : 0))
  $('seconds').disabled = $('idleSeconds').disabled = !amHost()
  const title = 'Word Herd · ' + code
  if (document.title !== title) document.title = title
  if (location.protocol !== 'file:' && location.pathname !== path(code))
    history.replaceState(null, '', path(code))
  show('game')
  paint()
  if (justSolved) celebrate()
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
      reactions: true,
      hidden: document.hidden,
      name,
      token,
      resume: !!data || resume,
      prefill: prefs.prefill,
      receipt: receipt?.room === code ? receipt : undefined,
    }),
    retrying: () => {
      if (data) paint()
      else $('error').textContent = 'Reconnecting…'
    },
    fail: (reason, status) => {
      if (status === 4003 || status === 4001) markLeft()
      if (status === 4004) save(code, '')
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
    token = read(code)?.replace(/^left:/, '') || crypto.randomUUID()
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
  if (token && !token.startsWith('left:')) {
    name = $('name').value
    $('error').textContent = 'Rejoining…'
    connect(true)
  }
}
// Safari can ignore viewport scale limits. Cancel its pinch gesture without
// cancelling individual taps, so double letters still register on the keyboard.
if (navigator.maxTouchPoints > 0) {
  document.addEventListener('gesturestart', (event) => event.preventDefault(), { passive: false })
}
// A dialog can autofocus Cancel even after a tap. Only highlight buttons
// when the player has actually started navigating with the keyboard.
document.addEventListener('pointerdown', () => document.documentElement.classList.remove('tabbing'))
document.addEventListener('keydown', (e) => {
  if (e.key === 'Tab') document.documentElement.classList.add('tabbing')
  if (
    game.hidden ||
    dialog.open ||
    scores.open ||
    e.target === nameField ||
    picker.open ||
    e.ctrlKey ||
    e.metaKey ||
    e.altKey
  )
    return
  // Pointer clicks can leave a key focused after a rename. Only Tab navigation
  // should route Enter to that button instead of submitting the current guess.
  if (e.key === 'Enter' && e.target.matches('.tabbing button:focus-visible')) return
  if (['Enter', 'Backspace'].includes(e.key) || /^[a-z]$/i.test(e.key)) {
    e.preventDefault()
    if (e.key === 'Enter' && e.repeat) return
    document.documentElement.classList.remove('tabbing')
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
          .map((p) => awayLabel(p, t))
          .filter(Boolean)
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
window.addEventListener('pageshow', () => {
  connection?.resume()
  paint()
})
