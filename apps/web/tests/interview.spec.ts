import { expect, test, type Page } from '@playwright/test'
import { randomBytes } from 'node:crypto'

const marker = () => randomBytes(5).toString('hex')
const code = (page: Page) => page.locator('.monaco-editor .view-lines')

async function typeCode(page: Page, text: string) {
  await code(page).click({ position: { x: 40, y: 8 } })
  await page.keyboard.insertText(text)
}

async function signUp(page: Page, username: string) {
  await page.getByRole('button', { name: 'Sign up' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Username').fill(username)
  await dialog.getByLabel('Password').fill('local-e2e-password')
  await dialog.getByRole('button', { name: 'Create account', exact: true }).click()
  await expect(page.getByRole('heading', { name: `Welcome back, ${username}` })).toBeVisible()
}

test('two partners complete and keep a mock interview', async ({ browser }) => {
  const host = await browser.newPage()
  const guest = await browser.newPage()
  const name = marker()
  let closeCandidateSocket: (() => void) | undefined
  await guest.routeWebSocket(/\/sync\?/, socket => {
    socket.connectToServer()
    closeCandidateSocket = () => socket.close({ code: 1012, reason: 'rehearsal reconnect' })
  })
  await host.goto('/')
  await signUp(host, `host-${name}`)
  await host.getByRole('button', { name: 'Create interview room' }).click()
  await expect(host).toHaveURL(/\/rooms\//)

  // Join with the short code instead of the link.
  await host.getByRole('button', { name: 'Invite' }).click()
  const joinCode = (await host.getByLabel('Room code').textContent())!
  expect(joinCode).toMatch(/^[A-Z2-9]{3}-[A-Z2-9]{3}$/)
  await expect(host.getByRole('button', { name: 'Copy invite link' })).toBeVisible()
  await host.keyboard.press('Escape')
  await guest.goto('/')
  await guest.getByLabel('Room code').fill(joinCode.toLowerCase().replace('-', ''))
  await guest.getByRole('button', { name: 'Join', exact: true }).click()
  await expect(guest).toHaveURL(host.url())
  await guest.getByLabel('Display name').fill('Riley')
  await guest.getByRole('button', { name: 'Join room' }).click()
  await expect(guest.getByRole('heading', { name: 'Waiting for the interviewer' })).toBeVisible()
  await expect(code(guest)).toHaveCount(0)
  await host.getByRole('button', { name: 'Admit Riley' }).click()
  await expect(guest.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible()
  await expect(guest.getByText('Plain text', { exact: true })).toBeVisible()
  await expect(guest.getByLabel('Editor language')).toHaveCount(0)

  await typeCode(guest, 'candidateFirst')
  await expect(code(host)).toContainText('candidateFirst')
  await expect(host.locator('.presence')).toContainText('Riley')
  const cursor = host.locator('[class*="yRemoteSelectionHead-"]')
  await expect(cursor).toHaveCount(1)
  await expect.poll(() => cursor.evaluate(element => getComputedStyle(element, '::after').content)).toBe('"Riley"')
  await typeCode(host, 'notAllowed')
  await expect(code(guest)).not.toContainText('notAllowed')
  // Clicking around while observing leaves no interviewer label for the candidate.
  const hostCursor = guest.locator('[class*="yRemoteSelectionHead-"]')
  await expect(hostCursor).toHaveCount(1)
  await expect.poll(() => hostCursor.evaluate(element => getComputedStyle(element).visibility)).toBe('hidden')

  const coedit = host.getByRole('switch', { name: 'Co-edit' })
  await coedit.click()
  await expect(coedit).toBeChecked()
  await expect(host.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible()
  // While the interviewer types, the candidate sees where; after a pause it fades.
  await typeCode(host, 'hostTyping')
  await expect(code(guest)).toContainText('hostTyping')
  await expect.poll(() => hostCursor.evaluate(element => getComputedStyle(element).visibility)).toBe('visible')
  await expect.poll(() => hostCursor.evaluate(element => getComputedStyle(element, '::after').content)).toBe('"Interviewer"')
  await expect.poll(() => hostCursor.evaluate(element => getComputedStyle(element).visibility), { timeout: 8_000 }).toBe('hidden')
  // The interviewer keeps seeing the idle candidate's cursor and name.
  await expect.poll(() => cursor.evaluate(element => getComputedStyle(element).visibility)).toBe('visible')
  await expect.poll(() => cursor.evaluate(element => getComputedStyle(element, '::after').content)).toBe('"Riley"')
  await Promise.all([typeCode(host, 'hostEdit'), typeCode(guest, 'guestEdit')])
  for (const page of [host, guest]) {
    await expect(code(page)).toContainText('hostEdit')
    await expect(code(page)).toContainText('guestEdit')
    await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible()
  }
  await coedit.click()
  await expect(coedit).not.toBeChecked()
  await expect(host.getByRole('status').filter({ hasText: 'Live' })).toBeVisible()
  await typeCode(host, 'writeAfterRevoke')
  await expect(code(guest)).not.toContainText('writeAfterRevoke')

  // A built-in problem shows its full statement, examples, and constraints.
  await host.getByRole('button', { name: 'Choose a question' }).click()
  await host.getByRole('button', { name: /^Valid Parentheses/ }).click()
  await expect(guest.getByText('Decide whether the brackets are balanced', { exact: false })).toHaveCount(0)
  await host.getByRole('button', { name: 'Present to candidate' }).click()
  await expect(guest.getByText('Decide whether the brackets are balanced', { exact: false })).toBeVisible()
  await expect(guest.getByRole('region', { name: 'Example 1' })).toContainText('([]{})')
  await expect(guest.getByRole('region', { name: 'Constraints' })).toContainText('1 ≤ s.length ≤ 10⁴')
  await expect(guest.getByRole('link', { name: /Open original problem/ })).toHaveCount(0)

  // A custom question can be written into the shared editor as plain text.
  await host.getByRole('button', { name: 'Change question' }).click()
  await host.getByRole('tab', { name: 'Custom question' }).click()
  await host.getByLabel('Question title').fill('Stack warmup')
  await host.getByLabel('Description').fill('Explain how a stack helps.')
  await host.getByRole('button', { name: 'Insert in editor' }).click()
  await expect(code(guest)).toContainText('Stack warmup')
  await expect(code(guest)).toContainText('Explain how a stack helps.')
  await expect(code(guest)).toContainText('candidateFirst')

  await host.getByRole('button', { name: 'Start timer' }).click()
  await expect(guest.getByLabel('Elapsed time')).not.toHaveText('00:00')
  expect(closeCandidateSocket).toBeDefined()
  closeCandidateSocket!()
  await expect(guest.getByRole('status').filter({ hasText: 'Reconnecting' })).toBeVisible()
  await expect(guest.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible()
  await expect(code(guest)).toContainText('candidateFirst')

  await host.getByRole('button', { name: 'End interview', exact: true }).click()
  await host.getByRole('button', { name: 'Confirm end interview' }).click()
  await expect(guest.getByTestId('final-code')).toContainText('candidateFirst')
  await expect(host.getByTestId('final-code')).toContainText('candidateFirst')
  await expect(guest.getByRole('button', { name: 'Refresh report' })).toHaveCount(0)
  await host.getByLabel('Write feedback').fill('Good invariant. Add an empty-stack example.')
  await host.getByRole('button', { name: 'Publish feedback' }).click()
  await expect(host.getByRole('paragraph').filter({ hasText: 'Good invariant. Add an empty-stack example.' })).toBeVisible()
  // The candidate's open report picks up the feedback by itself.
  await expect(guest.getByText('Good invariant. Add an empty-stack example.')).toBeVisible({ timeout: 15_000 })
  await guest.getByRole('button', { name: 'Keep this session' }).click()
  await guest.getByLabel('Username').fill(`guest-${name}`)
  await guest.getByLabel('Password').fill('local-e2e-password')
  await guest.getByRole('button', { name: 'Create account', exact: true }).click()
  await expect(guest.getByRole('status').filter({ hasText: 'Saved to your session history.' })).toBeVisible()
  await guest.getByRole('link', { name: 'PairPrep home' }).click()
  const history = guest.getByRole('navigation', { name: 'Session history' })
  await expect(history).toBeVisible()
  await history.getByRole('link', { name: /Valid Parentheses/ }).click()
  await expect(guest.getByTestId('final-code')).toContainText('candidateFirst')

  const returning = await browser.newPage()
  await returning.goto('/')
  await returning.getByRole('button', { name: 'Sign in', exact: true }).click()
  const dialog = returning.getByRole('dialog')
  await dialog.getByLabel('Username').fill(`guest-${name}`)
  await dialog.getByLabel('Password').fill('local-e2e-password')
  await dialog.getByRole('button', { name: 'Sign in', exact: true }).click()
  await returning.getByRole('navigation', { name: 'Session history' }).getByRole('link', { name: /Valid Parentheses/ }).click()
  await expect(returning.getByTestId('final-code')).toContainText('candidateFirst')
  await returning.close()
  await guest.close()
  await host.close()
})

test('an expired guest report is removed unless an account keeps it', async ({ browser }) => {
  test.skip(process.env.PAIRPREP_TEST_GUEST_EXPIRY !== '1', 'Requires a short PAIRPREP_DEV_GRACE_SECONDS on the API.')
  const host = await browser.newContext()
  const guest = await browser.newContext()
  const api = '/api/pairprep'
  async function endRoom() {
    const room = await (await host.request.post(`${api}/rooms`, { data: {} })).json()
    const url = `${api}/rooms/${room.id}`
    const candidate = await (await guest.request.post(`${url}/join`, { data: { name: 'Guest' } })).json()
    for (const action of ['admit', 'end']) {
      expect((await host.request.post(`${url}/control?ticket=${room.ticket}`, { data: { action } })).ok()).toBeTruthy()
    }
    expect((await guest.request.get(`${url}/report?ticket=${candidate.ticket}`)).ok()).toBeTruthy()
    const replay = await (await host.request.get(`${url}/replay?ticket=${room.ticket}`)).json()
    expect((await host.request.post(`${url}/replay/feedback?ticket=${room.ticket}`, {
      data: { atMs: replay.startMs, language: 'plain', body: 'Feedback from a guest host.' },
    })).status()).toBe(201)
    return { room, url, candidate }
  }
  try {
    const discarded = await endRoom()
    const saved = await endRoom()
    expect((await host.request.post(`${saved.url}/claim?ticket=${saved.room.ticket}`, { data: {} })).status()).toBe(403)
    expect((await host.request.post(`${api}/signup`, {
      data: { username: `expiry-${marker()}`, password: 'local-e2e-password' },
    })).ok()).toBeTruthy()
    expect((await host.request.post(`${saved.url}/claim?ticket=${saved.room.ticket}`, { data: {} })).status()).toBe(204)
    expect((await host.request.post(`${saved.url}/claim?ticket=${saved.room.ticket}`, { data: {} })).status()).toBe(204)
    const history = await (await host.request.get(`${api}/rooms`)).json()
    expect(history.rooms.map((room: { id: string }) => room.id)).toEqual([saved.room.id])
    await expect.poll(async () => (await guest.request.get(`${saved.url}/report?ticket=${saved.candidate.ticket}`)).status(), {
      timeout: 35_000,
    }).toBe(410)
    expect((await guest.request.get(`${saved.url}/replay?ticket=${saved.candidate.ticket}`)).status()).toBe(410)
    await expect.poll(async () => (await host.request.get(`${discarded.url}/access?ticket=${discarded.room.ticket}`)).status()).toBe(403)
    const report = await (await host.request.get(`${saved.url}/report?ticket=${saved.room.ticket}`)).json()
    expect(report).toMatchObject({ expired: false, expiresAt: null, canClaim: false })
    const replay = await (await host.request.get(`${saved.url}/replay?ticket=${saved.room.ticket}`)).json()
    expect(replay.notes[0].body).toBe('Feedback from a guest host.')
  } finally {
    await guest.close()
    await host.close()
  }
})
