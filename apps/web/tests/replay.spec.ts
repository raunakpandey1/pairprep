import { randomBytes } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'

const editor = (page: Page) => page.locator('.monaco-editor .view-lines')

async function replaceDraft(page: Page, content: string) {
  await editor(page).locator('.view-line').first().click({ position: { x: 40, y: 8 } })
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.insertText(content)
  await expect(editor(page)).toContainText(content)
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible()
}

test('replays saved edits and runs, preserves timestamped feedback, and opens a private retry', async ({ browser }) => {
  test.skip(process.env.PAIRPREP_TEST_RUNNER !== '1', 'Requires the local runner for the replay run marker.')
  const host = await browser.newPage()
  const guest = await browser.newPage()
  const outsider = await browser.newContext()
  const suffix = randomBytes(5).toString('hex')
  const before = 'print("first solve")'
  const final = 'print("final solve")'
  const retry = 'print("second attempt")'

  await host.goto('/')
  await host.getByRole('button', { name: 'Create an account' }).click()
  await host.getByLabel('Username').fill(`replay-host-${suffix}`)
  await host.getByLabel('Password').fill('local-e2e-password')
  await host.getByRole('button', { name: 'Create account', exact: true }).click()
  await host.getByRole('button', { name: 'Create practice room' }).click()
  await host.getByRole('button', { name: 'Choose a question' }).click()
  await host.getByLabel('Question title').fill('Count the matches')
  await host.getByLabel('Statement, examples, or constraints').fill('Count the matching values in the input.')
  await host.getByRole('button', { name: 'Present question' }).click()
  await expect(host.getByRole('heading', { name: 'Count the matches', exact: true }).first()).toBeVisible()

  const original = host.url()
  const id = new URL(original).pathname.split('/').pop()!
  const base = `/api/pairprep/rooms/${id}`
  await guest.goto(original)
  await guest.getByLabel('Display name').fill('Replay candidate')
  await guest.getByRole('button', { name: 'Join room' }).click()
  await host.getByRole('button', { name: 'Admit Replay candidate' }).click()
  await expect(editor(guest)).toContainText('def solve')
  const guestTicket: string = await guest.evaluate(id => JSON.parse(sessionStorage.getItem(`pairprep-access:${id}`)!).ticket, id)
  expect((await guest.request.get(`${base}/replay?ticket=${guestTicket}`)).status()).toBe(400)
  await replaceDraft(guest, before)
  await guest.getByRole('button', { name: 'Run code' }).click()
  await expect(guest.getByText('first solve', { exact: true })).toBeVisible({ timeout: 30_000 })
  await replaceDraft(guest, final)
  await expect(editor(host)).toContainText(final)
  await host.getByRole('button', { name: 'End interview', exact: true }).click()
  await host.getByRole('button', { name: 'Confirm end interview' }).click()

  await expect(host.getByTestId('final-code')).toContainText(final)
  expect((await outsider.request.get(`${base}/replay?ticket=invalid`)).status()).toBe(403)
  expect((await outsider.request.get(`${base}/replay/updates?ticket=invalid&after=0`)).status()).toBe(403)
  await host.getByRole('button', { name: 'Open replay' }).click()
  const code = host.getByTestId('replay-code')
  await expect(code).toContainText('def solve')
  await host.getByRole('button', { name: 'End of replay' }).click()
  await expect(code).toContainText(final)
  await host.getByRole('button', { name: /Python run$/ }).click()
  await expect(code).toContainText(before)
  await expect(code).not.toContainText(final)
  await expect(host.locator('.replay').getByText('first solve', { exact: true })).toBeVisible()
  await host.getByLabel('Replay language').selectOption('cpp')
  await expect(code).toContainText('#include')
  await host.getByRole('button', { name: /Python run$/ }).click()

  const text = 'Explain why the first version works.'
  await host.getByLabel(/^Feedback at /).fill(text)
  await host.getByRole('button', { name: 'Publish timestamped feedback' }).click()
  await expect(host.getByText(text, { exact: true })).toBeVisible()
  await guest.getByRole('button', { name: 'Open replay' }).click()
  await expect(guest.getByText(text, { exact: true })).toBeVisible()
  const manifest = await (await guest.request.get(`${base}/replay?ticket=${guestTicket}`)).json()
  expect(manifest.notes[0]).toMatchObject({ body: text, language: 'python' })
  expect((await guest.request.post(`${base}/replay/feedback?ticket=${guestTicket}`, {
    data: { body: 'Unauthorized note', language: 'python', atMs: manifest.notes[0].atMs },
  })).status()).toBe(403)
  await guest.getByRole('button', { name: /Jump to/ }).click()
  await expect(guest.getByTestId('replay-code')).toContainText(before)
  await expect(guest.getByRole('button', { name: 'Retry question' })).toHaveCount(0)

  await guest.getByRole('button', { name: 'Keep this session' }).click()
  await guest.getByLabel('Username').fill(`replay-guest-${suffix}`)
  await guest.getByLabel('Password').fill('local-e2e-password')
  await guest.getByRole('button', { name: 'Create account', exact: true }).click()
  await guest.getByRole('button', { name: 'Retry question' }).click()
  await expect(guest).not.toHaveURL(original)
  await expect(guest.getByText('Practice attempt', { exact: true })).toBeVisible()
  const attempt = new URL(guest.url()).pathname
  await expect(guest.getByText('Count the matching values in the input.', { exact: true })).toBeVisible()
  await expect(guest.getByRole('button', { name: 'Copy invite link' })).toHaveCount(0)
  expect((await outsider.request.post(`/api/pairprep${attempt}/join`, { data: { name: 'Unexpected guest' } })).status()).toBe(403)
  await expect(editor(guest)).toContainText('def solve')
  await expect(editor(guest)).not.toContainText(final)
  await replaceDraft(guest, retry)
  await guest.getByRole('button', { name: 'Finish attempt', exact: true }).click()
  await guest.getByRole('button', { name: 'Confirm finish attempt' }).click()
  await expect(guest.getByTestId('final-code')).toContainText(retry)
  await guest.getByRole('link', { name: 'Original interview' }).click()
  await expect(guest).toHaveURL(original)
  await expect(guest.getByTestId('final-code')).toContainText(final)
  await expect(guest.getByTestId('final-code')).not.toContainText(retry)

  await outsider.close()
  await guest.close()
  await host.close()
})
