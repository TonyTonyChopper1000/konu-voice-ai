const options = [
  ['Zoho CRM', 'Lead management', 'Match leads by phone number and map call outcomes to lead stages.'],
  ['WhatsApp', 'Follow-ups', 'Collect messaging consent and approve templates for visit reminders and brochures.'],
  ['Sarvam', 'Voice synthesis', 'Choose Telugu and Hindi voices and configure the build key to generate recordings.'],
  ['n8n', 'Automation', 'Define a workflow that assigns callbacks after a conversation.'],
  ['Supabase', 'Call history', 'Design tables and access rules for transcripts, calls and lead notes.'],
]

export function Integrations() {
  return <section className="connections">
    <h1>Integrations</h1>
    <p>Explore setup requirements. This demo uses sample data and has no active connections.</p>
    {options.map(([name, category, info]) => <details key={name}>
      <summary>{name} <span>{category}</span></summary>
      <p>{info}</p>
    </details>)}
  </section>
}
