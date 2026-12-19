import { describe, expect, it } from 'vitest'
import { matchPath } from './router'

describe('matchPath', () => {
  it('matches fixed paths', () => expect(matchPath('/leads', '/leads')).toEqual({}))
  it('reads parameters', () => expect(matchPath('/agents/:id/:tab', '/agents/abc/script')).toEqual({ id: 'abc', tab: 'script' }))
  it('needs the same depth', () => expect(matchPath('/agents/:id', '/agents/abc/script')).toBeNull())
  it('compares fixed parts', () => expect(matchPath('/agents/new', '/agents/abc')).toBeNull())
  it('matches the root', () => expect(matchPath('/', '/')).toEqual({}))
})
