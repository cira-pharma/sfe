import test from 'node:test'
import assert from 'node:assert/strict'
import { greeting, packKind, price, splitSize } from '../src/features/portal/home/homeLogic.ts'

test('size is split from the name', () => {
  assert.deepEqual(splitSize('Repaion-N Gel 100gm'), { base: 'Repaion-N Gel', size: '100 gm' })
  assert.deepEqual(splitSize('Servilight 30T'), { base: 'Servilight', size: '30 T' })
  assert.deepEqual(splitSize('Biotin +4'), { base: 'Biotin +4', size: '' })
})
test('pack drawing', () => {
  assert.equal(packKind('Repaion-N Spray 120 ml'), 'spray')
  assert.equal(packKind('Q-Afta 180 ml'), 'bottle')
  assert.equal(packKind('Tipostar Oint. 30gm'), 'tube')
  assert.equal(packKind('Capilorin'), 'box')
})
test('price and greeting', () => {
  assert.equal(price(170), '170')
  assert.equal(price(82.5), '82.50')
  assert.equal(greeting('AHMED Samir', 9), 'Good morning, Ahmed')
  assert.equal(greeting('Mona Adel', 18), 'Good evening, Mona')
})
