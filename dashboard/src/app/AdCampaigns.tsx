// Ad campaigns: every campaign a lead has come from, and the project it is for. Mapping a campaign here
// fills the project on its leads (and every new lead from it), so the agent knows what they asked about.
import { Megaphone } from 'lucide-react'
import { useProjects } from '../lib/agents'
import { mapAdCampaign, PLATFORM_NAME, useAdCampaigns, useAdsRefresh } from '../lib/ads'
import { ago } from '../lib/format'
import { SectionHead } from './kit'
import { Empty, Loading } from './states'
import { useAction } from './ui'

export function AdCampaignsPanel() {
  const campaigns = useAdCampaigns()
  const projects = useProjects()
  const refresh = useAdsRefresh()
  const { busy, run } = useAction()
  const unmapped = (campaigns.data ?? []).filter((c) => !c.project_id).length
  return (
    <section className="part panel" aria-labelledby="adc-h">
      <SectionHead id="adc-h" icon={Megaphone} title="Ad campaigns" count={campaigns.data?.length} tip="Campaigns appear here with their first lead." />
      <p className="muted">Choose the project each Meta or Google campaign advertises. Its leads, and every new one, are linked to that project, so the agent opens with the right property.{unmapped > 0 ? ` ${unmapped} still to set.` : ''}</p>
      {campaigns.isPending ? <Loading rows={2} /> : (campaigns.data ?? []).length === 0
        ? <Empty size="inline" icon={Megaphone} title="No ad campaigns yet" text="They are listed when the first lead from an ad arrives." />
        : (
          <ul className="queue">
            {campaigns.data!.map((c) => (
              <li key={`${c.platform}:${c.campaign_id}`} className="ad-row">
                <span className="queue-who">
                  <b>{c.name ?? c.campaign_id}</b>
                  <small className="muted">{PLATFORM_NAME[c.platform]} · {c.leads} lead{c.leads === 1 ? '' : 's'} · last {ago(c.last_lead_at)}{c.name ? ` · ID ${c.campaign_id}` : ''}</small>
                </span>
                <select aria-label={`Project for ${c.name ?? c.campaign_id}`} className="ad-project" value={c.project_id ?? ''} disabled={busy !== null}
                  onChange={(e) => void run('map', async () => { await mapAdCampaign(c, e.target.value || null); refresh() }, 'Project set')}>
                  <option value="">Choose a project…</option>
                  {(projects.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </li>
            ))}
          </ul>
        )}
    </section>
  )
}
