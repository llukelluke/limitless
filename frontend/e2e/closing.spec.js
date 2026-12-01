// Sprint 5: closing the books. An accountant prepares the closing entry from the Journal page, a manager approves it,
// revenue and expenses end at zero, and the income statement still shows the year (the professor's problem:
// revenue 13,425, expenses 8,900, net income 4,525).
//
// Closing is global: it closes every revenue and expense account in the database and refuses while any entry is
// pending. So beforeAll rejects every pending entry (the other specs leave some on purpose; they make new ones
// each run) and closes one day after the latest approved closing, so the suite can be re-run on the same database.
import { expect, test } from '@playwright/test'
import { api, as, createAccount, createUser, submitEntry, uniqueAccount, uniquePerson } from './helpers.js'

test.describe.configure({ mode: 'serial' })

const W = {}
const nextDay = (iso) => new Date(Date.parse(`${iso}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
const closeForm = (page) => page.locator('form', { has: page.getByLabel('Closing date (end of the fiscal year)') })
const lineFor = (entry, account, side) => entry.lines.find((l) => l.account_id === account.id && l.side === side)
const statementRow = (page, name) => page.locator('.statement-table tbody tr', { has: page.getByRole('link', { name, exact: true }) })

async function prepareClosing(page, date) {
  await page.goto('/journal')
  await page.getByLabel('Closing date (end of the fiscal year)').fill(date)
  await page.getByRole('button', { name: 'Prepare Closing Entry' }).click()
}

async function showStatement(page, label, date) {
  await page.goto('/reports/statements')
  await page.getByLabel('Statement', { exact: true }).selectOption({ label })
  await page.getByLabel('Period').selectOption('date')
  await page.getByLabel('As of date').fill(date)
}

test.beforeAll(async ({ request }) => {
  const login = async (username, password) => (await request.post('/api/auth/login', { data: { username, password } })).json()
  const user = async (first, role) => {
    const person = uniquePerson(first)
    const created = await createUser(request, person, role)
    const session = await login(created.username, created.password)
    return { ...person, ...created, session, token: session.token }
  }
  W.manager = await user('Close', 'MANAGER')
  W.accountant = await user('Ledger', 'ACCOUNTANT')
  const { accountant: A, manager: M } = W

  // Step 1 of closing: nothing may be left waiting for approval
  const pending = await api(request, M.token, 'GET', '/journal-entries?status=PENDING')
  for (const e of pending.body) {
    expect((await api(request, M.token, 'PUT', `/journal-entries/${e.id}/reject`, { comment: 'Cleared by the closing e2e test' })).status).toBe(200)
  }

  const closings = await api(request, M.token, 'GET', '/journal-entries?status=APPROVED&type=CLOSING')
  const latest = closings.body.map((e) => e.entry_date).sort().at(-1) ?? '2026-12-30'
  W.date = nextDay(latest)

  // Closing needs an Income Summary and a Retained Earnings account; add them only if the database has none
  const accounts = (await api(request, M.token, 'GET', '/accounts')).body
  const equity = { category: 'Equity', subcategory: "Stockholders' Equity", normal_side: 'RIGHT', statement: 'RETAINED_EARNINGS' }
  const has = (text) => accounts.find((a) => a.name.toLowerCase().includes(text))
  W.summary = has('income summary') ?? (await createAccount(request, { ...uniqueAccount('Income Summary', '3') }, equity))
  if (!accounts.some((a) => a.category === 'Equity' && a.name.toLowerCase().includes('retained earnings'))) {
    await createAccount(request, uniqueAccount('Retained Earnings', '3'), equity)
  }

  const tag = `C${Date.now().toString(36)}`
  const account = async (name, prefix, fields) => createAccount(request, { ...uniqueAccount(name, prefix), name: `${name} ${tag}` }, fields)
  const income = (category, normal_side) => ({ category, subcategory: category, normal_side, statement: 'INCOME_STATEMENT' })
  W.cash = await account('Cash', '1')
  W.revenue = await account('Service Revenue', '4', income('Revenue', 'RIGHT'))
  W.salaries = await account('Salaries Expense', '5', income('Expense', 'LEFT'))
  W.rent = await account('Rent Expense', '5', income('Expense', 'LEFT'))

  const approve = async (id) => expect((await api(request, M.token, 'PUT', `/journal-entries/${id}/approve`)).status).toBe(200)
  await approve(await submitEntry(request, A, { date: W.date, lines: [[W.cash, 'DEBIT', 13425], [W.revenue, 'CREDIT', 13425]] }))
  await approve(await submitEntry(request, A, { date: W.date, lines: [[W.salaries, 'DEBIT', 6000], [W.rent, 'DEBIT', 2900], [W.cash, 'CREDIT', 8900]] }))
})

test.describe('Closing the books', () => {
  test('TC-CL-01 (P): an accountant prepares the closing entry and it goes to a manager for approval', async ({ page, request }) => {
    await as(page, W.accountant)
    await prepareClosing(page, W.date)
    await expect(page).toHaveURL(/\/journal\/\d+$/)
    await expect(page.locator('.alert')).toContainText('Closing entry submitted for manager approval.')
    await expect(page.getByLabel('Type', { exact: true })).toHaveValue('Closing')
    W.closing = Number(page.url().split('/').at(-1))

    const entry = (await api(request, W.accountant.token, 'GET', `/journal-entries/${W.closing}`)).body
    expect(entry.status).toBe('SUBMITTED')
    expect(Number(lineFor(entry, W.revenue, 'DEBIT').amount)).toBe(13425)
    expect(Number(lineFor(entry, W.salaries, 'CREDIT').amount)).toBe(6000)
    expect(Number(lineFor(entry, W.rent, 'CREDIT').amount)).toBe(2900)
    expect(entry.lines.some((l) => l.account_id === W.cash.id)).toBe(false) // permanent accounts are not closed
    expect(entry.total_debits).toBe(entry.total_credits)
  })

  test('TC-CL-02 (N): a second closing is refused while the first is waiting for approval', async ({ page }) => {
    await as(page, W.accountant)
    await prepareClosing(page, nextDay(W.date))
    await expect(closeForm(page).locator('.alert')).toContainText('A closing entry is already waiting for approval.')
    await expect(page).toHaveURL(/\/journal$/)
  })

  test('TC-CL-03 (P): after the manager approves, revenue, expenses and Income Summary are zero', async ({ page, request }) => {
    await as(page, W.manager)
    await page.goto(`/journal/${W.closing}`)
    await page.getByRole('button', { name: 'Approve' }).click()
    await expect(page.locator('.alert')).toContainText('Entry approved and posted to the ledger.')

    for (const a of [W.revenue, W.salaries, W.rent, W.summary]) {
      const ledger = (await api(request, W.manager.token, 'GET', `/accounts/${a.id}/ledger`)).body
      expect(Number(ledger.ending_balance), a.name).toBe(0)
    }
    const cash = (await api(request, W.manager.token, 'GET', `/accounts/${W.cash.id}/ledger`)).body
    expect(Number(cash.ending_balance)).toBe(4525) // carried forward
  })

  test('TC-CL-04 (N): the same period cannot be closed twice', async ({ page }) => {
    await as(page, W.accountant)
    await prepareClosing(page, W.date)
    await expect(closeForm(page).locator('.alert')).toContainText('The books are already closed through')
  })

  test('TC-CL-05 (N): closing is refused while an earlier entry is waiting for approval', async ({ request }) => {
    const id = await submitEntry(request, W.accountant, { date: nextDay(W.date), lines: [[W.cash, 'DEBIT', 10], [W.revenue, 'CREDIT', 10]] })
    const refused = await api(request, W.accountant.token, 'POST', `/journal-entries/close?date=${nextDay(W.date)}`)
    expect(refused.status).toBe(409)
    expect(refused.body.message).toContain('still waiting for approval')
    expect((await api(request, W.manager.token, 'PUT', `/journal-entries/${id}/reject`, { comment: 'Test entry' })).status).toBe(200)
  })

  test('TC-CL-06 (P): the income statement keeps the year; the post-closing trial balance leaves out closed accounts', async ({ page }) => {
    await as(page, W.manager)
    await page.goto('/reports/statements')
    await page.getByLabel('Statement', { exact: true }).selectOption({ label: 'Income Statement' })
    await page.getByLabel('Period').selectOption('range')
    await page.getByLabel('From date').fill(W.date)
    await page.getByLabel('To date').fill(W.date)
    await expect(statementRow(page, W.revenue.name)).toContainText('$13,425.00')
    await expect(statementRow(page, W.salaries.name)).toContainText('$6,000.00')

    await showStatement(page, 'Trial Balance', W.date)
    await expect(statementRow(page, W.revenue.name)).toContainText('13,425.00')

    await showStatement(page, 'Post-Closing Trial Balance', W.date)
    await expect(page.locator('.statement-title')).toContainText('Post-Closing Trial Balance')
    await expect(statementRow(page, W.cash.name)).toContainText('4,525.00')
    await expect(statementRow(page, W.revenue.name)).toHaveCount(0)
    await expect(statementRow(page, W.salaries.name)).toHaveCount(0)
    await expect(page.getByText('does not balance')).toHaveCount(0)
  })

  test('TC-CL-07 (P): Help explains closing the books', async ({ page }) => {
    await as(page, W.accountant)
    await page.goto('/journal')
    await page.getByRole('button', { name: 'Help', exact: true }).click()
    const help = page.getByRole('dialog', { name: 'Help' })
    await help.getByRole('button', { name: 'Closing the Books' }).click()
    await expect(help.locator('.help-dialog__title')).toHaveText('Closing the Books')
    await expect(help.locator('.help-dialog__content')).toContainText('Income Summary')
    await expect(help.locator('.help-dialog__content')).toContainText('Prepare Closing Entry')
  })
})
