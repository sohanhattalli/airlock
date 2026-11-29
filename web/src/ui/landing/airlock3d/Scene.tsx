// The 3D airlock story's canvas: renderer, reflections from Lightformers (no HDR file), light
// postprocessing, adaptive quality and the pause rules. This module and everything it imports is
// the lazy landing chunk; nothing else in the app imports three.js (scripts/check-build.mjs checks).
import { Lightformer, PerformanceMonitor } from '@react-three/drei';
import { Canvas, createPortal, useFrame, useThree } from '@react-three/fiber';
import { Bloom, EffectComposer, ToneMapping, Vignette } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  NeutralToneMapping,
  PMREMGenerator,
  Scene as ThreeScene,
  type Texture,
  type WebGLRenderer,
} from 'three';
import type { ThemeName } from '../../theme/palette';
import { count3dFrame } from '../frameProbe';
import { loadCanvasFonts } from './paper';
import type { Progress } from './scrollProgress';
import { lookFor, type Tier } from './look';
import { Rig } from './Rig';
import type { ShotName } from './story';
import { disposeSceneTextures, makeSceneTextures, type SceneTextures } from './textures';

/** Props for the lazy scene. */
export interface AirlockSceneProps {
  progress: Progress;
  theme: ThemeName;
  /** Stops all rendering: off screen, tab hidden, or on-device inference running. */
  paused: boolean;
  /** Development stills only: render one fixed shot. */
  shot?: ShotName | null;
  /** Called once the first frame has been drawn, so the poster can fade out. */
  onReady?: () => void;
}

/** Renders the Lightformer scene once into a prefiltered environment map and applies it. */
function bakeEnvironment(
  gl: WebGLRenderer,
  from: ThreeScene,
  to: ThreeScene,
  intensity: number,
): Texture {
  const pmrem = new PMREMGenerator(gl);
  const texture = pmrem.fromScene(from, 0.03).texture;
  pmrem.dispose();
  to.environment = texture;
  to.environmentIntensity = intensity;
  return texture;
}

/** Removes and frees the baked environment map. */
function clearEnvironment(scene: ThreeScene, texture: Texture | null): void {
  texture?.dispose();
  scene.environment = null;
}

/** Reflections for the metal and glass: soft area lights rendered once into an environment map. */
function Reflections({ theme }: { theme: ThemeName }) {
  const look = lookFor(theme);
  const { gl, scene } = useThree();
  const [envScene] = useState(() => new ThreeScene());
  const done = useRef<Texture | null>(null);
  useFrame(() => {
    if (!done.current) done.current = bakeEnvironment(gl, envScene, scene, look.env);
  }, -3);
  useEffect(() => () => clearEnvironment(scene, done.current), [scene]);
  return createPortal(
    <>
      <color attach="background" args={[look.bg]} />
      <Lightformer
        form="rect"
        intensity={2.4}
        color={look.paper}
        scale={[10, 4]}
        position={[0, 6, 1]}
      />
      <Lightformer
        form="rect"
        intensity={0.5}
        color={look.paper}
        scale={[1, 4]}
        position={[-6, 1, -7]}
      />
      <Lightformer
        form="rect"
        intensity={1.2}
        color={look.cloud}
        scale={[1.6, 6]}
        position={[8, 0.5, -2]}
      />
      <Lightformer
        form="rect"
        intensity={0.9}
        color={look.paper}
        scale={[14, 1.4]}
        position={[0, 2.2, 10]}
      />
      <Lightformer
        form="rect"
        intensity={0.35}
        color={look.paper}
        scale={[3, 8]}
        position={[-8, 2, 6]}
      />
      <Lightformer
        form="rect"
        intensity={0.35}
        color={look.paper}
        scale={[3, 8]}
        position={[9, 2, 6]}
      />
      <Lightformer
        form="ring"
        intensity={0.8}
        color={look.paper}
        scale={2.5}
        position={[0, 3, -9]}
      />
    </>,
    envScene,
  );
}

/** Compiles every shader and uploads every texture before the first visible frame. */
function Warmup({ textures, onDone }: { textures: SceneTextures; onDone: () => void }) {
  const { gl, scene, camera } = useThree();
  useEffect(() => {
    let live = true;
    const all: Texture[] = [
      textures.sheet,
      textures.card,
      textures.highMark,
      textures.deviceSign,
      textures.cloudSign,
      textures.blob,
      textures.brushed,
      ...textures.entities.flatMap((e) => [e.chip, e.marks.raw, e.marks.masked, e.marks.restored]),
    ];
    const idle = () =>
      new Promise<void>((r) =>
        'requestIdleCallback' in window
          ? window.requestIdleCallback(() => r(), { timeout: 200 })
          : setTimeout(r, 16),
      );
    void (async () => {
      for (const t of all) {
        await idle();
        if (!live) return;
        gl.initTexture(t);
      }
      await gl.compileAsync(scene, camera);
      if (live) onDone();
    })();
    return () => {
      live = false;
    };
  }, [gl, scene, camera, textures, onDone]);
  return null;
}

/** Draws the first frame once warm-up is done (the loop is on demand, so it needs a nudge). */
function Kick({ on }: { on: boolean }) {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    if (on) invalidate();
  }, [on, invalidate]);
  return null;
}

/** Reports the first drawn frame. */
function FirstFrame({ onReady }: { onReady: () => void }) {
  const told = useRef(false);
  useFrame(() => {
    if (told.current) return;
    told.current = true;
    requestAnimationFrame(onReady);
  });
  return null;
}

/** Development only: the tier forced by ?airlock-tier, or null. */
function pinnedTier(): Tier | null {
  const v = new URLSearchParams(window.location.search).get('airlock-tier');
  return v === '0' || v === '1' || v === '2' ? (Number(v) as Tier) : null;
}

/** The lazy 3D airlock story. */
export default function AirlockScene({
  progress,
  theme,
  paused,
  shot = null,
  onReady,
}: AirlockSceneProps) {
  const [textures, setTextures] = useState<SceneTextures | null>(null);
  // A quality tier pinned with ?airlock-tier=0|1|2, development builds only (for profiling).
  const pinned = import.meta.env.DEV ? pinnedTier() : null;
  const [tier, setTier] = useState<Tier>(pinned ?? 2);
  // Shaders are compiled in parallel before a tier or theme is shown; until then the canvas keeps
  // its last frame instead of freezing the page on a synchronous compile.
  const key = `${tier}|${theme}`;
  const [warmKey, setWarmKey] = useState('');
  const warm = warmKey === key;
  const [shown, setShown] = useState(false);
  const look = lookFor(theme);

  useEffect(() => {
    let live = true;
    let made: SceneTextures | null = null;
    void loadCanvasFonts().then(() => {
      if (!live) return;
      made = makeSceneTextures(theme);
      setTextures(made);
    });
    return () => {
      live = false;
      if (made) disposeSceneTextures(made);
    };
  }, [theme]);

  const onWarm = useMemo(
    () => () => {
      setWarmKey(key);
      setShown(true);
    },
    [key],
  );
  const step = (next: (t: Tier) => Tier) => {
    if (pinned === null) setTier(next);
  };
  const ready = useMemo(() => () => onReady?.(), [onReady]);
  const dpr: number | [number, number] = shot ? 2 : tier === 0 ? 1 : [1, 1.5];

  if (!textures) return null;
  return (
    <Canvas
      dpr={dpr}
      frameloop={!warm || paused ? 'never' : 'demand'}
      gl={{ antialias: true, alpha: false, powerPreference: 'high-performance', stencil: false }}
      camera={{ fov: 30, near: 0.1, far: 60, position: [0, 0.3, 6.4] }}
      onCreated={({ gl }) => {
        gl.toneMapping = NeutralToneMapping;
      }}
      style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
      data-quality={tier}
      aria-hidden="true"
    >
      {/* Declines only. drei counts inclines as flips too, so at a steady 60 fps flipflops and
          onFallback would fire after a few seconds and drop the quality of a scene running well. */}
      <PerformanceMonitor onDecline={() => step((t) => (t > 0 ? ((t - 1) as Tier) : 0))}>
        <Reflections theme={theme} />
        <Rig
          textures={textures}
          theme={theme}
          tier={tier}
          progress={progress}
          shot={shot}
          paused={paused}
          onFrame={count3dFrame}
        />
        {/* No MSAA: 4x MSAA on the half-float targets cost about 20 fps on the M3 at DPR 1.5. FXAA was
            tried and dropped: merged into this pass it samples the HDR input and clipped the lamp
            pool to white. At DPR 1.5 on a 2x display the edges hold up without it. */}
        {tier > 0 && (
          <EffectComposer multisampling={0} enableNormalPass={false}>
            <Bloom
              mipmapBlur
              luminanceThreshold={look.bloomThreshold}
              luminanceSmoothing={0.15}
              intensity={look.bloom}
              radius={0.6}
            />
            <Vignette offset={0.32} darkness={look.vignette} />
            <ToneMapping mode={ToneMappingMode.NEUTRAL} />
          </EffectComposer>
        )}
      </PerformanceMonitor>
      {!warm && <Warmup key={key} textures={textures} onDone={onWarm} />}
      {shown && <FirstFrame onReady={ready} />}
      <Kick on={warm && !paused} />
    </Canvas>
  );
}
