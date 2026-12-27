// Temporary maintenance operation. Only two pre-authorized, expiring
// request bodies can run, one for inspection and one for consolidation.
export async function authorize(request, now) {
  if (request.method !== 'POST' || Number(request.headers.get('content-length')) > 256) return
  const raw = await request.text()
  if (raw.length > 256) return
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw))
  const hash = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
  if (
    ![
      'd97a92e58bd4c4f70ed79b9170fe36d8f45f48764eded84d48a4591c66e502ff',
      '49cb737fa9920b30acdfb93d43a872b3bda185de5ff9c13814ed3f2d92dbf8b2',
    ].includes(hash)
  )
    return
  const { room, name, commit, until } = JSON.parse(raw)
  if (now < until) return { room, name, commit }
}

export function consolidate(s, name, commit) {
  const matches = (p) => p.name.trim().toLowerCase() === name
  const current = s.players.filter(matches)
  const rows = (s.standings ?? []).filter(matches)
  const info = {
    seats: current.length,
    rows: rows.map((row) => ({ ...row, current: row.id === current[0]?.id })),
  }
  if (!commit || current.length !== 1 || current[0].connection.state !== 'online') return info
  const [player] = current
  const old = rows.filter((r) => r.id !== player.id)
  if (old.length !== 1 || s.players.some((p) => p.id === old[0].id)) return info
  const total = { ...old[0], id: player.id, name: player.name }
  const existing = rows.find((r) => r.id === player.id)
  if (existing) {
    for (const field of ['wins', 'played', 'solved', 'guesses']) total[field] += existing[field]
  }
  if (total.played > s.game || total.solved > total.played || total.wins > total.solved) return info
  s.standings = s.standings.filter((row) => !rows.includes(row))
  s.standings.push(total)
  return { ...info, total }
}
