// Starts the voice service with the settings in the environment.
import { App } from './app.ts'
import { ClaudeBrain, FakeBrain, SarvamBrain, type Brain } from './brain.ts'
import { loadConfig, missing } from './config.ts'
import { Konu } from './konu.ts'
import { log } from './log.ts'
import { serve } from './server.ts'
import { FakeSpeech, SarvamSpeech } from './speech.ts'
import { FakeTelephony } from './telephony/fake.ts'
import { Plivo } from './telephony/plivo.ts'

const config = loadConfig()
const gaps = missing(config)
if (gaps.length) log('warn', 'not ready for real calls; set these', { missing: gaps })

const brain: Brain = config.brain.provider === 'anthropic' ? new ClaudeBrain(config.brain.anthropicKey, config.brain.anthropicModel)
  : config.brain.provider === 'fake' ? new FakeBrain(() => ({ say: 'Thank you. Someone from KONU will call you back.', lang: 'en', actions: [], end: true }))
  : new SarvamBrain(config.sarvam)
const speech = config.brain.provider === 'fake' ? new FakeSpeech() : new SarvamSpeech(config.sarvam)
const telephony = config.telephony === 'fake' ? new FakeTelephony() : new Plivo(config.plivo.authId, config.plivo.authToken, config.plivo.from)

const app = new App({ config, konu: new Konu(config), speech, brain, telephony })
const server = serve(app, config)

for (const sig of ['SIGTERM', 'SIGINT'] as const) {
  process.on(sig, () => {
    log('info', 'stopping: no new calls; waiting for calls in progress', { calls: app.lines.count })
    server.close()
    const t = setInterval(() => { if (app.lines.count === 0) { clearInterval(t); process.exit(0) } }, 1000)
    setTimeout(() => process.exit(0), 15 * 60_000).unref()
  })
}
