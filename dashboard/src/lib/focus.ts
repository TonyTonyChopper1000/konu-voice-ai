import { useSyncExternalStore } from 'react'

// Which calls the last answer was about. The 3D day lifts them out of the rest.
let names: ReadonlySet<string> | null = null
const listeners = new Set<() => void>()
export const focusOn = (list: string[] | null) => { names = list?.length ? new Set(list) : null; listeners.forEach((l) => l()) }
export const useFocus = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l) } }, () => names)
