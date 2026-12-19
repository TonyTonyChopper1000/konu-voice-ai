import { describe, expect, it } from 'vitest'
import { splitNumber } from './Ticker'

describe('splitNumber', () => {
  it('finds the number in formatted text', () => {
    expect(splitNumber('58%')).toEqual({ before: '', n: 58, decimals: 0, grouped: false, after: '%' })
    expect(splitNumber('₹1,363')).toEqual({ before: '₹', n: 1363, decimals: 0, grouped: true, after: '' })
    expect(splitNumber('₹25.91')).toMatchObject({ n: 25.91, decimals: 2 })
  })
  it('leaves text without a number alone', () => expect(splitNumber('—')).toBeNull())
})
