import { test, expect, devices } from '@playwright/test'

const button = (page, name) => page.getByRole('button', { name, exact: true })
async function guess(page, word) {
  await expect(button(page, 'Enter')).toBeEnabled()
  await page.keyboard.type(word)
  await button(page, 'Enter').tap()
}

async function pinchBoard(page) {
  const session = await page.context().newCDPSession(page)
  const touch = (type, spread) =>
    session.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: spread
        ? [
            { x: 195 - spread, y: 260, id: 1 },
            { x: 195 + spread, y: 260, id: 2 },
          ]
        : [],
    })
  try {
    await touch('touchStart', 25)
    for (const spread of [40, 65, 90, 120, 150]) await touch('touchMove', spread)
    await touch('touchEnd')
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    )
    expect(await page.evaluate(() => visualViewport.scale)).toBeCloseTo(1)
    const cancelled = await page
      .locator('#game')
      .evaluate(
        (el) => !el.dispatchEvent(new Event('gesturestart', { bubbles: true, cancelable: true }))
      )
    expect(cancelled).toBe(true)
  } finally {
    await session.detach()
  }
}

test('two mobile players join, reconnect, finish, and start a rematch', async ({
  page,
  browser,
  baseURL,
}) => {
  test.setTimeout(45000)
  const errors = []
  const guest = await browser.newPage({
    baseURL,
    viewport: { width: 375, height: 667 },
    hasTouch: true,
    isMobile: true,
  })
  for (const p of [page, guest]) p.on('pageerror', (e) => errors.push(e.message))
  try {
    await page.goto('/wordherd')
    const box = await page.locator('#entry').boundingBox()
    expect(Math.abs(box.x * 2 + box.width - 390)).toBeLessThan(1)
    await page.locator('#name').fill('Blue')
    await button(page, 'Create a game').tap()
    await expect(page).toHaveURL(/\/wordherd\/j\/[a-z]{4}$/)
    const invite = page.url()
    const code = invite.slice(-4)
    await pinchBoard(page)
    await button(page, 'Settings').tap()
    await expect(page.getByRole('switch', { name: /^On rails/ })).toBeVisible()
    await expect(page.locator('#seconds')).toHaveValue('60')
    await button(page, 'Done').tap()

    await guest.goto('/wordherd')
    await guest.locator('#name').fill('Gold')
    await guest.locator('#code').fill(code)
    await guest.locator('#code').press('Enter')
    await expect(guest).toHaveURL(invite)
    await expect(page.locator('#summary')).toContainText('Gold')
    for (const p of [page, guest]) {
      await p.evaluate(() => {
        window.misses = []
        document.addEventListener('animationstart', (event) => {
          if (event.animationName === 'miss')
            window.misses.push(event.target.parentNode.textContent)
        })
      })
    }
    await guess(page, 'ZZZZZ')
    await expect(page.locator('#live')).toContainText('Word not in list')
    await expect.poll(() => page.evaluate(() => window.misses)).toContain('ZZZZZ')
    await button(page, 'Clear').tap()
    await guess(page, 'AAHED')
    await expect(page.locator('#live')).toContainText('Waiting for Gold')
    await expect(page.locator('.miss')).toHaveCount(0)
    expect(await page.evaluate(() => window.misses)).not.toContain('AAHED')
    expect(await guest.evaluate(() => window.misses)).toEqual([])
    await expect(guest.locator('#timer')).toBeEmpty()
    const a = button(guest, 'A')
    await a.tap()
    await a.tap()
    await expect(guest.locator('#live')).toContainText('Current guess A A')
    expect(await guest.evaluate(() => visualViewport.scale)).toBeCloseTo(1)
    await button(guest, 'React').tap()
    const choices = guest.locator('#choices button')
    await expect(choices).toHaveText(['👏', '😂', '😮', '🐑', '🧠', '💀', '🔥', '⏰'])
    const grid = await choices.evaluateAll((buttons) =>
      buttons.map((b) => [b.offsetLeft, b.offsetTop])
    )
    expect(new Set(grid.map(([x]) => x)).size).toBe(4)
    expect(new Set(grid.map(([, y]) => y)).size).toBe(2)
    await button(guest, 'Hurry up!').tap()
    await expect(page.locator('.reaction')).toHaveText('⏰')
    await expect(guest.locator('#live')).toContainText('Current guess A A')
    await expect(guest.locator('#summary')).not.toContainText('AAHED')
    await button(guest, 'Clear').tap()
    await guest.goto('about:blank')
    const remove = page.getByRole('button', { name: /Remove disconnected player Gold.*Away/ })
    await expect(remove).toHaveCount(0)
    await expect(remove).toBeVisible({ timeout: 20000 })
    const sleepingSheep = page.locator('#board-art use[href="#sleeping-sheep"]')
    await expect(sleepingSheep).toBeVisible()
    await expect(sleepingSheep).toHaveCSS('fill', 'rgb(255, 236, 128)')
    await guest.goto(invite)
    await expect(guest.locator('#game')).toBeVisible()
    await guess(guest, 'AALII')
    await expect(button(guest, 'Enter')).toBeEnabled()
    await expect(guest.locator('.miss')).toHaveCount(0)
    for (let row = 1; row < 6; row++) {
      await guess(page, 'AAHED')
      if (row === 1) {
        await expect(guest.locator('.timer-warning')).toHaveText('1 Minute Warning')
        await expect(page.locator('.timer-warning')).toHaveCount(0)
        await button(page, 'Settings').tap()
        await page.locator('#seconds').selectOption('10')
        await expect(guest.locator('#seconds')).toHaveValue('10')
        await button(page, 'Done').tap()
      }
      if (row === 2) {
        await expect(guest.locator('.timer-warning')).toHaveText('10 Second Warning')
        expect(await guest.locator('.timer-warning').boundingBox()).toEqual({
          x: 0,
          y: 0,
          ...guest.viewportSize(),
        })
        const clock = guest.locator('.clock-urgent > rect')
        await expect(clock).toHaveCSS('animation-name', 'clock-pulse')
        await guest.emulateMedia({ reducedMotion: 'reduce' })
        await expect(clock).toHaveCSS('animation-name', 'none')
      }
      await guess(guest, 'AALII')
      await expect(guest.locator('.timer-warning')).toHaveCount(0)
    }
    for (const p of [page, guest]) {
      await expect(button(p, 'Next game')).toBeVisible()
      await expect(p.locator('#live')).toContainText(/after (AAHED|AALII)/)
      await expect(p.locator('#game > svg text').filter({ hasText: '🥇' })).toHaveCount(2)
      await button(p, 'Leaderboard').tap()
      await expect(p.locator('#scores tbody tr')).toHaveCount(2)
      await expect(p.locator('#scores tbody tr td:last-child')).toHaveText(['7.00', '7.00'])
      await expect(p.locator('#scores tbody tr td:first-child')).toHaveText(['1', '1'])
      await expect(p.locator('#scores tbody tr td:nth-child(2)')).toHaveText(['Blue 🥇', 'Gold 🥇'])
      await button(p, 'Done').tap()
      await expect(p.locator('#summary')).toContainText('Gold')
    }
    await button(page, 'Leaderboard').tap()
    await button(guest, 'Next game').tap()
    for (const p of [page, guest]) {
      await expect(button(p, 'Next game')).toHaveCount(0)
      await expect(p.locator('#scores')).toBeHidden()
      await expect(button(p, 'Enter')).toBeEnabled()
      await expect(p.locator('#summary')).toContainText(/correct|absent|misplaced/)
      await expect(p).toHaveURL(invite)
    }
    await page.reload()
    await expect(page.locator('#game > svg text').filter({ hasText: '🥇' })).toHaveCount(2)
    await button(page, 'Leaderboard').tap()
    await expect(page.locator('#scores tbody tr td:last-child')).toHaveText(['7.00', '7.00'])
    await expect(page.locator('#scores')).toBeVisible()
    await button(page, 'Done').tap()
    await button(guest, 'Rename Gold').tap()
    await guest.locator('#new-name').fill('Blue')
    await guest.locator('#new-name').press('Enter')
    await expect(guest.locator('#rename-error')).toContainText('taken')
    await guest.locator('#new-name').fill('Mint')
    await guest.locator('#new-name').blur()
    await expect(guest.locator('#new-name')).toBeHidden()
    await expect(page.locator('#summary')).toContainText('Mint')
    await button(page, 'Leaderboard').tap()
    const activeScores = page.locator('#scores tbody tr')
    await expect(activeScores).toHaveCount(2)
    await button(guest, 'Settings').tap()
    await button(guest, 'Leave room').tap()
    await expect(guest).toHaveURL(/\/wordherd$/)
    await expect(page.locator('#summary')).not.toContainText('Mint')
    await expect(activeScores).toHaveCount(1)
    await expect(activeScores).toContainText('Blue')
    await guest.goto(invite)
    await expect(guest.locator('#name')).toHaveValue('Mint')
    await button(guest, 'Join').tap()
    await expect(activeScores).toHaveCount(2)
    await expect(activeScores.filter({ hasText: 'Mint' })).toContainText('7.00')
    await button(guest, 'Leaderboard').tap()
    await expect(guest.locator('#scores tbody tr')).toHaveCount(2)
    const seat = guest.locator('#scores tr[aria-current]')
    await expect(seat).toContainText('Mint')
    await expect(seat.locator('td:last-child')).toHaveText('7.00')
    expect(errors).toEqual([])
  } finally {
    await guest.close()
  }
})

test('tapping outside each dialog dismisses it without typing or leaving a focus ring', async ({
  page,
  browser,
}) => {
  await page.goto('/wordherd')
  await page.locator('#name').fill('Blue')
  await button(page, 'Create a game').tap()
  await expect(page).toHaveURL(/\/wordherd\/j\/[a-z]{4}$/)
  // Reactions only appear when there is someone to send them to.
  const guest = await browser.newPage()
  await guest.goto(page.url())
  await guest.locator('#name').fill('Gold')
  await button(guest, 'Join').click()
  await expect(button(page, 'React')).toBeVisible()
  const key = await button(page, 'Z').boundingBox()
  for (const action of ['React', 'Settings', 'Leaderboard']) {
    await button(page, action).tap()
    const panel = page.getByRole('dialog')
    const close = panel.locator('.plain')
    await expect(close).toHaveCSS('outline-style', 'none')
    await expect(close).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    await panel.tap({ position: { x: 9, y: 36 } })
    await expect(panel).toBeVisible()
    await page.touchscreen.tap(key.x + key.width / 2, key.y + key.height / 2)
    await expect(panel).toHaveCount(0)
    await expect(page.locator('#live')).not.toContainText('Current guess')
  }
  await button(page, 'Rename Blue').tap()
  const editor = page.getByRole('textbox', { name: 'Your name' })
  await expect(editor).toBeFocused()
  await expect(editor).toHaveValue('Blue')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.keyboard.type('Unsaved')
  await expect(editor).toHaveValue('Unsaved')
  await editor.press('Escape')
  await expect(editor).toBeHidden()
  await expect(button(page, 'Rename Blue')).toBeVisible()
  await expect(page.locator('#live')).not.toContainText('Current guess')
  await button(page, 'React').tap()
  await button(page, 'Applause').focus()
  await page.keyboard.press('Shift+Tab')
  const cancel = button(page, 'Cancel')
  await expect(cancel).toBeFocused()
  await expect(cancel).toHaveCSS('outline-style', 'none')
  await expect(cancel).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await guest.close()
})

test('Enter saves the name once, then submits the preserved guess', async ({ page, browser }) => {
  await page.goto('/wordherd')
  await page.locator('#name').fill('Blue')
  await button(page, 'Create a game').tap()
  await expect(page).toHaveURL(/\/wordherd\/j\/[a-z]{4}$/)
  const guest = await browser.newPage()
  try {
    await guest.goto(page.url())
    await guest.locator('#name').fill('Gold')
    await button(guest, 'Join').click()
    await expect(button(guest, 'Rename Gold')).toBeVisible()
    await guest.keyboard.type('AAHED')
    await button(guest, 'Rename Gold').click()
    await guest.locator('#new-name').fill('Mint')
    await guest.keyboard.press('Enter')
    await expect(button(guest, 'Rename Mint')).toBeVisible()
    await expect(guest.locator('#live')).toContainText('Current guess A A H E D')
    await guest.keyboard.press('Enter')
    await expect(guest.locator('#live')).toContainText('Waiting for Blue')

    // Clicking a game key to finish editing must not make Enter repeat that key.
    await page.keyboard.type('AALI')
    await button(page, 'Rename Blue').click()
    await page.locator('#new-name').fill('Sky')
    await button(page, 'I').click()
    await expect(button(page, 'Rename Sky')).toBeVisible()
    await expect(page.locator('#live')).toContainText('Current guess A A L I I')
    await page.keyboard.press('Enter')
    await expect(page.locator('#summary')).toContainText(/correct|absent|misplaced/)
  } finally {
    await guest.close()
  }
})

test('inactivity countdown appears with a minute remaining without a room message', async ({
  page,
  browser,
}) => {
  await page.clock.install()
  await page.goto('/wordherd')
  await page.locator('#name').fill('Blue')
  await button(page, 'Create a game').tap()
  await expect(page).toHaveURL(/\/wordherd\/j\/[a-z]{4}$/)
  const guest = await browser.newPage()
  try {
    await guest.goto(page.url())
    await guest.locator('#name').fill('Gold')
    await button(guest, 'Join').click()
    await button(guest, 'Settings').click()
    await expect(guest.locator('#idleSeconds')).toBeDisabled()
    await button(page, 'Settings').tap()
    const idle = page.getByLabel('Inactivity timer')
    await expect(idle).toHaveValue('120')
    await idle.selectOption('90')
    await expect(guest.locator('#idleSeconds')).toHaveValue('90')
    await expect(guest.locator('#seconds')).toHaveValue('60')
    await button(page, 'Done').tap()
    await button(guest, 'Done').click()
    const sheep = await page.locator('.sheep-mark').elementHandle()
    await expect(page.locator('.sheep-mark')).toBeVisible()
    await guess(page, 'AAHED')
    await guest.keyboard.type('AALII')
    await button(guest, 'Enter').click()
    await expect(page.locator('#summary')).toContainText(/correct|absent|misplaced/)
    await expect(page.locator('#timer')).toBeEmpty()
    const warning = page.locator('.timer-warning')
    await expect(warning).toHaveCount(0)
    await page.clock.fastForward(31000)
    await expect(page.locator('#timer')).toContainText(/5[0-9] seconds left/)
    await expect(warning).toHaveText('1 Minute Warning')
    await expect(warning.locator('svg')).toBeVisible()
    expect(await warning.boundingBox()).toEqual({ x: 0, y: 0, ...page.viewportSize() })
    await expect(warning).toHaveCSS('pointer-events', 'none')
    await expect(warning).toHaveCSS('animation-duration', '1s')
    const banner = await warning.elementHandle()
    await page.keyboard.type('A')
    expect(
      await banner.evaluate((node) => node.isConnected && node.scrollWidth <= node.clientWidth)
    ).toBe(true)
    await page.clock.fastForward(1050)
    await expect(warning).toHaveCount(0)
    // Check the original node after typing, a room update and a countdown tick.
    expect(
      await sheep.evaluate((node) => node.isConnected && node.getBoundingClientRect().width > 20)
    ).toBe(true)
  } finally {
    await guest.close()
  }
})

test('system colors and installation from a room invite', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto('/wordherd/j/herd')
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(246, 248, 251)')
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(16, 18, 22)')
  const favicon = await page.locator('link[rel="icon"]').getAttribute('href')
  expect(favicon).toBe('/wordherd/favicon.png')
  expect((await page.request.get(favicon)).ok()).toBeTruthy()
  const url = await page.locator('link[rel="manifest"]').getAttribute('href')
  const manifest = await (await page.request.get(url)).json()
  expect(manifest.start_url).toBe('/wordherd')
  expect(manifest.display).toBe('standalone')
  for (const icon of manifest.icons) expect((await page.request.get(icon.src)).ok()).toBeTruthy()
  await expect
    .poll(() =>
      page.evaluate(
        async () => (await navigator.serviceWorker.getRegistration('/wordherd'))?.active?.state
      )
    )
    .toBe('activated')
})

test('a confirmed solve celebrates once, reactions follow the sender and reconnecting persists', async ({
  page,
}) => {
  await page.clock.install()
  const players = ['Blue', 'Mint', 'Gold'].map((name) => ({
    name,
    id: name,
    solved: false,
    words: ['STONE'],
    rows: ['nnngg'],
    pending: '',
  }))
  let socket
  let pings = 0
  const snapshot = (extra = {}) =>
    socket.send(
      JSON.stringify({
        players,
        serverNow: Date.now(),
        game: 1,
        round: 1,
        room: 'HERD',
        seconds: 60,
        stage: 'playing',
        ...extra,
      })
    )
  await page.addInitScript(() => {
    window.buzzes = 0
    Object.defineProperty(navigator, 'vibrate', {
      value: () => {
        window.buzzes++
        return true
      },
    })
  })
  await page.routeWebSocket('**/api/room/HERD', (ws) => {
    ws.onMessage((raw) => {
      if (raw === 'ping') {
        pings++
        return ws.send('pong')
      }
      const m = JSON.parse(raw)
      if (m.type === 'join') {
        const initial = !socket
        socket = ws
        if (initial) snapshot()
      }
      if (m.type === 'guess' && m.hard && m.word === 'PLANT')
        ws.send(
          JSON.stringify({ action: 'guess', invalidGuess: 'clue', error: 'Keep E in slot 5' })
        )
      if (m.type === 'reaction') ws.send(JSON.stringify({ ...m, id: 'Blue' }))
    })
  })
  await page.goto('/wordherd/j/herd')
  await page.locator('#name').fill('Blue')
  await button(page, 'Join').tap()
  await expect(page.locator('#game')).toBeVisible()
  await expect(button(page, 'React')).toBeVisible()
  await button(page, 'Settings').tap()
  await page.locator('#hard').check()
  await button(page, 'Done').tap()
  await guess(page, 'PLANT')
  await expect(page.locator('.clue-toast')).toHaveText('Keep E in slot 5')
  await expect(page.locator('.miss rect')).toHaveCount(5)
  await expect(page.locator('#live')).toContainText('Current guess P L A N T')
  await button(page, 'Clear').tap()
  await expect(page.locator('.clue-toast')).toHaveCount(0)
  await guess(page, 'CRANE')
  expect(await page.evaluate(() => window.buzzes)).toEqual(0)
  Object.assign(players[0], { solved: true, words: ['STONE', 'CRANE'], rows: ['nnngg', 'ggggg'] })
  snapshot()
  await expect(page.locator('#live')).toContainText('GOD MODE')
  await expect(page.locator('.miss')).toHaveCount(0)
  await expect(page.locator('.got-it')).toHaveCount(0)
  await button(page, 'View board for Mint').tap()
  Object.assign(players[1], { solved: true, words: ['STONE', 'CRANE'], rows: ['nnngg', 'ggggg'] })
  snapshot()
  await expect(page.locator('.got-it')).toHaveText('IN 2! 🔥')
  await expect(page.locator('.got-it')).toHaveAttribute('aria-label', 'Mint solved in 2 guesses!')
  await button(page, 'React').tap()
  await button(page, 'Applause').tap()
  await expect(page.locator('.reaction')).toHaveText('👏')
  const first = socket
  await first.close({ code: 1001 })
  await expect(page.locator('#live')).toContainText('Reconnecting')
  await page.waitForTimeout(2800)
  await expect(page.locator('#live')).toContainText('Reconnecting')
  await expect(page.locator('.reaction')).toHaveCount(0)
  expect(socket !== first).toBe(true)
  snapshot()
  await expect(page.locator('#live')).toContainText('GOD MODE')
  Object.assign(players[2], {
    solved: true,
    words: ['STONE', 'SLATE', 'CRANE'],
    rows: ['nnngg', 'nngng', 'ggggg'],
  })
  const standings = players.map(({ id, name }, i) => ({
    id,
    name,
    played: 3,
    solved: 3,
    guesses: i + 8,
    wins: i === 2 ? 0 : 3,
    streak: i === 2 ? 0 : 3,
    previousRank: [3, 1, 2][i],
  }))
  const result = {
    stage: 'over',
    round: 3,
    answer: 'CRANE',
    photoFinish: { count: 2, guesses: 2 },
    recap: {
      openings: { Blue: 8, Mint: 8, Gold: 8 },
      best: ['Blue', 'Mint'].map((id) => ({ id, word: 'CRANE', bits: 3 })),
      worst: [{ id: 'Gold', word: 'SLATE', bits: 1 }],
    },
    standings,
  }
  snapshot(result)
  await expect(page.locator('.got-it')).toHaveText('IN 3! 🎯')
  await expect(page.locator('.winner-banner')).toHaveText('🏆 Blue and Mint won!')
  await expect(page.locator('.same-brain')).toContainText('👯‍♂️ Same Brain!')
  await expect(page.locator('.same-brain small')).toHaveText('Blue and Mint')
  await expect(page.locator('.big-move')).toContainText('🚀 Big Move!')
  await expect(page.locator('.big-move small')).toHaveText('Blue ▲2')
  await expect(page.locator('.guess-awards')).toContainText('Best · Blue and Mint · CRANE 🎯')
  await expect(page.locator('.guess-awards')).toContainText('Worst · Gold · SLATE · 1.00 bits')
  await expect(page.locator('#live')).toContainText('Very easy · 8 left after STONE')
  await expect(page.locator('#board text').filter({ hasText: '🔥' })).toHaveCount(2)
  const boxes = await page
    .locator('.game-results > span')
    .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().toJSON()))
  for (const [i, box] of boxes.entries()) {
    expect(box.left).toBeGreaterThanOrEqual(0)
    expect(box.right).toBeLessThanOrEqual(390)
    expect(box.top).toBeGreaterThanOrEqual(i ? boxes[i - 1].bottom : 0)
    expect(box.bottom).toBeLessThan(664)
  }
  await expect(page.locator('#game')).not.toContainText('Photo finish')
  // Advance one heartbeat at a time so the room stays connected for rematches.
  for (let i = 0; i < 4; i++) {
    const previous = pings
    await page.clock.fastForward(15000)
    await expect.poll(() => pings).toBeGreaterThan(previous)
  }
  await expect(page.locator('.game-results')).toHaveCSS('opacity', '1')
  await page.locator('.same-brain small').tap()
  await expect(page.locator('.game-results')).toHaveCount(0)
  snapshot(result)
  await button(page, 'Leaderboard').tap()
  await expect(page.locator('.game-results')).toHaveCount(0)
  expect(await page.evaluate(() => window.buzzes)).toBe(1)
  await expect(page.locator('#scores tbody')).toContainText('Blue 🥇🔥')
  await expect(page.locator('#second-guesses')).toContainText('Mint · CRANE')
  await button(page, 'Done').tap()

  // The winner solved before the final player, so this must work even
  // when the winner's own board doesn't change on the last update.
  for (const [game, winner, text] of [
    [2, 0, '🏆 You won!'],
    [3, 1, '🏆 Mint won!'],
  ]) {
    const boards = players
      .slice(0, 2)
      .map((p, i) =>
        i === winner ? p : { ...p, solved: false, words: ['STONE'], rows: ['nnngg'] }
      )
    snapshot({ game, players: boards, round: 2 })
    await expect(button(page, 'Next game')).toHaveCount(0)
    await expect(page.locator('.winner-banner')).toHaveCount(0)
    const loser = 1 - winner
    boards[loser] = { ...players[2], id: boards[loser].id, name: boards[loser].name }
    snapshot({ game, players: boards, stage: 'over', round: 3, answer: 'CRANE' })
    await expect(page.locator('.winner-banner')).toHaveText(text)
  }
})

test('installed iPhone layout keeps a solid top edge and fits eleven players', async ({ page }) => {
  const players = Array.from({ length: 11 }, (_, i) => ({
    id: String(i),
    name: 'Player ' + i,
    words: [],
    rows: [],
    pending: '',
    solved: false,
  }))
  let snapshot
  await page.routeWebSocket('**/api/room/HERD', (ws) => {
    snapshot = () =>
      ws.send(
        JSON.stringify({
          game: 1,
          room: 'HERD',
          round: 0,
          stage: 'playing',
          seconds: 60,
          serverNow: Date.now(),
          players,
        })
      )
    ws.onMessage(snapshot)
  })
  await page.goto('/wordherd/j/herd')
  const edge = page.locator('.status-edge')
  await expect(edge).toBeHidden()
  // Enable the real standalone stylesheet in this browser tab.
  await page.evaluate(() => {
    const sheet = document.querySelector('link[rel="stylesheet"]').sheet
    const rule = [...sheet.cssRules].find((r) =>
      r.media?.mediaText.includes('display-mode: standalone')
    )
    rule.media.mediaText = 'screen'
  })
  await page.locator('#name').fill('Player 0')
  await button(page, 'Join').tap()
  await expect(button(page, 'Settings')).toBeVisible()
  for (const [width, height] of [
    [382, 580],
    [678, 340],
    [594, 368],
    [669, 825],
    [951, 543],
    [834, 1194],
    [1194, 834],
    [512, 960],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height })
    await expect.poll(async () => (await page.locator('#game').boundingBox()).width).toBe(width)
    const label = button(page, 'Leaderboard').getByText('Leaderboard', { exact: true })
    await expect(label).toBeVisible({ visible: width >= 720 })
    await expect
      .poll(async () => {
        const key = await button(page, 'Enter').boundingBox()
        return key.y + key.height
      })
      .toBeLessThanOrEqual(height)
    await button(page, 'A').tap()
    await expect(page.locator('#live')).toContainText('Current guess A')
    await button(page, 'Clear').tap()
  }
  for (const [height, inset, expected] of [
    [844, 47, 79],
    [797, 0, 12],
  ]) {
    await page.setViewportSize({ width: 390, height })
    await page.evaluate((top) => {
      document.documentElement.style.setProperty('--app-top', top + 'px')
      document.body.style.paddingBottom = '34px'
    }, inset)
    await expect(edge).toHaveCSS('position', 'fixed')
    expect(await edge.boundingBox()).toEqual({ x: 0, y: 0, width: 390, height: expected })
    await expect(edge).toHaveCSS(
      'background-color',
      await page.locator('body').evaluate((el) => getComputedStyle(el).backgroundColor)
    )
    await expect.poll(async () => (await button(page, 'Settings').boundingBox()).y).toBe(expected)
    await expect
      .poll(async () => {
        const key = await button(page, 'Enter').boundingBox()
        return key.y + key.height
      })
      .toBeLessThanOrEqual(height - 34)
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(height)
  }
  await button(page, 'Leaderboard').tap()
  await expect(page.locator('#scores')).toBeVisible()
  await page.locator('#scores').press('Escape')
  for (const player of players.slice(1)) Object.assign(player, { solved: true, rows: ['ggggg'] })
  snapshot()
  const badges = page.locator('.got-it')
  await expect(badges).toHaveCount(10)
  expect(
    await badges.evaluateAll((nodes) =>
      nodes.every((node) => {
        const { left, right } = node.getBoundingClientRect()
        return left >= 0 && right <= innerWidth
      })
    )
  ).toBe(true)
})

test('desktop and split windows reflow live rooms without moving input off the main board', async ({
  browser,
  baseURL,
}) => {
  const page = await browser.newPage({
    ...devices['Desktop Chrome'],
    baseURL,
    viewport: { width: 1440, height: 900 },
  })
  try {
    const players = Array.from({ length: 11 }, (_, i) => ({
      id: String(i),
      name: i === 0 ? 'Blue' : 'Player ' + i,
      rows: [],
      words: [],
      solved: false,
      pending: '',
    }))
    let snapshot
    await page.routeWebSocket('**/api/room/HERD', (ws) => {
      snapshot = (n) =>
        ws.send(
          JSON.stringify({
            stage: 'playing',
            game: 1,
            round: 0,
            room: 'HERD',
            seconds: 60,
            serverNow: Date.now(),
            players: players.slice(0, n),
          })
        )
      ws.onMessage((raw) => {
        if (JSON.parse(raw).type === 'join') snapshot(3)
      })
    })
    await page.goto('/wordherd/j/herd')
    await page.locator('#name').fill('Blue')
    await button(page, 'Join').click()
    await expect(button(page, 'Rename Blue')).toBeVisible()
    const sheep = await page.locator('.sheep-mark').elementHandle()
    await page.keyboard.type('BA')
    for (const [width, height, count] of [
      [1440, 900, 3],
      [859, 907, 8],
      [859, 907, 11],
      [1720, 994, 11],
      [720, 660, 5],
    ]) {
      await page.setViewportSize({ width, height })
      snapshot(count)
      await expect(page.locator('#summary')).toContainText('Player ' + (count - 1) + '.')
      await expect
        .poll(async () => (await page.locator('#game').boundingBox()).width)
        .toBe(Math.min(width, 1440))
      const center = async (name) => {
        const box = await button(page, name).boundingBox()
        return box.x + box.width / 2
      }
      await expect.poll(async () => await center('Rename Blue')).toBeCloseTo(width / 2, 0)
      expect(((await center('Q')) + (await center('P'))) / 2).toBeCloseTo(width / 2, 0)
      expect(await center('Copy invitation link for HERD')).toBeCloseTo(width / 2, 0)
      const enter = await button(page, 'Enter').boundingBox()
      expect(enter.y + enter.height).toBeLessThanOrEqual(height)
      await expect(page.locator('#live')).toContainText('Current guess B A')
    }
    await expect.poll(async () => (await sheep.boundingBox())?.width ?? 0).toBeGreaterThan(28)
    expect(await page.evaluate(() => matchMedia('(hover: hover)').matches)).toBe(true)
    const transparent = 'rgba(0, 0, 0, 0)'
    const copy = button(page, 'Copy invitation link for HERD')
    await copy.hover()
    await expect(copy).toHaveCSS('background-color', transparent)
    const pill = await copy.evaluate((el) => {
      const style = getComputedStyle(el, '::after')
      return { height: style.height, background: style.backgroundColor }
    })
    expect(pill.height).toBe('38px')
    expect(pill.background).not.toBe(transparent)
    const ownName = page.locator('.my-name text')
    const ink = await ownName.evaluate((el) => getComputedStyle(el).fill)
    const rename = button(page, 'Rename Blue')
    await rename.hover()
    await expect(rename).toHaveCSS('background-color', transparent)
    await expect(ownName).not.toHaveCSS('fill', ink)
    for (const name of ['Leaderboard', 'Settings']) {
      const header = button(page, name)
      await expect(header.getByText(name, { exact: true })).toBeVisible()
      await page.mouse.move(0, 0)
      const face = header.locator('span').first()
      const rest = await face.evaluate((el) => getComputedStyle(el).boxShadow)
      await header.hover()
      await expect(header).toHaveCSS('background-color', transparent)
      await expect(face).not.toHaveCSS('box-shadow', rest)
      await header.click()
      await expect(page.getByRole('dialog', { name })).toBeVisible()
      await button(page, 'Done').click()
    }
    await button(page, 'L').click()
    await expect(page.locator('#live')).toContainText('Current guess B A L')
    Object.assign(players[0], { solved: true, words: ['BALMY'], rows: ['ggggg'] })
    snapshot(11)
    await button(page, 'View board for Player 5').click()
    await expect(page.locator('#summary')).toHaveText(/^Player 5\./)
    await page.setViewportSize({ width: 1440, height: 900 })
    await expect(page.locator('#summary')).toHaveText(/^Player 5\./)
    await page.getByRole('button', { name: 'Return to my board' }).first().click()
    await expect(page.locator('#summary')).toHaveText(/^Blue, you/)
  } finally {
    await page.close()
  }
})

test('notifications require a tap and reuse a subscription after rejoining', async ({ page }) => {
  // Use the real service worker, public key, room and sockets, with no external push provider.
  await page.addInitScript(() => {
    Object.defineProperty(window, 'Notification', {
      value: {
        get permission() {
          return localStorage.permission || 'default'
        },
        async requestPermission() {
          localStorage.prompts = Number(localStorage.prompts || 0) + 1
          return (localStorage.permission = 'granted')
        },
      },
    })
    const sub = {
      toJSON: () => ({
        endpoint: 'https://web.push.apple.com/example',
        keys: { auth: 'B'.repeat(22), p256dh: 'A'.repeat(87) },
      }),
      async unsubscribe() {
        delete localStorage.subscribed
        return true
      },
    }
    Object.defineProperty(ServiceWorkerRegistration.prototype, 'pushManager', {
      value: {
        async getSubscription() {
          return localStorage.subscribed ? sub : null
        },
        async subscribe(options) {
          if (!options.userVisibleOnly || !options.applicationServerKey) throw Error()
          localStorage.subscribed = 'yes'
          return sub
        },
      },
    })
  })
  await page.goto('/wordherd')
  await page.locator('#name').fill('Blue')
  await button(page, 'Create a game').tap()
  await button(page, 'Settings').tap()
  const toggle = page.getByRole('switch', { name: 'Notifications' })
  await expect(toggle).not.toBeChecked()
  expect(await page.evaluate(() => localStorage.prompts)).toBeUndefined()
  await toggle.tap()
  await expect(toggle).toBeEnabled()
  await expect(toggle).toBeChecked()
  await page.reload()
  await button(page, 'Settings').tap()
  await expect(toggle).toBeChecked()
  await expect(toggle).toBeEnabled()
  expect(await page.evaluate(() => localStorage.prompts)).toBe('1')
  await toggle.tap()
  await expect(toggle).toBeEnabled()
  await expect(toggle).not.toBeChecked()
  expect(await page.evaluate(() => localStorage.subscribed)).toBeUndefined()
})
