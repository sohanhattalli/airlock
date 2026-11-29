// The airlock scene's objects and its one animation loop. Every object is built in code.
// Lazy chunk only (loaded by Scene.tsx).
import { MeshTransmissionMaterial, RoundedBox, useFBO } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import {
  AdditiveBlending,
  Color,
  CustomBlending,
  DstColorFactor,
  Euler,
  Matrix4,
  NormalBlending,
  OneMinusSrcAlphaFactor,
  Quaternion,
  Vector3,
  type Group,
  type Material,
  type Mesh,
  type MeshBasicMaterial,
  type MeshLambertMaterial,
  type MeshStandardMaterial,
  type PointLight,
  type ShaderMaterial,
} from 'three';
import { CHIPS, THEMES, type ThemeName } from '../../theme/palette';
import { CLOUD_FRAGMENT, CLOUD_VERTEX, cloudGeometry, frameGeometry } from './geometry';
import { SHEET_ENTITIES, SHEET_PX, SHEET_SIZE, rectToSheet } from './paper';
import {
  BODY_SPRING,
  CHIP_COUNT,
  CHIP_SPRING,
  DOOR_SPRING,
  SCAN,
  SHOTS,
  backT,
  cameraAt,
  cardT,
  copyT,
  doorsT,
  easeInOut,
  flyT,
  liftT,
  marksT,
  scanT,
  nth,
  seg,
  stepSpring,
  type ShotName,
  type SpringState,
} from './story';
import type { Progress } from './scrollProgress';
import { lookFor, type Tier } from './look';
import type { SceneTextures } from './textures';

const V = (x: number, y: number, z: number) => new Vector3(x, y, z);
const qY = (y: number) => new Quaternion().setFromEuler(new Euler(0, y, 0));

const SHEET_HOME = V(0, 0.1, 0);
const FLOOR_Y = -1.42;
const VAULT = { pos: V(-2.85, -0.32, -0.3), rotY: 0.38 };
const CHAMBER = { pos: V(3.0, -0.32, -0.45), rotY: 0.62 };
const vaultM = new Matrix4().compose(VAULT.pos, qY(VAULT.rotY), V(1, 1, 1));
const chamberM = new Matrix4().compose(CHAMBER.pos, qY(CHAMBER.rotY), V(1, 1, 1));
const inVault = (x: number, y: number, z: number) => V(x, y, z).applyMatrix4(vaultM);
const inChamber = (x: number, y: number, z: number) => V(x, y, z).applyMatrix4(chamberM);
const slotY = (i: number) => 0.62 - i * 0.31;
const SLOTS = Array.from({ length: CHIP_COUNT }, (_, i) => inVault(0, slotY(i), 0.4));
const VAULT_Q = qY(VAULT.rotY);
const VAULT_FWD = V(0, 0, 1).applyQuaternion(VAULT_Q);

const COPY = {
  start: V(0.06, 0.1, 0.14),
  ctrl: inChamber(-0.5, 0.05, 0),
  scan: inChamber(3.0, 0.05, 0),
  cloud: inChamber(7.0, 0.35, 0),
};
const CARD = {
  cloud: inChamber(6.6, 0.3, 0),
  exit: inChamber(-0.8, 0.0, 0),
  ctrl: inChamber(-1.6, -0.1, 0.6),
  land: V(1.4, -0.62, 0.95),
};

const CHIP = { w: 0.74, h: 0.185, d: 0.06 };
const SX = SHEET_SIZE.w / SHEET_PX.w;
const SY = SHEET_SIZE.h / SHEET_PX.h;
/** Scale at which a 3D chip matches the placeholder chip printed on the page (48 px tall). */
const PAGE_SCALE = (48 * SY) / CHIP.h;

function bezier(a: Vector3, b: Vector3, c: Vector3, t: number, out: Vector3): Vector3 {
  const u = 1 - t;
  return out
    .copy(a)
    .multiplyScalar(u * u)
    .addScaledVector(b, 2 * u * t)
    .addScaledVector(c, t * t);
}

const spring = (x = 0): SpringState => ({ x, v: 0 });

function setUniform(m: ShaderMaterial, name: string, value: number) {
  const u = m.uniforms[name];
  if (u) u.value = value;
}
const clampT = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

interface ChipRefs {
  group: Group | null;
  label: MeshBasicMaterial | null;
  body: (Material & { emissiveIntensity?: number; opacity: number }) | null;
}

/** Multiply blending that fades to no effect with opacity (premultiplied alpha). */
const MULTIPLY = {
  transparent: true,
  premultipliedAlpha: true,
  blending: CustomBlending,
  blendSrc: DstColorFactor,
  blendDst: OneMinusSrcAlphaFactor,
  depthWrite: false,
} as const;

/** Props for the rig. */
export interface RigProps {
  textures: SceneTextures;
  theme: ThemeName;
  tier: Tier;
  progress: Progress;
  shot: ShotName | null;
  paused: boolean;
  onFrame: () => void;
}

/** All objects of the story and the loop that moves them from scroll progress. */
export function Rig({ textures, theme, tier, progress, shot, paused, onFrame }: RigProps) {
  const look = lookFor(theme);
  const glass = tier === 2;
  const { invalidate, camera, size, viewport } = useThree();

  // ---------- Refs to everything the loop moves ----------
  const sheetRef = useRef<Group>(null);
  const copyRef = useRef<Group>(null);
  const cardRef = useRef<Group>(null);
  const doorA = useRef<Group>(null);
  const doorB = useRef<Group>(null);
  const seam = useRef<MeshBasicMaterial>(null);
  const shadowRef = useRef<Mesh>(null);
  const scanLine = useRef<Mesh>(null);
  const scannerRing = useRef<MeshStandardMaterial>(null);
  const tunnelMat = useRef<Material & { color: Color }>(null);
  const cloudMat = useRef<ShaderMaterial>(null);
  const markMats = useRef<Record<'raw' | 'masked' | 'restored', MeshLambertMaterial | null>[]>(
    SHEET_ENTITIES.map(() => ({ raw: null, masked: null, restored: null })),
  );
  const highMats = useRef<(MeshBasicMaterial | null)[]>([]);
  const copyMats = useRef<(MeshLambertMaterial | null)[]>([]);
  const cardMats = useRef<(Material | null)[]>([]);
  const chips = useRef<ChipRefs[]>(
    SHEET_ENTITIES.map(() => ({ group: null, label: null, body: null })),
  );
  const slotLights = useRef<(MeshBasicMaterial | null)[]>([]);
  const glassMeshes = useRef<(Mesh | null)[]>([]);
  const rimLight = useRef<PointLight>(null);
  const cloudLight = useRef<PointLight>(null);
  const deviceSign = useRef<MeshBasicMaterial>(null);
  const cloudSign = useRef<MeshBasicMaterial>(null);
  const lineMat = useRef<MeshBasicMaterial>(null);

  // Spring states, the wake timer, the pointer and the lock flashes. Mutable, never rendered.
  const sim = useRef({
    first: true,
    awakeUntil: 0,
    pointer: { x: 0, y: 0 },
    tilt: { x: spring(), y: spring() },
    idle: spring(1),
    lift: SHEET_ENTITIES.map(() => spring()),
    fly: SHEET_ENTITIES.map(() => spring()),
    back: SHEET_ENTITIES.map(() => spring()),
    locked: SHEET_ENTITIES.map(() => false),
    flash: SHEET_ENTITIES.map(() => -10),
    doors: spring(),
    copy: spring(),
    card: spring(),
    cam: { pos: V(0, 0.3, 6.4), look: V(0, 0, 0) },
    tmp: { a: V(0, 0, 0), b: V(0, 0, 0), c: V(0, 0, 0), q: new Quaternion(), q2: new Quaternion() },
  });

  // Wake the loop on scroll, pointer movement and resume; it sleeps again a few seconds later.
  useEffect(() => {
    const wake = () => {
      sim.current.awakeUntil = performance.now() + 5000;
      invalidate();
    };
    const unsub = progress.on('change', wake);
    const onPointer = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || shot) return;
      sim.current.pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
      sim.current.pointer.y = (e.clientY / window.innerHeight) * 2 - 1;
      wake();
    };
    window.addEventListener('pointermove', onPointer, { passive: true });
    wake();
    return () => {
      unsub();
      window.removeEventListener('pointermove', onPointer);
    };
  }, [progress, invalidate, shot]);

  useEffect(() => {
    if (!paused) {
      sim.current.awakeUntil = performance.now() + 5000;
      invalidate();
    }
  }, [paused, invalidate, tier, theme]);

  // ---------- Geometry and fixed placements ----------
  const geo = useMemo(
    () => ({
      bulkhead: frameGeometry(
        { w: 3.1, h: 2.95, r: 0.22 },
        { w: 1.56, h: 2.12, r: 0.12 },
        0.34,
        0.03,
      ),
      rib: frameGeometry({ w: 1.84, h: 2.42, r: 0.16 }, { w: 1.64, h: 2.22, r: 0.1 }, 0.07, 0.012),
      cloud: cloudGeometry(tier === 2 ? 1800 : tier === 1 ? 1400 : 800, [2.5, 1.45, 2.0]),
    }),
    [tier],
  );
  useEffect(() => () => Object.values(geo).forEach((g) => g.dispose()), [geo]);

  const entityPlaces = useMemo(
    () =>
      textures.entities.map((e) => {
        const markW = e.size.w * SX;
        const markH = e.size.h * SY;
        const markX = (e.rect.x - 12 + e.size.w / 2) * SX - SHEET_SIZE.w / 2;
        const centreY = SHEET_SIZE.h / 2 - (e.rect.y + 26) * SY;
        const chipX = (e.rect.x + e.chipPx / 2) * SX - SHEET_SIZE.w / 2;
        return { markW, markH, markX, y: centreY, chipX };
      }),
    [textures],
  );
  const clausePlaces = useMemo(() => textures.clauses.map(rectToSheet), [textures]);

  const cloudUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uSize: { value: 95 },
      uPixelRatio: { value: 1 },
      uOpacity: { value: look.particleOpacity },
      uColor: { value: new Color(look.particles) },
    }),
    [look.particleOpacity, look.particles],
  );

  // One shared transmission buffer for the tunnel and every chip: one extra scene render a
  // frame instead of one per glass object.
  const buffer = useFBO(
    Math.round(size.width * viewport.dpr * 0.5),
    Math.round(size.height * viewport.dpr * 0.5),
    {
      samples: 0,
    },
  );

  useFrame((state) => {
    if (!glass) return;
    const hidden: Mesh[] = [];
    for (const m of glassMeshes.current) {
      if (!m || !m.visible) continue;
      m.visible = false;
      hidden.push(m);
    }
    state.gl.setRenderTarget(buffer);
    state.gl.render(state.scene, state.camera);
    state.gl.setRenderTarget(null);
    for (const m of hidden) m.visible = true;
  }, -1);

  // ---------- The loop ----------
  useFrame((state, rawDt) => {
    const s = sim.current;
    const now = performance.now();
    const dt = s.first ? 1 : Math.min(rawDt, 1 / 20);
    const p = shot ? SHOTS[shot].p : progress.get();
    const snap = s.first || shot !== null;
    let moving = false;
    const go = (sp: SpringState, target: number, cfg = BODY_SPRING) => {
      if (snap) {
        sp.x = target;
        sp.v = 0;
        return;
      }
      if (stepSpring(sp, target, cfg, dt)) moving = true;
    };
    onFrame();

    // The room: only the lamp and the sheet in beat 1; the device and cloud sides light up after.
    const room = easeInOut(seg(p, 0.12, 0.3));
    state.scene.environmentIntensity = look.env * (look.roomMin + (1 - look.roomMin) * room);
    if (rimLight.current) rimLight.current.intensity = look.rim * room;
    if (cloudLight.current)
      cloudLight.current.intensity = look.cloudLight * easeInOut(seg(p, 0.2, 0.5));
    if (deviceSign.current) deviceSign.current.opacity = room;
    if (cloudSign.current) cloudSign.current.opacity = easeInOut(seg(p, 0.3, 0.5));
    if (lineMat.current) lineMat.current.opacity = 0.9 * room;

    // Idle float and the tilt toward the cursor, only while awake.
    const awake = !shot && now < s.awakeUntil;
    go(s.idle, awake ? 1 : 0, BODY_SPRING);
    go(s.tilt.x, shot ? 0 : s.pointer.x, BODY_SPRING);
    go(s.tilt.y, shot ? 0 : s.pointer.y, BODY_SPRING);
    const time = state.clock.elapsedTime;
    const idle = shot ? 0 : s.idle.x;

    // Camera: eased path plus a little parallax, pulled back on narrow screens.
    const key =
      shot && 'camera' in SHOTS[shot]
        ? (SHOTS[shot] as { camera: { pos: readonly number[]; look: readonly number[] } }).camera
        : cameraAt(p);
    const aspect = size.width / Math.max(1, size.height);
    const pull = Math.max(1, 1.6 / aspect);
    const { a, b, c, q, q2 } = s.tmp;
    a.set(nth(key.look, 0), nth(key.look, 1), nth(key.look, 2));
    b.set(nth(key.pos, 0), nth(key.pos, 1), nth(key.pos, 2)).sub(a).multiplyScalar(pull).add(a);
    b.x += s.tilt.x.x * 0.14;
    b.y -= s.tilt.y.x * 0.08;
    const k = snap ? 1 : 1 - Math.exp(-dt * 5);
    s.cam.pos.lerp(b, k);
    s.cam.look.lerp(a, k);
    if (s.cam.pos.distanceTo(b) > 1e-3 || s.cam.look.distanceTo(a) > 1e-3) moving = true;
    camera.position.copy(s.cam.pos);
    camera.lookAt(s.cam.look);

    // The sheet: float, tilt, and its soft shadow.
    const sheet = sheetRef.current;
    if (sheet) {
      sheet.position.set(
        SHEET_HOME.x,
        SHEET_HOME.y + idle * 0.045 * Math.sin(time * 0.62),
        SHEET_HOME.z,
      );
      sheet.rotation.set(
        -0.05 + idle * 0.022 * Math.sin(time * 0.5) + s.tilt.y.x * 0.07,
        idle * 0.03 * Math.sin(time * 0.37) + s.tilt.x.x * 0.11,
        idle * 0.008 * Math.sin(time * 0.41),
      );
      sheet.updateMatrixWorld();
      const sh = shadowRef.current;
      if (sh) {
        const lift = sheet.position.y - SHEET_HOME.y;
        (sh.material as MeshBasicMaterial).opacity = look.shadow * (1 - lift * 2.5);
        sh.scale.set(2.5 + lift * 2, 0.95 + lift, 1);
      }
    }

    // Chips: lift off the page, fly to the vault, lock with a click of light, fly home.
    const sheetQ = sheet ? sheet.getWorldQuaternion(q2) : q2.identity();
    const sheetNormal = c.set(0, 0, 1).applyQuaternion(sheetQ);
    SHEET_ENTITIES.forEach((_, i) => {
      const lift = nth(s.lift, i);
      const fly = nth(s.fly, i);
      const back = nth(s.back, i);
      go(lift, liftT(p, i), CHIP_SPRING);
      go(fly, easeInOut(flyT(p, i)), CHIP_SPRING);
      go(back, easeInOut(backT(p, i)), CHIP_SPRING);
      const place = nth(entityPlaces, i);
      const page = V(place.chipX, place.y, 0.004);
      if (sheet) page.applyMatrix4(sheet.matrixWorld);
      const lifted = page
        .clone()
        .addScaledVector(sheetNormal, 0.42 + 0.05 * i)
        .add(V(-0.12, 0, 0));
      const slot = nth(SLOTS, i);
      const ref = nth(chips.current, i);
      const g = ref.group;
      const l = clampT(lift.x);
      const f = clampT(fly.x);
      const bk = clampT(back.x);
      let scale = PAGE_SCALE + (0.8 - PAGE_SCALE) * l;
      let glow = l;
      const pos = V(0, 0, 0);
      if (back.x > 0.001) {
        if (bk < 0.82) {
          const t = bk / 0.82;
          const ctrl = slot
            .clone()
            .lerp(lifted, 0.5)
            .add(V(0, 0.7, 1.0));
          bezier(slot, ctrl, lifted, easeInOut(t), pos);
          q.copy(VAULT_Q).slerp(sheetQ, easeInOut(t));
          scale = 1 - 0.2 * t;
        } else {
          const t = (bk - 0.82) / 0.18;
          pos.copy(lifted).lerp(page, easeInOut(t));
          q.copy(sheetQ);
          scale = 0.8 + (PAGE_SCALE - 0.8) * easeInOut(t);
          glow = 1 - t;
        }
      } else if (fly.x > 0.001) {
        const ctrl = lifted
          .clone()
          .lerp(slot, 0.5)
          .add(V(0, 0.85, 0.9));
        bezier(lifted, ctrl, slot, f, pos);
        // Past the slot, the spring's overshoot pushes the chip in, then it settles: it locks.
        if (fly.x > 1) pos.addScaledVector(VAULT_FWD, -(fly.x - 1) * 0.8);
        q.copy(sheetQ).slerp(VAULT_Q, easeInOut(f));
        scale = 0.8 + 0.2 * f;
      } else {
        pos.copy(page).lerp(lifted, easeOut(l));
        q.copy(sheetQ);
      }
      // A lock flash when a chip arrives in its slot.
      const isLocked = f > 0.97 && bk < 0.03;
      if (isLocked && !s.locked[i]) s.flash[i] = snap ? -10 : time;
      s.locked[i] = isLocked;
      const flash = Math.exp(-(time - nth(s.flash, i)) * 5);
      if (flash > 0.01) moving = true;
      const slotLight = slotLights.current[i];
      if (slotLight) {
        const base = isLocked ? 1 : 0.12;
        slotLight.color.set(look.accent).multiplyScalar((base * 1.05 + flash * 2.4) * room);
      }
      if (g) {
        g.visible = l > 0.01 && bk < 0.995;
        g.position.copy(pos);
        g.quaternion.copy(q);
        g.scale.setScalar(scale);
      }
      if (ref.body && 'emissiveIntensity' in ref.body)
        ref.body.emissiveIntensity = 0.25 + glow * 0.9 + flash * 1.5;
      // The page marks: raw value, then its placeholder chip, then the restored value.
      const masked = seg(l, 0.1, 0.45);
      const restored = seg(bk, 0.9, 1);
      const m = nth(markMats.current, i);
      if (m.raw) m.raw.opacity = 1 - masked;
      if (m.masked) m.masked.opacity = masked * (1 - restored);
      if (m.restored) m.restored.opacity = restored;
    });

    // The three high-risk clause marks on the restored sheet.
    const marks = marksT(p);
    for (const mat of highMats.current) if (mat) mat.opacity = easeInOut(marks);

    // Doors: heavy springs.
    go(s.doors, doorsT(p), DOOR_SPRING);
    const d = s.doors.x;
    if (doorA.current) doorA.current.position.z = 0.39 + d * 0.62;
    if (doorB.current) doorB.current.position.z = -0.39 - d * 0.62;
    if (seam.current) seam.current.opacity = clampT(1 - d * 12) * room;

    // The masked copy crosses: peel off, into the tunnel, scan, on into the cloud.
    go(s.copy, copyT(p), BODY_SPRING);
    const cp = s.copy.x;
    const copy = copyRef.current;
    if (copy) {
      copy.visible = cp > 0.01 && cp < 1.99;
      const pos = V(0, 0, 0);
      let scale: number;
      if (cp <= 1) {
        bezier(COPY.start, COPY.ctrl, COPY.scan, clampT(cp), pos);
        scale = 1 - 0.3 * clampT(cp);
      } else {
        pos.copy(COPY.scan).lerp(COPY.cloud, clampT(cp - 1));
        scale = 0.7 - 0.36 * clampT(cp - 1);
      }
      copy.position.copy(pos);
      copy.scale.setScalar(scale);
      copy.rotation.set(-0.03, -0.18 * clampT(cp), 0);
      const fade = Math.min(seg(cp, 0.01, 0.08), 1 - seg(cp, 1.65, 1.97));
      for (const mat of copyMats.current) if (mat) mat.opacity = fade;
    }
    // The scan line passes over the copy; the chamber tints teal when nothing is found.
    const sc = scanT(p);
    const scanning = sc > 0 && sc < 1;
    if (scanLine.current) {
      scanLine.current.visible = scanning;
      scanLine.current.position.y = SHEET_SIZE.h / 2 - sc * SHEET_SIZE.h;
    }
    if (scannerRing.current)
      scannerRing.current.emissiveIntensity =
        (scanning ? 0.45 : 0.1) +
        seg(p, SCAN.resultFrom, SCAN.resultFrom + 0.02) *
          (1 - seg(p, SCAN.resultTo, SCAN.resultTo + 0.03)) *
          0.5;
    if (tunnelMat.current) {
      const tint = seg(p, SCAN.resultFrom, SCAN.resultFrom + 0.03) * (1 - seg(p, 0.74, 0.78));
      tunnelMat.current.color.set('#ffffff').lerp(new Color(look.accent), tint * 0.22);
    }

    // The cloud: a slow drift, brighter while it reviews.
    const cm = cloudMat.current;
    if (cm) {
      setUniform(cm, 'uTime', time);
      setUniform(cm, 'uPixelRatio', state.viewport.dpr);
      const reviewing = seg(cp, 1.7, 1.95) * (1 - seg(p, 0.75, 0.79));
      setUniform(cm, 'uOpacity', look.particleOpacity * (1 + reviewing * 0.5));
    }

    // The review card comes home.
    go(s.card, cardT(p), BODY_SPRING);
    const kk = s.card.x;
    const card = cardRef.current;
    if (card) {
      card.visible = kk > 0.005;
      const pos = V(0, 0, 0);
      if (kk < 0.72) pos.copy(CARD.cloud).lerp(CARD.exit, easeInOut(clampT(kk / 0.72)));
      else bezier(CARD.exit, CARD.ctrl, CARD.land, easeInOut(clampT((kk - 0.72) / 0.28)), pos);
      card.position.copy(pos);
      const home = seg(kk, 0.72, 1);
      card.scale.setScalar(0.5 + 0.5 * easeInOut(home));
      card.rotation.set(-0.04 * home, -0.18 * (1 - home) - 0.12 * home, -0.035 * home);
      const fade = seg(kk, 0.005, 0.08);
      for (const mat of cardMats.current) if (mat) mat.opacity = fade;
    }

    s.first = false;
    if (awake || moving) invalidate();
    if (shot && import.meta.env.DEV) {
      const w = window as unknown as { __airlockShotFrames?: number };
      w.__airlockShotFrames = (w.__airlockShotFrames ?? 0) + 1;
      if (w.__airlockShotFrames < 30) invalidate();
    }
  }, -2);

  // ---------- Materials shared by several objects ----------
  // Lambert, not standard: the paper takes no light from the environment map, so its brightness
  // is set by the lamp alone and it never blooms.
  const paperMat = {
    emissive: look.paper,
    emissiveIntensity: look.paperGlow,
  } as const;

  const glassBody = (tint: string, thickness: number) =>
    glass ? (
      <MeshTransmissionMaterial
        buffer={buffer.texture}
        resolution={16}
        samples={3}
        transmission={1}
        thickness={thickness}
        roughness={0}
        ior={1.18}
        chromaticAberration={0}
        anisotropicBlur={0}
        distortion={0}
        color={tint}
        envMapIntensity={2.2}
        clearcoat={1}
        clearcoatRoughness={0.1}
        emissive={tint}
        emissiveIntensity={0}
      />
    ) : (
      <meshPhysicalMaterial
        color={tint}
        transparent
        opacity={0.32}
        roughness={0.08}
        metalness={0}
        clearcoat={1}
        envMapIntensity={1.3}
        depthWrite={false}
        emissive={tint}
        emissiveIntensity={0}
      />
    );

  return (
    <>
      <color attach="background" args={[look.bg]} />
      <fog attach="fog" args={[look.bg, 14, 30]} />
      <hemisphereLight args={[THEMES[theme]['text-primary'], look.bg, look.hemi]} />
      <spotLight
        position={[0.25, 4.6, 2.6]}
        angle={0.55}
        penumbra={1}
        decay={2}
        intensity={look.key}
        color={look.paper}
        target-position={[0, 0, 0]}
      />
      <pointLight
        ref={rimLight}
        position={[-4.4, 1.3, -1.8]}
        color={look.accent}
        intensity={look.rim}
        distance={7}
        decay={2}
      />
      <pointLight
        ref={cloudLight}
        position={inChamber(6.4, 1.2, 0.8).toArray()}
        color={look.cloud}
        intensity={look.cloudLight}
        distance={11}
        decay={2}
      />
      <directionalLight
        position={[3, 2, 6]}
        intensity={theme === 'dark' ? 0.25 : 0.35}
        color={THEMES[theme]['text-primary']}
      />

      {/* Floor: the page's own background, a pool of lamp light and soft contact shadows. */}
      <mesh rotation-x={-Math.PI / 2} position={[0, FLOOR_Y, 0]}>
        <planeGeometry args={[90, 90]} />
        <meshBasicMaterial color={look.bg} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[0.2, FLOOR_Y + 0.002, 0.3]} scale={[7, 4.6, 1]}>
        <planeGeometry />
        <meshBasicMaterial
          map={textures.blob}
          color={look.paper}
          transparent
          opacity={look.lampPool}
          blending={look.additive ? AdditiveBlending : NormalBlending}
          depthWrite={false}
        />
      </mesh>
      <mesh ref={shadowRef} rotation-x={-Math.PI / 2} position={[0, FLOOR_Y + 0.004, 0.05]}>
        <planeGeometry />
        <meshBasicMaterial
          map={textures.blob}
          color={look.shadowColour}
          transparent
          opacity={look.shadow}
          depthWrite={false}
        />
      </mesh>
      <mesh
        rotation-x={-Math.PI / 2}
        position={[VAULT.pos.x, FLOOR_Y + 0.003, VAULT.pos.z]}
        scale={[2.4, 1.4, 1]}
      >
        <planeGeometry />
        <meshBasicMaterial
          map={textures.blob}
          color={look.shadowColour}
          transparent
          opacity={look.shadow * 0.8}
          depthWrite={false}
        />
      </mesh>

      {/* The contract sheet. */}
      <group ref={sheetRef} position={SHEET_HOME.toArray()}>
        <SheetFace
          kind="home"
          textures={textures}
          places={entityPlaces}
          paper={paperMat}
          register={(i, st, m) => {
            if (i < CHIP_COUNT) nth(markMats.current, i)[st] = m;
          }}
        />
        {clausePlaces.map((r, i) => (
          <mesh key={i} position={[r.x, r.y, 0.001]} renderOrder={1}>
            <planeGeometry args={[r.w, r.h]} />
            <meshBasicMaterial
              ref={(m) => {
                highMats.current[i] = m;
              }}
              map={textures.highMark}
              opacity={0}
              {...MULTIPLY}
            />
          </mesh>
        ))}
      </group>

      {/* The masked copy that crosses, with the scan line that passes over it. */}
      <group ref={copyRef} visible={false}>
        <SheetFace
          kind="copy"
          textures={textures}
          places={entityPlaces}
          paper={paperMat}
          register={(i, _st, m) => {
            copyMats.current[i] = m;
          }}
        />
        <mesh ref={scanLine} position={[0, 0, 0.02]} visible={false}>
          <planeGeometry args={[SHEET_SIZE.w * 1.04, 0.014]} />
          <meshBasicMaterial color={new Color(look.accent).multiplyScalar(4)} toneMapped={false} />
        </mesh>
      </group>

      {/* The vault on the device side. */}
      <group position={VAULT.pos.toArray()} rotation-y={VAULT.rotY}>
        <RoundedBox args={[1.3, 2.2, 0.66]} radius={0.08} smoothness={4} position={[0, 0, 0]}>
          <meshStandardMaterial
            color={look.vault}
            metalness={look.metal}
            roughness={0.34}
            envMapIntensity={1.3}
          />
        </RoundedBox>
        <RoundedBox args={[1.08, 1.86, 0.06]} radius={0.04} smoothness={3} position={[0, 0, 0.32]}>
          <meshStandardMaterial color={look.panel} metalness={0.6} roughness={0.5} />
        </RoundedBox>
        {SLOTS.map((_, i) => (
          <group key={i} position={[0, slotY(i), 0.36]}>
            <RoundedBox args={[0.9, 0.235, 0.05]} radius={0.03} smoothness={3}>
              <meshStandardMaterial color={look.slot} metalness={0.4} roughness={0.6} />
            </RoundedBox>
            <mesh position={[0, -0.104, 0.03]}>
              <planeGeometry args={[0.82, 0.012]} />
              <meshBasicMaterial
                ref={(m) => {
                  slotLights.current[i] = m;
                }}
                color={look.accent}
                toneMapped={false}
              />
            </mesh>
          </group>
        ))}
        <mesh position={[0, 1.32, 0.12]}>
          <planeGeometry args={[1.4, 0.21]} />
          <meshBasicMaterial
            ref={deviceSign}
            map={textures.deviceSign}
            transparent
            depthWrite={false}
          />
        </mesh>
      </group>

      {/* The chips. */}
      {SHEET_ENTITIES.map((e, i) => (
        <group
          key={e.placeholder}
          ref={(g) => {
            nth(chips.current, i).group = g;
          }}
          visible={false}
        >
          <RoundedBox
            args={[CHIP.w, CHIP.h, CHIP.d]}
            radius={0.028}
            smoothness={3}
            ref={(m: Mesh | null) => {
              glassMeshes.current[i] = m;
              nth(chips.current, i).body = (m?.material as ChipRefs['body']) ?? null;
            }}
          >
            {glassBody(CHIPS[e.kind].line, 0.08)}
          </RoundedBox>
          <mesh position={[0, 0, CHIP.d / 2 + 0.003]}>
            <planeGeometry args={[CHIP.w * 0.95, CHIP.h * 0.9]} />
            <meshBasicMaterial
              ref={(m) => {
                nth(chips.current, i).label = m;
              }}
              map={nth(textures.entities, i).chip}
              transparent
              depthWrite={false}
            />
          </mesh>
        </group>
      ))}

      {/* The chamber: bulkhead, doors, glass tunnel, ribs, the scanner and the cloud. */}
      <group position={CHAMBER.pos.toArray()} rotation-y={CHAMBER.rotY}>
        <mesh geometry={geo.bulkhead} rotation-y={Math.PI / 2}>
          <meshStandardMaterial
            color={look.frame}
            metalness={look.metal}
            roughness={0.36}
            envMapIntensity={1.3}
          />
        </mesh>
        <group ref={doorA} position={[0, 0, 0.39]}>
          <RoundedBox args={[0.14, 2.1, 0.8]} radius={0.035} smoothness={3}>
            <meshStandardMaterial
              color={look.door}
              metalness={1}
              roughness={0.3}
              envMapIntensity={1.4}
            />
          </RoundedBox>
          <mesh position={[-0.075, 0, -0.37]} rotation-y={-Math.PI / 2}>
            <planeGeometry args={[0.018, 1.9]} />
            <meshBasicMaterial color={new Color(look.accent).multiplyScalar(0.55)} />
          </mesh>
        </group>
        <group ref={doorB} position={[0, 0, -0.39]}>
          <RoundedBox args={[0.14, 2.1, 0.8]} radius={0.035} smoothness={3}>
            <meshStandardMaterial
              color={look.door}
              metalness={1}
              roughness={0.3}
              envMapIntensity={1.4}
            />
          </RoundedBox>
          <mesh position={[-0.075, 0, 0.37]} rotation-y={-Math.PI / 2}>
            <planeGeometry args={[0.018, 1.9]} />
            <meshBasicMaterial color={new Color(look.accent).multiplyScalar(0.55)} />
          </mesh>
        </group>
        <mesh position={[-0.08, 0, 0]} rotation-y={-Math.PI / 2}>
          <planeGeometry args={[0.02, 2.0]} />
          <meshBasicMaterial
            ref={seam}
            color={new Color(look.accent).multiplyScalar(1.2)}
            transparent
            toneMapped={false}
          />
        </mesh>

        <RoundedBox
          args={[4.7, 2.2, 1.62]}
          radius={0.1}
          smoothness={4}
          position={[2.55, 0, 0]}
          ref={(m: Mesh | null) => {
            glassMeshes.current[CHIP_COUNT] = m;
            tunnelMat.current = (m?.material as Material & { color: Color }) ?? null;
          }}
        >
          {glassBody('#ffffff', 0.25)}
        </RoundedBox>
        {[0.75, 4.95].map((x) => (
          <mesh key={x} geometry={geo.rib} position={[x, 0, 0]} rotation-y={Math.PI / 2}>
            <meshStandardMaterial color={look.frame} metalness={look.metal} roughness={0.35} />
          </mesh>
        ))}
        <mesh geometry={geo.rib} position={[4.15, 0, 0]} rotation-y={Math.PI / 2}>
          <meshStandardMaterial
            ref={scannerRing}
            color={look.frame}
            metalness={look.metal}
            roughness={0.4}
            emissive={look.accent}
            emissiveIntensity={0.12}
          />
        </mesh>
        <mesh position={[2.6, -1.02, 0]} rotation-x={-Math.PI / 2}>
          <planeGeometry args={[6.0, 0.035]} />
          <meshBasicMaterial
            ref={lineMat}
            map={textures.line}
            transparent
            toneMapped={false}
            depthWrite={false}
          />
        </mesh>
        <mesh position={[5.3, 1.45, 0]} rotation-y={-CHAMBER.rotY}>
          <planeGeometry args={[1.1, 0.165]} />
          <meshBasicMaterial
            ref={cloudSign}
            map={textures.cloudSign}
            transparent
            depthWrite={false}
          />
        </mesh>
        <points geometry={geo.cloud} position={[7.5, 0.55, 0]} frustumCulled={false}>
          <shaderMaterial
            ref={cloudMat}
            vertexShader={CLOUD_VERTEX}
            fragmentShader={CLOUD_FRAGMENT}
            uniforms={cloudUniforms}
            transparent
            depthWrite={false}
            blending={look.additive ? AdditiveBlending : NormalBlending}
          />
        </points>
      </group>

      {/* The review card that comes home. */}
      <group ref={cardRef} visible={false}>
        <RoundedBox args={[1.18, 0.81, 0.03]} radius={0.035} smoothness={3}>
          <meshStandardMaterial
            ref={(m) => {
              cardMats.current[0] = m;
            }}
            color={THEMES[theme]['surface-overlay']}
            metalness={0.2}
            roughness={0.55}
            transparent
          />
        </RoundedBox>
        <mesh position={[0, 0, 0.017]}>
          <planeGeometry args={[1.14, 0.777]} />
          <meshBasicMaterial
            ref={(m) => {
              cardMats.current[1] = m;
            }}
            map={textures.card}
            transparent
            depthWrite={false}
          />
        </mesh>
      </group>
    </>
  );
}

type MarkState = 'raw' | 'masked' | 'restored';

/** The sheet's paper and its entity marks. register receives each material (index 100 = paper). */
function SheetFace({
  kind,
  textures,
  places,
  paper,
  register,
}: {
  kind: 'home' | 'copy';
  textures: SceneTextures;
  places: { markW: number; markH: number; markX: number; y: number }[];
  paper: { emissive: string; emissiveIntensity: number };
  register: (i: number, state: MarkState, m: MeshLambertMaterial | null) => void;
}) {
  const states: readonly MarkState[] = kind === 'home' ? ['raw', 'masked', 'restored'] : ['masked'];
  return (
    <>
      <mesh>
        <planeGeometry args={[SHEET_SIZE.w, SHEET_SIZE.h]} />
        <meshLambertMaterial
          ref={(m) => register(100, 'raw', m)}
          map={textures.sheet}
          emissiveMap={textures.sheet}
          transparent={kind === 'copy'}
          {...paper}
        />
      </mesh>
      {places.map((place, i) =>
        states.map((st) => (
          <mesh key={`${i}-${st}`} position={[place.markX, place.y, 0.0015]} renderOrder={2}>
            <planeGeometry args={[place.markW, place.markH]} />
            <meshLambertMaterial
              ref={(m) => register(i, st, m)}
              map={nth(textures.entities, i).marks[st]}
              emissiveMap={nth(textures.entities, i).marks[st]}
              transparent
              opacity={kind === 'copy' || st === 'raw' ? 1 : 0}
              depthWrite={false}
              polygonOffset
              polygonOffsetFactor={-2}
              {...paper}
            />
          </mesh>
        )),
      )}
    </>
  );
}

function easeOut(t: number) {
  return 1 - (1 - t) ** 3;
}
