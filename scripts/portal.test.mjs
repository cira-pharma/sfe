import assert from 'node:assert/strict'
import { isAdminUser, loginEmail, pinToPassword, hasTitlePrefix, pinProblem, cleanName, normName, nameProblem, phoneProblem, addressProblem, normPhone, fieldMap, countByStatus, composeAccountName, buildSteps, groupByType, totals, shownStatus, rejectedBySfe } from '../src/features/portal/portalLogic.ts'

assert.equal(loginEmail('rep', ' 1C0813 '), 'rep-1c0813@portal.cira.app')
assert.equal(loginEmail('dm', 'M-12'), 'dm-m12@portal.cira.app')
assert.equal(loginEmail('admin', 'Admin'), 'admin@portal.cira.app')
assert.ok(isAdminUser(' Admin '))
assert.ok(!isAdminUser('1C0813'))
assert.equal(pinToPassword('1234'), 'cira-1234')
for (const n of ['د. أحمد', 'دكتور محمد', 'أ.د سامي', 'Dr. Ali', 'dr ali', 'دكتورة منى']) assert.ok(hasTitlePrefix(n), n)
for (const n of ['أحمد دكتور', 'Drake Ali', 'محمد']) assert.ok(!hasTitlePrefix(n), n)
assert.equal(pinProblem('1234'), null)
assert.ok(pinProblem('12'))
assert.ok(pinProblem('12ab'))

// name cleaning (mirrors portal_clean_name in SQL)
assert.equal(cleanName('د. أحمد  محمد 12'), 'أحمد محمد')
assert.equal(cleanName('دكتور محمد علي'), 'محمد علي')
assert.equal(cleanName('Dr. Ahmed   Ali'), 'Ahmed Ali')
assert.equal(cleanName('أ.د سامي حسن'), 'سامي حسن')
assert.equal(cleanName('د.منى سعد'), 'منى سعد')
assert.equal(cleanName('Prof. Hany Adel'), 'Hany Adel')
assert.equal(cleanName('  محمد   علي  '), 'محمد علي')
assert.equal(normName('أحمد مصطفى هدى'), 'احمد مصطفي هدي')
assert.equal(nameProblem('محمد'), 'Name must have at least first and second name')
assert.ok(nameProblem('Ahmed محمد'))
assert.equal(nameProblem('محمد علي'), null)
assert.ok(nameProblem('  '))

// phone / address
assert.equal(normPhone('٠١٠١٢٣٤٥٦٧٨'), '01012345678')
assert.equal(phoneProblem('01012345678'), null)
assert.equal(phoneProblem('0482345678'), null)
assert.ok(phoneProblem('12345'))
assert.ok(phoneProblem('01312345678'))
assert.ok(addressProblem('short'))
assert.equal(addressProblem('12 El Nasr street'), null)

// config + counts
const cfg = fieldMap([{ account_type: 'Pharmacy', field: 'speciality', visible: false, required: false, label: 'Speciality' }], 'Pharmacy')
assert.equal(cfg.speciality.visible, false)
assert.deepEqual(countByStatus([{ status: 'draft' }, { status: 'draft' }, { status: 'completed' }]), { draft: 2, completed: 1 })
assert.equal(composeAccountName('Poly Clinics', 'مركز', ' النور  ', 'name', ''), 'مركز النور')
assert.equal(composeAccountName('Hospitals', '', 'المطرية', 'name', ''), 'مستشفى المطرية')
assert.equal(composeAccountName('Hospitals', '', 'المطرية', 'clinic', 'الباطنة'), 'عيادة الباطنة مستشفى المطرية')
assert.equal(composeAccountName('AM Center', 'تعاقد', 'المطرية', 'clinic', 'جراحة تجميل'), 'عيادة جراحة تجميل تعاقد المطرية')
assert.equal(composeAccountName('AM Center', 'مركز', '', 'name', ''), '')
// the road of a request (rep and manager detail panel)
{
  const h = (from_status, to_status, by_name, d) => ({ from_status, to_status, by_name, created_at: `2026-12-${d}T10:00:00Z`, reason: null })
  const r = (status, sfe_note = null) => ({ status, sfe_note, manager_name: 'Mona' })
  const st = (...a) => buildSteps(...a).map((x) => `${x.state}:${x.label}`)
  const sent = [h(null, 'draft', 'Ali', '01'), h('draft', 'under_manager', 'Ali', '02')]
  assert.equal(shownStatus('in_progress'), 'under_sfe')
  assert.deepEqual(st(r('draft'), sent.slice(0, 1))[0], 'now:Not sent yet')
  assert.deepEqual(st(r('under_manager'), sent), ['done:Sent by Ali', 'now:Under Manager Review', 'todo:Under SFE Review', 'todo:Completed'])
  const ok = [...sent, h('under_manager', 'under_sfe', 'Mona', '03')]
  assert.deepEqual(st(r('in_progress'), [...ok, h('under_sfe', 'in_progress', 'SFE Team', '04')]), ['done:Sent by Ali', 'done:Approved by Mona', 'now:Under SFE Review', 'todo:Completed'])
  const done = buildSteps(r('completed'), [...ok, h('under_sfe', 'completed', 'SFE Team', '05')])
  assert.deepEqual(done.map((x) => x.state), ['done', 'done', 'done', 'done'])
  assert.equal(done[3].detail, 'Done in the CRM on 5 Dec')
  assert.deepEqual(st(r('rejected'), [...sent, h('under_manager', 'rejected', 'Mona', '03')]), ['done:Sent by Ali', 'no:Rejected by Mona'])
  assert.ok(rejectedBySfe(r('rejected', 'exists')))
  assert.deepEqual(st(r('rejected', 'exists'), [...ok, h('under_sfe', 'rejected', 'SFE Team', '04')]), ['done:Sent by Ali', 'done:Approved by Mona', 'no:Rejected by SFE Team'])
  // an undone approval counts for nothing
  assert.deepEqual(st(r('under_manager'), [...ok, h('under_sfe', 'under_manager', 'Mona', '03')])[1], 'now:Under Manager Review')
  // vacant box: no manager step
  assert.deepEqual(st(r('under_sfe'), [sent[0], h('draft', 'under_sfe', 'Ali', '02')]), ['done:Sent by Ali', 'now:Under SFE Review', 'todo:Completed'])
}

{
  // requests under their account type, deactivations apart, with totals that add up
  const q = (kind, type, status, updated_at) => ({ kind, account_type: kind === 'add' ? type : null, cur_account_type: kind === 'add' ? null : type, status, updated_at })
  const rows = [q('add', 'Pharmacy', 'draft', '1'), q('add', 'Clinic', 'completed', '1'), q('deactivate', 'Clinics', 'in_progress', '2'), q('edit', 'Hospital', 'edit_requested', '1'), q('add', 'Hospitals', 'rejected', '3'), q('edit', null, 'under_manager', '1')]
  const g = groupByType(rows)
  assert.deepEqual(g.map(([t, l]) => [t, l.length]), [['Clinics', 1], ['Hospitals', 2], ['Pharmacy', 1], ['Other', 1], ['Deactivation', 1]])
  assert.equal(g[1][1][0].status, 'rejected') // newest first
  const t = totals(rows)
  assert.deepEqual(t, { sent: 5, draft: 1, edit_requested: 1, under_manager: 1, under_sfe: 1, completed: 1, rejected: 1 })
  assert.equal(t.sent, t.under_manager + t.under_sfe + t.completed + t.rejected + t.edit_requested)
}

console.log('portal ok')
