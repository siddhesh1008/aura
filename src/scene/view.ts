import * as THREE from 'three'
import { closedPart, colourOf, isOn, isOpen, levelOf } from '../entities'
import { baseHeight, CATALOG, sizeOf, stretchOf, WALL_NAMES, WALLS, wallShown, wrapAngle, type Design, type Item, type Mood, type Room, type Wall } from '../model'
import type { Entities } from '../protocol'
import type { Sky } from '../weather'
import { floorTexture } from './floor'
import { build, dispose, type Built } from './furniture'
import { skyTexture } from './sky'
import { closeUp, limitZoom, zoomAround, type Frame } from './zoom'

const WALL = 0.12, SLAB = 0.14, EDGE = 0.1, FADE_MS = 260, LIGHT_MS = 380, ZOOM_MS = 240, HOME_MS = 450

const MOODS: Record<Mood, { sky: string; ground: string; fill: number; sun: string; key: number; window: string }> = {
  day: { sky: '#ffffff', ground: '#cbb9a2', fill: 2.1, sun: '#fff1da', key: 2.3, window: '#cfe8fb' },
  dusk: { sky: '#a3a8dc', ground: '#5b4650', fill: 1.55, sun: '#ffb294', key: 1.0, window: '#f0a277' },
  night: { sky: '#6477bd', ground: '#2a2a45', fill: 0.7, sun: '#8ea6ff', key: 0.45, window: '#1c2850' },
}

/** One WebGL context draws every room, because browsers only allow a few at once. */
let shared: THREE.WebGLRenderer | undefined
const views = new Set<RoomView>()
function renderer() {
  if (shared) return shared
  shared = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  shared.shadowMap.enabled = true
  shared.shadowMap.type = THREE.PCFShadowMap
  shared.toneMapping = THREE.NeutralToneMapping
  shared.setPixelRatio(1)
  shared.domElement.addEventListener('webglcontextrestored', () => views.forEach((v) => v.refresh()))
  return shared
}

const skies = new Map<string, THREE.Texture>()
const skyFor = (sky: Sky, mood: Mood) => {
  const key = `${sky}|${mood}`
  if (!skies.has(key)) skies.set(key, skyTexture(sky, mood))
  return skies.get(key)!
}

interface Node extends Built { item: Item; shown: boolean; power: number; level: number; goal: number; colour: THREE.Color; leaf?: THREE.Group; blind?: THREE.Mesh; frame?: THREE.MeshStandardMaterial }
export interface Look { mood: Mood; sky?: Sky; entities: Entities }
/** Where an item is in the picture, in CSS pixels. */
export interface Spot { id: string; left: number; top: number; width: number; height: number }

export class RoomView {
  private scene = new THREE.Scene()
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 80)
  private hemi = new THREE.HemisphereLight()
  private sun = new THREE.DirectionalLight()
  private shell = new THREE.Group()
  private walls = {} as Record<Wall, { mesh: THREE.Mesh; materials: THREE.MeshStandardMaterial[]; seen: number }>
  private nodes = new Map<string, Node>()
  private outline = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: '#7fe0d0', depthTest: false, transparent: true }))
  private marked = ''
  private room: Room
  private items: Item[]
  private look?: Look
  private sunTurn?: number
  private zoomed = 1
  /** The spot in the room that a close-up is centred on, so it stays in view while the room turns. */
  private focus?: THREE.Vector3
  private whole: Frame = { x: 0, y: 0, w: 1, h: 1 }
  private near: Frame = this.whole
  private home: { azimuth: number; elevation: number }
  private turn?: { azimuth: number; elevation: number; t: number }
  private glide?: { from: number; to: number; u: number; v: number; t: number }
  private frame = 0
  private last = 0
  private observer: ResizeObserver
  private started = false
  /** Called after the camera moved, so buttons over the picture can follow. */
  onMove?: (spots: Spot[]) => void

  constructor(private canvas: HTMLCanvasElement, design: Design, private options: { pad: number; shadows: number }) {
    renderer()
    this.room = { ...design.room }; this.items = design.items; this.home = this.angle
    this.sun.castShadow = true
    this.sun.shadow.mapSize.setScalar(options.shadows > 3 ? 2048 : 1024)
    this.sun.shadow.radius = 5; this.sun.shadow.normalBias = 0.03
    this.outline.renderOrder = 10; this.outline.visible = false
    this.scene.add(this.hemi, this.sun, this.sun.target, this.shell, this.outline)
    this.buildShell(); this.buildItems()
    views.add(this)
    this.observer = new ResizeObserver(() => this.draw(performance.now()))
    this.observer.observe(canvas)
  }

  destroy() {
    cancelAnimationFrame(this.frame)
    this.observer.disconnect()
    views.delete(this)
    this.shell.traverse((o) => { if (o instanceof THREE.Mesh) for (const m of [o.material].flat()) (m as THREE.MeshStandardMaterial).map?.dispose() })
    dispose(this.scene)
    this.sun.dispose()
  }

  refresh() { cancelAnimationFrame(this.frame); this.frame = requestAnimationFrame(this.draw) }

  setLook(look: Look) {
    this.look = look
    const mood = MOODS[look.mood]
    this.hemi.color.set(mood.sky); this.hemi.groundColor.set(mood.ground); this.hemi.intensity = mood.fill
    this.sun.color.set(mood.sun); this.sun.intensity = mood.key
    const map = look.sky ? skyFor(look.sky, look.mood) : null
    for (const node of this.nodes.values()) {
      const e = look.entities[node.item.entity]
      if (node.light) {
        // Never fully dark while on: a lamp at 1% still shows which one it is.
        node.goal = isOn(e) ? 0.14 + 0.86 * levelOf(e) : 0
        if (node.goal) node.colour.set(colourOf(node.item, e)).lerp(new THREE.Color('#fff'), 0.12)
      }
      if (node.leaf) { node.leaf.rotation.y = isOpen(e) ? -1.15 : 0; node.frame!.color.set(isOpen(e) ? '#2c2622' : node.item.color) }
      if (node.blind) {
        const down = e && e.id.startsWith('cover.') ? closedPart(e) : 0
        node.blind.visible = down > 0.01 && node.shown
        node.blind.scale.y = Math.max(0.01, down); node.blind.position.y = 0.54 - (1.08 * down) / 2
      }
      if (node.item.type === 'window') node.group.traverse((o) => {
        if (!(o instanceof THREE.Mesh) || (o.material as THREE.Material).name !== 'sky') return
        const pane = o.material as THREE.MeshBasicMaterial
        if (!pane.map !== !map) pane.needsUpdate = true
        pane.map = map; pane.color.set(map ? '#ffffff' : mood.window)
      })
    }
    this.refresh()
  }

  get angle() { return { azimuth: this.room.azimuth, elevation: this.room.elevation } }
  setAngle(azimuth: number, elevation: number) {
    this.turn = undefined
    this.room.azimuth = wrapAngle(azimuth); this.room.elevation = Math.min(65, Math.max(15, elevation))
    this.refresh()
  }

  get zoom() { return this.zoomed }
  /** Zooms around a point of the picture, given in CSS pixels, or around its middle. Returns whether anything changes. */
  zoomBy(factor: number, at?: { x: number; y: number }, smooth = false): boolean {
    const { clientWidth: cw, clientHeight: ch } = this.canvas, from = this.zoomed, to = limitZoom((smooth && this.glide ? this.glide.to : from) * factor)
    if (!cw || !ch || (to === from && !this.glide)) return false
    const u = at ? at.x / cw : 0.5, v = at ? at.y / ch : 0.5
    this.glide = smooth ? { from, to, u, v, t: 0 } : undefined
    if (!smooth) { this.aim(cw / ch); this.zoomTo(to, u, v) }
    this.refresh()
    return true
  }
  /** Whether the room is seen as it was drawn: from the same side, and all of it. */
  get atHome() { return this.zoomed === 1 && Math.abs(wrapAngle(this.room.azimuth - this.home.azimuth + 180) - 180) < 0.01 && Math.abs(this.room.elevation - this.home.elevation) < 0.01 }
  /** The home view at once, without the movement. */
  reset() {
    this.turn = this.glide = this.focus = undefined
    this.zoomed = 1
    Object.assign(this.room, this.home)
    this.refresh()
  }
  goHome() { this.turn = { ...this.angle, t: 0 }; this.zoomBy(0, undefined, true); this.refresh() }
  /** Moves a close-up along with a finger, in CSS pixels. */
  pan(dx: number, dy: number) {
    const { clientWidth: cw, clientHeight: ch } = this.canvas
    if (!cw || !ch || this.zoomed === 1) return
    this.glide = undefined
    this.aim(cw / ch)
    this.centre(closeUp(this.whole, this.zoomed, this.near.x - (dx / cw) * this.near.w, this.near.y + (dy / ch) * this.near.h))
    this.refresh()
  }
  private zoomTo(zoom: number, u: number, v: number) { const next = zoomAround(this.whole, this.near, zoom, u, v); this.zoomed = zoom; this.centre(next) }
  /** Finds what is in the middle of the picture: something low in the room, or else the wall behind it. */
  private centre({ x, y }: Frame) {
    this.near = closeUp(this.whole, this.zoomed, x, y)
    if (this.zoomed === 1) { this.focus = undefined; return }
    const { room, camera } = this, p = new THREE.Vector3(x, y, -25).applyMatrix4(camera.matrixWorld), d = camera.getWorldDirection(new THREE.Vector3())
    const sides = ([[p.x, d.x, room.width], [p.z, d.z, room.depth]] as const).map(([at, by, size]) => [(-size / 2 - at) / by, (size / 2 - at) / by].sort((a, b) => a - b))
    const enter = Math.max(sides[0][0], sides[1][0]), leave = Math.min(sides[0][1], sides[1][1])
    this.focus = p.addScaledVector(d, enter <= leave ? Math.min(leave, Math.max(enter, (0.4 - p.y) / d.y)) : 0)
  }

  /** Outlines one item, to tell two similar lamps apart. */
  mark(id: string) { this.marked = id; this.placeOutline(); this.refresh() }
  private placeOutline() {
    const node = this.nodes.get(this.marked)
    this.outline.visible = !!node
    if (!node) return
    const { mount } = CATALOG[node.item.type], [w, h, d] = sizeOf(node.item)
    this.outline.geometry.dispose()
    this.outline.geometry = new THREE.EdgesGeometry(new THREE.BoxGeometry(w + 0.05, h + 0.03, d + 0.05))
    this.outline.geometry.translate(0, mount === 'wall' ? 0 : mount === 'ceiling' ? -h / 2 : h / 2, mount === 'wall' ? d / 2 : 0)
    this.outline.position.copy(node.group.position); this.outline.rotation.copy(node.group.rotation)
  }

  // --- building ----------------------------------------------------------------

  private buildItems() {
    for (const item of this.items) {
      const built = build(item), { group, light } = built
      const node: Node = { ...built, item, shown: true, power: light?.intensity ?? 0, level: 0, goal: 0, colour: new THREE.Color(item.glow ?? '#ffc58a') }
      if (light && this.options.shadows <= 3) light.shadow.mapSize.setScalar(512)
      if (item.type === 'door') {
        const [frame, ...leaf] = [...group.children] as THREE.Mesh[]
        node.frame = frame.material as THREE.MeshStandardMaterial
        node.leaf = new THREE.Group(); node.leaf.position.x = -0.4
        for (const part of leaf) { part.position.x += 0.4; node.leaf.add(part) }
        group.add(node.leaf)
      }
      if (item.type === 'window') {
        node.blind = new THREE.Mesh(new THREE.BoxGeometry(1.27, 1.08, 0.012), new THREE.MeshStandardMaterial({ color: '#e9e2d3', roughness: 0.95 }))
        node.blind.position.z = 0.058; node.blind.receiveShadow = true; node.blind.visible = false
        group.add(node.blind)
      }
      group.position.set(item.x, baseHeight(item, this.items, this.room), item.z)
      group.rotation.y = item.wall ? WALLS[item.wall].spin : item.rot
      group.scale.set(...stretchOf(item))
      this.nodes.set(item.id, node)
      this.scene.add(group)
    }
  }

  private buildShell() {
    const { room } = this, { width: w, depth: d, height: h } = room
    const reach = Math.max(w, d) * 0.9 + 1
    Object.assign(this.sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach }); this.sun.shadow.camera.updateProjectionMatrix()
    const add = (sx: number, sy: number, sz: number, material: THREE.Material | THREE.Material[], x: number, y: number, z: number) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), material)
      mesh.position.set(x, y, z); mesh.castShadow = mesh.receiveShadow = true
      this.shell.add(mesh)
      return mesh
    }
    const map = floorTexture(room.floor)
    map.repeat.set(w / 2, d / 2)
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshStandardMaterial({ map, roughness: room.floor === 'carpet' ? 1 : 0.6 }))
    floor.rotation.x = -Math.PI / 2; floor.position.y = 0.001; floor.receiveShadow = true
    this.shell.add(floor)
    add(w + WALL * 2, SLAB, d + WALL * 2, new THREE.MeshStandardMaterial({ color: '#dcd6cc', roughness: 0.9 }), 0, -SLAB / 2, 0)
    const trim = new THREE.MeshStandardMaterial({ color: '#f3efe7', roughness: 0.7 }), top = new THREE.Color(room.wall).lerp(new THREE.Color('#fff'), 0.55)
    for (const name of WALL_NAMES) {
      const { axis, side } = WALLS[name], across = axis === 'x'
      const finish = () => {
        const paint = new THREE.MeshStandardMaterial({ color: room.wall, roughness: 0.95 }), cap = new THREE.MeshStandardMaterial({ color: top, roughness: 0.95 })
        return { materials: [paint, cap], faces: across ? [cap, cap, cap, paint, paint, paint] : [paint, paint, cap, paint, cap, cap] }
      }
      const part = (from: number, to: number, faces: THREE.Material[]) => {
        const at = side * ((across ? d : w) / 2 + WALL / 2), y = (from + to) / 2
        return across ? add(w + WALL * 2, to - from, WALL, faces, 0, y, at) : add(WALL, to - from, d, faces, at, y, 0)
      }
      part(0, EDGE, finish().faces)
      const { materials, faces } = finish()
      this.walls[name] = { mesh: part(EDGE, h, faces), materials, seen: +wallShown(name, room.azimuth) }
      const at = side * ((across ? d : w) / 2 - 0.009)
      if (across) add(w, 0.09, 0.018, trim, 0, 0.045, at); else add(0.018, 0.09, d, trim, at, 0.045, 0)
    }
  }

  // --- drawing -----------------------------------------------------------------

  private aim(ratio: number) {
    const { room, camera } = this, az = THREE.MathUtils.degToRad(room.azimuth), el = THREE.MathUtils.degToRad(room.elevation)
    const target = new THREE.Vector3(0, room.height / 2, 0)
    camera.position.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).multiplyScalar(25).add(target)
    camera.lookAt(target); camera.updateMatrixWorld()
    const box = new THREE.Box3(), hw = room.width / 2 + WALL, hd = room.depth / 2 + WALL
    for (const x of [-hw, hw]) for (const z of [-hd, hd]) for (const y of [-SLAB, room.height]) box.expandByPoint(new THREE.Vector3(x, y, z).applyMatrix4(camera.matrixWorldInverse))
    let w = box.max.x - box.min.x + this.options.pad * 2, h = box.max.y - box.min.y + this.options.pad * 2
    if (ratio > w / h) w = h * ratio; else h = w / ratio
    const cx = (box.max.x + box.min.x) / 2, cy = (box.max.y + box.min.y) / 2
    this.whole = { x: cx, y: cy, w, h }
    const at = this.focus?.clone().applyMatrix4(camera.matrixWorldInverse)
    this.near = closeUp(this.whole, this.zoomed, at?.x ?? cx, at?.y ?? cy)
    this.frameUp()
  }
  private frameUp() { const { x, y, w, h } = this.near; Object.assign(this.camera, { left: x - w / 2, right: x + w / 2, top: y + h / 2, bottom: y - h / 2 }); this.camera.updateProjectionMatrix() }

  private draw = (now: number) => {
    const { clientWidth: cw, clientHeight: ch } = this.canvas
    if (!this.look || !cw || !ch) return
    cancelAnimationFrame(this.frame)
    // Lamps are already lit the first time a room appears; after that they fade.
    const still = !this.started || matchMedia('(prefers-reduced-motion: reduce)').matches
    const ms = still ? Infinity : this.last ? Math.min(50, now - this.last) : 16
    const { turn, home, room } = this
    if (turn) {
      turn.t = Math.min(1, turn.t + ms / HOME_MS)
      // The short way round, slowing down towards the end.
      const part = 1 - (1 - turn.t) ** 3, by = wrapAngle(home.azimuth - turn.azimuth + 180) - 180
      room.azimuth = turn.t === 1 ? home.azimuth : wrapAngle(turn.azimuth + by * part)
      room.elevation = turn.elevation + (home.elevation - turn.elevation) * part
      if (turn.t === 1) this.turn = undefined
    }
    let moving = this.settle(ms) || !!this.turn
    this.started = true
    this.aim(cw / ch)
    const { glide } = this
    if (glide) {
      glide.t = Math.min(1, glide.t + ms / ZOOM_MS)
      this.zoomTo(glide.t === 1 ? glide.to : glide.from * (glide.to / glide.from) ** (1 - (1 - glide.t) ** 3), glide.u, glide.v)
      this.frameUp()
      if (glide.t === 1) this.glide = undefined; else moving = true
    }
    const gl = renderer(), dpr = Math.min(devicePixelRatio, 2), w = Math.round(cw * dpr), h = Math.round(ch * dpr)
    const size = gl.getSize(new THREE.Vector2())
    if (size.x < w || size.y < h) gl.setSize(Math.max(size.x, w), Math.max(size.y, h), false)
    gl.setViewport(0, 0, w, h); gl.setScissor(0, 0, w, h); gl.setScissorTest(true)
    gl.render(this.scene, this.camera)
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h }
    const g = this.canvas.getContext('2d')!
    g.clearRect(0, 0, w, h)
    g.drawImage(gl.domElement, 0, gl.domElement.height - h, w, h, 0, 0, w, h)
    this.onMove?.(this.spots(cw, ch))
    this.last = moving ? now : 0
    if (moving) this.frame = requestAnimationFrame(this.draw)
  }

  /** Moves lamps, walls and daylight towards where they should be. Returns whether there is more to do. */
  private settle(ms: number): boolean {
    const { room } = this
    let moving = false
    const step = (from: number, to: number, by: number) => { const gap = to - from, next = Math.abs(gap) <= by ? to : from + Math.sign(gap) * by; if (next !== to) moving = true; return next }
    let casting = 0
    for (const node of this.nodes.values()) {
      if (!node.light) continue
      node.level = step(node.level, node.goal, ms / LIGHT_MS)
      const { heat } = CATALOG[node.item.type], lit = node.level > 0
      node.light.visible = lit
      node.light.intensity = node.power * node.level
      node.light.castShadow = lit && !heat && casting++ < this.options.shadows
      if (!heat && lit) node.light.color.copy(node.colour)
      for (const m of node.glowing) { if (!heat && lit) m.emissive.copy(node.colour); m.emissiveIntensity = lit ? (heat ? 0.34 : node.item.type === 'tv' ? 0.85 : 0.45 + 0.7 * node.level) * Math.min(1, node.level * 4) : 0 }
    }
    for (const name of WALL_NAMES) {
      const wall = this.walls[name]
      wall.seen = step(wall.seen, wallShown(name, room.azimuth) ? 1 : 0, ms / FADE_MS)
      wall.mesh.visible = wall.seen > 0
      for (const m of wall.materials) { if (m.transparent !== wall.seen < 1) { m.transparent = wall.seen < 1; m.needsUpdate = true } m.opacity = wall.seen }
    }
    for (const node of this.nodes.values()) {
      const shown = !node.item.wall || this.walls[node.item.wall].seen > 0.5
      if (shown === node.shown) continue
      node.shown = shown
      // Only its body goes: a lamp on a hidden wall still lights the room.
      node.group.traverse((o) => { if (o instanceof THREE.Mesh) o.visible = shown && (o !== node.blind || node.blind.scale.y > 0.01) })
    }
    const goal = Math.floor(wrapAngle(room.azimuth) / 90) * 90, from = this.sunTurn ?? goal
    const near = from + (wrapAngle(goal - from + 180) - 180), turned = step(from, near, (ms / FADE_MS) * 90)
    this.sunTurn = turned === near ? goal : turned
    const a = THREE.MathUtils.degToRad(this.sunTurn), x = room.width * 0.55, z = room.depth * 0.9
    this.sun.position.set(x * Math.cos(a) + z * Math.sin(a), 6.5, z * Math.cos(a) - x * Math.sin(a))
    return moving
  }

  private spots(cw: number, ch: number): Spot[] {
    return [...this.nodes.values()].filter((n) => n.item.entity && n.shown).map(({ item, group }) => {
      const { mount } = CATALOG[item.type], [w, h, d] = sizeOf(item), xs: number[] = [], ys: number[] = []
      const low = mount === 'wall' ? -h / 2 : mount === 'ceiling' ? -h : 0, near = mount === 'wall' ? 0 : -d / 2
      const turn = new THREE.Euler(0, group.rotation.y, 0)
      for (const x of [-w / 2, w / 2]) for (const y of [low, low + h]) for (const z of [near, near + d]) {
        const p = new THREE.Vector3(x, y, z).applyEuler(turn).add(group.position).project(this.camera)
        xs.push(((p.x + 1) / 2) * cw); ys.push(((1 - p.y) / 2) * ch)
      }
      const left = Math.min(...xs), top = Math.min(...ys)
      return { id: item.id, left, top, width: Math.max(...xs) - left, height: Math.max(...ys) - top }
    // Close up, some things are outside the picture.
    }).filter((s) => s.left < cw && s.top < ch && s.left + s.width > 0 && s.top + s.height > 0)
  }
}
