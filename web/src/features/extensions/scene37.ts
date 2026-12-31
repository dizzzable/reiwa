import { position37, shot37, type Scene37, type Sprite37, type Sample37 } from '@/lib/api-client/studio37'

export type Point = { x: number; y: number }
export type Press = Point & { at: number; pointer: number | 'keyboard' }
export type Sight = {
  cursor: Point
  press?: Press
  keyboard?: boolean
  impact?: NonNullable<ReturnType<typeof shot37>> & { at: number; point: Point }
}

type Colors = Record<Scene37['objects'][number]['tone'] | 'primaryFg' | 'back', string>

function colorsOf(canvas: HTMLCanvasElement): Colors {
  const css = getComputedStyle(canvas)
  const token = (name: string) => css.getPropertyValue(name).trim() || css.color
  return {
    accent: token('--brand-primary'), ink: token('--brand-ink-text'), text: token('--brand-foreground'),
    primaryFg: token('--brand-primary-fg'), surface: token('--color-surface'), back: css.backgroundColor,
  }
}

// The only author-controlled images are the bounded, decoded pixel matrices
// in the signed-in game response. A canvas never loads URLs or markup.
function textures(sprites: Sprite37[], colors: Colors) {
  const palette = [colors.accent, colors.ink, colors.surface, colors.text, colors.primaryFg,
    '#ef4444', '#f97316', '#facc15', '#22c55e', '#06b6d4', '#3b82f6', '#a855f7', '#ec4899', '#ffffff', '#000000']
  return new Map(sprites.map(sprite => [sprite.id, {
    fps: sprite.fps, frames: sprite.frames.map(rows => {
      const tile = document.createElement('canvas')
      tile.width = rows[0].length
      tile.height = rows.length
      const ctx = tile.getContext('2d')
      if (ctx) rows.forEach((row, y) => {
        for (let x = 0; x < row.length; x++) {
          const color = palette[parseInt(row[x], 16) - 1]
          if (!color) continue
          ctx.fillStyle = color
          ctx.fillRect(x, y, 1, 1)
        }
      })
      return tile
    }),
  }] as const))
}

function circle(ctx: CanvasRenderingContext2D, point: Point, radius: number) {
  ctx.beginPath()
  ctx.arc(point.x, point.y, radius, 0, Math.PI * 2)
}

function trajectory(ctx: CanvasRenderingContext2D, path: Point[], length: number, ink: string, dashed = false) {
  if (length < 1) return
  const stop = Math.min(length, path.length)
  ctx.save()
  ctx.strokeStyle = ctx.fillStyle = ink
  ctx.lineWidth = 6
  ctx.lineCap = 'round'
  ctx.beginPath()
  if (dashed) ctx.setLineDash([6, 18])
  for (let i = 0; i < stop; i++) ctx.lineTo(path[i].x, path[i].y)
  ctx.stroke()
  circle(ctx, path[stop - 1], dashed ? 9 : 13)
  ctx.fill()
  ctx.restore()
}

function drawShape(ctx: CanvasRenderingContext2D, body: Scene37['objects'][number], colors: Colors) {
  const { w, h, kind } = body
  const size = Math.min(w, h)
  const tone = colors[body.tone]
  ctx.fillStyle = ctx.strokeStyle = tone
  ctx.lineWidth = Math.max(3, Math.min(7, size / 10))
  ctx.beginPath()
  if (body.shape === 'circle') circle(ctx, { x: 0, y: 0 }, w / 2)
  else ctx.rect(-w / 2, -h / 2, w, h)
  ctx.save()
  ctx.globalAlpha *= kind === 'wall' ? .64 : kind === 'decoration' ? .35 : .23
  ctx.fill()
  ctx.restore()
  if (kind === 'decoration') return
  if (kind === 'hazard') ctx.setLineDash([10, 7])
  ctx.stroke()
  ctx.setLineDash([])
  ctx.strokeStyle = ctx.fillStyle = body.tone === 'surface' ? colors.text : tone
  if (kind === 'target') {
    circle(ctx, { x: 0, y: 0 }, size / 4)
    ctx.stroke()
    circle(ctx, { x: 0, y: 0 }, size / 10)
    ctx.fill()
  } else if (kind === 'hazard') {
    const d = size / 5
    ctx.beginPath()
    ctx.moveTo(-d, -d)
    ctx.lineTo(d, d)
    ctx.moveTo(-d, d)
    ctx.lineTo(d, -d)
    ctx.stroke()
  }
}

function aim(ctx: CanvasRenderingContext2D, scene: Scene37, sight: Sight, ms: number, seed: number, ink: string) {
  const { press, cursor } = sight
  ctx.save()
  ctx.strokeStyle = ink
  ctx.lineWidth = 6
  if (press) {
    if (scene.gesture === 'hold') {
      const fraction = Math.min(1, Math.max(0, (ms - press.at) / scene.holdMs))
      ctx.beginPath()
      ctx.arc(press.x, press.y, 65, -Math.PI / 2, Math.PI * 2 * fraction - Math.PI / 2)
      ctx.stroke()
    } else if (scene.gesture !== 'tap') {
      trajectory(ctx, [press, cursor], 2, ink)
      if (scene.gesture === 'launch') {
        // Use the canonical simulation, including wall bounces and target motion.
        const gesture: Sample37 = [press.x, press.y, cursor.x, cursor.y, press.at, ms]
        const flight = shot37(scene, gesture, seed)
        if (flight) trajectory(ctx, flight.path, flight.path.length, ink, true)
      }
    }
  }
  if (sight.keyboard || press) {
    circle(ctx, cursor, 30)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(cursor.x - 42, cursor.y)
    ctx.lineTo(cursor.x + 42, cursor.y)
    ctx.moveTo(cursor.x, cursor.y - 42)
    ctx.lineTo(cursor.x, cursor.y + 42)
    ctx.stroke()
  }
  ctx.restore()
}

/** One sprite atlas per mounted scene. Rebuild only on an actual theme change. */
export function createPainter(canvas: HTMLCanvasElement, scene: Scene37, sprites: Sprite37[], seed: number) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  let colors = colorsOf(canvas)
  let atlas = textures(sprites, colors)
  let lastCheck = -Infinity
  return (ms: number, sight: Sight, reduced: boolean) => {
    if (ms - lastCheck > 500) {
      lastCheck = ms
      const next = colorsOf(canvas)
      if ((Object.keys(next) as (keyof Colors)[]).some(k => colors[k] !== next[k])) {
        colors = next
        atlas = textures(sprites, colors)
      }
    }
    const scale = canvas.width / 1000
    ctx.setTransform(scale, 0, 0, scale, 0, 0)
    ctx.clearRect(0, 0, 1000, 1000)
    ctx.imageSmoothingEnabled = false
    ctx.save()
    ctx.fillStyle = colors.ink
    ctx.globalAlpha = .14
    for (let x = 50; x < 1000; x += 100) {
      for (let y = 50; y < 1000; y += 100) ctx.fillRect(x, y, 4, 4)
    }
    ctx.restore()
    for (const body of scene.objects) {
      const location = position37(body, ms, seed)
      if (!location.visible) continue
      ctx.save()
      ctx.translate(location.x, location.y)
      const elapsed = Math.max(0, ms - body.fromMs)
      const sprite = body.sprite && atlas.get(body.sprite)
      if (!reduced && body.motion === 'pulse') ctx.globalAlpha = .8 + .2 * Math.cos(elapsed / 220)
      // Rotating a physical box misrepresents the bounds of the collision.
      if (!reduced && body.motion === 'spin' && (body.kind === 'decoration' || body.shape === 'circle')) {
        ctx.rotate(elapsed / 600)
      }
      if (sprite) {
        const frame = reduced ? 0 : Math.floor(elapsed * sprite.fps / 1000) % sprite.frames.length
        ctx.drawImage(sprite.frames[frame], -body.w / 2, -body.h / 2, body.w, body.h)
      } else {
        drawShape(ctx, body, colors)
      }
      ctx.restore()
    }
    const impact = sight.impact
    if (impact) {
      const age = Math.max(0, ms - impact.at)
      const flight = scene.gesture === 'launch' && !reduced ? Math.max(0, (impact.path.length - 1) * 10) : 0
      if (age < flight) {
        trajectory(ctx, impact.path, Math.floor(age / 10) + 1, colors.text)
      } else if (age - flight < 500) {
        const point = impact.path.at(-1) ?? impact.point
        ctx.save()
        const fraction = (age - flight) / 500
        ctx.globalAlpha = reduced ? 1 : 1 - fraction
        ctx.strokeStyle = colors.text
        ctx.lineWidth = 7
        circle(ctx, point, reduced ? 42 : 32 + 42 * fraction)
        ctx.stroke()
        ctx.restore()
      }
    }
    aim(ctx, scene, sight, ms, seed, colors.text)
  }
}
