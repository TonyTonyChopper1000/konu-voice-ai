import { describe, expect, it } from 'vitest'
import { checkRows, guessColumns, parseCsv } from './sheet'

describe('parseCsv', () => {
  it('reads quotes, commas inside quotes and CRLF', () => expect(parseCsv('name,phone\r\n"Rao, K","98111 11111"\r\n"Say ""hi""",9822222222\r\n')).toEqual([['name', 'phone'], ['Rao, K', '98111 11111'], ['Say "hi"', '9822222222']]))
  it('detects semicolons', () => expect(parseCsv('a;b\n1;2')).toEqual([['a', 'b'], ['1', '2']]))
  it('skips blank lines and the BOM', () => expect(parseCsv('\ufeffa,b\n\n1,2\n')).toEqual([['a', 'b'], ['1', '2']]))
})

describe('columns and rows', () => {
  const t = { header: ['Customer Name', 'Mobile No', 'Budget', 'Project'], rows: [['Ravi', '98111 11111', '1.5 Cr', 'Moonglade'], ['Sita', '123', '', ''], ['Ravi again', '+91 98111 11111', '', '']] }
  it('guesses phone and name from the header', () => expect(guessColumns(t)).toEqual({ phone: 1, name: 0, extra: { budget: 2, project: 3 } }))
  it('guesses the phone column from values when the header says nothing', () => expect(guessColumns({ header: ['A', 'B'], rows: [['x', '9811111111'], ['y', '9822222222']] }).phone).toBe(1))
  it('flags bad numbers and repeats, and keeps extra columns', () => {
    const r = checkRows(t, guessColumns(t))
    expect(r.map((x) => x.problem)).toEqual([null, 'invalid', 'duplicate'])
    expect(r[0]).toMatchObject({ phone: '+919811111111', name: 'Ravi', variables: { budget: '1.5 Cr', project: 'Moonglade' } })
  })
})
