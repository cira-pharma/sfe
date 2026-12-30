// Run: npm run test:rep-pull   (synthetic reports only)
import assert from 'node:assert/strict'
import { employeeId, normPerson, ownGps, ownLeaves, ownVisits } from '../src/features/uploads/visits/repPull.ts'

let n = 0
const t = (name, fn) => { fn(); n++; console.log('ok -', name) }
const cap = (x) => `<table><caption>${x} From 2026-12-25 To 2026-12-30</caption>`
const visit = (id, owner, other = '') => `<tr align='center' valign='top'><td id=actual_${id}><td>1<td>Terr<br><nobr>Brick</nobr><td>${other ? 'D' : 'S'}<td>C<td>Acc<td>Doc<td>x<td>x<td>2026-12-28 19:10<td>Prod<td>1<td><nobr>${owner}</nobr>${other && `<br>- ${other}`}<td>note<td>Planned<td>x<td>App`
const visits = (...rows) => `${cap('Actual Visits Report')}<legend>Visits</legend><th>Samples${rows.join('')}`
const gps = (id) => `<tr align='center' valign='top'><td><a href="user.visit.php?action=view&id=${id}">1</a><td>12.5 m. (30.1--31.2--30.3--31.4)`
const leave = (id, who) => `<tr valign='top' align='center'><td>1<td>${id}<td>CIRA 1<td>${who}<td>Annual Leave<td>Full<td>2026-12-29<td>2026-12-30<td>-<td><table><tr><td>1<td>Boss<td>Approved<td>2026-12-20</table>`

t('normPerson follows norm_name of the database', () => {
  assert.equal(normPerson(' - Sara  El-Sayed ( )'), 'sara el sayed')
})
t('employeeId: one match, none, two', () => {
  const list = [{ id: 7, name: 'Sara Ali' }, { id: 8, name: 'Mona Ali' }, { id: 9, name: 'Mona  Ali' }]
  assert.equal(employeeId(list, 'sara ali'), 7)
  assert.throws(() => employeeId(list, 'Nobody'), /not in the CRM/)
  assert.throws(() => employeeId(list, 'Mona Ali'), /twice/)
})
t('ownVisits keeps only the rows the person owns', () => {
  const r = ownVisits(visits(visit(11, 'Sara Ali'), visit(12, 'Boss', 'Sara Ali'), visit(13, 'Sara Ali', 'Boss')), 'Sara Ali')
  assert.deepEqual(r.map((x) => x.crm_id), [11, 13])
  assert.equal(r[1].members, 'Boss')
})
t('ownVisits refuses another report and another person, and accepts an empty report', () => {
  assert.throws(() => ownVisits('<html>login</html>', 'Sara Ali'), /did not answer/)
  assert.throws(() => ownVisits(visits(visit(11, 'Mona Ali')), 'Sara Ali'), /another person/)
  assert.deepEqual(ownVisits(visits(), 'Sara Ali'), [])
})
t('ownGps keeps the pulled visits only', () => {
  const own = ownVisits(visits(visit(11, 'Sara Ali')), 'Sara Ali')
  const html = `${cap('Actual Visits Report')}<legend>Visits</legend><th>Device Deviation${gps(11)}${gps(12)}`
  assert.deepEqual(ownGps(html, own).map((g) => g.crm_id), ['11'])
  assert.deepEqual(ownGps('nothing', own), [])
})
t('ownLeaves: own rows, wrong report, another person', () => {
  const r = ownLeaves(`${cap('Vacations Report')}${leave(5, 'Sara Ali')}${leave(6, 'Mona Ali')}`, 'Sara Ali')
  assert.deepEqual(r.map((x) => [x.crm_id, x.status]), [[5, 'Approved']])
  assert.throws(() => ownLeaves('<html></html>', 'Sara Ali'), /did not answer/)
  assert.throws(() => ownLeaves(`${cap('Vacations Report')}${leave(6, 'Mona Ali')}`, 'Sara Ali'), /another person/)
})
console.log(`${n} passed`)
