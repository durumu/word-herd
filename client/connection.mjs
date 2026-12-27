// Only a room snapshot confirms membership. An open transport can still be
// rejected, or be replaced while the page is in the back/forward cache.
const transitions = {
  idle: { connect: 'connecting' },
  connecting: { open: 'joining', lost: 'retrying', hide: 'suspended' },
  joining: { accepted: 'online', lost: 'retrying', hide: 'suspended' },
  online: { lost: 'retrying', hide: 'suspended' },
  retrying: { connect: 'connecting', hide: 'suspended' },
  suspended: { connect: 'connecting' },
}
export class RoomConnection {
  state = 'idle'
  socket = null
  attempts = 0
  constructor({ url, join, receive, fail, retrying }) {
    this.url = url
    this.join = join
    this.receive = receive
    this.fail = fail
    this.retrying = retrying
  }
  move(event) {
    const next = transitions[this.state][event]
    if (!next) return false
    this.state = next
    return true
  }
  get online() {
    return this.state === 'online' && this.socket?.readyState === 1
  }
  send(message) {
    if (!this.online) return false
    this.socket.send(JSON.stringify(message))
    return true
  }
  connect() {
    if (!this.move('connect')) return
    const ws = (this.socket = new WebSocket(this.url))
    this.timer = setTimeout(() => this.lost(ws), 15000)
    ws.onopen = () => {
      if (this.socket !== ws || !this.move('open')) return
      ws.send(JSON.stringify(this.join()))
    }
    ws.onmessage = (e) => {
      if (this.socket !== ws) return
      this.lastSeen = Date.now()
      if (e.data === 'pong') return
      const msg = JSON.parse(e.data)
      const first = this.state === 'joining'
      if (first) {
        if (msg.error) return this.stop(msg.error)
        if (!Array.isArray(msg.players)) return
        this.move('accepted')
        this.attempts = 0
        clearTimeout(this.timer)
      }
      this.receive(msg, first)
    }
    ws.onclose = (e) => {
      if (this.socket !== ws) return
      if (e.code >= 4000) return this.stop(e.reason || 'Room closed.', e.code)
      this.lost(ws)
    }
  }
  heartbeat() {
    if (!this.online) return
    if (Date.now() - this.lastSeen > 45000) this.lost(this.socket)
    else this.socket.send('ping')
  }
  detach() {
    clearTimeout(this.timer)
    const ws = this.socket
    this.socket = null
    ws?.close()
  }
  lost(ws) {
    if (this.socket !== ws || !this.move('lost')) return
    this.detach()
    if (!this.join().resume && this.attempts >= 3) return this.stop('Could not connect. Try again.')
    this.retrying()
    this.timer = setTimeout(
      () => this.connect(),
      Math.min(6000, 500 * 2 ** this.attempts++) + Math.random() * 300
    )
  }
  suspend() {
    if (this.move('hide')) this.detach()
  }
  resume() {
    if (this.state === 'suspended') this.connect()
  }
  stop(reason, code) {
    this.state = 'idle'
    this.detach()
    if (reason) this.fail(reason, code)
  }
}
