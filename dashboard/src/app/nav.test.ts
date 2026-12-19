import { describe, expect, it } from 'vitest'
import { resolve } from './routes'
import { ALL_ITEMS, navFor } from './nav'

describe('routes', () => {
  it('every sidebar entry has a page', () => ALL_ITEMS.forEach((i) => expect(resolve(i.to), i.to).not.toBeNull()))
  it('/agents/new is the wizard, not an agent called "new"', () => expect(resolve('/agents/new')!.route.pattern).toBe('/agents/new'))
  it('agent tabs resolve', () => expect(resolve('/agents/abc/script')!.params).toEqual({ id: 'abc', tab: 'script' }))
  it('marks the right sidebar entry', () => {
    expect(navFor('/agents/abc/voice')).toBe('/agents/abc')
    expect(navFor('/conversations/suresh')).toBe('/conversations')
    expect(navFor('/')).toBe('/')
  })
})
