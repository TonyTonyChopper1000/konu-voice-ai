// What the service needs from a telephony provider. Plivo is the first; Exotel or Twilio would add a file here.

export type Urls = { answer: string; hangup: string; ring: string }

export interface Telephony {
  readonly name: string
  /** Places an outgoing call. The provider then calls `urls.answer` for instructions. */
  dial(o: { to: string; from?: string; urls: Urls; ringTimeoutS: number; timeLimitS: number }): Promise<{ providerCallId: string }>
  /** Ends a call (or cancels one still ringing). */
  hangup(providerCallId: string): Promise<void>
  /** Sends a live call to new instructions at `url` (used to hand the call to a person). */
  redirect(providerCallId: string, url: string): Promise<void>
}

/** How an unanswered call ended, from the provider's hangup cause. */
export type Pickup = 'answered' | 'no_answer' | 'busy' | 'switched_off' | 'failed'
