import { layout } from './layout.mjs'
import { nameSuffix, rankedScores } from './scoreboard.mjs'
import { clockPhase } from '../shared/turn.mjs'
const clueNames = { g: 'correct', y: 'misplaced', n: 'absent' }
const escapeText = (s) =>
  String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
// Truncate only the name, leaving the medal and streak intact on narrow boards.
function fit(name, max, suffix = '') {
  const chars = Array.from(name)
  const limit = Math.max(2, max - Array.from(suffix).length)
  const text = chars.length > limit ? chars.slice(0, limit - 1).join('') + '…' : name
  return text + suffix
}
// Quintiles of feedback bucket size over all distinct pairs of answer-list
// words. Rating the actual opener also works for manual dictionary guesses.
export function difficulty(left) {
  if (left <= 29) return 'Very easy'
  if (left <= 87) return 'Easy'
  if (left <= 178) return 'Medium'
  if (left <= 377) return 'Hard'
  return 'Very hard'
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
  const badges = new Map(
    rankedScores(state.standings ?? [], players).map((entry) => [entry.id, nameSuffix(entry)])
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
  const hit = (action, name, x, y, width, height, labeled = false) =>
    controls.push({ action, name, x, y, width, height, labeled })
  let svg = rect(0, 0, w, h, 0, bg)
  const { desktop, head, bar, keyH, keyGap, kb, keyboardX, keyboardW, boards } = layout(
    w,
    h,
    players
  )
  const inset = desktop ? Math.round(w * 0.028) : 12
  const titleSize = desktop ? 24 : Math.min(21, w * 0.053)
  const cy = head / 2
  const scale = desktop ? 0.38 : 0.3
  const sheepTransform = `translate(${inset} ${cy - 39 * scale}) scale(${scale})`
  svg += label(inset + (desktop ? 44 : 34), cy, 'Word Herd', titleSize, white, 800, 'start', -0.7)
  const roomX = desktop ? w / 2 : w * 0.553,
    roomSize = Math.min(16, w * 0.041)
  if (desktop) svg += rect(roomX - 55, cy - 19, 110, 38, 12, 'var(--button, #252a32)')
  svg += label(roomX - 10, cy, state.room, roomSize, 'var(--text, #e4eaf1)', 700, 'middle', 1.35)
  svg += group(
    roomX + roomSize * 1.25,
    cy - 8,
    0.93,
    path('M5 4V2.5Q5 1 7 1H14Q16 1 16 3V10Q16 12 14 12H13', 'none', dim, 1.5) +
      rect(1, 5, 11, 11, 2.5, 'none', dim, 1.5)
  )
  hit(
    'copy',
    'Copy invitation link for ' + state.room,
    roomX - (desktop ? 55 : 40),
    0,
    desktop ? 110 : Math.min(84, w * 0.24),
    head
  )
  // Native buttons hold the two Lucide icons. Keep their full tap areas
  // separate from the adjacent invite link even on a 320px screen.
  const labeled = w >= 720
  const iconSize = desktop ? 48 : 44
  const settingsW = labeled ? 122 : iconSize
  const scoresW = labeled ? 154 : iconSize
  const settingsX = w - inset + 4 - settingsW
  hit('scores', 'Leaderboard', settingsX - scoresW, 0, scoresW, head, labeled)
  hit('settings', 'Settings', settingsX, 0, settingsW, head, labeled)
  svg += rect(inset, head - 1, w - 2 * inset, 1, 0, line)

  function board(index, { x, y, bw, bh, nameH, gap, nameW = bw }) {
    const large = index < 0
    const tw = (bw - 4 * gap) / 5,
      th = (bh - nameH - 5 * gap) / 6
    const size = Math.min(tw, th)
    const nameY = y + nameH * 0.4

    const player = players[index + 1],
      own = player === me
    stats.push({ id: player.id, index, x, y, bw, bh, tw, th, nameH })
    const nameTarget = Math.max(24, nameH)
    if (own) {
      hit('rename', 'Rename ' + player.name, x, y, bw, nameTarget)
      svg += '<g class="my-name">'
    }
    const suffix = badges.get(player.id) ?? ''
    if (large) {
      svg += label(
        x + bw / 2,
        nameY,
        fit(player.name, Math.floor((bw - (own ? 0 : 38)) / 13), suffix),
        desktop ? 20 : 16,
        own ? white : green,
        700,
        'middle',
        -0.25
      )
      if (!own)
        svg += group(x + 10, nameY, 1, path('M-5 0H3Q7 0 7 4V6M-1 -4L-5 0L-1 4', 'none', green, 2))
    } else {
      const late = player === last
      const fs = desktop
        ? Math.max(11, Math.min(17, bw / 7))
        : Math.max(10, Math.min(14, bw / 5.2, nameH * 0.79))
      const max = Math.max(4, Math.floor(nameW / (fs * 0.7)))
      const parts = player.name.split(' ')
      const split =
        nameH >= 26 && parts.length > 1 && player.name.length + Array.from(suffix).length > max
      if (split) {
        const lineSize = desktop ? Math.min(fs, (nameH - 3) / 2) : fs
        const lineLength = Math.floor(nameW / (lineSize * 0.7))
        svg += label(
          x + bw / 2,
          nameY - lineSize * 0.36,
          fit(parts[0], lineLength),
          lineSize,
          late ? warning : white,
          600
        )
        svg += label(
          x + bw / 2,
          nameY + lineSize * 0.67,
          fit(parts.slice(1).join(' '), lineLength, suffix),
          lineSize,
          late ? warning : white,
          600
        )
      } else {
        svg += label(
          x + bw / 2,
          nameY + 0.5,
          fit(player.name, max, suffix),
          fs,
          late ? warning : 'var(--text, #d7dce6)',
          600
        )
      }
    }
    if (own) svg += '</g>'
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
      const btnH = Math.min(30, height * 0.34, bw * 0.39)
      const awaySize = Math.min(22, (bw * 1.4) / away.length, height * 0.23)
      const gap = Math.min(8, height * 0.06)
      const sheepH = Math.min(49, height * 0.29, bw * 0.58)
      const start = top + (height - awaySize - btnH + sheepH) / 2
      svg += group(
        cx - sheepH * 0.59,
        start - gap - sheepH,
        sheepH / 90,
        `<use href="#sleeping-sheep" fill="${player.solved ? '#63dfa1' : yellow}" color="${white}"/>`
      )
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
  for (const [i, box] of boards.entries()) board(i - 1, box)
  const n = players.length - 1
  const edge = keyboardX + keyboardW
  const statusY = kb - bar / 2
  const message = state.reconnecting
    ? 'Reconnecting…'
    : state.notice && now < state.noticeUntil
      ? state.notice
      : status
  const timed = !end && remaining !== null
  const react = n > 0 && !state.reconnecting
  const right = end ? 100 : me.pending || me.solved ? 0 : 78
  const actionX = edge - right - (react ? 46 : 0)
  if (react) hit('react', 'React', actionX, kb - bar, 44, bar - keyGap / 2)
  const space = actionX - keyboardX - (timed ? 81 : 11)
  const statusSize = Math.min(desktop ? 17 : 16, (space - 18) / (message.length * 0.53))
  if (timed) {
    const finalSeconds = remaining > 0 && remaining <= 10
    if (finalSeconds) {
      // Keep the pulse synchronized across SVG replacements on typing and ticks.
      const phase = activeDeadline(state, now) - now - remaining * 1000
      svg += `<g class="clock-urgent" style="--phase:${phase}ms">`
    }
    const tint = finalSeconds ? '#fff' : warning
    svg += rect(
      keyboardX + 13,
      statusY - 14,
      61,
      28,
      9,
      finalSeconds ? '#b52d38' : 'var(--clock-bg, #342e1e)'
    )
    svg +=
      clock(keyboardX + 27, statusY, 7, tint) +
      label(
        keyboardX + 52,
        statusY,
        remaining + 's',
        finalSeconds ? 18 : remaining >= 100 ? 12 : 14,
        tint,
        700
      )
    if (finalSeconds) svg += '</g>'
  }
  const god = message === 'GOD MODE'
  const left = end && state.recap?.openings[players[0].id]
  const subline =
    left && message === status
      ? difficulty(left) + ' · ' + left + ' left after ' + players[0].words[0]
      : god && waiting
  if (god || subline) {
    const cx = (actionX + keyboardX + (timed ? 80 : 0)) / 2
    svg += label(
      cx,
      statusY - (subline ? 9 : 0),
      message,
      Math.min(subline ? 14 : 16, statusSize),
      god ? green : white,
      god ? 800 : 650,
      'middle',
      god ? 1.3 : 0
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
  } else
    svg += label(
      keyboardX + (timed ? 83 : 14),
      statusY,
      message,
      statusSize,
      white,
      550,
      'start',
      -0.2
    )
  if (right) {
    const action = end ? 'Next game' : 'Clear'
    svg += rect(edge - right, statusY - 9, 1, 18, 0, line)
    if (!end)
      svg += group(
        edge - 60,
        statusY,
        0.88,
        path('M-7 -2 A7 7 0 1 1 -6.5 3 M-7 -7V-2H-2', 'none', dim, 2)
      )
    svg += label(edge - 11, statusY, action, 14, end ? green : dim, 600, 'end')
    hit(
      end ? 'next' : 'Reset',
      end ? 'Next game' : action,
      edge - right,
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
    gap = desktop ? keyGap : 5,
    unit = (keyboardW - margin * 2 + gap) / 10
  ;[
    ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P'],
    [...'ASDFGHJKL'],
    ['Enter', ...'ZXCVBNM', 'Backspace'],
  ].forEach((row, i) => {
    let x = keyboardX + margin + (i === 1 ? unit / 2 : 0)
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
  return {
    svg,
    sheepTransform,
    controls,
    stats,
    descriptions,
    message,
    remaining,
    waiting,
    subline,
  }
}
