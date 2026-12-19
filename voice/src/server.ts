// HTTP routes and the audio websocket.
//   POST /calls/start                 n8n starts an outgoing call (header key)
//   GET  /health                      up? (with the header key: lines in use, calls running)
//   POST /plivo/inbound?k=…           a KONU number's answer URL (INBOUND_TOKEN)
//   POST /plivo/inbound-hangup?k=…    and its hangup URL
//   POST /plivo/{answer,ring,hangup,transfer,whisper,dial-event,dial-done,recording}?s=…&k=…   one call's webhooks
//   GET  /audio/<key>.wav             short notices (lines busy)
//   WS   /media?s=…&k=…               the call's two-way audio (Plivo Stream)
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { WebSocketServer, type WebSocket } from 'ws'
import type { App, Reply } from './app.ts'
import { decodeMulaw } from './audio.ts'
import type { Config } from './config.ts'
import { log } from './log.ts'
import type { MediaLink } from './session.ts'
import { sameSecret } from './sign.ts'

const TYPES = { json: 'application/json', xml: 'application/xml', wav: 'audio/wav' } as const

async function readBody(req: IncomingMessage, limit = 1_000_000): Promise<string> {
  let size = 0
  const parts: Buffer[] = []
  for await (const chunk of req) {
    size += (chunk as Buffer).length
    if (size > limit) throw new Error('too large')
    parts.push(chunk as Buffer)
  }
  return Buffer.concat(parts).toString('utf8')
}

/** Provider webhooks come as a form (Plivo) or JSON. */
function params(raw: string, type: string | undefined): Record<string, string> {
  if (type?.includes('json')) { try { return Object.fromEntries(Object.entries(JSON.parse(raw) as Record<string, unknown>).map(([k, v]) => [k, String(v)])) } catch { return {} } }
  return Object.fromEntries(new URLSearchParams(raw))
}

function send(res: ServerResponse, r: Reply) {
  res.writeHead(r.status, { 'content-type': TYPES[r.type], 'cache-control': 'no-store' })
  res.end(r.body)
}
const fail = (res: ServerResponse, status: number, error: string) => send(res, { status, type: 'json', body: JSON.stringify({ error }) })

export function serve(app: App, c: Config) {
  const server = createServer(async (req, res) => {
    const u = new URL(req.url ?? '/', 'http://local')
    const keyOk = sameSecret(req.headers[c.voiceKeyHeader] as string | undefined, c.voiceKey)
    try {
      if (req.method === 'GET' && u.pathname === '/health') return send(res, { status: 200, type: 'json', body: JSON.stringify(app.health(keyOk)) })
      if (req.method === 'GET' && u.pathname.startsWith('/audio/')) {
        const r = app.audio(u.pathname.slice(7).replace(/\.wav$/, ''))
        return r ? send(res, r) : fail(res, 404, 'not found')
      }
      if (req.method !== 'POST') return fail(res, 405, 'POST only')
      const raw = await readBody(req)
      if (u.pathname === '/calls/start') {
        if (!keyOk) return fail(res, 401, 'missing or wrong key')
        let body: unknown
        try { body = JSON.parse(raw) } catch { return fail(res, 400, 'body is not JSON') }
        return send(res, await app.start(body))
      }
      const p = params(raw, req.headers['content-type'])
      if (u.pathname === '/plivo/inbound' || u.pathname === '/plivo/inbound-hangup') {
        if (!sameSecret(u.searchParams.get('k'), c.inboundToken)) return fail(res, 401, 'wrong token')
        if (!p.CallUUID) return fail(res, 400, 'CallUUID missing')
        if (u.pathname === '/plivo/inbound') return send(res, await app.inbound({ callId: p.CallUUID, from: p.From ?? '', to: p.To ?? '' }))
        return send(res, await app.inboundHangup({ callId: p.CallUUID, cause: p.HangupCause, duration: p.Duration }))
      }
      const m = /^\/plivo\/([a-z-]+)$/.exec(u.pathname)
      const s = app.session(u.searchParams.get('s'), u.searchParams.get('k'))
      if (!m || !s) return fail(res, m ? 404 : 404, 'unknown call')
      switch (m[1]) {
        case 'answer': return send(res, await app.answer(s, p.CallUUID ?? null))
        case 'ring': return send(res, await app.ring(s))
        case 'hangup': return send(res, await app.hangup(s, { cause: p.HangupCause, duration: p.Duration }))
        case 'transfer': return send(res, app.transferXml(s))
        case 'whisper': return send(res, app.whisperXml(s))
        case 'dial-event': return send(res, app.dialEvent(s, p.DialAction ?? null, p.DialBLegStatus ?? null))
        case 'dial-done': return send(res, app.dialDone(s, p.DialStatus ?? null))
        case 'recording': return send(res, app.recording(s, p.RecordUrl ?? null))
        default: return fail(res, 404, 'unknown route')
      }
    } catch (e) {
      log('error', 'request failed', { path: u.pathname, error: String(e) })
      if (!res.headersSent) fail(res, 500, 'internal error')
    }
  })

  const wss = new WebSocketServer({ noServer: true, maxPayload: 1_000_000 })
  server.on('upgrade', (req, socket, head) => {
    const u = new URL(req.url ?? '/', 'http://local')
    const s = u.pathname === '/media' ? app.session(u.searchParams.get('s'), u.searchParams.get('k')) : null
    if (!s) { socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n'); socket.destroy(); return }
    wss.handleUpgrade(req, socket, head, (ws) => plivoStream(ws, (link) => app.media(s, link)))
  })
  server.listen(c.port, () => log('info', 'voice service listening', { port: c.port, telephony: c.telephony }))
  return server
}

/** Plivo's bidirectional Stream protocol: JSON messages with base64 μ-law audio. */
export function plivoStream(ws: WebSocket, open: (link: MediaLink) => (pcm: Int16Array) => void) {
  let streamId = ''
  let onFrame: ((pcm: Int16Array) => void) | null = null
  let pending = new Uint8Array(0)
  const link: MediaLink = {
    play(mulaw) {
      for (let i = 0; i < mulaw.length; i += 1600) { // 200 ms pieces
        ws.send(JSON.stringify({ event: 'playAudio', media: { contentType: 'audio/x-mulaw', sampleRate: 8000, payload: Buffer.from(mulaw.subarray(i, i + 1600)).toString('base64') } }))
      }
    },
    clear() { ws.send(JSON.stringify({ event: 'clearAudio', streamId })) },
  }
  ws.on('message', (data) => {
    let m: { event?: string; start?: { streamId?: string }; streamId?: string; media?: { payload?: string } }
    try { m = JSON.parse(String(data)) } catch { return }
    if (m.event === 'start') { streamId = m.start?.streamId ?? m.streamId ?? ''; onFrame = open(link); return }
    if (m.event === 'media' && onFrame && m.media?.payload) {
      const bytes = Buffer.from(m.media.payload, 'base64')
      const all = new Uint8Array(pending.length + bytes.length)
      all.set(pending); all.set(bytes, pending.length)
      let o = 0
      for (; o + 160 <= all.length; o += 160) onFrame(decodeMulaw(all.subarray(o, o + 160)))
      pending = all.slice(o)
    }
  })
}
