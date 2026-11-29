// Procedural geometry for the airlock scene: the extruded bulkhead and rib frames, and the cloud's
// particle field. Built in code; no model files are downloaded. Lazy chunk only.
import { BufferAttribute, BufferGeometry, ExtrudeGeometry, Path, Shape } from 'three';

function roundedRect(p: Shape | Path, w: number, h: number, r: number) {
  const x = -w / 2;
  const y = -h / 2;
  p.moveTo(x + r, y);
  p.lineTo(x + w - r, y);
  p.absarc(x + w - r, y + r, r, -Math.PI / 2, 0, false);
  p.lineTo(x + w, y + h - r);
  p.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2, false);
  p.lineTo(x + r, y + h);
  p.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI, false);
  p.lineTo(x, y + r);
  p.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5, false);
}

/**
 * A rounded rectangular frame with a rounded rectangular hole, extruded and centred on z = 0.
 * Its face lies in the xy plane; rotate the mesh to stand it across a tunnel.
 */
export function frameGeometry(
  outer: { w: number; h: number; r: number },
  inner: { w: number; h: number; r: number },
  depth: number,
  bevel = 0.02,
): ExtrudeGeometry {
  const shape = new Shape();
  roundedRect(shape, outer.w, outer.h, outer.r);
  const hole = new Path();
  roundedRect(hole, inner.w, inner.h, inner.r);
  shape.holes.push(hole);
  const g = new ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 3,
    curveSegments: 10,
  });
  g.translate(0, 0, -depth / 2);
  g.computeVertexNormals();
  return g;
}

/** A seeded random generator, so the cloud looks the same on every load and in every still. */
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** count points inside an ellipsoid, denser at the centre, each with a random seed attribute. */
export function cloudGeometry(count: number, radii: [number, number, number]): BufferGeometry {
  const rand = mulberry32(7);
  const pos = new Float32Array(count * 3);
  const seed = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    // Direction uniform on the sphere, radius biased towards the centre.
    const u = rand() * 2 - 1;
    const th = rand() * Math.PI * 2;
    const s = Math.sqrt(1 - u * u);
    const r = Math.pow(rand(), 0.75);
    pos[i * 3] = s * Math.cos(th) * r * radii[0];
    pos[i * 3 + 1] = u * r * radii[1];
    pos[i * 3 + 2] = s * Math.sin(th) * r * radii[2];
    seed[i] = rand();
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('aSeed', new BufferAttribute(seed, 1));
  return g;
}

/** Vertex shader for the cloud points: a slow drift, size by distance. */
export const CLOUD_VERTEX = /* glsl */ `
uniform float uTime;
uniform float uSize;
uniform float uPixelRatio;
attribute float aSeed;
varying float vAlpha;
void main() {
  vec3 p = position;
  float t = uTime * 0.12 + aSeed * 6.2831;
  p += vec3(sin(t * 1.3) * 0.12, sin(t * 0.9 + 1.7) * 0.09, cos(t * 1.1) * 0.12);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uSize * uPixelRatio * (0.55 + aSeed * 0.9) / -mv.z;
  vAlpha = 0.3 + 0.7 * fract(aSeed * 7.13);
}
`;

/** Fragment shader for the cloud points: a soft disc. */
export const CLOUD_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
varying float vAlpha;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.0, d);
  gl_FragColor = vec4(uColor, a * a * vAlpha * uOpacity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;
