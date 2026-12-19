// KONU's inventory. Agents learn what they can say about a project from here.
import { Building2, CalendarClock, Camera, FileText, MapPin, Plus, Sparkles, Trash2, Upload } from 'lucide-react'
import { useRef, useState } from 'react'
import { Empty, Failed, Loading } from '../app/states'
import { Field, TagInput, useAction, useToast } from '../app/ui'
import { agentAi, imageForClaude } from '../lib/agentAi'
import { brochureLink, saveProject, uploadBrochure, useProjects, type Project } from '../lib/agents'
import { useOnline } from '../lib/queries'
import { Link, replace } from '../lib/router'

const STATUS: Record<Project['status'], string> = { active: 'Selling', pre_launch: 'Pre-launch', sold_out: 'Sold out', inactive: 'Inactive' }
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun', 'Every day']

export function ProjectsPage() {
  const online = useOnline()
  const projects = useProjects()
  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Projects</h1>
          <p>KONU inventory. Agents only say what is written here and in their training, so keep prices and possession dates current.</p>
        </div>
        <Link to="/projects/new" className="btn btn-primary"><Plus size={16} aria-hidden="true" />New project</Link>
      </header>
      <section className="part">
        {!online ? <Empty icon={Building2} title="Not connected" text="The local preview has no database. Sign in to see projects." />
          : projects.isPending ? <Loading rows={4} />
          : projects.isError ? <Failed what="the projects" retry={() => projects.refetch()} />
          : projects.data.length === 0 ? <Empty icon={Building2} title="No projects yet" text="Add the first project so agents have something to talk about." action={<Link to="/projects/new" className="btn btn-primary">New project</Link>} />
          : (
            <ul className="cards">
              {projects.data.map((p) => (
                <li key={p.id}>
                  <Link to={`/projects/${p.id}`} className="card project-card">
                    <span className="project-cover" aria-hidden="true" style={{ ['--hue' as string]: [...p.name].reduce((n, c) => n + c.charCodeAt(0), 0) % 360 }}><Building2 size={22} /></span>
                    <div className="card-top">
                      <b>{p.name}</b>
                      <span className="badge" data-status={p.status === 'active' ? 'live' : p.status === 'pre_launch' ? 'testing' : undefined}>{STATUS[p.status]}</span>
                    </div>
                    <span className="muted">{[p.developer, p.location].filter(Boolean).join(' · ') || 'No developer or location yet'}</span>
                    <dl className="facts">
                      <div><dt>Homes</dt><dd>{p.configurations.map((c) => c.bhk).filter(Boolean).join(', ') || <span className="add-details">Add details</span>}</dd></div>
                      <div><dt>Price</dt><dd>{p.price_band || <span className="add-details">Add details</span>}</dd></div>
                      <div><dt>Possession</dt><dd>{p.possession_date ? new Date(p.possession_date).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }) : <span className="add-details">Add details</span>}</dd></div>
                    </dl>
                    <span className="card-foot">
                      <span className="mini-chip" data-on={Boolean(p.brochure_path) || undefined}><FileText size={13} aria-hidden="true" />{p.brochure_path ? 'Brochure' : 'No brochure'}</span>
                      {p.location_pin?.maps_url || p.location_pin?.lat ? <span className="mini-chip" data-on><MapPin size={13} aria-hidden="true" />Pin</span> : null}
                      <span className="mini-chip" data-on={p.visit_slots.length > 0 || undefined}><CalendarClock size={13} aria-hidden="true" />{p.visit_slots.length} visit slot{p.visit_slots.length === 1 ? '' : 's'}</span>
                    </span>
                  </Link>
                </li>
              ))}
              <li><Link to="/projects/new" className="card add-card"><Plus size={22} aria-hidden="true" /><b>Add project</b><span className="muted small">Agents talk about it once it is saved.</span></Link></li>
            </ul>
          )}
      </section>
    </div>
  )
}

const BLANK: Partial<Project> & { name: string } = {
  name: '', developer: '', location: '', configurations: [], price_band: '', possession_date: null, amenities: [], rera_no: '',
  location_pin: null, visit_slots: [], status: 'active', notes: '', brochure_path: null,
}

export function ProjectPage({ id }: { id: string }) {
  const online = useOnline()
  const projects = useProjects()
  const isNew = id === 'new'
  if (!online) return <div className="page"><Empty icon={Building2} title="Not connected" text="Sign in to edit projects." /></div>
  if (projects.isPending) return <div className="page"><Loading rows={6} /></div>
  if (projects.isError) return <div className="page"><Failed what="the project" retry={() => projects.refetch()} /></div>
  const found = isNew ? BLANK : projects.data.find((p) => p.id === id)
  if (!found) return <div className="page"><Empty icon={Building2} title="No such project" text="It may have been removed." action={<Link to="/projects" className="btn">All projects</Link>} /></div>
  return <ProjectEditor key={id} start={found} />
}

function ProjectEditor({ start }: { start: Partial<Project> & { name: string } }) {
  const [p, setP] = useState(start)
  const set = <K extends keyof Project>(k: K, v: Project[K] | null) => setP((x) => ({ ...x, [k]: v }))
  const { busy, run } = useAction()
  const toast = useToast()
  const pdf = useRef<HTMLInputElement>(null)
  const photo = useRef<HTMLInputElement>(null)
  const [found, setFound] = useState<string[]>([])

  const save = () => run('save', async () => {
    if (!p.name.trim()) throw new Error('Give the project a name.')
    const id = await saveProject({ ...p, name: p.name.trim() })
    if (!p.id) replace(`/projects/${id}`)
    setP((x) => ({ ...x, id }))
    return id
  }, 'Project saved')

  const attach = (file: File) => run('upload', async () => {
    if (!p.id) throw new Error('Save the project once before adding a brochure.')
    if (file.size > 25 * 1024 * 1024) throw new Error('Brochures can be up to 25 MB.')
    const path = await uploadBrochure(p.id, file)
    await saveProject({ id: p.id, name: p.name, brochure_path: path })
    set('brochure_path', path)
  }, 'Brochure uploaded')

  const read = (file: File) => run('read', async () => {
    const res = await agentAi('extract', { ...(await imageForClaude(file)), hint: 'This is a page from a real-estate project brochure or price sheet.' })
    if (!res.ok) throw new Error(res.error)
    const x = res.data.project
    if (x) {
      setP((cur) => ({
        ...cur,
        name: cur.name || x.name || '',
        developer: cur.developer || x.developer,
        location: cur.location || x.location,
        price_band: cur.price_band || x.price_band,
        rera_no: cur.rera_no || x.rera_no,
        possession_date: cur.possession_date || (x.possession_date && /^\d{4}-\d{2}(-\d{2})?$/.test(x.possession_date) ? (x.possession_date.length === 7 ? `${x.possession_date}-01` : x.possession_date) : null),
        amenities: [...new Set([...(cur.amenities ?? []), ...x.amenities])],
        configurations: cur.configurations?.length ? cur.configurations : x.configurations.map((c) => ({ bhk: c.bhk, size_sqft_min: c.size_sqft_min ?? undefined, size_sqft_max: c.size_sqft_max ?? undefined, price: c.price ?? undefined })),
      }))
    }
    setFound(res.data.facts)
    toast(`Read the photo: ${res.data.facts.length} facts found. Check them, then save.`)
  })

  const configs = p.configurations ?? []
  const slots = p.visit_slots ?? []
  const pin = p.location_pin ?? {}

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="crumb"><Link to="/projects">Projects</Link></p>
          <h1>{p.id ? p.name || 'Project' : 'New project'}</h1>
        </div>
        <div className="head-actions">
          <input ref={photo} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void read(f) }} />
          <button type="button" className="btn" disabled={busy !== null} onClick={() => photo.current?.click()}>
            <Camera size={16} aria-hidden="true" />{busy === 'read' ? 'Reading…' : 'Fill from a photo'}
          </button>
          <button type="button" className="btn btn-primary" disabled={busy !== null} onClick={() => void save()}>{busy === 'save' ? 'Saving…' : 'Save'}</button>
        </div>
      </header>

      {found.length > 0 && (
        <section className="part notice" aria-label="Facts read from the photo">
          <h2><Sparkles size={16} aria-hidden="true" /> Read from the photo</h2>
          <p className="muted">These go into the project notes when you click Add. Agents then use them on calls.</p>
          <ul className="bullets">{found.map((f) => <li key={f}>{f}</li>)}</ul>
          <div className="row">
            <button type="button" className="btn" onClick={() => { set('notes', [p.notes, ...found].filter(Boolean).join('\n')); setFound([]) }}>Add to notes</button>
            <button type="button" className="btn" onClick={() => setFound([])}>Discard</button>
          </div>
        </section>
      )}

      <form className="part form-grid" onSubmit={(e) => { e.preventDefault(); void save() }}>
        <Field label="Name">{(id) => <input id={id} required value={p.name} onChange={(e) => set('name', e.target.value)} placeholder="IRA Moonglade" />}</Field>
        <Field label="Developer">{(id) => <input id={id} value={p.developer ?? ''} onChange={(e) => set('developer', e.target.value)} />}</Field>
        <Field label="Location">{(id) => <input id={id} value={p.location ?? ''} onChange={(e) => set('location', e.target.value)} placeholder="Kokapet, Hyderabad" />}</Field>
        <Field label="Status" hint="Sold-out projects are never pitched. Pre-launch projects take EOIs.">{(id) => (
          <select id={id} value={p.status} onChange={(e) => set('status', e.target.value as Project['status'])}>
            {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        )}</Field>
        <Field label="Price band" hint="As agents should say it, e.g. ₹1.2 Cr to ₹2.1 Cr">{(id) => <input id={id} value={p.price_band ?? ''} onChange={(e) => set('price_band', e.target.value)} />}</Field>
        <Field label="Possession">{(id) => <input id={id} type="date" value={p.possession_date ?? ''} onChange={(e) => set('possession_date', e.target.value || null)} />}</Field>
        <Field label="RERA number">{(id) => <input id={id} value={p.rera_no ?? ''} onChange={(e) => set('rera_no', e.target.value)} />}</Field>
        <Field label="Amenities" hint="Press Enter after each one">{(id) => <TagInput id={id} value={p.amenities ?? []} onChange={(v) => set('amenities', v)} placeholder="Clubhouse, pool…" />}</Field>

        <fieldset className="is-wide">
          <legend>Configurations</legend>
          <table className="grid-table">
            <thead><tr><th>Type</th><th>Size from (sq ft)</th><th>Size to</th><th>Price</th><th><span className="sr-only">Remove</span></th></tr></thead>
            <tbody>
              {configs.map((c, i) => {
                const put = (patch: Partial<typeof c>) => set('configurations', configs.map((x, j) => (j === i ? { ...x, ...patch } : x)))
                return (
                  <tr key={i}>
                    <td><input aria-label="Type" value={c.bhk ?? ''} onChange={(e) => put({ bhk: e.target.value })} placeholder="3 BHK" /></td>
                    <td><input aria-label="Size from" type="number" min={0} value={c.size_sqft_min ?? ''} onChange={(e) => put({ size_sqft_min: e.target.value ? Number(e.target.value) : undefined })} /></td>
                    <td><input aria-label="Size to" type="number" min={0} value={c.size_sqft_max ?? ''} onChange={(e) => put({ size_sqft_max: e.target.value ? Number(e.target.value) : undefined })} /></td>
                    <td><input aria-label="Price" value={c.price ?? ''} onChange={(e) => put({ price: e.target.value })} placeholder="₹1.4 Cr onwards" /></td>
                    <td><button type="button" className="icon-btn" aria-label="Remove" onClick={() => set('configurations', configs.filter((_, j) => j !== i))}><Trash2 size={16} /></button></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <button type="button" className="btn btn-small" onClick={() => set('configurations', [...configs, { bhk: '' }])}><Plus size={15} aria-hidden="true" />Add a type</button>
        </fieldset>

        <fieldset className="is-wide">
          <legend>Site-visit slots</legend>
          <table className="grid-table">
            <thead><tr><th>Day</th><th>From</th><th>To</th><th><span className="sr-only">Remove</span></th></tr></thead>
            <tbody>
              {slots.map((s, i) => {
                const put = (patch: Partial<typeof s>) => set('visit_slots', slots.map((x, j) => (j === i ? { ...x, ...patch } : x)))
                return (
                  <tr key={i}>
                    <td><select aria-label="Day" value={s.day ?? 'Every day'} onChange={(e) => put({ day: e.target.value })}>{DAYS.map((d) => <option key={d}>{d}</option>)}</select></td>
                    <td><input aria-label="From" type="time" value={s.start ?? ''} onChange={(e) => put({ start: e.target.value })} /></td>
                    <td><input aria-label="To" type="time" value={s.end ?? ''} onChange={(e) => put({ end: e.target.value })} /></td>
                    <td><button type="button" className="icon-btn" aria-label="Remove" onClick={() => set('visit_slots', slots.filter((_, j) => j !== i))}><Trash2 size={16} /></button></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <button type="button" className="btn btn-small" onClick={() => set('visit_slots', [...slots, { day: 'Every day', start: '10:00', end: '18:00' }])}><Plus size={15} aria-hidden="true" />Add a slot</button>
        </fieldset>

        <fieldset className="is-wide pin">
          <legend>Location pin</legend>
          <Field label="Google Maps link">{(id) => <input id={id} type="url" value={pin.maps_url ?? ''} onChange={(e) => set('location_pin', { ...pin, maps_url: e.target.value || undefined })} placeholder="https://maps.app.goo.gl/…" />}</Field>
          <Field label="Latitude">{(id) => <input id={id} type="number" step="any" value={pin.lat ?? ''} onChange={(e) => set('location_pin', { ...pin, lat: e.target.value ? Number(e.target.value) : undefined })} />}</Field>
          <Field label="Longitude">{(id) => <input id={id} type="number" step="any" value={pin.lng ?? ''} onChange={(e) => set('location_pin', { ...pin, lng: e.target.value ? Number(e.target.value) : undefined })} />}</Field>
        </fieldset>

        <fieldset className="is-wide">
          <legend>Brochure</legend>
          <div className="row">
            {p.brochure_path
              ? <button type="button" className="btn" onClick={() => void run('open', async () => { window.open(await brochureLink(p.brochure_path!), '_blank', 'noopener') })}><FileText size={16} aria-hidden="true" />Open brochure</button>
              : <span className="muted">No brochure yet. Agents send it on WhatsApp when asked.</span>}
            <input ref={pdf} type="file" accept="application/pdf,image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void attach(f) }} />
            <button type="button" className="btn" disabled={busy !== null || !p.id} onClick={() => pdf.current?.click()}>
              <Upload size={16} aria-hidden="true" />{busy === 'upload' ? 'Uploading…' : p.brochure_path ? 'Replace' : 'Upload'}
            </button>
            {!p.id && <small className="muted">Save first to upload.</small>}
          </div>
        </fieldset>

        <Field label="Notes for agents" hint="Anything else agents may say: offers the team approved, landmarks, nearby schools. One fact per line." wide>
          {(id) => <textarea id={id} rows={5} value={p.notes ?? ''} onChange={(e) => set('notes', e.target.value)} />}
        </Field>
        <div className="is-wide row end"><button type="submit" className="btn btn-primary" disabled={busy !== null}>{busy === 'save' ? 'Saving…' : 'Save project'}</button></div>
      </form>
    </div>
  )
}
