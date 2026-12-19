// A telephony provider with no phone network, for tests and the load test. dial() records the call and
// tells the app it rang and was answered (or not), on a timer, like a real provider's webhooks would.
import type { Telephony, Urls } from './types.ts'

export type FakeOutcome = 'answer' | 'no_answer' | 'busy'

export class FakeTelephony implements Telephony {
  readonly name = 'fake'
  dials: { to: string; urls: Urls; id: string }[] = []
  hangups: string[] = []
  redirects: { id: string; url: string }[] = []
  private n = 0
  /** Set by the app: called as the provider's webhooks would be. */
  onDial?: (id: string, urls: Urls) => void
  onHangup?: (id: string) => void
  onRedirect?: (id: string, url: string) => void

  async dial(o: { to: string; urls: Urls }) {
    const id = `fake-${++this.n}`
    this.dials.push({ to: o.to, urls: o.urls, id })
    setTimeout(() => this.onDial?.(id, o.urls), 5)
    return { providerCallId: id }
  }
  async hangup(id: string) { this.hangups.push(id); setTimeout(() => this.onHangup?.(id), 5) }
  async redirect(id: string, url: string) { this.redirects.push({ id, url }); setTimeout(() => this.onRedirect?.(id, url), 5) }
}
