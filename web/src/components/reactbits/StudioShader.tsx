import { useContext, useLayoutEffect, useRef } from 'react'
import { resolveBufferRatio } from './render-scale'
import { fragmentFor, reiwaMark, type ShaderId } from './studio-source'
import { StudioTheme, studioPalette, usesStudioMark } from './studio-theme'

type Options = Record<string, unknown>
const limit = (v: unknown, min: number, max: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : 1

// Only a monochrome mask enters the GPU. Keep the built-in mark if decoding or CORS fails.
function mask(img?: HTMLImageElement) {
  const tile = document.createElement('canvas')
  tile.width = tile.height = 512
  const g = tile.getContext('2d')
  if (!g) throw Error('Missing canvas')
  if (!img) {
    g.scale(1.38, 1.38)
    g.translate(-519, -110)
    g.fillStyle = '#fff'
    g.fill(new Path2D(reiwaMark))
  } else {
    const k = 490 / Math.max(img.naturalWidth, img.naturalHeight)
    const w = img.naturalWidth * k, h = img.naturalHeight * k
    g.drawImage(img, 256 - w / 2, 256 - h / 2, w, h)
    const frame = g.getImageData(0, 0, 512, 512), d = frame.data
    let opaque = 0, peak = 0
    for (let i = 3; i < d.length; i += 4) opaque += d[i]! / 255
    for (let i = 0; i < d.length; i += 4) {
      const luma = (d[i]! + d[i + 1]! + d[i + 2]!) / 765
      const value = d[i + 3]! * (opaque > w * h * .964 ? 1 - luma : 1)
      peak = Math.max(value, peak)
      d[i] = value
      d[i + 3] = 255
    }
    if (peak < 12) throw Error('Empty mask')
    g.putImageData(frame, 0, 0)
  }
  return tile
}

function mount(canvas: HTMLCanvasElement, id: ShaderId) {
  const gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false })
  if (!gl) throw Error('WebGL unavailable')
  const program = gl.createProgram()
  const buffer = gl.createBuffer()
  const texture = gl.createTexture()
  let disposed = false, frame = 0, observer: ResizeObserver | undefined
  let image: HTMLImageElement | undefined
  let pointer = false, px = 0, py = 0, x = 0, y = 0
  let speed = 1, elapsed = 2.4, last = 0, lastLogo: string | null | undefined
  let quality = 1, slowFrames = 0
  const move = (e: PointerEvent) => {
    const box = canvas.getBoundingClientRect()
    px = Math.min(.5, Math.max(-.5, (e.clientX - box.left) / Math.max(1, box.width) - .5))
    py = Math.min(.5, Math.max(-.5, .5 - (e.clientY - box.top) / Math.max(1, box.height)))
  }
  const dispose = () => {
    disposed = true
    if (image) image.onload = null
    observer?.disconnect()
    window.removeEventListener('pointermove', move)
    cancelAnimationFrame(frame)
    gl.deleteBuffer(buffer)
    gl.deleteTexture(texture)
    gl.deleteProgram(program)
    canvas.remove()
    if (!gl.isContextLost()) gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
  try {
    if (!program || !buffer || !texture) throw Error('WebGL allocation')
    for (const [type, source] of [
      [gl.VERTEX_SHADER, 'attribute vec2 v;void main(){gl_Position=vec4(v,0.,1.);}'],
      [gl.FRAGMENT_SHADER, fragmentFor(id)],
    ] as const) {
      const shader = gl.createShader(type)
      if (!shader) throw Error('Shader allocation')
      gl.shaderSource(shader, source)
      gl.compileShader(shader)
      gl.attachShader(program, shader)
      gl.deleteShader(shader)
    }
    gl.bindAttribLocation(program, 0, 'v')
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error('Shader link failed')
    gl.useProgram(program)
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    const upload = (img?: HTMLImageElement) =>
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, mask(img))
    const location = (name: string) => gl.getUniformLocation(program, name)
    const time = location('time'), pos = location('pointer'), resolution = location('res')
    const resize = () => {
      const w = canvas.clientWidth, h = canvas.clientHeight
      if (!w || !h) return
      const ratio = resolveBufferRatio(w, h, Math.min(2, window.devicePixelRatio || 1, Math.sqrt(480000 / (w*h))) * quality)
      const width = Math.max(1, Math.round(w * ratio)), height = Math.max(1, Math.round(h * ratio))
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width
        canvas.height = height
      }
      gl.viewport(0, 0, width, height)
      gl.uniform2f(resolution, width, height)
    }
    const draw = (now: number) => {
      if (disposed || gl.isContextLost()) return
      frame = requestAnimationFrame(draw)
      const dt = last ? now - last : 0
      if (dt > 0 && dt < 15) return
      last = now
      if (document.hidden) return
      slowFrames = Math.max(0, slowFrames + (dt > 38 ? 1 : -1))
      if (slowFrames >= 24 && quality > .65) {
        quality *= .8
        slowFrames = 0
        resize()
      }
      elapsed += Math.min(dt, 75) * speed / 1000
      x += (px - x) * .1
      y += (py - y) * .1
      gl.uniform2f(pos, x, y)
      gl.uniform1f(time, elapsed)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    }
    resize()
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(resize)
      observer.observe(canvas)
    }
    frame = requestAnimationFrame(draw)
    return {
      dispose,
      configure(props: Options, primary?: string, logo?: string | null) {
        speed = limit(props.speed, .15, 2) * (props.reverse === true ? -1 : 1)
        if (pointer !== (props.interactive === true)) {
          pointer = !pointer
          if (pointer) window.addEventListener('pointermove', move, { passive: true })
          else { window.removeEventListener('pointermove', move); px = py = 0 }
        }
        gl.uniform1f(location('soften'), props.softHighlights === false ? 0 : 1)
        gl.uniform1f(location('gain'), limit(props.brightness, .2, 1.3))
        gl.uniform1f(location('zoom'), limit(props.scale, .72, 1.42))
        studioPalette(props.themeColors === true ? primary : undefined, props.colors).forEach((hex, i) => {
          const n = parseInt(hex.slice(1), 16)
          gl.uniform3f(location('abc'.charAt(i)), (n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255)
        })
        if (!usesStudioMark(id) || lastLogo === (logo || null)) return
        lastLogo = logo || null
        if (image) image.onload = null
        upload()
        if (!logo || !/^(?:data:image\/(?:png|webp|jpeg);base64,|https:\/\/|\/uploads\/branding\/)/i.test(logo)) return
        const next = new Image()
        image = next
        next.crossOrigin = 'anonymous'
        next.referrerPolicy = 'no-referrer'
        next.onload = () => {
          if (!disposed && next === image && next.naturalWidth * next.naturalHeight <= 16000000) {
            try { upload(next) } catch { /* keep the fallback */ }
          }
        }
        next.src = logo
      },
    }
  } catch (error) {
    dispose()
    throw error
  }
}

// The id comes from the compiled registry. Props can only change uniforms.
export function shaderFor(id: ShaderId) {
  return function StudioShader(props: Options) {
    const container = useRef<HTMLDivElement>(null)
    const controller = useRef<ReturnType<typeof mount> | null>(null)
    const { primary, logo } = useContext(StudioTheme)
    useLayoutEffect(() => {
      const host = container.current
      if (!host) return
      // A fresh canvas for every setup, even when StrictMode reuses the host.
      const node = document.createElement('canvas')
      node.dataset.studioShader = id
      node.style.cssText = 'display:block;width:100%;height:100%'
      host.appendChild(node)
      const instance = mount(node, id)
      controller.current = instance
      return () => { controller.current = null; instance.dispose() }
    }, [])
    useLayoutEffect(() => { controller.current?.configure(props, primary, logo) }, [props, primary, logo])
    return <div ref={container} style={{ width: "100%", height: "100%" }} aria-hidden="true" />
  }
}
