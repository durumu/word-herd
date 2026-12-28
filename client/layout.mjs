// Board boxes and input targets share the same coordinate system. The
// first box is always the large board, even when inspecting another player.
export function layout(w, h, players) {
  if (w >= 500) {
    const opponents = players.length - 1
    if (h < 540 || (h <= 620 && w >= 1.5 * h)) return landscapeLayout(w, h, opponents)
    return desktopLayout(w, h, opponents)
  }
  const head = Math.min(53, Math.max(42, h * 0.077)),
    bar = Math.min(48, Math.max(40, h * 0.069))
  const bottom = Math.round(Math.min(12, h * 0.015))
  const keyH = Math.max(35, Math.min(57, Math.round(h * 0.0705)))
  const keyGap = Math.min(7, Math.max(4, Math.round(h * 0.009)))
  const kb = h - 3 * keyH - 2 * keyGap - bottom,
    area = kb - bar - head
  const inset = w * 0.035,
    usable = w - 2 * inset,
    top = head + 6,
    avail = area - 8
  const n = players.length - 1
  const boards = []
  const board = (index, x, y, bw, bh, nameH) => {
    const gap = index < 0 ? Math.min(5, bw * 0.02) : Math.max(1.45, bw * 0.029)
    boards.push({ x, y, bw, bh, nameH, gap })
  }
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
  return { desktop: false, head, bar, keyH, keyGap, kb, keyboardX: 0, keyboardW: w, boards }
}

// Five columns have four gaps and six rows have five. Derive both dimensions
// from a single tile size so taller windows never stretch the letters.
function squareGrid(width, height, nameH, gap) {
  const tile = Math.floor(Math.min((width - 4 * gap) / 5, (height - nameH - 5 * gap) / 6))
  const bw = 5 * tile + 4 * gap
  const bh = nameH + 6 * tile + 5 * gap
  return { bw, bh, nameH, gap }
}

// On short screens put the keyboard beside the board. Use the space above
// the keys for one or two rows of opponents, whichever gives larger tiles.
function landscapeLayout(w, h, n) {
  const compact = h < 420
  const head = compact ? 44 : 52
  const bar = compact ? 42 : 48
  const pad = Math.round(h * 0.02)
  const keyH = Math.min(48, Math.max(35, Math.round(h * 0.094)))
  const keyGap = compact ? 4 : 5
  const keyboardW = Math.min(590, Math.max(320, Math.round(w * 0.61)))
  const keyboardX = w - pad - keyboardW
  const top = head + pad
  const bottom = h - pad
  const main = squareGrid(keyboardX - 2 * pad, bottom - top, compact ? 26 : 34, compact ? 4 : 6)
  main.x = (keyboardX - main.bw) / 2
  main.y = (top + bottom - main.bh) / 2
  const boards = [main]
  const kb = bottom - 3 * keyH - 2 * keyGap
  const available = kb - bar - top - pad
  const result = { desktop: true, head, bar, keyH, keyGap, kb, keyboardX, keyboardW, boards }
  if (!n) return { ...result, kb: kb - (available + pad) / 2 }

  function fit(rows) {
    const cols = Math.ceil(n / rows)
    const width = Math.min(main.bw * 0.72, (keyboardW - pad) / cols - pad)
    const height = (available - (rows - 1) * pad) / rows
    const box = squareGrid(
      width,
      height,
      height < 82 ? 15 : height < 130 ? 20 : 26,
      height < 100 ? 1 : 2
    )
    return { rows, cols, box }
  }
  const single = fit(1)
  const double = n > 1 ? fit(2) : null
  const { rows, cols, box } = double && double.box.bw >= single.box.bw ? double : single
  const step = Math.min(keyboardW / cols, box.bw + Math.max(44, 3 * pad))
  const start = top + (available - rows * box.bh - (rows - 1) * pad) / 2
  for (let i = 0; i < n; i++) {
    const row = Math.floor(i / cols)
    const count = Math.min(cols, n - row * cols)
    const x = keyboardX + (keyboardW - box.bw) / 2 + ((i % cols) - (count - 1) / 2) * step
    boards.push({ ...box, nameW: step - 4, x, y: start + row * (box.bh + pad) })
  }
  return result
}

function desktopLayout(w, h, n) {
  // Tall tablets can span the keyboard across the whole room below the grids.
  const portrait = h > 1.08 * w || w < 600
  const head = Math.round(Math.min(78, Math.max(56, h * 0.08)))
  const bar = Math.round(Math.min(64, Math.max(48, h * 0.067)))
  const keyH = Math.round(Math.min(60, Math.max(36, h * 0.061)))
  const keyGap = w >= 920 ? 7 : 5
  const pad = Math.round(Math.min(w * 0.024, h * 0.024))
  const keyboardW = portrait
    ? Math.min(680, Math.round(w * 0.88))
    : Math.floor(Math.min(600, Math.max(440, h * 0.64), w * 0.56))
  const keysHeight = 3 * keyH + 2 * keyGap
  const top = head + pad
  const bottom = h - pad
  const nameH = h < 700 ? 34 : 42
  const gap = h < 750 ? 5 : 7
  const available = bottom - top - keysHeight - bar
  const mainWidth = portrait && n ? w * 0.52 : keyboardW * 0.85
  const main = squareGrid(mainWidth, available, nameH, gap)
  const spare = available - main.bh
  main.y = top + Math.floor(spare / 2)
  const kb = main.y + main.bh + bar

  // Center the pair in a duel. In larger rooms the local grid stays on
  // the centerline as new boards fill the left and right sides.
  const centerWidth = portrait ? main.bw : keyboardW
  const duelSpace = Math.min(w - centerWidth - 2 * pad, main.bw * 0.8 + pad)
  const cx = n === 1 ? (w - duelSpace) / 2 : w / 2
  main.x = cx - main.bw / 2
  const keyboardX = (portrait ? w / 2 : cx) - keyboardW / 2
  const boards = [main]
  const result = { desktop: true, head, bar, keyH, keyGap, kb, keyboardX, keyboardW, boards }
  if (!n) return result

  const count = Math.ceil(n / 2)
  const room = n === 1 ? duelSpace - pad : (w - centerWidth) / 2 - 2 * pad
  const sideBottom = portrait ? kb - bar : bottom
  const rowGap = portrait ? 12 : Math.min(20, Math.round((h - 180) * 0.025))
  const sideName = count > 3 || room < 120 ? 26 : 32
  const limit = n === 1 ? main.bw * 0.8 : main.bw * 0.62
  // Size both sides from the busier side. Compare one and two columns
  // using the actual spare height alongside the keyboard.
  function fit(columns) {
    const rows = Math.ceil(count / columns)
    const width = Math.min(limit, (room - (columns - 1) * rowGap) / columns)
    const height = (sideBottom - top - (rows - 1) * rowGap) / rows
    const gap = Math.max(2, Math.min(6, Math.round(Math.min(width, height * 0.8) * 0.024)))
    return squareGrid(width, height, sideName, gap)
  }
  const single = fit(1)
  const double = count > 2 ? fit(2) : null
  const columns = double && double.bw > single.bw ? 2 : 1
  const side = columns === 2 ? double : single
  const span = columns * side.bw + (columns - 1) * rowGap
  const offset = centerWidth / 2 + span / 2 + Math.min(80, pad + (room - span) / 2)
  for (let i = 0; i < n; i++) {
    const left = n > 1 && i % 2 === 0
    const total = left ? count : n === 1 ? 1 : n - count
    const position = Math.floor(i / 2)
    const row = Math.floor(position / columns)
    const rowCount = Math.ceil(total / columns)
    const inRow = Math.min(columns, total - row * columns)
    const stack = rowCount * side.bh + (rowCount - 1) * rowGap
    const start = Math.max(top, Math.min(sideBottom - stack, main.y + (main.bh - stack) / 2))
    const center = cx + (left ? -offset : offset)
    const x = center - side.bw / 2 + ((position % columns) - (inRow - 1) / 2) * (side.bw + rowGap)
    boards.push({ ...side, x, y: start + row * (side.bh + rowGap) })
  }
  return result
}
