import { describe, expect, it } from 'vitest'
import { showPhone, toE164 } from './phone'

describe('toE164', () => {
  it.each([
    ['9876543210', '+919876543210'],
    ['098765 43210', '+919876543210'],
    ['91-98765-43210', '+919876543210'],
    ['+91 98765 43210', '+919876543210'],
    ['0091 98765 43210', '+919876543210'],
    ['(+91) 98765-43210', '+919876543210'],
    ['+1 415 555 2671', '+14155552671'],
  ])('%s → %s', (raw, want) => expect(toE164(raw)).toBe(want))

  it.each(['', '12345', '+91 12345 67890', 'abc', '+91 98765 4321'])('rejects %j', (raw) => expect(toE164(raw)).toBeNull())
})

describe('showPhone', () => {
  it('groups Indian numbers', () => expect(showPhone('+919876543210')).toBe('+91 98765 43210'))
  it('leaves others alone', () => expect(showPhone('+14155552671')).toBe('+14155552671'))
})
