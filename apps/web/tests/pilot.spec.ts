import { randomBytes } from 'node:crypto'
import { expect, test } from '@playwright/test'

const origin = process.env.PAIRPREP_PILOT_TEST_ORIGIN
const signupCode = process.env.PAIRPREP_PILOT_TEST_SIGNUP_CODE

test('secure hosting preserves guest admission and lets a participant save to their account', async ({ browser }) => {
  test.skip(!origin, 'Requires the local HTTPS test stack.')
  const base = origin!
  const host = await browser.newContext({ ignoreHTTPSErrors: true })
  const guest = await browser.newContext({ ignoreHTTPSErrors: true })
  try {
    const otherOrigin = await host.request.post(`${base}/api/pairprep/signup`, {
      headers: { Origin: 'https://example.org' },
      data: { username: 'blocked-origin', password: 'pilot-test-password', pilotCode: signupCode },
    })
    expect(otherOrigin.status()).toBe(403)
    const credentials = { username: `pilot-${randomBytes(5).toString('hex')}`, password: 'pilot-test-password' }
    const hostPage = await host.newPage()
    const guestPage = await guest.newPage()
    await hostPage.goto(base)
    if (signupCode) {
      const closedSignup = await host.request.post(`${base}/api/pairprep/signup`, {
        headers: { Origin: base },
        data: credentials,
      })
      expect(closedSignup.status()).toBe(403)
      await hostPage.getByRole('button', { name: 'Create an account' }).click()
      await hostPage.getByLabel('Username').fill(credentials.username)
      await hostPage.getByLabel('Password').fill(credentials.password)
      await hostPage.getByLabel('Pilot signup code').fill(signupCode)
      await hostPage.getByRole('button', { name: 'Create account', exact: true }).click()
    } else {
      await expect(hostPage.getByLabel('Username')).toHaveCount(0)
    }
    await hostPage.getByRole('button', { name: 'Create practice room' }).click()
    await expect(hostPage.getByRole('button', { name: 'Copy invite link' })).toBeVisible()
    const roomUrl = new URL(hostPage.url())
    const roomApi = `${base}/api/pairprep${roomUrl.pathname}`
    const roomId = roomUrl.pathname.split('/').pop()!
    const ticket = await hostPage.evaluate(id => JSON.parse(sessionStorage.getItem(`pairprep-access:${id}`)!).ticket, roomId)
    expect((await host.request.get(`${roomApi}/runs?ticket=${ticket}`)).status()).toBe(403)
    const issued = await host.request.get(`${roomApi}/runs`, {
      headers: { 'X-PairPrep-Room-Ticket': ticket },
    })
    expect(issued.ok()).toBeTruthy()
    expect(issued.headers()['cache-control']).toContain('no-store')

    await hostPage.getByRole('button', { name: 'Choose a question' }).click()
    await hostPage.getByRole('button', { name: /^Two Sum/ }).click()
    await hostPage.getByLabel('Statement, examples, or constraints').fill('First unpublished interview prompt.')
    await hostPage.getByRole('button', { name: 'Present question' }).click()
    await expect(hostPage.getByText('First unpublished interview prompt.')).toBeVisible()

    const received: unknown[] = []
    guestPage.on('websocket', socket => {
      if (!socket.url().includes('/sync?')) return
      socket.on('framereceived', ({ payload }) => {
        received.push(typeof payload === 'string' ? JSON.parse(payload) : payload)
      })
    })
    const connected = guestPage.waitForEvent('websocket', socket => socket.url().includes('/sync?'))
    await guestPage.goto(roomUrl.href)
    await guestPage.getByLabel('Display name').fill('Pilot candidate')
    await guestPage.getByRole('button', { name: 'Join room' }).click()
    await expect(guestPage.getByRole('heading', { name: 'Waiting for the interviewer' })).toBeVisible()
    expect(received.length).toBeGreaterThan(0)
    for (const frame of received) expect(frame).toEqual({ type: 'waiting', ended: false })
    const waitingFrameCount = received.length

    await hostPage.getByRole('button', { name: 'Change question' }).click()
    await hostPage.getByLabel('Problem sheet').selectOption('NeetCode 150')
    await hostPage.getByRole('button', { name: /^Binary Search/ }).click()
    await hostPage.getByLabel('Statement, examples, or constraints').fill('The final interview prompt.')
    await hostPage.getByRole('button', { name: 'Present question' }).click()
    await expect.poll(() => received.length).toBeGreaterThan(waitingFrameCount)
    for (const frame of received) expect(frame).toEqual({ type: 'waiting', ended: false })
    await expect(guestPage.locator('.monaco-editor')).toHaveCount(0)
    const socketUrl = new URL((await connected).url())
    expect(socketUrl.protocol).toBe('wss:')
    expect(socketUrl.host).toBe(new URL(process.env.NEXT_PUBLIC_PAIRPREP_WS ?? `wss://${new URL(base).host}`).host)
    expect(socketUrl.searchParams.has('ticket')).toBe(false)
    expect(socketUrl.searchParams.get('ws_token')).toMatch(/^[a-f0-9]{64}$/)
    const reuseRejected = await guestPage.evaluate(url => new Promise<boolean>(resolve => {
      const socket = new WebSocket(url)
      const limit = setTimeout(() => { socket.close(); resolve(false) }, 4000)
      socket.onopen = () => { clearTimeout(limit); socket.close(); resolve(false) }
      socket.onerror = () => { clearTimeout(limit); resolve(true) }
    }), socketUrl.href)
    expect(reuseRejected).toBe(true)

    await hostPage.getByRole('button', { name: 'Admit Pilot candidate' }).click()
    await expect(guestPage.getByText('The final interview prompt.', { exact: true })).toBeVisible()
    await expect(guestPage.getByRole('link', { name: 'Open original problem' })).toHaveAttribute('href', /binary-search/)
    const draft = guestPage.locator('.monaco-editor .view-lines')
    await expect(draft).toContainText('def solve')
    await expect(guestPage.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible()
    await draft.locator('.view-line').first().click({ position: { x: 40, y: 8 } })
    await guestPage.keyboard.insertText('secureSync')
    await expect(hostPage.locator('.monaco-editor .view-lines')).toContainText('secureSync')
    await guestPage.reload()
    await expect(guestPage.locator('.monaco-editor .view-lines')).toContainText('secureSync')
    await hostPage.getByRole('button', { name: 'End interview', exact: true }).click()
    await hostPage.getByRole('button', { name: 'Confirm end interview' }).click()
    await expect(hostPage.getByTestId('final-code')).toContainText('secureSync')
    await expect(guestPage.getByTestId('final-code')).toContainText('secureSync')
    if (!signupCode) {
      expect((await host.cookies()).some(cookie => cookie.name === 'pairprep_session')).toBe(false)
      await hostPage.reload()
      await expect(hostPage.getByTestId('final-code')).toContainText('secureSync')
      await hostPage.getByRole('button', { name: 'Keep this session' }).click()
      await hostPage.getByLabel('Username').fill(credentials.username)
      await hostPage.getByLabel('Password').fill(credentials.password)
      await expect(hostPage.getByLabel('Pilot signup code')).toHaveCount(0)
      await hostPage.getByRole('button', { name: 'Create account', exact: true }).click()
      await expect(hostPage.getByText('Saved to your session history.')).toBeVisible()
      await hostPage.getByRole('link', { name: 'PairPrep' }).click()
      await expect(hostPage.getByRole('link', { name: /Binary Search/ })).toBeVisible()
    }
    const session = (await host.cookies()).find(cookie => cookie.name === 'pairprep_session')
    expect(session).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Strict' })
  } finally {
    await guest.close()
    await host.close()
  }
})
