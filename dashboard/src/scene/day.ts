import {
  BufferGeometry, CatmullRomCurve3, DirectionalLight, Float32BufferAttribute, Group, HemisphereLight, Line, LineBasicMaterial,
  LineSegments, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, PerspectiveCamera, PMREMGenerator, RingGeometry, Scene, ShaderMaterial,
  SphereGeometry, BackSide, SRGBColorSpace, TorusGeometry, TubeGeometry, Vector3, WebGLRenderer, NoToneMapping,
} from 'three'

// The working day in three dimensions. Each cable is one of KONU's phone lines, strung across the sky
// from 7 am to 7 pm. Each bead is a call, on the line and at the minute it was made. Signals run down
// a cable for as long as somebody on it is talking.

export type Bead = { name: string; at: number; line: number; seconds: number; kind: 'visit' | 'spoke' | 'missed' }
export type Place = { x: number; y: number }
export type Frame = { beads: Map<string, Place>; leads: Map<string, number>; hours: Place[]; now: Place }
/** A name written beside a bead: to the right of all three lines, or inside the arch. */
export type Label = { name: string; side: 'out' | 'in' }
type Options = { beads: Bead[]; labels: Label[]; now: number; hours: number[]; still: boolean; onFrame: (f: Frame) => void }

const RISE = 7
const SET = 19
const LINES = 3
const FAR = -9 // the morning is further away than the evening
const NEAR = 2.4
const EYE = 15
const SKY = 6.2 // world height, at the depth of z = 0, between the horizon and the top of the canvas

const ink = { visit: 0xf4004d, spoke: 0x0a639c, missed: 0x4f9bc8, signal: 0x1e9df0 }
const ease = (t: number) => 1 - (1 - t) ** 4
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v))

export function createDay(canvas: HTMLCanvasElement, opts: Options) {
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' })
  renderer.outputColorSpace = SRGBColorSpace
  renderer.toneMapping = NoToneMapping
  const scene = new Scene()
  const camera = new PerspectiveCamera(45, 1, 0.1, 80)

  // a small painted sky, only seen as reflections in the beads and cables
  const room = new Scene()
  room.add(new Mesh(new SphereGeometry(10, 24, 16), new ShaderMaterial({
    side: BackSide,
    vertexShader: 'varying vec3 p;void main(){p=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `varying vec3 p;void main(){
      vec3 c=mix(vec3(.62,.84,.98),vec3(.16,.52,.9),smoothstep(-.1,.9,p.y));
      c=mix(c,vec3(.93,.98,1.),smoothstep(.02,-.25,p.y));
      c+=vec3(2.6)*smoothstep(.94,.985,dot(p,normalize(vec3(.55,.62,.56))));
      c+=vec3(.9)*smoothstep(.86,.97,dot(p,normalize(vec3(-.7,.5,.5))));
      gl_FragColor=vec4(c,1.);}`,
  })))
  const bake = new PMREMGenerator(renderer)
  const sky = bake.fromScene(room, 0.02)
  scene.environment = sky.texture
  bake.dispose()
  scene.add(new HemisphereLight(0xffffff, 0xbfe3ff, 0.95))
  const sun = new DirectionalLight(0xffffff, 1.7)
  sun.position.set(6, 9, 8)
  scene.add(sun)

  const world = new Group()
  scene.add(world)

  let size = { w: 0, h: 0, from: 0.3, to: 0.94 }
  let left = -5
  let right = 5
  const point = (hour: number, line: number, into = new Vector3()) => {
    const u = (hour - RISE) / (SET - RISE)
    const s = Math.sin(clamp(u) * Math.PI)
    const lane = line - (LINES + 1) / 2
    // three arches, one inside the other, and each one a little nearer than the last
    const mid = (left + right) / 2
    const reach = 1 + lane * gap
    into.set(mid + (left + (right - left) * u - mid) * reach, s ** 0.92 * 5.75 * lift * (1 + lane * gap * 0.8), FAR + (NEAR - FAR) * u + lane * 0.5 * s)
    return into
  }
  let lift = 1
  let gap = 0.085
  let bulk = 1 // beads shrink with the arch on a phone

  const material = {
    cable: new MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.3, clearcoat: 0.6, clearcoatRoughness: 0.2, envMapIntensity: 1.1, emissive: 0xffffff, emissiveIntensity: 0.16 }),
    ahead: new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55 }),
    hanger: new LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5 }),
    signal: new MeshBasicMaterial({ color: ink.signal }),
    live: new MeshPhysicalMaterial({ color: 0xd9f1ff, emissive: 0x7cc9ff, emissiveIntensity: 0.12, roughness: 0.1, clearcoat: 1, envMapIntensity: 1 }),
  }
  const ball = new SphereGeometry(1, 28, 18)
  const hoop = new TorusGeometry(1, 0.3, 14, 36)
  const halo = new RingGeometry(0.9, 1, 48)

  // ------------------------------------------------------------ calls
  const beads = opts.beads.map((b) => {
    const missed = b.kind === 'missed'
    const mat = new MeshPhysicalMaterial({
      color: ink[b.kind], roughness: missed ? 0.4 : 0.16, clearcoat: missed ? 0 : 1, clearcoatRoughness: 0.08, envMapIntensity: missed ? 0.4 : 0.5, transparent: true,
    })
    const mesh = new Mesh(missed ? hoop : ball, mat)
    const r = missed ? 0.12 : (b.kind === 'visit' ? 0.19 : 0.125) + 0.07 * Math.sqrt(b.seconds / 130)
    world.add(mesh)
    return { ...b, mesh, mat, r, home: new Vector3(), size: 0, speed: 0, up: 0, upSpeed: 0, fade: 1 }
  })

  // ------------------------------------------------------------ who is talking now
  const live = Array.from({ length: LINES }, (_, i) => {
    const mesh = new Mesh(ball, material.live)
    const rings = [0, 1].map(() => new Mesh(halo, new MeshBasicMaterial({ color: ink.signal, transparent: true, opacity: 0 })))
    const signals = Array.from({ length: 4 }, () => new Mesh(ball, material.signal))
    world.add(mesh, ...rings, ...signals)
    return { line: i + 1, mesh, rings, signals, on: 0, want: 0, home: new Vector3() }
  })

  // ------------------------------------------------------------ cables, rebuilt when the canvas changes shape
  let cables: Mesh[] = []
  let posts: LineSegments | Line | null = null
  const drawn: { geo: TubeGeometry; total: number; from: number; to: number }[] = []
  function build() {
    for (const c of cables) { world.remove(c); c.geometry.dispose() }
    if (posts) { world.remove(posts); posts.geometry.dispose() }
    cables = []
    drawn.length = 0
    const tube = (line: number, a: number, b: number, r: number, mat: MeshPhysicalMaterial | MeshBasicMaterial) => {
      const n = 90
      const path = new CatmullRomCurve3(Array.from({ length: n + 1 }, (_, i) => point(a + ((b - a) * i) / n, line)))
      const geo = new TubeGeometry(path, 160, r, 10)
      const mesh = new Mesh(geo, mat)
      world.add(mesh)
      cables.push(mesh)
      drawn.push({ geo, total: geo.index!.count, from: a, to: b })
    }
    for (let line = 1; line <= LINES; line++) {
      tube(line, RISE, opts.now, 0.042, material.cable)
      tube(line, opts.now, SET, 0.02, material.ahead)
    }
    const at: number[] = []
    for (let h = RISE + 1; h < SET; h++) {
      const p = point(h, 2)
      at.push(p.x, p.y, p.z, p.x, 0, p.z)
    }
    posts = new LineSegments(new BufferGeometry().setAttribute('position', new Float32BufferAttribute(at, 3)), material.hanger)
    world.add(posts)
    for (const b of beads) point(b.at, b.line, b.home)
    for (const l of live) point(opts.now, l.line, l.home)
  }

  function resize(w: number, h: number, from: number, to: number, density: number) {
    size = { w, h, from, to }
    renderer.setPixelRatio(density)
    renderer.setSize(w, h, false)
    // standing at ground level looking straight ahead, showing only what is above the horizon
    camera.fov = (Math.atan(SKY / EYE) * 360) / Math.PI
    camera.aspect = w / (h * 2)
    camera.setViewOffset(w, h * 2, 0, 0, w, h)
    camera.updateProjectionMatrix()
    const half = SKY * camera.aspect
    left = (from * 2 - 1) * half * ((EYE - FAR) / EYE)
    right = (to * 2 - 1) * half * ((EYE - NEAR) / EYE)
    lift = w < 560 ? 0.94 : 1
    bulk = w < 560 ? 0.74 : 1
    gap = w < 560 ? 0.075 : 0.085
    build()
    // how far each label has to stand off so that it clears the other two lines
    camera.position.set(0, 0, EYE)
    world.rotation.y = 0
    world.position.y = 0
    world.updateMatrixWorld()
    camera.updateMatrixWorld()
    for (const l of opts.labels) {
      const b = beads.find((x) => x.name === l.name)!
      const at = place(b.home)
      let best = { off: Infinity, x: at.x }
      for (let h = b.at - 2; h <= Math.min(SET, b.at + 2); h += 0.02) {
        const p = place(point(h, l.side === 'out' ? LINES : 1, along))
        const off = Math.abs(p.y - at.y)
        if (off < best.off) best = { off, x: p.x }
      }
      frame.leads.set(l.name, Math.max(0, best.x - at.x))
    }
    if (opts.still || paused) draw(performance.now())
  }

  // ------------------------------------------------------------ the moving parts
  const look = { x: 0, y: 0, tx: 0, ty: 0 }
  const born = performance.now()
  let focus: ReadonlySet<string> | null = null
  let near: string | null = null
  let paused = false
  let running = false
  let visible = true
  let last = born
  const v = new Vector3()
  const place = (p: Vector3): Place => { v.copy(p).applyMatrix4(world.matrixWorld).project(camera); return { x: ((v.x + 1) / 2) * size.w, y: ((1 - v.y) / 2) * size.h } }
  const frame: Frame = { beads: new Map(), leads: new Map(), hours: [], now: { x: 0, y: 0 } }
  const ground = new Vector3()
  const along = new Vector3()

  function draw(time: number) {
    if (!size.w) return
    const dt = Math.min(0.05, (time - last) / 1000)
    last = time
    const age = opts.still ? 99 : (time - born) / 1000
    const t = time / 1000

    // the day is drawn from morning to now, and the calls arrive as the line reaches them
    const front = RISE + (SET - RISE) * ease(clamp(age / 1.7))
    for (const d of drawn) {
      const part = clamp((front - d.from) / (d.to - d.from))
      d.geo.setDrawRange(0, Math.floor((d.total * part) / 60) * 60)
    }
    material.hanger.opacity = 0.5 * clamp((age - 0.5) / 0.9)

    look.x += (look.tx - look.x) * Math.min(1, dt * 4)
    look.y += (look.ty - look.y) * Math.min(1, dt * 4)
    camera.position.set(look.x * 1.15, 0, EYE)
    world.rotation.y = -look.x * 0.035
    world.position.y = look.y * 0.1
    world.updateMatrixWorld()
    camera.updateMatrixWorld()

    for (const b of beads) {
      const chosen = focus?.has(b.name)
      const want = front < b.at ? 0 : (near === b.name ? 1.35 : 1) * (focus ? (chosen ? 1.5 : 0.7) : 1)
      const wantUp = chosen ? 0.34 : 0
      if (opts.still) { b.size = want; b.up = wantUp } else {
        b.speed += ((want - b.size) * 210 - b.speed * 19) * dt
        b.size += b.speed * dt
        b.upSpeed += ((wantUp - b.up) * 120 - b.upSpeed * 13) * dt
        b.up += b.upSpeed * dt
      }
      b.fade += ((focus && !chosen ? 0.28 : 1) - b.fade) * (opts.still ? 1 : Math.min(1, dt * 8))
      b.mat.opacity = b.fade
      b.mesh.visible = b.size > 0.01
      b.mesh.position.copy(b.home)
      b.mesh.position.y += b.up + (chosen && !opts.still && !paused ? Math.sin(t * 2.2 + b.at * 3) * 0.04 : 0)
      b.mesh.scale.setScalar(Math.max(0.001, b.size * b.r * bulk))
      if (b.kind === 'missed') b.mesh.lookAt(camera.position)
      frame.beads.set(b.name, place(b.mesh.position))
    }

    const beat = opts.still || paused ? 0 : t
    for (const l of live) {
      l.on += (l.want - l.on) * (opts.still ? 1 : Math.min(1, dt * 5))
      const shown = l.on * clamp((age - 1.5) / 0.4)
      const hum = 1 + 0.07 * Math.sin(beat * 9 + l.line * 2) + 0.05 * Math.sin(beat * 14.3 + l.line)
      l.mesh.visible = shown > 0.02
      l.mesh.position.copy(l.home)
      l.mesh.scale.setScalar(Math.max(0.001, 0.185 * shown * hum * bulk))
      l.rings.forEach((r, i) => {
        const k = (beat * 0.55 + i * 0.5 + l.line * 0.21) % 1
        r.visible = shown > 0.1
        r.position.copy(l.home)
        r.lookAt(camera.position)
        r.scale.setScalar((0.2 + k * 0.5) * bulk)
        ;(r.material as MeshBasicMaterial).opacity = (1 - k) ** 1.6 * 0.9 * shown
      })
      l.signals.forEach((s, i) => {
        const k = (beat * 0.16 + i / l.signals.length + l.line * 0.13) % 1
        s.visible = shown > 0.5 && !focus && beat > 0
        point(RISE + (opts.now - RISE) * k, l.line, along)
        s.position.copy(along)
        s.scale.setScalar(0.062 * Math.sin(Math.min(1, k * 6) * Math.PI * 0.5))
      })
    }

    frame.hours = opts.hours.map((h) => place(ground.set(point(h, 2, along).x, 0, along.z)))
    frame.now = place(live[size.w < 560 ? 0 : LINES - 1].home)
    renderer.render(scene, camera)
    opts.onFrame(frame)
  }

  const loop = (time: number) => {
    if (!running) return
    draw(time)
    requestAnimationFrame(loop)
  }
  const wake = () => {
    const go = visible && !paused && !opts.still && !document.hidden
    if (go && !running) { running = true; last = performance.now(); requestAnimationFrame(loop) }
    if (!go) running = false
  }
  // while held still, a change is drawn until it settles, then nothing moves
  let settle = 0
  const nudge = () => {
    if (running || !size.w) return
    const until = performance.now() + (opts.still ? 0 : 700)
    cancelAnimationFrame(settle)
    const step = (time: number) => { draw(time); if (time < until && !running) settle = requestAnimationFrame(step) }
    last = performance.now()
    settle = requestAnimationFrame(step)
  }
  document.addEventListener('visibilitychange', wake)
  const watch = new IntersectionObserver(([e]) => { visible = e.isIntersecting; wake() })
  watch.observe(canvas)
  wake()

  return {
    resize,
    setFocus(names: ReadonlySet<string> | null) { focus = names; nudge() },
    setNear(name: string | null) { if (name !== near) { near = name; nudge() } },
    setTalking(on: boolean[]) { live.forEach((l, i) => { l.want = on[i] ? 1 : 0 }); if (!running) nudge() },
    setPaused(p: boolean) { paused = p; wake(); if (p) nudge() },
    lookAt(x: number, y: number) { look.tx = x; look.ty = y },
    /** The call closest to a point on the canvas, if one is near enough to mean it. */
    pick(x: number, y: number, reach: number): string | null {
      let best: string | null = null
      let far = reach
      for (const [name, p] of frame.beads) { const d = Math.hypot(p.x - x, p.y - y); if (d < far) { far = d; best = name } }
      return best
    },
    dispose() {
      running = false
      cancelAnimationFrame(settle)
      watch.disconnect()
      document.removeEventListener('visibilitychange', wake)
      scene.traverse((o) => { if (o instanceof Mesh || o instanceof Line) { o.geometry.dispose(); for (const m of [o.material].flat()) m.dispose() } })
      sky.dispose()
      renderer.dispose()
    },
  }
}
export type DayScene = ReturnType<typeof createDay>
