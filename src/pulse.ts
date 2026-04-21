import {
  AdditiveBlending,
  Color,
  createComponent,
  createSystem,
  DoubleSide,
  Mesh,
  Quaternion,
  RingGeometry,
  ShaderMaterial,
  Types,
  Vector3,
  World,
  Entity,
} from "@iwsdk/core";

export const BouncePulse = createComponent("BouncePulse", {
  age: { type: Types.Float32, default: 0 },
  maxAge: { type: Types.Float32, default: 0.35 },
});

const vertexShader = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  uniform vec3 uColor;
  uniform float uAlpha;
  varying vec2 vUv;
  void main() {
    // radial falloff from the ring's midline for a brighter inner ring
    float d = abs(vUv.y - 0.5) * 2.0;
    float glow = smoothstep(1.0, 0.0, d);
    gl_FragColor = vec4(uColor, glow * uAlpha);
  }
`;

const FORWARD = new Vector3(0, 0, 1);
const tmpQuat = new Quaternion();
const tmpNormal = new Vector3();

export function spawnPulse(
  world: World,
  parent: Entity,
  position: Vector3,
  normal: Vector3,
  tint: number,
): Entity {
  const geometry = new RingGeometry(0.06, 0.1, 32);
  const material = new ShaderMaterial({
    uniforms: {
      uColor: { value: new Color(tint) },
      uAlpha: { value: 1 },
    },
    vertexShader,
    fragmentShader,
    transparent: true,
    blending: AdditiveBlending,
    side: DoubleSide,
    depthWrite: false,
  });
  const mesh = new Mesh(geometry, material);
  mesh.position.copy(position);
  tmpNormal.copy(normal).normalize();
  tmpQuat.setFromUnitVectors(FORWARD, tmpNormal);
  mesh.quaternion.copy(tmpQuat);

  const entity = world.createTransformEntity(mesh, parent);
  entity.addComponent(BouncePulse, { age: 0, maxAge: 0.35 });
  return entity;
}

export class BouncePulseSystem extends createSystem({
  pulses: { required: [BouncePulse] },
}) {
  update(delta: number) {
    for (const entity of this.queries.pulses.entities) {
      const age = (entity.getValue(BouncePulse, "age") as number) + delta;
      const maxAge = entity.getValue(BouncePulse, "maxAge") as number;
      if (age >= maxAge) {
        entity.dispose();
        continue;
      }
      entity.setValue(BouncePulse, "age", age);
      const t = age / maxAge;
      const mesh = entity.object3D as Mesh | null;
      if (!mesh) continue;
      const s = 1 + 1.6 * t;
      mesh.scale.set(s, s, s);
      const material = mesh.material as ShaderMaterial;
      material.uniforms.uAlpha.value = 1 - t;
    }
  }
}
