import { createHash, randomBytes } from 'node:crypto'
import { expect, test } from '@playwright/test'

test('runs a saved guest draft, shares output, and preserves the exact run in the report', async ({ browser }) => {
  test.skip(process.env.PAIRPREP_TEST_RUNNER !== '1', 'Requires the configured PairPrep runner.')
  const host = await browser.newPage()
  const guest = await browser.newPage()
  const outsider = await browser.newContext()
  const suffix = randomBytes(5).toString('hex')
  const source = 'print("Hello", input())'
  const digest = createHash('sha256').update(source).digest('hex')

  await host.goto('/')
  await host.getByRole('button', { name: 'Create an account' }).click()
  await host.getByLabel('Username').fill(`runner-${suffix}`)
  await host.getByLabel('Password').fill('local-e2e-password')
  await host.getByRole('button', { name: 'Create account', exact: true }).click()
  await host.getByRole('button', { name: 'Create practice room' }).click()
  await expect(host.getByRole('button', { name: 'Copy invite link' })).toBeVisible()
  const roomUrl = host.url()
  const pathname = new URL(roomUrl).pathname
  const endpoint = `/api/pairprep${pathname}/runs`
  expect((await outsider.request.get(`${endpoint}?ticket=invalid`)).status()).toBe(403)

  await guest.goto(roomUrl)
  await guest.getByLabel('Display name').fill('Guest runner')
  await guest.getByRole('button', { name: 'Join room' }).click()
  await host.getByRole('button', { name: 'Admit Guest runner' }).click()
  const lines = guest.locator('.monaco-editor .view-lines')
  await expect(lines).toContainText('def solve')
  await lines.locator('.view-line').first().click({ position: { x: 40, y: 8 } })
  await guest.keyboard.press('ControlOrMeta+a')
  await guest.keyboard.insertText(source)
  await expect(host.locator('.monaco-editor .view-lines')).toContainText(source)
  await expect(guest.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible()

  const ticket = await guest.evaluate(id => JSON.parse(sessionStorage.getItem(`pairprep-access:${id}`)!).ticket,
    pathname.split('/').pop()!)
  const runs = `${endpoint}?ticket=${encodeURIComponent(ticket)}`
  expect((await guest.request.post(runs, {
    data: { language: 'python', stdin: '', sourceSha256: '0'.repeat(64) },
  })).status()).toBe(409)

  await guest.getByRole('button', { name: 'Show console' }).click()
  await guest.getByLabel('Standard input').fill('PairPrep\n')
  await guest.getByRole('button', { name: 'Run code' }).click()
  await expect(guest.getByText('Hello PairPrep', { exact: true })).toBeVisible({ timeout: 30_000 })
  await host.getByRole('button', { name: 'Show console' }).click()
  await expect(host.getByText('Hello PairPrep', { exact: true })).toBeVisible()
  const output = await (await guest.request.get(runs)).json()
  expect(output.runs).toHaveLength(1)
  expect(output.runs[0]).toMatchObject({
    source, sourceSha256: digest, stdin: 'PairPrep\n', status: 'ok', participantRole: 'candidate',
  })
  expect(output.runs[0].runtime).toContain('sha256:')

  await host.getByLabel('Editor language').selectOption('plain')
  await expect(guest.getByLabel('Editor language')).toHaveValue('plain')
  await expect(guest.getByRole('button', { name: 'Run code' })).toHaveCount(0)
  expect((await guest.request.post(runs, {
    data: { language: 'plain', stdin: '', sourceSha256: digest },
  })).status()).toBe(400)

  await host.getByRole('button', { name: 'End interview', exact: true }).click()
  await host.getByRole('button', { name: 'Confirm end interview' }).click()
  await expect(guest.getByRole('heading', { name: 'Execution history' })).toBeVisible()
  await guest.locator('.run-archive summary').click()
  await expect(guest.getByText(source, { exact: true })).toBeVisible()
  await expect(guest.getByText('Hello PairPrep', { exact: true })).toBeVisible()
  await outsider.close()
  await guest.close()
  await host.close()
})
