// Voices the console offers. The call engine (n8n) speaks with the provider named here, so pick a
// provider it is set up for. Any other voice can be typed in by its provider's id.
export type VoiceOption = { provider: string; id: string; name: string; language: 'te' | 'en' | 'hi'; gender: 'female' | 'male' }
export const PROVIDERS: { id: string; name: string; note: string }[] = [
  { id: 'piper', name: 'Piper', note: 'Open-source voices, run on your own server. Free per minute.' },
  { id: 'azure', name: 'Azure Speech', note: 'Microsoft neural voices for Telugu, Hindi and Indian English.' },
  { id: 'sarvam', name: 'Sarvam Bulbul', note: 'Indian voices built for Indian languages.' },
  { id: 'elevenlabs', name: 'ElevenLabs', note: 'Studio voices. Type the voice id from your ElevenLabs account.' },
]
export const VOICES: VoiceOption[] = [
  { provider: 'piper', id: 'te_IN-padmavathi-medium', name: 'Padmavathi', language: 'te', gender: 'female' },
  { provider: 'piper', id: 'te_IN-venkatesh-medium', name: 'Venkatesh', language: 'te', gender: 'male' },
  { provider: 'piper', id: 'hi_IN-priyamvada-medium', name: 'Priyamvada', language: 'hi', gender: 'female' },
  { provider: 'piper', id: 'hi_IN-pratham-medium', name: 'Pratham', language: 'hi', gender: 'male' },
  { provider: 'azure', id: 'te-IN-ShrutiNeural', name: 'Shruti', language: 'te', gender: 'female' },
  { provider: 'azure', id: 'te-IN-MohanNeural', name: 'Mohan', language: 'te', gender: 'male' },
  { provider: 'azure', id: 'hi-IN-SwaraNeural', name: 'Swara', language: 'hi', gender: 'female' },
  { provider: 'azure', id: 'hi-IN-MadhurNeural', name: 'Madhur', language: 'hi', gender: 'male' },
  { provider: 'azure', id: 'en-IN-NeerjaNeural', name: 'Neerja', language: 'en', gender: 'female' },
  { provider: 'azure', id: 'en-IN-PrabhatNeural', name: 'Prabhat', language: 'en', gender: 'male' },
  { provider: 'sarvam', id: 'anushka', name: 'Anushka', language: 'te', gender: 'female' },
  { provider: 'sarvam', id: 'abhilash', name: 'Abhilash', language: 'te', gender: 'male' },
  { provider: 'sarvam', id: 'vidya', name: 'Vidya', language: 'hi', gender: 'female' },
  { provider: 'sarvam', id: 'karun', name: 'Karun', language: 'hi', gender: 'male' },
]
export const voiceName = (provider: string, id: string) => VOICES.find((v) => v.provider === provider && v.id === id)?.name ?? (id || 'Not chosen')

const BCP47: Record<string, string> = { te: 'te-IN', hi: 'hi-IN', en: 'en-IN' }
/**
 * Reads a line aloud with the browser's own voice. It is only a rough idea of pace and wording:
 * the real call uses the provider voice above, which the browser cannot play.
 */
export function speakPreview(text: string, language: string, speed = 1, pitch = 0) {
  if (!('speechSynthesis' in window)) return false
  window.speechSynthesis.cancel()
  const u = new SpeechSynthesisUtterance(text)
  u.lang = BCP47[language] ?? 'en-IN'
  u.rate = Math.min(2, Math.max(0.5, speed))
  u.pitch = Math.min(2, Math.max(0, 1 + pitch / 10))
  const match = window.speechSynthesis.getVoices().find((v) => v.lang === u.lang)
  if (match) u.voice = match
  window.speechSynthesis.speak(u)
  return true
}
