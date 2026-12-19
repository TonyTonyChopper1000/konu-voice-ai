import { describe, expect, it } from 'vitest'
import { waveBars } from './wave'

describe('waveBars', () => {
  it('is stable per call and stays within 0..1', () => {
    const a = waveBars('call-1')
    expect(a).toEqual(waveBars('call-1'))
    expect(a).toHaveLength(64)
    expect(a.every((b) => b > 0 && b <= 1)).toBe(true)
    expect(a).not.toEqual(waveBars('call-2'))
  })
})
