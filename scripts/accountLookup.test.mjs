// Run: npm run test:account-lookup   (Node >= 22.18 strips TypeScript types natively)
// Account Lookup: Line + Account ID + Account Type in, rep / manager / territory out. Never matched by name.
import assert from 'node:assert/strict'
import * as XLSX from 'xlsx'
import { cleanId, lineOf, lookupAccounts, lookupSheets, namesDiffer, OUTPUT_HEADERS, outputCells, readInputs, typeOf, WANTED } from '../src/features/accountLookup/lookupMath.ts'
import { openWorkbook, readColumns } from '../src/lib/excel.ts'
import { buildXlsxGridBytes } from '../src/lib/xlsxExport.ts'

let n = 0
const t = async (name, fn) => { await fn(); n++; console.log('ok -', name) }
const LIST = [
  { line: 'CIRA 1', accountId: '100', type: 'Clinics', name: 'عيادة احمد علي حسن', territory: 'Giza 8', rep: 'Rep A', manager: 'Mgr A' },
  { line: 'CIRA 1', accountId: '100', type: 'Pharmacy', name: 'صيدلية النصر', territory: 'Giza 9', rep: 'Rep B', manager: 'Mgr A' },
  { line: 'CIRA 1', accountId: '200', type: 'Clinics', name: 'عيادة منى سمير', territory: 'Dakahlia 1', rep: null, manager: 'Mgr B' },
  { line: 'CIRA 2', accountId: '300', type: 'Hospital', name: 'مستشفى السلام', territory: 'Haram 1', rep: 'Rep C', manager: 'Mgr C' },
]
const run = (line, accountId, accountType, accountName = null) => lookupAccounts(readInputs([{ line, accountId, accountType, accountName }]).inputs, LIST)[0]

await t('line, type and ID accept the usual spellings', () => {
  for (const s of ['CIRA 1', 'Cira 1', 'cira1', '1', 'Line 1']) assert.equal(lineOf(s), 'CIRA 1', s)
  assert.equal(lineOf('CIRA 4'), null)
  for (const [raw, want] of [['clinic', 'Clinics'], ['Clinics', 'Clinics'], ['Poly clinic', 'Poly Clinics'], ['am center', 'AM Center'], ['pharmacy', 'Pharmacy'], ['Hospital', 'Hospital'], ['Distributors', 'Distributors']]) assert.equal(typeOf(raw), want, raw)
  assert.equal(typeOf('school'), null)
  for (const v of [100, '100 ', '100.0', '0100']) assert.equal(cleanId(v), '100')
})
await t('the same ID in another account type is another account', () => {
  assert.deepEqual(outputCells(run('Cira 1', 100, 'clinic ')), ['CIRA 1', 'Rep A', 'Mgr A', '100', 'عيادة احمد علي حسن', 'Clinics', 'Giza 8'])
  assert.equal(run('CIRA 1', 100, 'Pharmacy').rep, 'Rep B')
  assert.equal(run('CIRA 1', 100, 'Hospital').status, 'not_found')
})
await t('vacant box, not found and unreadable input stay in the table with a note', () => {
  const v = run('CIRA 1', 200, 'Clinic')
  assert.deepEqual([v.status, v.rep, v.manager], ['vacant', 'Vacant', 'Mgr B'])
  const list = [{ ...LIST[0], manager: 'Vacant Giza CIRA 1' }]
  const m = lookupAccounts(readInputs([{ line: 'CIRA 1', accountId: 100, accountType: 'Clinics', accountName: null }]).inputs, list)[0]
  assert.deepEqual([m.status, m.manager, m.notes], ['vacant', 'Vacant Giza CIRA 1', ['No manager is assigned.']])
  const other = run('CIRA 1', 300, 'Hospital', 'السلام')
  assert.deepEqual([other.status, other.rep, other.name], ['not_found', 'Not found', 'السلام'])
  assert.match(other.notes[0], /CIRA 2/)
  assert.match(run('CIRA 1', 100, 'school').notes[0], /school/)
  assert.match(run('', 100, 'clinic').notes[0], /Line is empty/)
  assert.match(run('CIRA 1', null, 'clinic', 'اسم').notes[0], /ID is empty/)
})
await t('a different name is flagged, a different spelling is not', () => {
  assert.ok(namesDiffer('كريم سامي نبيل', 'عيادة هالة فتحي عمر'))
  assert.ok(namesDiffer('عيادة محمد علي', 'عيادة محمد حسن'))
  for (const [a, b] of [['أحمد إبراهيم سعد', 'عيادة احمد ابراهيم سعد'], ['عياده كريم سامي نبيل', 'عيادة كريم سامي'], ['صيدلية كريم وسامي', 'ص كريم و سامي'],
    ['عياده سعد عبد الرحمن', 'عيادة سعد عبدالرحمن'], ['النور جروب', 'تعاقد النور جروب'], ['اسم', ''], ['صيدلية د هالة', 'صيدلية د.هالة']]) assert.ok(!namesDiffer(a, b), a)
  const r = run('CIRA 1', 100, 'clinic', 'سعيد فؤاد')
  assert.deepEqual([r.status, r.rep, r.name], ['check', 'Rep A', 'عيادة احمد علي حسن'])
})
await t('sheet in -> sheet out: order kept, blank rows skipped, Notes sheet only when needed', async () => {
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Line', 'Acc.ID', 'Account Name', 'Account Type'], ['CIRA 1', 200, 'منى سمير', 'clinic '], ['CIRA 1'], ['CIRA 1', 100, 'النصر', 'Pharmacy']]), 'S')
  const read = readColumns(openWorkbook(XLSX.write(wb, { type: 'array', bookType: 'xlsx' })).Sheets.S, WANTED)
  assert.deepEqual(read.missing, [])
  const { inputs, blank } = readInputs(read.rows)
  assert.equal(blank, 1)
  const out = XLSX.read(await buildXlsxGridBytes(lookupSheets(lookupAccounts(inputs, LIST))), { type: 'array' })
  assert.deepEqual(out.SheetNames, ['Accounts', 'Notes'])
  assert.deepEqual(XLSX.utils.sheet_to_json(out.Sheets.Accounts, { header: 1 }), [[...OUTPUT_HEADERS],
    ['CIRA 1', 'Vacant', 'Mgr B', 200, 'عيادة منى سمير', 'Clinics', 'Dakahlia 1'], ['CIRA 1', 'Rep B', 'Mgr A', 100, 'صيدلية النصر', 'Pharmacy', 'Giza 9']])
  assert.equal(lookupSheets(lookupAccounts(inputs.slice(1), LIST)).length, 1)
})
console.log(`\n${n} tests passed`)
