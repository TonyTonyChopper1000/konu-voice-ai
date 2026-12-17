import { useEffect, useRef } from 'react'

const VERT = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}'

// Cloud sheet seen from below, lit from the upper right. Colours stay light blue at every hour.
const FRAG = `
precision highp float;
uniform vec2 r; uniform float t; uniform float dusk;
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float v = 0., a = .5; mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
  for (int i = 0; i < 6; i++) { v += a * noise(p); p = m * p; a *= .5; } return v; }
float cloud(vec2 p){ float w = fbm(p * .7 - t * .006); return fbm(p + vec2(w * 1.1, w * .5) + vec2(t * .012, 0.)); }
void main(){
  vec2 uv = gl_FragCoord.xy / r; float aspect = r.x / r.y;
  vec3 top = mix(vec3(.447, .780, 1.), vec3(.431, .737, .965), dusk);
  vec3 low = mix(vec3(.902, .969, 1.), vec3(.839, .929, .992), dusk);
  vec3 sky = mix(low, top, smoothstep(0., 1., uv.y * .95 + .05 * uv.x));
  float depth = 1. / (uv.y * .62 + .50);
  vec2 p = vec2((uv.x - .5) * aspect * depth * 1.15 + 5.2, depth * 2.9 + 1.3);
  float n = cloud(p), lit = cloud(p + vec2(.10, -.13));
  float cover = smoothstep(.50, .74, n);
  float shade = clamp(.62 + (n - lit) * 3.2, 0., 1.);
  vec3 body = mix(mix(vec3(.745, .890, .988), vec3(.690, .835, .945), dusk), vec3(1.), shade);
  float fade = smoothstep(.0, .42, uv.y);
  gl_FragColor = vec4(mix(sky, body, cover * fade * .92), 1.);
}`

type Props = { dusk: boolean; paused: boolean }

/** The sky behind every page. A still CSS gradient shows if WebGL is not there. */
export function Sky({ dusk, paused }: Props) {
  const ref = useRef<HTMLCanvasElement>(null)
  const state = useRef({ dusk, paused, draw: () => {} })
  state.current.dusk = dusk
  state.current.paused = paused

  useEffect(() => {
    const canvas = ref.current
    const gl = canvas?.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'low-power' })
    if (!canvas || !gl) return
    const compile = (type: number, src: string) => {
      const s = gl.createShader(type)!
      gl.shaderSource(s, src)
      gl.compileShader(s)
      return s
    }
    const prog = gl.createProgram()!
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT))
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG))
    gl.linkProgram(prog)
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return
    gl.useProgram(prog)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    const p = gl.getAttribLocation(prog, 'p')
    gl.enableVertexAttribArray(p)
    gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0)
    const at = (n: string) => gl.getUniformLocation(prog, n)
    const [uR, uT, uD] = [at('r'), at('t'), at('dusk')]

    let time = 40, last = 0, frame = 0, seen = true
    const draw = () => {
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.uniform2f(uR, canvas.width, canvas.height)
      gl.uniform1f(uT, time)
      gl.uniform1f(uD, state.current.dusk ? 1 : 0)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      canvas.dataset.ready = 'true'
    }
    state.current.draw = draw
    const still = window.matchMedia('(prefers-reduced-motion: reduce)')
    const loop = (now: number) => {
      frame = requestAnimationFrame(loop)
      if (now - last < 40) return // 25 frames a second is plenty for clouds
      const step = Math.min(now - last, 80) / 1000
      last = now
      if (!seen || document.hidden || state.current.paused || still.matches) return
      time += step
      draw()
    }
    const size = new ResizeObserver(() => {
      const scale = Math.min(window.devicePixelRatio || 1, 1.5) * 0.6
      canvas.width = Math.max(2, Math.round(canvas.clientWidth * scale))
      canvas.height = Math.max(2, Math.round(canvas.clientHeight * scale))
      draw()
    })
    size.observe(canvas)
    const view = new IntersectionObserver(([e]) => { seen = e.isIntersecting })
    view.observe(canvas)
    const lost = (e: Event) => { e.preventDefault(); cancelAnimationFrame(frame); delete canvas.dataset.ready }
    canvas.addEventListener('webglcontextlost', lost)
    frame = requestAnimationFrame(loop)
    return () => {
      cancelAnimationFrame(frame); size.disconnect(); view.disconnect()
      canvas.removeEventListener('webglcontextlost', lost)
      state.current.draw = () => {}
    }
  }, [])

  useEffect(() => { state.current.draw() }, [dusk])

  return <div className="sky" data-dusk={dusk} aria-hidden="true"><canvas ref={ref} /></div>
}
