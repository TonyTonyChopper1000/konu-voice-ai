// One JSON line per event. Phone numbers are masked: logs are not a place for customer data.
export const mask = (phone: string | null | undefined) => (phone ? phone.replace(/\d(?=\d{4})/g, '•') : phone)

export function log(level: 'info' | 'warn' | 'error', msg: string, data: Record<string, unknown> = {}) {
  if (process.env.LOG_SILENT === 'true') return
  const line = JSON.stringify({ at: new Date().toISOString(), level, msg, ...data })
  if (level === 'error') console.error(line)
  else console.log(line)
}
