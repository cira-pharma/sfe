// Run: npm run test:positions   (Node >= 22.18 strips TypeScript types natively)
import assert from 'node:assert/strict'
import { buildPositions, isVacantName, nextDay, vacantPositionName } from '../src/pages/personnel/positions.ts'

let n = 0
const t = (name, fn) => { fn(); n++; console.log('ok -', name) }
const base = {
  lines: [{ id: 1, name: 'CIRA 1' }, { id: 2, name: 'CIRA 2' }],
  boxes: [
    { id: 1, line_id: 2, name: 'Sharkia 1' }, { id: 2, line_id: 2, name: 'Dakahlia 10' }, { id: 3, line_id: 2, name: 'Dakahlia 2' },
    { id: 4, line_id: 1, name: 'Dakahlia 1' }, { id: 5, line_id: 1, name: 'No district' },
  ],
  managers: [{ id: 7, name: 'Manager A' }],
  boxDistrict: [1, 2, 3, 4].map((box_id) => ({ box_id, district: 'Delta East' })),
  districtManager: [{ line_id: 1, district: 'Delta East', manager_id: 7 }, { line_id: 2, district: 'Delta East', manager_id: null }],
  managerBox: [{ box_id: 1, valid_to: '2026-10-31' }, { box_id: 2, valid_to: '2026-11-30' }, { box_id: 4, valid_to: null }],
}

t('a negative manager id is a vacant position; a person id is not', () => {
  const d = { lines: base.lines, districtManager: [{ line_id: 2, district: 'Delta East', manager_id: null, pos_id: 3 }] }
  assert.equal(vacantPositionName(-3, d), 'Vacant Delta East CIRA 2')
  assert.equal(vacantPositionName(3, d), null)
  assert.equal(vacantPositionName(-9, d), null)
  assert.deepEqual(['Vacant Delta East CIRA 2', 'Vacant', 'Manager A', null].map(isVacantName), [true, true, false, false])
})
t('a vacant position keeps its boxes and its name, and comes first', () => {
  const p = buildPositions(base)
  assert.deepEqual(p.map((x) => x.title), ['Vacant Delta East CIRA 2', 'Manager A'])
  assert.deepEqual(p[0].boxes.map((b) => b.name), ['Dakahlia 2', 'Dakahlia 10', 'Sharkia 1'])
  assert.equal(p[0].lastCovered, '2026-11-30')
})
t('the same district in two lines is two positions; a box without a district is in none', () => {
  const p = buildPositions(base)
  assert.deepEqual(p.map((x) => x.boxes.length), [3, 1])
  assert.equal(p[1].managerId, 7)
})
t('a vacant position still covered by somebody else (NSM) has no last covered day', () => {
  const p = buildPositions({ ...base, managerBox: [{ box_id: 1, valid_to: null }, { box_id: 2, valid_to: '2026-11-30' }] })
  assert.equal(p[0].lastCovered, null)
})
t('district with no district_manager row, or an unknown manager, is vacant', () => {
  assert.ok(buildPositions({ ...base, districtManager: [] }).every((p) => p.managerId === null && p.title.startsWith('Vacant ')))
  assert.equal(buildPositions({ ...base, managers: [] })[0].managerId, null)
})
t('nextDay crosses month and year', () => {
  assert.equal(nextDay('2026-11-30'), '2026-12-01'); assert.equal(nextDay('2026-12-31'), '2027-01-01')
})
console.log(`\n${n} tests passed`)
