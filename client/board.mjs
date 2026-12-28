import { medalSuffix, rankedScores } from './scoreboard.mjs'
import { clockPhase } from '../shared/turn.mjs'
const clueNames = { g: 'correct', y: 'misplaced', n: 'absent' }
const escapeText = (s) =>
  String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
// Truncate only the name, leaving the earned medal intact on narrow boards.
function fit(name, max, suffix = '') {
  const chars = Array.from(name)
  const limit = Math.max(2, max - (suffix ? 2 : 0))
  const text = chars.length > limit ? chars.slice(0, limit - 1).join('') + '…' : name
  return text + suffix
}
// Brief connection drops leave the board visible and inspectable.
const awayDelayMs = 15_000
export function awayLabel(p, now) {
  if (!p.offline || !Number.isFinite(p.offlineSince) || now - p.offlineSince < awayDelayMs)
    return ''
  const seconds = Math.floor((now - p.offlineSince) / 1000)
  return 'Away ' + (seconds < 60 ? seconds + 's' : Math.floor(seconds / 60) + 'm')
}
export function activeDeadline(s, now) {
  if (!s.clock) return s.deadline
  const phase = clockPhase(s.clock, now)
  return phase === 'off' || phase === 'quiet' ? null : s.clock.deadline
}
function clockState(s, now) {
  const me = s.players[0]
  const missing = s.players.filter((p) => !p.solved && !p.pending)
  const last =
    s.stage === 'playing' && missing.length === 1 && s.players.length > 1 ? missing[0] : null
  const deadline = activeDeadline(s, now)
  const remaining = deadline ? Math.max(0, Math.ceil((deadline - now) / 1000)) : null
  const waiting =
    s.stage === 'playing' && missing.length === 2 && (me.pending || me.solved)
      ? 'Waiting for ' + missing[0].name + ' and ' + missing[1].name
      : ''
  const message = me.solved
    ? 'GOD MODE'
    : s.stage === 'over'
      ? 'Answer · ' + s.answer
      : last && last !== me
        ? 'Waiting for ' + last.name
        : me.pending
          ? waiting || 'Waiting for ' + missing.length + ' players'
          : me.words.length < s.round
            ? 'Catching up'
            : 'Your turn'
  return { message, last, remaining, waiting }
}
export const rect = (x, y, w, h, r, color, stroke = 'none', sw = 1) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${color}" stroke="${stroke}" stroke-width="${sw}"/>`
export const label = (x, y, text, size, color, weight = 600, anchor = 'middle', spacing = 0) =>
  `<text x="${x}" y="${y + size * 0.35}" font-family="-apple-system, BlinkMacSystemFont, system-ui, sans-serif" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}" letter-spacing="${spacing}" fill="${color}">${escapeText(text)}</text>`
export const path = (d, color, stroke = 'none', sw = 1.7) =>
  `<path d="${d}" fill="${color}" stroke="${stroke}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>`
export const group = (x, y, s, children) =>
  `<g transform="translate(${x} ${y}) scale(${s})">${children}</g>`
export const bg = 'var(--ink, #101216)'
const white = 'var(--text, #f5f7fc)',
  dim = 'var(--dim, #adb5c3)',
  line = 'var(--line, #2b3039)',
  slate = 'var(--absent, #303644)',
  pale = 'var(--muted, #bdc7dc)'
const clock = (x, y, r, c) =>
  group(
    x,
    y,
    r / 8,
    rect(-8, -8, 16, 16, 8, 'none', c, 1.8) + path('M0 -4.4 V0 L3.4 2', 'none', c, 1.8)
  )
export function watchable(state, player, now) {
  return state.stage === 'over' || (state.players[0].solved && !awayLabel(player, now))
}
export function render(w, h, state, now = Date.now()) {
  const { colorBlind } = state,
    me = state.players[0]
  const end = state.stage === 'over'
  // Reorder the display only. Seat zero in the server view is always us.
  const players = state.players.slice()
  const medals = new Map(
    rankedScores(state.standings ?? [], []).map(({ id, rank }) => [id, medalSuffix(rank)])
  )
  const selected = players.findIndex((p) => p.id === state.watching && watchable(state, p, now))
  if (selected > 0) [players[0], players[selected]] = [players[selected], me]
  const { message: status, last, remaining, waiting } = clockState(state, now)
  const green = 'var(--accent, #63dfa1)',
    yellow = '#ffec80',
    warning = 'var(--warning, #ffec80)'
  const colors = {
    g: colorBlind ? '#208cd0' : '#139667',
    y: yellow,
    n: slate,
    p: 'var(--submitted, #202733)',
    e: 'var(--empty, #16191f)',
  }
  const controls = [],
    stats = [],
    descriptions = []
  const hit = (action, name, x, y, width, height) =>
    controls.push({ action, name, x, y, width, height })
  let svg = rect(0, 0, w, h, 0, bg)
  const head = Math.min(53, Math.max(42, h * 0.077)),
    bar = Math.min(48, Math.max(40, h * 0.069))
  const bottom = Math.round(Math.min(12, h * 0.015))
  const keyH = Math.max(35, Math.min(57, Math.round(h * 0.0705)))
  const keyGap = Math.min(7, Math.max(4, Math.round(h * 0.009)))
  const kb = h - 3 * keyH - 2 * keyGap - bottom,
    area = kb - bar - head
  const titleSize = Math.min(21, w * 0.053)
  const cy = head / 2
  // The logo and the view picker stay at the edges as the screen widens.
  const mark =
    rect(0, 0, 10, 10, 2.5, green) +
    rect(12, 0, 10, 10, 2.5, yellow) +
    rect(0, 12, 10, 10, 2.5, white) +
    rect(12, 12, 10, 10, 2.5, green)
  svg +=
    group(13, cy - 11, 1, mark) + label(42, cy, 'Word Herd', titleSize, white, 800, 'start', -0.7)
  const roomX = w * 0.553,
    roomSize = Math.min(16, w * 0.041)
  svg += label(roomX - 10, cy, state.room, roomSize, 'var(--text, #e4eaf1)', 700, 'middle', 1.35)
  svg += group(
    roomX + roomSize * 1.25,
    cy - 8,
    0.93,
    path('M5 4V2.5Q5 1 7 1H14Q16 1 16 3V10Q16 12 14 12H13', 'none', dim, 1.5) +
      rect(1, 5, 11, 11, 2.5, 'none', dim, 1.5)
  )
  hit('copy', 'Copy invitation link for ' + state.room, roomX - 40, 0, Math.min(84, w * 0.24), head)
  // Native buttons hold the two Lucide icons. Keep their full tap areas
  // separate from the adjacent invite link even on a 320px screen.
  const iconSize = 44
  hit('scores', 'Scoreboard', w - 8 - 2 * iconSize, 0, iconSize, head)
  hit('settings', 'Settings', w - 8 - iconSize, 0, iconSize, head)
  svg += rect(12, head - 1, w - 24, 1, 0, line)

  function board(index, x, y, bw, bh, nameH) {
    const large = index < 0,
      gap = large ? Math.min(5, bw * 0.02) : Math.max(1.45, bw * 0.029)
    const tw = (bw - 4 * gap) / 5,
      th = (bh - nameH - 5 * gap) / 6
    const size = Math.min(tw, th)
    const nameY = y + nameH * 0.4

    const player = players[index + 1],
      own = player === me
    stats.push({ id: player.id, index, x, y, bw, bh, tw, th, nameH })
    const nameTarget = Math.max(24, nameH)
    if (own) hit('rename', 'Rename ' + player.name, x, y, bw, nameTarget)
    const medal = medals.get(player.id) ?? ''
    if (large) {
      svg += label(
        x + bw / 2,
        nameY,
        fit(player.name, Math.floor((bw - (own ? 0 : 38)) / 13), medal),
        16,
        own ? white : green,
        700,
        'middle',
        -0.25
      )
      if (!own)
        svg += group(x + 10, nameY, 1, path('M-5 0H3Q7 0 7 4V6M-1 -4L-5 0L-1 4', 'none', green, 2))
    } else {
      const late = player === last
      const fs = Math.max(10, Math.min(14, bw / 5.2, nameH * 0.79))
      const max = Math.max(4, Math.floor(bw / (fs * 0.7)))
      const parts = player.name.split(' ')
      const split = nameH >= 26 && parts.length > 1 && player.name.length + (medal ? 2 : 0) > max
      if (split) {
        svg += label(
          x + bw / 2,
          nameY - fs * 0.36,
          fit(parts[0], max),
          fs,
          late ? warning : white,
          600
        )
        svg += label(
          x + bw / 2,
          nameY + fs * 0.67,
          fit(parts.slice(1).join(' '), max, medal),
          fs,
          late ? warning : white,
          600
        )
      } else {
        svg += label(
          x + bw / 2,
          nameY + 0.5,
          fit(player.name, max, medal),
          fs,
          late ? warning : 'var(--text, #d7dce6)',
          600
        )
      }
    }
    const rows = player.rows.slice()
    const submitted = typeof player.pending === 'string' ? player.pending : ''
    const activeWord = submitted || (own ? state.draft : '')
    if (player.pending) rows.push('ppppp')
    const readout = rows.map((row, r) => {
      if (row === 'ppppp') return submitted ? 'submitted ' + submitted : 'submitted'
      return [...row]
        .map((t, c) => (player.words?.[r] ? player.words[r][c] + ' ' : '') + clueNames[t])
        .join(', ')
    })
    descriptions.push((own ? me.name + ', you' : player.name) + '. ' + readout.join('. ') + '.')
    const away = !own && !end && awayLabel(player, now)
    if (away) {
      // Clip the faded tiles and their background to one rounded outline.
      const panel = rect(x, y + nameH, bw, bh - nameH, 6, 'var(--surface, #1b2029)')
      svg += panel + `<clipPath id="away-${index}">${panel}</clipPath>`
      svg += `<g clip-path="url(#away-${index})" opacity=".07">`
    }
    for (let r = 0; r < 6; r++) {
      const pulse = own && state.pulse?.row === r ? state.pulse : null
      if (pulse)
        svg += `<g class="miss" style="--duration:${pulse.duration}ms;--delay:-${pulse.elapsed}ms">`
      for (let c = 0; c < 5; c++) {
        const tx = x + c * (tw + gap),
          ty = y + nameH + r * (th + gap)
        const ch = r === player.rows.length ? activeWord?.[c] : player.words?.[r]?.[c]
        const tag = rows[r]?.[c] || (ch ? 'p' : 'e')
        const border =
          { e: 'var(--border, #697587)', p: pale, n: 'var(--absent-border, #788498)' }[tag] ||
          'none'
        const sw = tag === 'p' ? (large ? 2.4 : 1.55) : border === 'none' ? 0 : 1
        const radius = colorBlind && tag === 'y' ? size / 2 : Math.min(7, size * 0.15)
        svg += rect(tx + sw / 2, ty + sw / 2, tw - sw, th - sw, radius, colors[tag], border, sw)
        if (ch)
          svg += label(
            tx + tw / 2,
            ty + th * 0.5,
            ch,
            large ? size * 0.6 : Math.min(tw * 0.84, th * 0.93),
            tag === 'n' || tag === 'p' ? white : '#080f12',
            800
          )
      }
      if (pulse) svg += '</g>'
    }
    if (away) {
      svg += '</g>'
      const top = y + nameH,
        height = bh - nameH,
        cx = x + bw / 2
      const btnH = Math.min(30, height * 0.44, bw * 0.39)
      const awaySize = Math.min(22, (bw * 1.4) / away.length, height * 0.36)
      const gap = Math.min(10, height * 0.09)
      const start = top + (height - awaySize - gap - btnH) / 2
      const buttonY = start + awaySize + gap
      const buttonW = Math.min(94, bw * 0.92)
      svg += label(cx, start + awaySize / 2, away, awaySize, white, 750)
      svg += rect(cx - buttonW / 2, buttonY, buttonW, btnH, Math.min(7, btnH / 3), yellow)
      svg += label(cx, buttonY + btnH / 2, 'Remove?', Math.min(14, buttonW / 5.3), '#101216', 750)
      hit(
        'kick-' + player.id,
        'Remove disconnected player ' + player.name + '? ' + away,
        x,
        top,
        bw,
        height
      )
    } else if (watchable(state, player, now) && !(large && own)) {
      hit(
        'watch-' + player.id,
        large || own ? 'Return to my board' : 'View board for ' + player.name,
        x,
        y + (own ? nameTarget : 0),
        bw,
        bh - (own ? nameTarget : 0)
      )
    }
  }
  const inset = w * 0.035,
    usable = w - 2 * inset,
    top = head + 6,
    avail = area - 8
  const n = players.length - 1
  // Split larger rooms evenly, keeping the player's board centered.
  const sides = n > 5 ? 2 : n ? 1 : 0
  const count = Math.ceil(n / Math.max(1, sides))
  const slice = count ? Math.min(160, (avail - 5 * (count - 1)) / count) : 0
  const mw =
    sides === 2
      ? Math.min(w * 0.17, Math.max(w * 0.136, (slice - 16) * 0.86))
      : n
        ? Math.min(usable * (n >= 4 ? 0.19 : 0.28), Math.max(usable * 0.14, (slice - 18) * 0.97))
        : 0
  const pad = sides === 2 ? Math.round(w * 0.026) : 17
  const bigW = Math.min(usable - sides * (mw + pad), (avail - 30) * 0.94)
  const left = (w - bigW - (sides === 1 ? mw + pad : 0)) / 2
  board(-1, left, top, bigW, avail, 30)
  for (let i = 0; i < n; i++) {
    const west = sides === 2 && i < count
    const row = i % count
    const x = west ? left - pad - mw : left + bigW + pad
    const long = players[i + 1].name.includes(' ') && players[i + 1].name.length > 7
    const nameH = long && slice >= 74 ? 26 : Math.min(23, Math.max(13, slice * 0.23))
    board(i, x, top + row * (slice + 5), mw, slice, nameH)
  }
  const statusY = kb - bar / 2
  const message = state.reconnecting
    ? 'Reconnecting…'
    : state.notice && now < state.noticeUntil
      ? state.notice
      : status
  const timed = !end && remaining !== null
  const react = n > 0 && !state.reconnecting
  const right = end ? 100 : me.pending || me.solved ? 0 : 78
  const actionX = w - right - (react ? 46 : 0)
  if (react) hit('react', 'React', actionX, kb - bar, 44, bar - keyGap / 2)
  const space = actionX - (timed ? 81 : 11)
  const statusSize = Math.min(16, (space - 18) / (message.length * 0.53))
  if (timed) {
    const tint = remaining <= 5 ? 'var(--urgent, #ffac9e)' : warning
    svg += rect(
      13,
      statusY - 14,
      61,
      28,
      9,
      remaining <= 5 ? 'var(--urgent-bg, #422425)' : 'var(--clock-bg, #342e1e)'
    )
    svg +=
      clock(27, statusY, 7, tint) +
      label(52, statusY, remaining + 's', remaining >= 100 ? 12 : 14, tint, 700)
  }
  const god = message === 'GOD MODE'
  const subline = god && waiting
  if (god) {
    const cx = (actionX + (timed ? 80 : 0)) / 2
    svg += label(
      cx,
      statusY - (subline ? 9 : 0),
      message,
      Math.min(subline ? 14 : 16, statusSize),
      green,
      800,
      'middle',
      1.3
    )
    if (subline)
      svg += label(
        cx,
        statusY + 8,
        subline,
        Math.min(13, space / (subline.length * 0.64)),
        pale,
        550
      )
  } else svg += label(timed ? 83 : 14, statusY, message, statusSize, white, 550, 'start', -0.2)
  if (right) {
    const action = end ? 'Next game' : 'Clear'
    svg += rect(w - right, statusY - 9, 1, 18, 0, line)
    if (!end)
      svg += group(
        w - 60,
        statusY,
        0.88,
        path('M-7 -2 A7 7 0 1 1 -6.5 3 M-7 -7V-2H-2', 'none', dim, 2)
      )
    svg += label(w - 11, statusY, action, 14, end ? green : dim, 600, 'end')
    hit(
      end ? 'next' : 'Reset',
      end ? 'Next game' : action,
      w - right,
      kb - bar,
      right,
      bar - keyGap / 2
    )
  }
  const known = {}
  players[0].words.forEach((word, r) =>
    [...players[0].rows[r]].forEach((tag, i) => {
      const key = word[i]
      if (!known[key] || 'nyg'.indexOf(tag) > 'nyg'.indexOf(known[key])) known[key] = tag
    })
  )
  const margin = 7,
    gap = 5,
    unit = (w - margin * 2 + gap) / 10
  ;[
    ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P'],
    [...'ASDFGHJKL'],
    ['Enter', ...'ZXCVBNM', 'Backspace'],
  ].forEach((row, i) => {
    let x = margin + (i === 1 ? unit / 2 : 0)
    const y = kb + (keyH + keyGap) * i
    row.forEach((key) => {
      const size = key.length > 1 ? 1.5 : 1,
        kw = unit * size - gap
      const tag = known[key],
        fill = tag === 'n' ? 'var(--used, #292e37)' : tag ? colors[tag] : 'var(--key, #5d697b)'
      const ink = tag === 'n' ? 'var(--used-text, #a0a9b9)' : tag ? '#080f12' : white
      svg += rect(
        x,
        y,
        kw,
        keyH,
        colorBlind && tag === 'y' ? kw / 2 : 6,
        fill,
        tag === 'n' ? 'var(--used-border, #8491a2)' : 'none'
      )
      if (key === 'Backspace')
        svg += group(
          x + kw / 2,
          y + keyH / 2,
          0.96,
          path(
            'M-11 0 L-5 -7 H9 Q11 -7 11 -5 V5 Q11 7 9 7 H-5Z M-1 -3L5 3 M5 -3L-1 3',
            'none',
            white,
            1.9
          )
        )
      else
        svg += label(
          x + kw / 2,
          y + keyH / 2,
          key === 'Enter' ? 'ENTER' : key,
          Math.min(key === 'Enter' ? 13 : 20, kw * (key === 'Enter' ? 0.236 : 0.62)),
          ink,
          700
        )
      hit(
        key,
        key + (tag ? ', ' + clueNames[tag] : ''),
        x - gap / 2,
        y - keyGap / 2,
        kw + gap,
        keyH + keyGap
      )
      x += unit * size
    })
  })
  return { svg, controls, stats, descriptions, message, remaining, waiting, subline }
}
