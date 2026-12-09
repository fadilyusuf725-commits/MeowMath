import { Edges, PointerLockControls } from '@react-three/drei'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type CSSProperties } from 'react'
import * as THREE from 'three'
import { ArchitectureLoadingScreen } from './ArchitectureLoadingScreen'
import { createLocalId, type CreativeDesign } from '../lib/progress'
import {
  architecturePlacementsToShape,
  architectureSolids,
  coordinateLabel,
  getArchitectureSolid,
  legacyShapeToArchitecturePlacements,
  normalizeArchitecturePlacements,
  validateArchitecturePlacement,
  type ArchitecturePlacedSolid,
  type ArchitectureSolidId,
  type GridDimensions,
  type Shape,
  type Voxel,
} from '../lib'

/** A saved creation. `shape` remains for v1 compatibility; `placedSolids` is the new source of truth. */
export interface ArchitectureStudioDesign {
  readonly title: string
  readonly grid: GridDimensions
  readonly shape: Shape
  readonly placedSolids: readonly ArchitecturePlacedSolid[]
  readonly presetId: ArchitecturePresetId
  readonly savedAt: string
}

/** Data accepted when restoring a previously saved creation. */
export interface ArchitectureStudioInitialDesign {
  readonly title?: string
  readonly grid?: GridDimensions
  readonly shape?: Shape
  readonly placedSolids?: readonly ArchitecturePlacedSolid[]
  readonly presetId?: ArchitecturePresetId
}

/** Older ids stay supported so existing local creations can still be opened. */
export type ArchitecturePresetId = 'kanvas' | 'pondok-mio' | 'menara-kumis' | 'gerbang-kota' | 'custom'

export interface ArchitectureStudioProps {
  readonly initialDesign?: ArchitectureStudioInitialDesign
  readonly onSave: (design: ArchitectureStudioDesign) => void | Promise<void>
  readonly onChange?: (draft: Omit<ArchitectureStudioDesign, 'savedAt'>) => void
  readonly onGoHome: () => void
  readonly onNewDesign: () => void
  readonly savedDesigns: readonly CreativeDesign[]
  readonly activeDesignId: string | null
  readonly onOpenDesign: (id: string) => void
  readonly onDeleteDesign: (id: string) => void | Promise<void>
  readonly libraryReady: boolean
  readonly libraryError: boolean
  readonly onRetryLibrary: () => void
  readonly minimumLoadingComplete: boolean
  /** Maximum number of complete solids a child can place. */
  readonly maxCells?: number
}

type CoordinateAxis = keyof Voxel
type MoveInput = { forward: number; strafe: number; vertical: number }
type BuilderOverlay = 'menu' | 'coordinates' | 'guide' | 'gallery' | 'save' | 'confirm-exit' | 'confirm-delete' | 'confirm-clear' | 'pieces' | null
type PendingBuilderAction = { readonly type: 'home' } | { readonly type: 'open'; readonly id: string } | { readonly type: 'new' }

const MIN_GRID_SIZE = 2
const MAX_GRID_SIZE = 16
const DEFAULT_GRID: GridDimensions = { width: 16, height: 10, depth: 16 }
const CELL_SIZE = 1.22
const TOUCH_MOVE_DEAD_ZONE = 12
const TOUCH_MOVE_RADIUS = 68

const panelStyle: CSSProperties = {
  background: '#fffaf5',
  border: '1px solid #eee2d9',
  borderRadius: 18,
  padding: '1rem',
}

const buttonStyle: CSSProperties = {
  alignItems: 'center',
  background: '#fff',
  border: '1px solid #e7ddd6',
  borderRadius: 11,
  color: '#55495b',
  cursor: 'pointer',
  display: 'inline-flex',
  font: 'inherit',
  fontSize: '.78rem',
  fontWeight: 900,
  justifyContent: 'center',
  minHeight: 44,
  padding: '.45rem .7rem',
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value))
}

function cleanGrid(grid?: GridDimensions): GridDimensions {
  return {
    width: clamp(Math.round(grid?.width ?? DEFAULT_GRID.width), MIN_GRID_SIZE, MAX_GRID_SIZE),
    height: clamp(Math.round(grid?.height ?? DEFAULT_GRID.height), MIN_GRID_SIZE, MAX_GRID_SIZE),
    depth: clamp(Math.round(grid?.depth ?? DEFAULT_GRID.depth), MIN_GRID_SIZE, MAX_GRID_SIZE),
  }
}

function initialPlacements(initialDesign: ArchitectureStudioInitialDesign | undefined, grid: GridDimensions): ArchitecturePlacedSolid[] {
  if (initialDesign?.placedSolids !== undefined) return normalizeArchitecturePlacements(grid, initialDesign.placedSolids)
  return legacyShapeToArchitecturePlacements(grid, initialDesign?.shape)
}

function initialDraftSnapshot(initialDesign: ArchitectureStudioInitialDesign | undefined): string {
  const grid = cleanGrid(initialDesign?.grid)
  const placements = initialPlacements(initialDesign, grid)
  return JSON.stringify({
    title: initialDesign?.title?.trim().slice(0, 32) || 'Karya Kota Mio',
    grid,
    shape: architecturePlacementsToShape(placements),
    placedSolids: placements,
    presetId: 'custom',
  })
}

function createPlacementId(): string {
  return createLocalId('bangun')
}

function isSameCoordinate(left: Voxel, right: Voxel): boolean {
  return left.x === right.x && left.y === right.y && left.z === right.z
}

function solidHeight(id: ArchitectureSolidId): number {
  switch (id) {
    case 'balok': return .62
    case 'kubus': return .84
    case 'prisma-segitiga': return .86
    case 'prisma-segiempat': return .86
    case 'limas-segiempat': return .9
    case 'limas-segitiga': return .9
    case 'tabung': return .84
    case 'kerucut': return .92
    case 'bola': return .84
  }
}

function SolidGeometry({ id }: { readonly id: ArchitectureSolidId }) {
  switch (id) {
    case 'kubus': return <boxGeometry args={[.84, .84, .84]} />
    case 'balok': return <boxGeometry args={[1.02, .62, .62]} />
    case 'prisma-segitiga': return <cylinderGeometry args={[.44, .44, .86, 3]} />
    case 'prisma-segiempat': return <cylinderGeometry args={[.43, .43, .86, 4]} />
    case 'limas-segiempat': return <coneGeometry args={[.5, .9, 4]} />
    case 'limas-segitiga': return <coneGeometry args={[.5, .9, 3]} />
    case 'tabung': return <cylinderGeometry args={[.42, .42, .84, 32]} />
    case 'kerucut': return <coneGeometry args={[.46, .92, 32]} />
    case 'bola': return <sphereGeometry args={[.43, 28, 20]} />
  }
}

/** A compact isometric drawing of the selected solid for the shape hotbar. */
function SolidPreviewIcon({ id, color }: { readonly id: ArchitectureSolidId; readonly color: string }) {
  const stroke = '#40584b'
  const shared = { stroke, strokeWidth: 1.25, strokeLinejoin: 'round' as const }

  return (
    <svg className="architecture-solid-preview" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      {id === 'kubus' ? <>
        <polygon points="24,5 42,15 24,25 6,15" fill={color} {...shared} />
        <polygon points="6,15 24,25 24,44 6,34" fill={color} {...shared} />
        <polygon points="24,25 42,15 42,34 24,44" fill={color} {...shared} />
        <polygon points="24,5 42,15 24,25 6,15" fill="#fff" fillOpacity=".3" />
        <polygon points="24,25 42,15 42,34 24,44" fill="#213b30" fillOpacity=".2" />
      </> : null}
      {id === 'balok' ? <>
        <polygon points="5,13 24,5 43,13 24,22" fill={color} {...shared} />
        <polygon points="5,13 24,22 24,41 5,32" fill={color} {...shared} />
        <polygon points="24,22 43,13 43,32 24,41" fill={color} {...shared} />
        <polygon points="5,13 24,5 43,13 24,22" fill="#fff" fillOpacity=".32" />
        <polygon points="24,22 43,13 43,32 24,41" fill="#213b30" fillOpacity=".2" />
      </> : null}
      {id === 'prisma-segitiga' ? <>
        <polygon points="8,15 22,7 39,17 24,25" fill={color} {...shared} />
        <polygon points="8,15 22,7 22,28 8,36" fill={color} {...shared} />
        <polygon points="8,36 24,25 39,17 22,28" fill={color} {...shared} />
        <polygon points="8,15 8,36 24,25" fill={color} {...shared} />
        <polygon points="8,15 22,7 39,17 24,25" fill="#fff" fillOpacity=".3" />
        <polygon points="8,36 24,25 39,17 22,28" fill="#213b30" fillOpacity=".2" />
      </> : null}
      {id === 'prisma-segiempat' ? <>
        <polygon points="24,5 40,14 24,23 8,14" fill={color} {...shared} />
        <polygon points="8,14 24,23 24,43 8,34" fill={color} {...shared} />
        <polygon points="24,23 40,14 40,34 24,43" fill={color} {...shared} />
        <polygon points="24,5 40,14 24,23 8,14" fill="#fff" fillOpacity=".3" />
        <polygon points="24,23 40,14 40,34 24,43" fill="#213b30" fillOpacity=".2" />
      </> : null}
      {id === 'limas-segiempat' ? <>
        <polygon points="24,6 7,31 24,41" fill={color} {...shared} />
        <polygon points="24,6 24,41 41,31" fill={color} {...shared} />
        <polygon points="24,6 7,31 24,22" fill="#fff" fillOpacity=".3" {...shared} />
        <polygon points="24,6 24,22 41,31" fill="#213b30" fillOpacity=".18" {...shared} />
        <polygon points="7,31 24,22 41,31 24,41" fill={color} {...shared} />
      </> : null}
      {id === 'limas-segitiga' ? <>
        <polygon points="24,5 8,36 25,28" fill={color} {...shared} />
        <polygon points="24,5 25,28 41,36" fill={color} {...shared} />
        <polygon points="8,36 25,28 41,36 24,43" fill={color} {...shared} />
        <polygon points="24,5 8,36 25,28" fill="#fff" fillOpacity=".26" />
        <polygon points="24,5 25,28 41,36" fill="#213b30" fillOpacity=".2" />
      </> : null}
      {id === 'tabung' ? <>
        <path d="M8 14 C8 9.6 15.2 6 24 6s16 3.6 16 8v20c0 4.4-7.2 8-16 8S8 38.4 8 34Z" fill={color} {...shared} />
        <path d="M24 7v36" fill="none" stroke="#213b30" strokeOpacity=".22" strokeWidth="1.3" />
        <ellipse cx="24" cy="14" rx="16" ry="8" fill="#fff" fillOpacity=".32" stroke={stroke} strokeWidth="1.25" />
        <path d="M8 34c0 4.4 7.2 8 16 8s16-3.6 16-8" fill="none" stroke={stroke} strokeWidth="1.25" />
      </> : null}
      {id === 'kerucut' ? <>
        <path d="M24 5 40 34c0 4.4-7.2 8-16 8S8 38.4 8 34Z" fill={color} {...shared} />
        <path d="M24 5 8 34c0 4.4 7.2 8 16 8Z" fill="#fff" fillOpacity=".24" />
        <path d="M24 5 40 34" fill="none" stroke={stroke} strokeWidth="1.25" />
        <ellipse cx="24" cy="34" rx="16" ry="8" fill={color} stroke={stroke} strokeWidth="1.25" />
        <path d="M8 34c0 4.4 7.2 8 16 8" fill="none" stroke="#fff" strokeOpacity=".4" strokeWidth="1.25" />
      </> : null}
      {id === 'bola' ? <>
        <defs>
          <radialGradient id={`architecture-sphere-${id}`} cx="32%" cy="27%" r="75%">
            <stop offset="0%" stopColor="#fff" stopOpacity=".85" />
            <stop offset="48%" stopColor={color} />
            <stop offset="100%" stopColor="#244333" stopOpacity=".72" />
          </radialGradient>
        </defs>
        <circle cx="24" cy="24" r="18" fill={`url(#architecture-sphere-${id})`} stroke={stroke} strokeWidth="1.25" />
        <ellipse cx="18" cy="16" rx="5" ry="3" fill="#fff" fillOpacity=".5" />
      </> : null}
    </svg>
  )
}

function scenePosition(origin: Voxel, grid: GridDimensions, height: number): readonly [number, number, number] {
  return [
    (origin.x - (grid.width - 1) / 2) * CELL_SIZE,
    origin.y * CELL_SIZE + height / 2,
    ((grid.depth - 1) / 2 - origin.z) * CELL_SIZE,
  ]
}

function CoordinateSolid({
  placement,
  grid,
  selected,
  ghost = false,
  allowed = true,
}: {
  readonly placement: ArchitecturePlacedSolid
  readonly grid: GridDimensions
  readonly selected: boolean
  readonly ghost?: boolean
  readonly allowed?: boolean
}) {
  const solid = getArchitectureSolid(placement.solidId)
  const height = solidHeight(placement.solidId)
  const position = scenePosition(placement.origin, grid, height)
  const hasEdges = placement.solidId !== 'tabung' && placement.solidId !== 'kerucut' && placement.solidId !== 'bola'
  const color = ghost ? (allowed ? '#43d17c' : '#ef5b50') : solid.color

  return (
    <group position={position} userData={{ architecturePlacementId: placement.id }}>
      <mesh castShadow={!ghost} receiveShadow scale={selected && !ghost ? 1.08 : 1}>
        <SolidGeometry id={placement.solidId} />
        <meshStandardMaterial color={color} transparent={ghost} opacity={ghost ? .48 : 1} emissive={selected || ghost ? color : '#000000'} emissiveIntensity={selected || ghost ? .16 : 0} roughness={.58} />
        {hasEdges ? <Edges color={ghost ? color : '#393b40'} linewidth={selected ? 2 : 1.2} /> : null}
      </mesh>
    </group>
  )
}

interface FirstPersonSceneProps {
  readonly grid: GridDimensions
  readonly placements: readonly ArchitecturePlacedSolid[]
  readonly selectedPlacementId: string | null
  readonly selectedSolidId: ArchitectureSolidId
  readonly coordinate: Voxel
  readonly placementAllowed: boolean
  readonly aimEnabled: boolean
  readonly mobile: boolean
  readonly interactionEnabled: boolean
  readonly moveInput: MoveInput
  readonly onAim: (coordinate: Voxel) => void
  readonly onSelectHotbar: (solidId: ArchitectureSolidId) => void
  readonly onPlace: () => void
  readonly onLock: () => void
  readonly onUnlock: () => void
  readonly onCameraReady: (camera: THREE.Camera) => void
  readonly onFirstFrameReady: () => void
}

function FirstPersonScene({
  grid,
  placements,
  selectedPlacementId,
  selectedSolidId,
  coordinate,
  placementAllowed,
  aimEnabled,
  mobile,
  interactionEnabled,
  moveInput,
  onAim,
  onSelectHotbar,
  onPlace,
  onLock,
  onUnlock,
  onCameraReady,
  onFirstFrameReady,
}: FirstPersonSceneProps) {
  const { camera, raycaster, scene, gl } = useThree()
  const keyState = useRef(new Set<string>())
  const moveRef = useRef(moveInput)
  const callbacks = useRef({ onAim, onSelectHotbar, onPlace })
  const lastAim = useRef<Voxel | null>(null)
  const hasReportedFirstFrame = useRef(false)
  moveRef.current = moveInput
  callbacks.current = { onAim, onSelectHotbar, onPlace }

  useEffect(() => {
    onCameraReady(camera)
  }, [camera, onCameraReady])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!interactionEnabled) return
      const target = event.target as HTMLElement | null
      const activeElement = document.activeElement as HTMLElement | null
      const isPointerLocked = document.pointerLockElement === gl.domElement
      const isGameControlFocused = activeElement === gl.domElement || activeElement?.classList.contains('architecture-start-look') === true
      const isTyping = target?.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target?.tagName ?? '')
      if (isTyping) return
      if (event.code === 'Escape' && isPointerLocked) {
        event.preventDefault()
        document.exitPointerLock()
        return
      }
      const hotbarIndex = Number(event.key) - 1
      if (hotbarIndex >= 0 && hotbarIndex < architectureSolids.length) {
        callbacks.current.onSelectHotbar(architectureSolids[hotbarIndex].id)
      }
      if (!event.repeat && (event.code === 'Enter' || event.code === 'NumpadEnter') && (isPointerLocked || isGameControlFocused)) {
        event.preventDefault()
        callbacks.current.onPlace()
        return
      }
      const controlKeys = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'ShiftLeft', 'ShiftRight']
      if (controlKeys.includes(event.code)) {
        event.preventDefault()
        keyState.current.add(event.code)
      }
    }
    const onKeyUp = (event: KeyboardEvent) => { keyState.current.delete(event.code) }
    const clearKeys = () => keyState.current.clear()
    const onPointerLockChange = () => {
      if (document.pointerLockElement !== gl.domElement) clearKeys()
    }
    const onVisibilityChange = () => {
      if (document.hidden) clearKeys()
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', clearKeys)
    document.addEventListener('pointerlockchange', onPointerLockChange)
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', clearKeys)
      document.removeEventListener('pointerlockchange', onPointerLockChange)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [gl.domElement, interactionEnabled])

  useFrame((_, delta) => {
    if (!hasReportedFirstFrame.current) {
      hasReportedFirstFrame.current = true
      onFirstFrameReady()
    }
    const keys = keyState.current
    if (!interactionEnabled) keys.clear()
    const keyboardForward = Number(keys.has('KeyW') || keys.has('ArrowUp')) - Number(keys.has('KeyS') || keys.has('ArrowDown'))
    const keyboardStrafe = Number(keys.has('KeyD') || keys.has('ArrowRight')) - Number(keys.has('KeyA') || keys.has('ArrowLeft'))
    const keyboardVertical = Number(keys.has('Space')) - Number(keys.has('ShiftLeft') || keys.has('ShiftRight'))
    const input = moveRef.current
    const forwardAmount = clamp(input.forward + keyboardForward, -1, 1)
    const strafeAmount = clamp(input.strafe + keyboardStrafe, -1, 1)
    const verticalAmount = clamp(input.vertical + keyboardVertical, -1, 1)

    const frameDelta = Math.min(delta, .05)
    if (interactionEnabled && (forwardAmount || strafeAmount || verticalAmount)) {
      const forward = new THREE.Vector3()
      camera.getWorldDirection(forward)
      forward.y = 0
      forward.normalize()
      const right = new THREE.Vector3().crossVectors(forward, camera.up).normalize()
      const movement = forward.multiplyScalar(forwardAmount).add(right.multiplyScalar(strafeAmount))
      if (movement.lengthSq() > 1) movement.normalize()
      camera.position.addScaledVector(movement, frameDelta * 5.2)
      camera.position.y += verticalAmount * frameDelta * 4.3
      const halfWidth = grid.width * CELL_SIZE / 2
      const halfDepth = grid.depth * CELL_SIZE / 2
      camera.position.x = clamp(camera.position.x, -halfWidth + .25, halfWidth - .25)
      camera.position.z = clamp(camera.position.z, -halfDepth + .25, halfDepth - .25)
      camera.position.y = clamp(camera.position.y, .55, grid.height * CELL_SIZE + 1.3)
    }

    if (!interactionEnabled || !aimEnabled) {
      lastAim.current = null
      return
    }

    raycaster.setFromCamera(new THREE.Vector2(0, 0), camera)
    for (const hit of raycaster.intersectObjects(scene.children, true)) {
      let parent: THREE.Object3D | null = hit.object
      let placementId: string | undefined
      while (parent) {
        const candidateId = parent.userData.architecturePlacementId
        if (typeof candidateId === 'string') {
          placementId = candidateId
          break
        }
        parent = parent.parent
      }

      let next: Voxel | null = null
      if (placementId) {
        const placement = placements.find((item) => item.id === placementId)
        if (placement && hit.face) {
          const normalMatrix = new THREE.Matrix3().getNormalMatrix(hit.object.matrixWorld)
          const normal = hit.face.normal.clone().applyMatrix3(normalMatrix)
          const axes: CoordinateAxis[] = ['x', 'y', 'z']
          const axis = axes.reduce((best, current) => Math.abs(normal[current]) > Math.abs(normal[best]) ? current : best)
          const step = axis === 'z' ? (normal.z >= 0 ? -1 : 1) : (normal[axis] >= 0 ? 1 : -1)
          next = { ...placement.origin, [axis]: placement.origin[axis] + step }
        }
      } else {
        let ground: THREE.Object3D | null = hit.object
        while (ground && ground.userData.architectureGround !== true) ground = ground.parent
        if (ground) {
          next = {
            x: Math.round(hit.point.x / CELL_SIZE + (grid.width - 1) / 2),
            y: 0,
            z: Math.round((grid.depth - 1) / 2 - hit.point.z / CELL_SIZE),
          }
        }
      }

      if (!next) continue
      const check = validateArchitecturePlacement(grid, placements, { origin: next }, selectedPlacementId ? { ignoreId: selectedPlacementId } : {})
      if (!check.valid && check.issue.code === 'OUT_OF_BOUNDS') continue
      if (!lastAim.current || !isSameCoordinate(lastAim.current, next)) {
        lastAim.current = next
        callbacks.current.onAim(next)
      }
      break
    }
  })

  const halfWidth = grid.width * CELL_SIZE / 2
  const halfDepth = grid.depth * CELL_SIZE / 2
  const gridSize = Math.max(grid.width, grid.depth) * CELL_SIZE

  return (
    <>
      <PointerLockControls enabled={!mobile} selector=".architecture-start-look" onLock={onLock} onUnlock={onUnlock} />
      <fog attach="fog" args={['#eaf1e8', 23, 56]} />
      <ambientLight intensity={1.25} />
      <directionalLight position={[-4, 12, 5]} intensity={1.55} castShadow />
      <hemisphereLight args={['#f8fbff', '#85ad72', .48]} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -.025, 0]} receiveShadow userData={{ architectureGround: true }}>
        <planeGeometry args={[grid.width * CELL_SIZE, grid.depth * CELL_SIZE]} />
        <meshStandardMaterial color="#82c96d" roughness={1} side={THREE.DoubleSide} />
      </mesh>
      <gridHelper args={[gridSize, Math.max(grid.width, grid.depth), '#529a5c', '#a6d68c']} position={[0, .006, 0]} />
      <axesHelper args={[2.1]} position={[-halfWidth + .25, .025, halfDepth - .25]} scale={[1, 1, -1]} />
      {placements.map((placement) => <CoordinateSolid key={placement.id} placement={placement} grid={grid} selected={placement.id === selectedPlacementId} />)}
      {(!selectedPlacementId || !isSameCoordinate(placements.find((item) => item.id === selectedPlacementId)?.origin ?? { x: -1, y: -1, z: -1 }, coordinate)) ? (
        <CoordinateSolid placement={{ id: 'preview', solidId: selectedSolidId, origin: coordinate }} grid={grid} selected={false} ghost allowed={placementAllowed} />
      ) : null}
    </>
  )
}

function CoordinateControl({
  axis,
  label,
  value,
  maximum,
  onChange,
}: {
  readonly axis: CoordinateAxis
  readonly label: string
  readonly value: number
  readonly maximum: number
  readonly onChange: (amount: number) => void
}) {
  return (
    <div className="architecture-coordinate">
      <span>{label}</span>
      <div>
        <button type="button" aria-label={`Koordinat ${axis.toUpperCase()} sebelumnya`} disabled={value === 0} onClick={() => onChange(-1)}>−</button>
        <strong aria-label={`Koordinat ${axis.toUpperCase()} ${value + 1}`}>{value + 1}<small>/{maximum}</small></strong>
        <button type="button" aria-label={`Koordinat ${axis.toUpperCase()} berikutnya`} disabled={value >= maximum - 1} onClick={() => onChange(1)}>+</button>
      </div>
    </div>
  )
}

function movementButtonProps(direction: keyof MoveInput, amount: number, setMove: (key: keyof MoveInput, value: number) => void) {
  return {
    onPointerDown: (event: ReactPointerEvent<HTMLButtonElement>) => {
      event.preventDefault()
      event.currentTarget.setPointerCapture(event.pointerId)
      setMove(direction, amount)
    },
    onPointerUp: () => setMove(direction, 0),
    onPointerCancel: () => setMove(direction, 0),
    onLostPointerCapture: () => setMove(direction, 0),
  }
}

/** Minecraft-inspired first-person creative mode, with existing local-save compatibility. */
export function ArchitectureStudio({
  initialDesign,
  onSave,
  onChange,
  onGoHome,
  onNewDesign,
  savedDesigns,
  activeDesignId,
  onOpenDesign,
  onDeleteDesign,
  libraryReady,
  libraryError,
  onRetryLibrary,
  minimumLoadingComplete,
  maxCells = 200,
}: ArchitectureStudioProps) {
  const initialGrid = cleanGrid(initialDesign?.grid)
  const [grid, setGrid] = useState<GridDimensions>(initialGrid)
  const [placedSolids, setPlacedSolids] = useState<ArchitecturePlacedSolid[]>(() => initialPlacements(initialDesign, initialGrid))
  const [designTitle, setDesignTitle] = useState(initialDesign?.title?.trim().slice(0, 32) || 'Karya Kota Mio')
  const [selectedSolidId, setSelectedSolidId] = useState<ArchitectureSolidId>('kubus')
  const [coordinate, setCoordinate] = useState<Voxel>({ x: 0, y: 0, z: 0 })
  const [selectedPlacementId, setSelectedPlacementId] = useState<string | null>(null)
  const [aimEnabled, setAimEnabled] = useState(true)
  const [pointerLocked, setPointerLocked] = useState(false)
  const [touchMode, setTouchMode] = useState(false)
  const [moveInput, setMoveInput] = useState<MoveInput>({ forward: 0, strafe: 0, vertical: 0 })
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [overlay, setOverlay] = useState<BuilderOverlay>(null)
  const [pendingAction, setPendingAction] = useState<PendingBuilderAction | null>(null)
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null)
  const [worldReady, setWorldReady] = useState(false)
  const [worldError, setWorldError] = useState(false)
  const [worldAttempt, setWorldAttempt] = useState(0)
  const [savedSnapshot, setSavedSnapshot] = useState(() => initialDraftSnapshot(initialDesign))
  const [notice, setNotice] = useState('Jelajahi dunia, bidik petak, lalu bangun kota versimu.')
  const canvasElement = useRef<HTMLCanvasElement | null>(null)
  const cameraRef = useRef<THREE.Camera | null>(null)
  const lookPointer = useRef<{ pointerId: number; x: number; y: number } | null>(null)
  const touchMovePointer = useRef<{ pointerId: number; x: number; y: number } | null>(null)
  const touchJoystickElement = useRef<HTMLDivElement | null>(null)
  const initialKey = JSON.stringify(initialDesign ?? {})

  useEffect(() => {
    const updateTouchMode = () => setTouchMode(window.matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0)
    updateTouchMode()
    window.addEventListener('resize', updateTouchMode)
    return () => window.removeEventListener('resize', updateTouchMode)
  }, [])

  useEffect(() => {
    const resetTransientControls = () => {
      setMoveInput({ forward: 0, strafe: 0, vertical: 0 })
      lookPointer.current = null
      touchMovePointer.current = null
      touchJoystickElement.current?.classList.remove('is-active')
    }
    const onVisibilityChange = () => {
      if (document.hidden) resetTransientControls()
    }
    window.addEventListener('blur', resetTransientControls)
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      window.removeEventListener('blur', resetTransientControls)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [])

  useEffect(() => {
    const restoredGrid = cleanGrid(initialDesign?.grid)
    const restoredPlacements = initialPlacements(initialDesign, restoredGrid)
    setGrid(restoredGrid)
    setPlacedSolids(restoredPlacements)
    setDesignTitle(initialDesign?.title?.trim().slice(0, 32) || 'Karya Kota Mio')
    setSelectedSolidId(restoredPlacements[0]?.solidId ?? 'kubus')
    setCoordinate(restoredPlacements[0]?.origin ?? { x: 0, y: 0, z: 0 })
    setSelectedPlacementId(null)
    setAimEnabled(true)
    setSaveState('idle')
    setSavedSnapshot(initialDraftSnapshot(initialDesign))
    setNotice(initialDesign ? 'Karyamu sudah dibuka. Pilih bangunan dari daftar untuk memindahkannya.' : 'Jelajahi dunia, bidik petak, lalu bangun kota versimu.')
  }, [initialKey])

  useEffect(() => {
    if (worldReady) return
    const timer = window.setTimeout(() => setWorldError(true), 12000)
    return () => window.clearTimeout(timer)
  }, [worldAttempt, worldReady])

  const selectedSolid = getArchitectureSolid(selectedSolidId)
  const selectedPlacement = placedSolids.find((placement) => placement.id === selectedPlacementId)
  const placementCheck = validateArchitecturePlacement(grid, placedSolids, { origin: coordinate }, selectedPlacementId ? { ignoreId: selectedPlacementId } : {})
  const capacity = Math.min(maxCells, grid.width * grid.height * grid.depth)
  const canAddAnother = placedSolids.length < capacity

  const draft = useMemo<Omit<ArchitectureStudioDesign, 'savedAt'>>(
    () => ({
      title: designTitle.trim() || 'Karya Kota Mio',
      grid: { ...grid },
      shape: architecturePlacementsToShape(placedSolids),
      placedSolids: placedSolids.map((placement) => ({ ...placement, origin: { ...placement.origin } })),
      presetId: 'custom',
    }),
    [designTitle, grid, placedSolids],
  )

  useEffect(() => { onChange?.(draft) }, [draft, onChange])

  const isDirty = JSON.stringify(draft) !== savedSnapshot

  const selectHotbar = useCallback((id: ArchitectureSolidId) => {
    setSelectedSolidId(id)
    setSelectedPlacementId(null)
    setSaveState('idle')
    setNotice(`${getArchitectureSolid(id).label} dipilih. Bidik petak kosong untuk meletakkannya.`)
  }, [])

  function setTargetFromAim(next: Voxel) {
    setCoordinate((current) => isSameCoordinate(current, next) ? current : next)
  }

  function updateCoordinate(axis: CoordinateAxis, amount: number) {
    const maximum = axis === 'x' ? grid.width - 1 : axis === 'y' ? grid.height - 1 : grid.depth - 1
    setCoordinate((current) => ({ ...current, [axis]: clamp(current[axis] + amount, 0, maximum) }))
    setAimEnabled(false)
    setSaveState('idle')
  }

  function selectPlacedSolid(id: string) {
    const placement = placedSolids.find((item) => item.id === id)
    if (!placement) return
    setSelectedPlacementId(id)
    setSelectedSolidId(placement.solidId)
    setCoordinate({ ...placement.origin })
    setAimEnabled(false)
    setSaveState('idle')
    setNotice(`${getArchitectureSolid(placement.solidId).label} di ${coordinateLabel(placement.origin)} dipilih. Atur koordinat untuk memindahkannya.`)
  }

  function placeOrMoveSolid() {
    if (!placementCheck.valid) {
      if (placementCheck.issue.code === 'OCCUPIED') {
        const other = getArchitectureSolid(placementCheck.issue.conflict.solidId)
        setNotice(`${coordinateLabel(coordinate)} sudah ditempati ${other.label}. Atur X, Y, atau Z agar bangun tidak bertumpuk.`)
      } else setNotice('Petak ini berada di luar dunia. Bidik rumput atau pilih koordinat yang tersedia.')
      return
    }
    if (selectedPlacement) {
      setPlacedSolids((current) => current.map((placement) => placement.id === selectedPlacement.id ? { ...placement, origin: { ...coordinate } } : placement))
      setNotice(`${getArchitectureSolid(selectedPlacement.solidId).label} dipindahkan ke ${coordinateLabel(coordinate)}.`)
      setSaveState('idle')
      return
    }
    if (!canAddAnother) {
      setNotice(`Dunia sudah memakai ${capacity} bangunan. Hapus satu dulu untuk melanjutkan.`)
      return
    }
    const placed: ArchitecturePlacedSolid = { id: createPlacementId(), solidId: selectedSolidId, origin: { ...coordinate } }
    setPlacedSolids((current) => [...current, placed])
    setSelectedPlacementId(null)
    setNotice(`${selectedSolid.label} diletakkan di ${coordinateLabel(coordinate)}. Pilih bentuk lain untuk melanjutkan.`)
    setSaveState('idle')
  }

  function removePlacedSolid(id: string) {
    const placement = placedSolids.find((item) => item.id === id)
    if (!placement) return
    setPlacedSolids((current) => current.filter((item) => item.id !== id))
    if (selectedPlacementId === id) setSelectedPlacementId(null)
    setNotice(`${getArchitectureSolid(placement.solidId).label} dihapus dari ${coordinateLabel(placement.origin)}.`)
    setSaveState('idle')
  }

  function clearAllSolids() {
    if (placedSolids.length === 0) {
      setNotice('Dunia masih kosong. Pilih bangun dari hotbar untuk mulai.')
      return
    }
    setPlacedSolids([])
    setSelectedPlacementId(null)
    setCoordinate({ x: 0, y: 0, z: 0 })
    setAimEnabled(true)
    setNotice('Dunia sudah kosong. Siap untuk ide baru!')
    setSaveState('idle')
  }

  function openOverlay(nextOverlay: Exclude<BuilderOverlay, null>) {
    if (document.pointerLockElement) document.exitPointerLock()
    setMoveInput({ forward: 0, strafe: 0, vertical: 0 })
    lookPointer.current = null
    touchMovePointer.current = null
    touchJoystickElement.current?.classList.remove('is-active')
    setOverlay(nextOverlay)
  }

  function runPendingAction(action: PendingBuilderAction) {
    setOverlay(null)
    setPendingAction(null)
    if (action.type === 'home') onGoHome()
    else if (action.type === 'open') onOpenDesign(action.id)
    else onNewDesign()
  }

  function requestAction(action: PendingBuilderAction) {
    if (isDirty) {
      setPendingAction(action)
      openOverlay('confirm-exit')
      return
    }
    runPendingAction(action)
  }

  function requestOpenDesign(id: string) {
    if (id === activeDesignId) {
      setOverlay(null)
      return
    }
    requestAction({ type: 'open', id })
  }

  function requestDeleteDesign(id: string) {
    setPendingDeleteId(id)
    openOverlay('confirm-delete')
  }

  async function confirmDeleteDesign() {
    if (!pendingDeleteId) return
    const deletedId = pendingDeleteId
    try {
      await onDeleteDesign(deletedId)
      setPendingDeleteId(null)
      setOverlay('gallery')
      setNotice('Karya dihapus dari perangkat ini.')
    } catch {
      setPendingDeleteId(null)
      setOverlay('gallery')
      setNotice('Karya belum terhapus. Coba lagi.')
    }
  }

  function retryWorld() {
    setWorldError(false)
    setWorldReady(false)
    setWorldAttempt((attempt) => attempt + 1)
  }

  useEffect(() => {
    if (!overlay) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      setPendingAction(null)
      setPendingDeleteId(null)
      setOverlay(null)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [overlay])

  function setMove(direction: keyof MoveInput, amount: number) {
    setMoveInput((current) => ({ ...current, [direction]: amount }))
  }

  function lookPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (lookPointer.current) return
    event.preventDefault()
    lookPointer.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function lookPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (!lookPointer.current || lookPointer.current.pointerId !== event.pointerId || !cameraRef.current) return
    const dx = event.clientX - lookPointer.current.x
    const dy = event.clientY - lookPointer.current.y
    lookPointer.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY }
    const camera = cameraRef.current
    camera.rotation.order = 'YXZ'
    camera.rotation.y -= dx * .005
    camera.rotation.x = clamp(camera.rotation.x - dy * .005, -Math.PI * .44, Math.PI * .44)
    setAimEnabled(true)
  }

  function endLookPointer(event?: ReactPointerEvent<HTMLDivElement>) {
    if (event && lookPointer.current?.pointerId !== event.pointerId) return
    lookPointer.current = null
  }

  function touchMovePointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (touchMovePointer.current) return
    event.preventDefault()
    touchMovePointer.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY }
    event.currentTarget.setPointerCapture(event.pointerId)
    setMoveInput((current) => ({ ...current, forward: 0, strafe: 0 }))
    const joystick = touchJoystickElement.current
    if (joystick) {
      joystick.style.left = `${event.clientX}px`
      joystick.style.top = `${event.clientY}px`
      joystick.style.setProperty('--touch-x', '0px')
      joystick.style.setProperty('--touch-y', '0px')
      joystick.classList.add('is-active')
    }
  }

  function touchMovePointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const origin = touchMovePointer.current
    if (!origin || origin.pointerId !== event.pointerId) return
    const dx = event.clientX - origin.x
    const dy = event.clientY - origin.y
    const dragStrength = (amount: number) => {
      const distance = Math.abs(amount)
      if (distance <= TOUCH_MOVE_DEAD_ZONE) return 0
      return Math.sign(amount) * clamp((distance - TOUCH_MOVE_DEAD_ZONE) / (TOUCH_MOVE_RADIUS - TOUCH_MOVE_DEAD_ZONE), 0, 1)
    }
    const dragDistance = Math.hypot(dx, dy)
    const knobScale = dragDistance > TOUCH_MOVE_RADIUS ? TOUCH_MOVE_RADIUS / dragDistance : 1
    const joystick = touchJoystickElement.current
    joystick?.style.setProperty('--touch-x', `${dx * knobScale}px`)
    joystick?.style.setProperty('--touch-y', `${dy * knobScale}px`)
    setMoveInput((current) => ({ ...current, forward: dragStrength(-dy), strafe: dragStrength(dx) }))
  }

  function endTouchMovePointer(event?: ReactPointerEvent<HTMLDivElement>) {
    if (event && touchMovePointer.current?.pointerId !== event.pointerId) return
    touchMovePointer.current = null
    touchJoystickElement.current?.classList.remove('is-active')
    setMoveInput((current) => ({ ...current, forward: 0, strafe: 0 }))
  }

  useEffect(() => {
    const onMouseDown = (event: MouseEvent) => {
      if (event.button !== 0 || !canvasElement.current || document.pointerLockElement !== canvasElement.current) return
      event.preventDefault()
      placeOrMoveSolid()
    }
    window.addEventListener('mousedown', onMouseDown)
    return () => window.removeEventListener('mousedown', onMouseDown)
  })

  async function saveDesign(continueWithPendingAction = false): Promise<boolean> {
    if (placedSolids.length === 0) {
      setNotice('Letakkan setidaknya satu bangunan sebelum menyimpan karyamu.')
      return false
    }
    setSaveState('saving')
    try {
      await onSave({ ...draft, savedAt: new Date().toISOString() })
      setSaveState('saved')
      setSavedSnapshot(JSON.stringify(draft))
      setNotice('Karya tersimpan di perangkat ini. Kamu bisa membukanya lagi dari Galeri Lokal.')
      if (continueWithPendingAction && pendingAction) runPendingAction(pendingAction)
      else setOverlay(null)
      return true
    } catch {
      setSaveState('error')
      setNotice('Karyamu belum tersimpan. Coba sekali lagi, ya.')
      return false
    }
  }

  function closeOverlay() {
    setOverlay(null)
    setPendingAction(null)
    setPendingDeleteId(null)
  }

  function confirmDiscardAndContinue() {
    if (pendingAction) runPendingAction(pendingAction)
    else closeOverlay()
  }

  function onWorldFirstFrame() {
    setWorldReady(true)
    setWorldError(false)
  }

  const spawnPosition: [number, number, number] = [0, 1.65, (grid.depth - 1) * CELL_SIZE / 2 - .8]
  const bootReady = worldReady && libraryReady && minimumLoadingComplete
  const pendingDelete = savedDesigns.find((design) => design.id === pendingDeleteId)
  const modalTitle: Record<Exclude<BuilderOverlay, null>, string> = {
    menu: 'Menu dunia',
    coordinates: 'Koordinat bangunan',
    guide: 'Panduan membangun',
    gallery: 'Karya saya',
    save: 'Simpan karya',
    'confirm-exit': 'Perubahan belum disimpan',
    'confirm-delete': 'Hapus karya ini?',
    'confirm-clear': 'Kosongkan dunia?',
    pieces: 'Bangunan di dunia',
  }

  return (
    <main className="architecture-game-shell" data-testid="architecture-unified-studio" data-touch-mode={touchMode ? 'true' : 'false'}>
      <section className="architecture-game-world" aria-label="Dunia 3D Kota Mio">
        {!worldError ? <Canvas key={worldAttempt} gl={{ alpha: true, antialias: true }} camera={{ position: spawnPosition, fov: 68 }} dpr={[1, 1.5]} shadows fallback={<div className="architecture-canvas-fallback">Peramban ini belum dapat menampilkan dunia 3D.</div>} onCreated={({ gl, camera }) => { canvasElement.current = gl.domElement; gl.domElement.tabIndex = 0; camera.rotation.order = 'YXZ'; camera.rotation.x = -.24 }} aria-label="Dunia 3D orang pertama dengan lantai rumput, sumbu X Y Z, dan bidikan di tengah layar.">
          <FirstPersonScene grid={grid} placements={placedSolids} selectedPlacementId={selectedPlacementId} selectedSolidId={selectedSolidId} coordinate={coordinate} placementAllowed={placementCheck.valid} aimEnabled={aimEnabled && overlay === null && bootReady} mobile={touchMode} moveInput={moveInput} interactionEnabled={overlay === null && bootReady} onAim={setTargetFromAim} onSelectHotbar={selectHotbar} onPlace={placeOrMoveSolid} onLock={() => setPointerLocked(true)} onUnlock={() => setPointerLocked(false)} onCameraReady={(camera) => { cameraRef.current = camera }} onFirstFrameReady={onWorldFirstFrame} />
        </Canvas> : null}

        <header className="architecture-game-toolbar">
          <button type="button" className="architecture-home-button" onClick={() => requestAction({ type: 'home' })} aria-label="Kembali ke beranda">← <span>Beranda</span></button>
          <div className="architecture-game-brand"><h1>MODE KREASI</h1></div>
          <div className="architecture-game-toolbar-actions">
            {!touchMode ? <button type="button" className="architecture-toolbar-button architecture-start-look" onClick={() => { if (pointerLocked) document.exitPointerLock(); else canvasElement.current?.focus() }}>{pointerLocked ? 'Lepas kursor' : 'Mulai jelajah'}</button> : null}
            <button type="button" className="architecture-toolbar-button architecture-save-button" onClick={() => openOverlay('save')}>Simpan</button>
            <button type="button" className="architecture-toolbar-button architecture-menu-button" onClick={() => openOverlay('menu')} aria-haspopup="dialog">Menu ☰</button>
          </div>
        </header>

        <div className="architecture-game-readout">
          <button type="button" onClick={() => openOverlay('coordinates')} aria-label={`Ubah koordinat, ${coordinateLabel(coordinate)}`}><span>XYZ</span><strong>{coordinateLabel(coordinate)}</strong></button>
          <span className="architecture-game-count">{placedSolids.length}/{capacity} bangunan</span>
        </div>
        <span className="architecture-crosshair" aria-hidden="true">+</span>
        {!touchMode && selectedPlacement ? <div className="architecture-selected-object">Memindahkan {selectedSolid.label}</div> : null}
        {!touchMode ? <div className="architecture-desktop-help">WASD bergerak · Spasi naik · Shift turun · 1–9 pilih bentuk · Enter/Klik kiri letakkan bangun · Esc lepas kursor</div> : null}

        {touchMode ? <div className="architecture-touch-move" aria-label="Geser sisi kiri layar untuk menggerakkan karakter" onPointerDown={touchMovePointerDown} onPointerMove={touchMovePointerMove} onPointerUp={endTouchMovePointer} onPointerCancel={endTouchMovePointer} /> : null}
        {touchMode ? <div className="architecture-touch-look" aria-label="Geser sisi kanan layar untuk mengubah arah pandang" onPointerDown={lookPointerDown} onPointerMove={lookPointerMove} onPointerUp={endLookPointer} onPointerCancel={endLookPointer} /> : null}
        {touchMode ? <div className="architecture-touch-joystick" ref={touchJoystickElement} aria-hidden="true"><span /></div> : null}
        {touchMode ? <div className="architecture-touch-controls" aria-label="Kontrol gerak">
          <div className="architecture-touch-pad" aria-label="Bergerak">
            <button type="button" aria-label="Maju" {...movementButtonProps('forward', 1, setMove)}>W</button>
            <button type="button" aria-label="Kiri" {...movementButtonProps('strafe', -1, setMove)}>A</button>
            <button type="button" aria-label="Mundur" {...movementButtonProps('forward', -1, setMove)}>S</button>
            <button type="button" aria-label="Kanan" {...movementButtonProps('strafe', 1, setMove)}>D</button>
          </div>
          <div className="architecture-touch-actions"><button type="button" aria-label="Terbang naik" {...movementButtonProps('vertical', 1, setMove)}>Naik</button><button type="button" aria-label="Terbang turun" {...movementButtonProps('vertical', -1, setMove)}>Turun</button><button type="button" className="architecture-touch-place" onClick={placeOrMoveSolid} disabled={!placementCheck.valid}>{selectedPlacement ? 'Pindah' : 'Bangun'}</button></div>
        </div> : null}

        <div className="architecture-hotbar" aria-label="Hotbar bangun ruang">
          {architectureSolids.map((solid, index) => <button type="button" key={solid.id} aria-label={`Pilih ${solid.label}`} aria-pressed={selectedSolidId === solid.id && !selectedPlacementId} onClick={() => selectHotbar(solid.id)} className={selectedSolidId === solid.id && !selectedPlacementId ? 'is-selected' : ''}><small>{index + 1}</small><span aria-hidden="true"><SolidPreviewIcon id={solid.id} color={solid.color} /></span><b>{solid.label}</b></button>)}
        </div>

        {worldError ? <ArchitectureLoadingScreen error="Dunia 3D belum berhasil dimuat. Periksa dukungan WebGL pada peramban ini lalu coba lagi." onRetry={retryWorld} onHome={onGoHome} /> : null}
        {!bootReady && !worldError ? <ArchitectureLoadingScreen message={!libraryReady ? 'Memeriksa karya yang tersimpan…' : !worldReady ? 'Menyusun lantai dan bangun ruang…' : 'Membuka dunia kreasi…'} /> : null}
      </section>

      <p role="status" aria-live="polite" className="sr-only">{notice}</p>

      {overlay ? <div className="architecture-overlay-backdrop">
        <section className="architecture-modal" role="dialog" aria-modal="true" aria-labelledby="architecture-modal-title" data-testid={`architecture-panel-${overlay}`}>
          <header className="architecture-modal-header"><div><p className="mini-label">DUNIA KREASI</p><h2 id="architecture-modal-title">{modalTitle[overlay]}</h2></div><button type="button" className="architecture-modal-close" onClick={closeOverlay} aria-label="Tutup panel">×</button></header>
          <div className="architecture-modal-body">
            {overlay === 'menu' ? <div className="architecture-menu-grid">
              <button type="button" onClick={() => openOverlay('gallery')}><span>▣</span><b>Karya Saya</b><small>{savedDesigns.length} karya tersimpan</small></button>
              <button type="button" onClick={() => openOverlay('guide')}><span>?</span><b>Panduan</b><small>Kontrol komputer dan ponsel</small></button>
              <button type="button" onClick={() => openOverlay('coordinates')}><span>⌖</span><b>Koordinat XYZ</b><small>Atur posisi dengan tepat</small></button>
              <button type="button" onClick={() => openOverlay('pieces')}><span>▦</span><b>Bangunan di dunia</b><small>{placedSolids.length} bangunan diletakkan</small></button>
              <button type="button" onClick={() => requestAction({ type: 'new' })}><span>＋</span><b>Dunia baru</b><small>Mulai dari dunia kosong</small></button>
              <button type="button" className="is-danger" onClick={() => openOverlay('confirm-clear')}><span>⌫</span><b>Kosongkan dunia</b><small>Hapus semua bangunan</small></button>
            </div> : null}

            {overlay === 'save' ? <form className="architecture-save-form" onSubmit={(event) => { event.preventDefault(); void saveDesign() }}>
              <label htmlFor="architecture-title">Nama karya</label>
              <input id="architecture-title" value={designTitle} maxLength={32} autoFocus onChange={(event) => { setDesignTitle(event.target.value); setSaveState('idle') }} />
              <p>Karya disimpan di perangkat ini dan bisa dibuka lagi dari menu Karya Saya.</p>
              {saveState === 'error' ? <p role="alert" className="architecture-form-error">Karya belum tersimpan. Periksa penyimpanan perangkat lalu coba lagi.</p> : null}
              <div className="architecture-modal-actions"><button type="button" className="architecture-secondary-action" onClick={closeOverlay}>Batal</button><button type="submit" className="architecture-primary-action" disabled={saveState === 'saving' || placedSolids.length === 0}>{saveState === 'saving' ? 'Menyimpan…' : 'Simpan karya'}</button></div>
              {placedSolids.length === 0 ? <small>Letakkan setidaknya satu bangun sebelum menyimpan.</small> : null}
            </form> : null}

            {overlay === 'gallery' ? <div className="architecture-gallery-panel">
              <div className="architecture-modal-intro"><p>Buka lagi karya yang tersimpan di perangkat ini.</p><button type="button" className="architecture-secondary-action" onClick={() => requestAction({ type: 'new' })}>+ Dunia baru</button></div>
              {!libraryReady ? <p className="architecture-panel-message">Memuat karya tersimpan…</p> : libraryError ? <div className="architecture-panel-message is-error"><p>Karya tersimpan belum dapat dibaca.</p><button type="button" className="architecture-secondary-action" onClick={onRetryLibrary}>Coba muat ulang</button></div> : savedDesigns.length === 0 ? <p className="architecture-panel-message">Belum ada karya. Bangun sesuatu lalu tekan Simpan.</p> : <div className="architecture-gallery-list">{savedDesigns.map((design) => <article key={design.id} className={activeDesignId === design.id ? 'is-active' : ''}><button type="button" className="architecture-gallery-open" onClick={() => requestOpenDesign(design.id)}><span aria-hidden="true">🧱</span><span><b>{design.title}</b><small>{design.placedSolids?.length ?? design.shape.length} bangun · {design.grid.width} × {design.grid.height} × {design.grid.depth}</small></span>{activeDesignId === design.id ? <em>Sedang dibuka</em> : null}</button><button type="button" className="architecture-gallery-delete" aria-label={`Hapus karya ${design.title}`} onClick={() => requestDeleteDesign(design.id)}>Hapus</button></article>)}</div>}
            </div> : null}

            {overlay === 'guide' ? <div className="architecture-guide-panel">
              <p className="architecture-guide-lead">Pilih bentuk, arahkan tanda bidik ke petak, lalu letakkan bangunan. Kamu bisa terbang dan membangun sesuka hati.</p>
              <div className="architecture-guide-columns"><article><b>Komputer</b><p>Tekan <kbd>Mulai jelajah</kbd>, gerakkan mouse untuk melihat, gunakan <kbd>W A S D</kbd> untuk bergerak, <kbd>Spasi</kbd> untuk naik, dan <kbd>Shift</kbd> untuk turun. Tekan <kbd>1–9</kbd> untuk memilih bangun dan klik kiri untuk meletakkan. Tekan <kbd>Esc</kbd> untuk memakai menu.</p></article><article><b>Ponsel atau tablet</b><p>Geser sisi kiri layar untuk menggerakkan karakter dan sisi kanan untuk melihat ke sekeliling. Tombol arah juga bisa dipakai untuk berjalan. Tahan Naik atau Turun untuk terbang, lalu tekan Bangun. Geser hotbar untuk menemukan bentuk lainnya.</p></article><article><b>Koordinat dan karya</b><p>Titik bidik menunjukkan koordinat X–Y–Z. Gunakan tombol Koordinat jika ingin mengatur angka sendiri. Simpan untuk menyimpan karya di perangkat ini.</p></article></div>
            </div> : null}

            {overlay === 'coordinates' ? <div className="architecture-coordinate-dialog">
              <p>Atur posisi bangun dengan tepat. X bergerak ke kanan, Y ke atas, dan Z ke belakang.</p>
              <div className="architecture-coordinate-grid"><CoordinateControl axis="x" label="X · kanan" value={coordinate.x} maximum={grid.width} onChange={(amount) => updateCoordinate('x', amount)} /><CoordinateControl axis="y" label="Y · atas" value={coordinate.y} maximum={grid.height} onChange={(amount) => updateCoordinate('y', amount)} /><CoordinateControl axis="z" label="Z · belakang" value={coordinate.z} maximum={grid.depth} onChange={(amount) => updateCoordinate('z', amount)} /></div>
              <p className="architecture-coordinate-summary">Petak pilihan <strong>{coordinateLabel(coordinate)}</strong></p>
              {!aimEnabled ? <button type="button" className="architecture-follow-aim" onClick={() => { setAimEnabled(true); setNotice('Bidikan kembali mengikuti titik tengah layar.') }}>Ikuti titik bidik lagi</button> : null}
              {placementCheck.valid ? <p className="architecture-space-check">✓ Petak ini masih kosong.</p> : placementCheck.issue.code === 'OCCUPIED' ? <p role="alert" className="architecture-space-check is-occupied">Petak ini sudah dipakai {getArchitectureSolid(placementCheck.issue.conflict.solidId).label}. Pilih petak lain agar bangun tidak bertumpuk.</p> : <p role="alert" className="architecture-space-check is-occupied">Petak ini berada di luar dunia.</p>}
              <div className="architecture-modal-actions"><button type="button" className="architecture-secondary-action" onClick={closeOverlay}>Selesai</button><button type="button" className="architecture-primary-action" onClick={placeOrMoveSolid} disabled={!placementCheck.valid}>{selectedPlacement ? 'Pindahkan bangun' : 'Letakkan bangun'}</button>{selectedPlacement ? <button type="button" className="architecture-secondary-action" onClick={() => { setSelectedPlacementId(null); setAimEnabled(true) }}>Bangun baru</button> : null}</div>
            </div> : null}

            {overlay === 'pieces' ? <div className="architecture-pieces-panel">
              {placedSolids.length === 0 ? <p className="architecture-panel-message">Belum ada bangunan di dunia.</p> : <div className="architecture-piece-list">{placedSolids.map((placement) => { const solid = getArchitectureSolid(placement.solidId); return <article key={placement.id} className={placement.id === selectedPlacementId ? 'is-selected' : ''}><button type="button" aria-label={`Pilih ${solid.label} di ${coordinateLabel(placement.origin)}`} onClick={() => { selectPlacedSolid(placement.id); setOverlay('coordinates') }}><span aria-hidden="true">{solid.emoji}</span><b>{solid.label}</b><small>{coordinateLabel(placement.origin)}</small></button><button type="button" aria-label={`Hapus ${solid.label} di ${coordinateLabel(placement.origin)}`} onClick={() => removePlacedSolid(placement.id)}>×</button></article> })}</div>}
              <div className="architecture-modal-actions"><button type="button" className="architecture-secondary-action" onClick={() => openOverlay('confirm-clear')} disabled={placedSolids.length === 0}>Kosongkan semua</button><button type="button" className="architecture-primary-action" onClick={closeOverlay}>Selesai</button></div>
            </div> : null}

            {overlay === 'confirm-exit' ? <div className="architecture-confirm-panel"><p>Perubahan pada dunia ini belum disimpan. Mau menyimpannya sebelum lanjut?</p><div className="architecture-modal-actions"><button type="button" className="architecture-secondary-action" onClick={confirmDiscardAndContinue}>Buang perubahan</button><button type="button" className="architecture-secondary-action" onClick={closeOverlay}>Tetap membangun</button><button type="button" className="architecture-primary-action" onClick={() => void saveDesign(true)} disabled={saveState === 'saving' || placedSolids.length === 0}>{saveState === 'saving' ? 'Menyimpan…' : 'Simpan dan lanjut'}</button></div>{saveState === 'error' ? <p role="alert" className="architecture-form-error">Gagal menyimpan. Kamu bisa mencoba lagi atau tetap di dunia ini.</p> : null}</div> : null}

            {overlay === 'confirm-delete' ? <div className="architecture-confirm-panel"><p>Karya <b>{pendingDelete?.title ?? 'ini'}</b> akan dihapus dari perangkat ini.</p><div className="architecture-modal-actions"><button type="button" className="architecture-secondary-action" onClick={closeOverlay}>Batal</button><button type="button" className="architecture-danger-action" onClick={() => void confirmDeleteDesign()}>Hapus karya</button></div></div> : null}

            {overlay === 'confirm-clear' ? <div className="architecture-confirm-panel"><p>Semua bangunan di dunia ini akan dihapus. Karya tersimpan di Galeri Saya tetap aman sampai kamu menyimpannya kembali.</p><div className="architecture-modal-actions"><button type="button" className="architecture-secondary-action" onClick={closeOverlay}>Batal</button><button type="button" className="architecture-danger-action" onClick={() => { clearAllSolids(); closeOverlay() }}>Kosongkan dunia</button></div></div> : null}
          </div>
        </section>
      </div> : null}

    </main>
  )
}

export default ArchitectureStudio
