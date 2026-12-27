import { test, expect } from '@playwright/test'

const button = (page, name) => page.getByRole('button', { name, exact: true })
async function guess(page, word) {
  await expect(button(page, 'Enter')).toBeEnabled()
  await page.keyboard.type(word)
  await button(page, 'Enter').tap()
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
    await button(page, 'Settings').tap()
    await expect(page.locator('#seconds')).toHaveValue('60')
    await button(page, 'Done').tap()

    await guest.goto('/wordherd')
    await guest.locator('#name').fill('Gold')
    await guest.locator('#code').fill(code)
    await guest.locator('#code').press('Enter')
    await expect(guest).toHaveURL(invite)
    await expect(page.locator('#summary')).toContainText('Gold')
    await guess(page, 'AAHED')
    await expect(page.locator('#live')).toContainText('Waiting for Gold')
    await guest.goto('about:blank')
    const remove = page.getByRole('button', { name: /Remove disconnected player Gold.*Away/ })
    await expect(remove).toHaveCount(0)
    await expect(remove).toBeVisible({ timeout: 20000 })
    await guest.goto(invite)
    await expect(guest.locator('#game')).toBeVisible()
    await guess(guest, 'AALII')
    for (let row = 1; row < 6; row++) {
      await guess(page, 'AAHED')
      await guess(guest, 'AALII')
    }
    for (const p of [page, guest]) {
      await expect(button(p, 'Next game')).toBeVisible()
      await expect(p.locator('#game > svg text').filter({ hasText: '🥇' })).toHaveCount(2)
      await button(p, 'Scoreboard').tap()
      await expect(p.locator('#scores tbody tr')).toHaveCount(2)
      await expect(p.locator('#scores tbody tr td:last-child')).toHaveText(['7.00', '7.00'])
      await expect(p.locator('#scores tbody tr td:first-child')).toHaveText(['1', '1'])
      await expect(p.locator('#scores tbody tr td:nth-child(2)')).toHaveText(['Blue 🥇', 'Gold 🥇'])
      await button(p, 'Done').tap()
      await expect(p.locator('#summary')).toContainText('Gold')
    }
    await button(page, 'Scoreboard').tap()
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
    await button(page, 'Scoreboard').tap()
    await expect(page.locator('#scores tbody tr td:last-child')).toHaveText(['7.00', '7.00'])
    await expect(page.locator('#scores')).toBeVisible()
    expect(errors).toEqual([])
  } finally {
    await guest.close()
  }
})
