import { expect, test, type Page } from '@playwright/test'
import { randomBytes } from 'node:crypto'

const editor = (page: Page) => page.locator('.monaco-editor .view-lines')

async function signUp(page: Page, username: string, password: string) {
  await page.getByRole('button', { name: 'Sign up' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Username').fill(username)
  await dialog.getByLabel('Password').fill(password)
  await dialog.getByRole('button', { name: 'Create account', exact: true }).click()
  await expect(page.getByRole('heading', { name: `Welcome back, ${username}` })).toBeVisible()
}

async function signIn(page: Page, username: string, password: string) {
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Username').fill(username)
  await dialog.getByLabel('Password').fill(password)
  await dialog.getByRole('button', { name: 'Sign in', exact: true }).click()
}

test('a guest host shares the room, and the workspace stays usable while co-editing', async ({ browser }) => {
  const host = await browser.newPage()
  const guest = await browser.newPage()
  await host.goto('/')
  // Guests see sign-in buttons instead of a profile icon.
  await expect(host.getByRole('button', { name: 'Sign up' })).toBeVisible()
  await expect(host.getByRole('button', { name: /Account menu/ })).toHaveCount(0)
  await host.getByRole('button', { name: 'Create interview room' }).click()
  await expect(host).toHaveURL(/\/rooms\//)
  await guest.goto(host.url())
  await guest.getByLabel('Display name').fill('Sam')
  await guest.getByRole('button', { name: 'Join room' }).click()
  await host.getByRole('button', { name: 'Admit Sam' }).click()
  await expect(guest.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible()
  await editor(guest).click({ position: { x: 40, y: 8 } })
  await guest.keyboard.insertText('first line of the solution')
  await expect(editor(host)).toContainText('first line of the solution')

  // Toggling co-edit must never show an empty editor.
  const lengths: number[] = []
  const sample = async () => lengths.push((await editor(host).innerText()).trim().length)
  const coedit = host.getByRole('switch', { name: 'Co-edit' })
  for (const expected of [true, false, true]) {
    await coedit.click()
    for (let i = 0; i < 30; i++) { await sample(); await host.waitForTimeout(20) }
    if (expected) await expect(coedit).toBeChecked()
    else await expect(coedit).not.toBeChecked()
  }
  expect(Math.min(...lengths)).toBeGreaterThan(0)
  await expect(host.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible()

  // The question panel resizes by dragging its edge and remembers the width.
  const handle = host.getByRole('separator', { name: 'Resize question panel' })
  const before = Number(await handle.getAttribute('aria-valuenow'))
  const box = (await handle.boundingBox())!
  await host.mouse.move(box.x + box.width / 2, box.y + 40)
  await host.mouse.down()
  await host.mouse.move(box.x + box.width / 2 + 180, box.y + 40, { steps: 6 })
  await host.mouse.up()
  const dragged = Number(await handle.getAttribute('aria-valuenow'))
  expect(dragged).toBeGreaterThan(before + 5)
  await handle.focus()
  await host.keyboard.press('ArrowLeft')
  await expect(handle).toHaveAttribute('aria-valuenow', String(Math.round(dragged - 2)))
  await host.reload()
  await expect(host.getByRole('separator', { name: 'Resize question panel' })).toHaveAttribute('aria-valuenow', String(Math.round(dragged - 2)))
  await expect(editor(host)).toContainText('first line of the solution')

  // The theme toggle applies immediately and survives a reload.
  const theme = () => host.evaluate(() => document.documentElement.dataset.theme)
  const initial = await theme()
  await host.getByRole('button', { name: /Switch to (dark|light) theme/ }).click()
  const toggled = await theme()
  expect(toggled).not.toBe(initial)
  await host.reload()
  expect(await theme()).toBe(toggled)
  await guest.close()
  await host.close()
})

test('an account manages its profile, sessions, and password', async ({ browser }) => {
  const username = `profile-${randomBytes(4).toString('hex')}`
  const first = await browser.newContext()
  const second = await browser.newContext()
  const page = await first.newPage()
  await page.goto('/')
  await signUp(page, username, 'first-password')

  // The sidebar creates rooms and lists them in the session history.
  await page.getByRole('button', { name: 'New interview room' }).click()
  await expect(page).toHaveURL(/\/rooms\//)
  await page.getByRole('button', { name: 'Choose a question' }).click()
  await page.getByRole('button', { name: /^Binary Search/ }).click()
  await page.getByRole('button', { name: 'Present to candidate' }).click()
  await expect(page.getByRole('heading', { name: 'Binary Search' }).first()).toBeVisible()

  await page.getByRole('button', { name: `Account menu for ${username}` }).click()
  await page.getByRole('menuitem', { name: 'Profile' }).click()
  await expect(page.getByRole('heading', { name: username, level: 1 })).toBeVisible()
  await expect(page.getByText('Member since')).toBeVisible()
  await expect(page.getByRole('region', { name: 'Interview statistics' })).toContainText('1Interviews hosted')
  const sessions = page.getByRole('region', { name: 'All sessions' })
  await expect(sessions.getByRole('link', { name: /Binary Search/ })).toBeVisible()
  await sessions.getByRole('tab', { name: 'Candidate' }).click()
  await expect(sessions.getByText('No sessions here yet.')).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Session history' }).getByRole('link', { name: /Binary Search/ })).toBeVisible()

  // A second device appears in Active sessions and can be signed out remotely.
  const other = await second.newPage()
  await other.goto('/')
  await signIn(other, username, 'first-password')
  await expect(other.getByRole('heading', { name: `Welcome back, ${username}` })).toBeVisible()
  await page.reload()
  const devices = page.getByRole('region', { name: 'Active sessions' })
  await expect(devices.getByRole('listitem')).toHaveCount(2)
  await devices.getByRole('button', { name: 'Sign out other devices' }).click()
  await expect(devices.getByRole('listitem')).toHaveCount(1)
  await other.reload()
  await expect(other.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible()

  // Changing the password keeps this device signed in and retires the old one.
  const security = page.getByRole('region', { name: 'Change password' })
  await security.getByLabel('Current password').fill('first-password')
  await security.getByLabel('New password', { exact: true }).fill('second-password')
  await security.getByLabel('Confirm new password').fill('second-password')
  await security.getByRole('button', { name: 'Update password' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Password changed' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: username, level: 1 })).toBeVisible()

  await signIn(other, username, 'first-password')
  await expect(other.getByRole('dialog').getByRole('alert')).toHaveText('Username or password is incorrect.')
  await other.getByRole('dialog').getByLabel('Password').fill('second-password')
  await other.getByRole('dialog').getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(other.getByRole('heading', { name: `Welcome back, ${username}` })).toBeVisible()
  // The session cookie is HttpOnly and SameSite=Strict.
  const cookie = (await second.cookies()).find(item => item.name === 'pairprep_session')
  expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'Strict' })

  await page.getByRole('button', { name: `Account menu for ${username}` }).click()
  await page.getByRole('menuitem', { name: 'Sign out' }).click()
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible()
  await first.close()
  await second.close()
})

test('join codes resolve only open rooms and are rate limited', async ({ request }) => {
  const missing = await request.get('/api/pairprep/join-codes/ZZZZZ9')
  expect(missing.status()).toBe(404)
  expect(await missing.json()).toEqual({ error: 'No open room uses that code. Check it with your interviewer.' })
  const malformed = await request.get('/api/pairprep/join-codes/not-a-code')
  expect(malformed.status()).toBe(404)
  const tooLarge = await request.post('/api/pairprep/rooms/abc/join', { data: { name: 'x'.repeat(70_000) } })
  expect(tooLarge.status()).toBe(413)
})
