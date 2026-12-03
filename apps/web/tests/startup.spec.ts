import { expect, test } from '@playwright/test'

test('home and invite pages wait for a sleeping backend', async ({ page }) => {
  let homeRequests = 0
  await page.route('**/api/pairprep/me', async route => {
    if (++homeRequests === 1) {
      await route.fulfill({ status: 200, contentType: 'text/html', body: 'Starting service' })
      return
    }
    await route.fulfill({ json: { account: null, pilotSignup: false } })
  })

  await page.goto('/')
  await expect(page.getByRole('status')).toHaveText('Connecting to PairPrep…')
  await expect(page.getByRole('button', { name: 'Create interview room' })).toBeVisible()

  let inviteRequests = 0
  await page.route('**/api/pairprep/rooms/waking-room/access', async route => {
    if (++inviteRequests === 1) {
      await route.fulfill({ status: 503 })
      return
    }
    await route.fulfill({ status: 403, json: { error: 'You do not have access to this room.' } })
  })

  await page.goto('/rooms/waking-room')
  await expect(page.getByText('Opening room…')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Join practice room' })).toBeVisible()
})
