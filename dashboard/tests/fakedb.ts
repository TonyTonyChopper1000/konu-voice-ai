// A tiny stand-in for the Supabase query builder: enough for the compiler and runtime tests.
type Row = Record<string, unknown>
export function fakeDb(tables: Record<string, Row[]>) {
  return {
    from(table: string) {
      let rows = [...(tables[table] ?? [])]
      let single = false
      let patch: Row | null = null
      const q = {
        select: () => q,
        update: (p: Row) => { patch = p; return q },
        eq: (k: string, v: unknown) => { rows = rows.filter((r) => r[k] === v); return q },
        in: (k: string, v: unknown[]) => { rows = rows.filter((r) => v.includes(r[k])); return q },
        or: (expr: string) => {
          const id = /agent_id\.eq\.([\w-]+)/.exec(expr)?.[1]
          rows = rows.filter((r) => r.agent_id === null || r.agent_id === id)
          return q
        },
        order: () => q,
        maybeSingle: () => { single = true; return q },
        // oxlint-disable-next-line unicorn/no-thenable -- it stands in for the awaitable query builder
        then: (ok: (v: unknown) => unknown) => {
          if (patch) for (const r of rows) Object.assign(r, patch)
          return Promise.resolve(ok({ data: single ? rows[0] ?? null : rows, error: null }))
        },
      }
      return q
    },
  }
}
