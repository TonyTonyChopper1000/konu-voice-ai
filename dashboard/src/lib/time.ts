import { useEffect, useState } from 'react'

const IST = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', hourCycle: 'h23' })
const isEvening = () => { const h = Number(IST.format(new Date())); return h < 7 || h >= 18 }

/** True once the sun is down in Hyderabad. It only softens the sky. */
export function useEvening(): boolean {
  const [evening, set] = useState(isEvening)
  useEffect(() => {
    const timer = window.setInterval(() => set(isEvening()), 300_000)
    return () => clearInterval(timer)
  }, [])
  return evening
}

export function clock(hour: number): string {
  const total = Math.round(hour * 60)
  const h = Math.floor(total / 60) % 24
  return `${h % 12 || 12}:${String(total % 60).padStart(2, '0')}\u00a0${h < 12 ? 'am' : 'pm'}`
}

/** 77.6 becomes 1:18 */
export function length(seconds: number): string {
  const s = Math.round(seconds)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** 77.6 becomes 1 min 18 s */
export function spoken(seconds: number): string {
  const s = Math.round(seconds)
  return [s >= 60 && `${Math.floor(s / 60)}\u00a0min`, s % 60 && `${s % 60}\u00a0s`].filter(Boolean).join('\u00a0')
}
