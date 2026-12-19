// Settings, all from the environment. Secrets live only on the server (see .env.example).

export type Config = {
  port: number
  publicUrl: string            // https address the telephony provider reaches, e.g. https://voice.konu.in
  voiceKey: string             // the header key n8n sends (Header Auth credential) and this service sends to n8n's tools
  voiceKeyHeader: string
  inboundToken: string         // in the provider's answer URL for incoming calls, so only it can start one
  konuSupabaseUrl: string      // https://<ref>.supabase.co
  konuSecret: string           // = N8N_SHARED_SECRET in Supabase (= KONU_SECRET in n8n)
  n8nUrl: string               // https://konuproptech.app.n8n.cloud
  maxLines: number             // never more calls at once than this (the console's limit is 4)
  outboundPerMinute: number    // outbound starts allowed per minute
  recordCalls: boolean         // off until KONU approves the notice, retention and access
  telephony: 'plivo' | 'fake'
  plivo: { authId: string; authToken: string; from: string; ringTimeoutS: number }
  sarvam: { apiKey: string; sttModel: string; ttsModel: string; chatModel: string; defaultSpeaker: string }
  brain: { provider: 'sarvam' | 'anthropic' | 'fake'; anthropicKey: string; anthropicModel: string }
  transferTimeoutS: number
}

const num = (v: string | undefined, d: number) => (v && Number.isFinite(Number(v)) ? Number(v) : d)
const strip = (u: string) => u.replace(/\/+$/, '')

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const c: Config = {
    port: num(env.PORT, 8080),
    publicUrl: strip(env.PUBLIC_URL ?? 'http://localhost:8080'),
    voiceKey: env.VOICE_API_KEY ?? '',
    voiceKeyHeader: (env.VOICE_API_KEY_HEADER ?? 'x-konu-voice-key').toLowerCase(),
    inboundToken: env.INBOUND_TOKEN ?? '',
    konuSupabaseUrl: strip(env.KONU_SUPABASE_URL ?? ''),
    konuSecret: env.KONU_SECRET ?? '',
    n8nUrl: strip(env.N8N_URL ?? 'https://konuproptech.app.n8n.cloud'),
    maxLines: Math.min(4, Math.max(1, num(env.MAX_LINES, 4))),
    outboundPerMinute: Math.max(1, num(env.OUTBOUND_PER_MINUTE, 20)),
    recordCalls: env.RECORD_CALLS === 'true',
    telephony: env.TELEPHONY === 'fake' ? 'fake' : 'plivo',
    plivo: { authId: env.PLIVO_AUTH_ID ?? '', authToken: env.PLIVO_AUTH_TOKEN ?? '', from: env.PLIVO_FROM_NUMBER ?? '', ringTimeoutS: num(env.RING_TIMEOUT_S, 30) },
    sarvam: {
      apiKey: env.SARVAM_API_KEY ?? '',
      sttModel: env.SARVAM_STT_MODEL ?? 'saarika:v2.5',
      ttsModel: env.SARVAM_TTS_MODEL ?? 'bulbul:v2',
      chatModel: env.SARVAM_CHAT_MODEL ?? 'sarvam-m',
      defaultSpeaker: env.SARVAM_SPEAKER ?? 'anushka',
    },
    brain: {
      provider: env.BRAIN === 'anthropic' ? 'anthropic' : env.BRAIN === 'fake' ? 'fake' : 'sarvam',
      anthropicKey: env.ANTHROPIC_API_KEY ?? '',
      anthropicModel: env.ANTHROPIC_MODEL ?? 'claude-haiku-5-5',
    },
    transferTimeoutS: num(env.TRANSFER_TIMEOUT_S, 25),
  }
  return c
}

/** What is missing before real calls can run. Empty means ready. */
export function missing(c: Config): string[] {
  const m: string[] = []
  if (c.voiceKey.length < 24) m.push('VOICE_API_KEY (at least 24 characters)')
  if (c.inboundToken.length < 16) m.push('INBOUND_TOKEN (at least 16 characters)')
  if (!c.konuSupabaseUrl) m.push('KONU_SUPABASE_URL')
  if (!c.konuSecret) m.push('KONU_SECRET')
  if (!c.publicUrl.startsWith('https://')) m.push('PUBLIC_URL (https)')
  if (c.telephony === 'plivo' && (!c.plivo.authId || !c.plivo.authToken || !c.plivo.from)) m.push('PLIVO_AUTH_ID, PLIVO_AUTH_TOKEN, PLIVO_FROM_NUMBER')
  if (c.brain.provider !== 'fake' && !c.sarvam.apiKey) m.push('SARVAM_API_KEY')
  if (c.brain.provider === 'anthropic' && !c.brain.anthropicKey) m.push('ANTHROPIC_API_KEY')
  return m
}
