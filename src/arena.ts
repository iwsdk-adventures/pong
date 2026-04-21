import {
  BoxGeometry,
  Color,
  DoubleSide,
  EdgesGeometry,
  Interactable,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  OneHandGrabbable,
  PanelUI,
  PlaneGeometry,
  ScreenSpace,
  ShaderMaterial,
  SphereGeometry,
  World,
  Entity,
} from "@iwsdk/core";
import {
  AI_TINT,
  BALL_R,
  BALL_SPEED_START,
  HALF_H,
  HALF_W,
  PADDLE_H,
  PADDLE_HALF_H,
  PADDLE_HALF_W,
  PADDLE_THICKNESS,
  PADDLE_W,
  PLAYER_TINT,
  TUNNEL_LEN,
  TUNNEL_WORLD_Y,
  TUNNEL_WORLD_Z,
  Z_AI,
  Z_PLAYER,
} from "./arena-constants.js";
import { Vector3 } from "@iwsdk/core";
import { Ball } from "./ball.js";
import { AIPaddle, PlayerPaddle } from "./paddle.js";

const gridVertexShader = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const gridFragmentShader = /* glsl */ `
  uniform vec3 uColor;
  uniform vec2 uCells;     // cells along (u, v)
  uniform float uLineWidth; // line width in UV fraction of a cell
  uniform float uGlow;
  varying vec2 vUv;

  float gridLine(float coord, float cells, float width) {
    float c = fract(coord * cells);
    float d = min(c, 1.0 - c);
    return 1.0 - smoothstep(0.0, width, d);
  }

  void main() {
    float gu = gridLine(vUv.x, uCells.x, uLineWidth);
    float gv = gridLine(vUv.y, uCells.y, uLineWidth);
    float g = max(gu, gv);
    // Edge fade so the tunnel feels deeper at the far end
    float edgeFade = smoothstep(0.0, 0.08, vUv.y) * smoothstep(1.0, 0.92, vUv.y)
                   * smoothstep(0.0, 0.05, vUv.x) * smoothstep(1.0, 0.95, vUv.x);
    float alpha = (g * uGlow + 0.04) * (0.5 + 0.5 * edgeFade);
    gl_FragColor = vec4(uColor, alpha);
  }
`;

function makeGridMaterial(tint: number, cellsU: number, cellsV: number) {
  return new ShaderMaterial({
    uniforms: {
      uColor: { value: new Color(tint) },
      uCells: { value: [cellsU, cellsV] },
      uLineWidth: { value: 0.06 },
      uGlow: { value: 0.9 },
    },
    vertexShader: gridVertexShader,
    fragmentShader: gridFragmentShader,
    transparent: true,
    side: DoubleSide,
    depthWrite: false,
  });
}

export interface ArenaRefs {
  tunnelRoot: Entity;
  playerPaddle: Entity;
  aiPaddle: Entity;
  ball: Entity;
  panel: Entity;
}

export function buildArena(world: World): ArenaRefs {
  const root = new Object3D();
  root.position.set(0, TUNNEL_WORLD_Y, TUNNEL_WORLD_Z);
  const tunnelRoot = world.createTransformEntity(root);

  buildWalls(world, tunnelRoot);
  buildEdges(world, tunnelRoot);
  buildGoalFrames(world, tunnelRoot);

  const playerPaddle = buildPlayerPaddle(world, tunnelRoot);
  const aiPaddle = buildAIPaddle(world, tunnelRoot);
  const ball = buildBall(world, tunnelRoot);
  const panel = buildPanel(world, tunnelRoot);

  return { tunnelRoot, playerPaddle, aiPaddle, ball, panel };
}

function buildWalls(world: World, parent: Entity) {
  const widthCells = 6; // along x (1.2m / 0.2m = 6 cells)
  const heightCells = 5; // along y (0.9m / ~0.18m)
  const lengthCells = 25; // along z (5m / 0.2m)

  const mkWall = (
    geom: PlaneGeometry,
    pos: [number, number, number],
    rot: [number, number, number],
    name: string,
    cells: [number, number],
  ) => {
    const mat = makeGridMaterial(0x88bbff, cells[0], cells[1]);
    const mesh = new Mesh(geom, mat);
    mesh.name = name;
    mesh.position.set(...pos);
    mesh.rotation.set(...rot);
    world.createTransformEntity(mesh, parent);
  };

  // Floor (y = -HALF_H), facing +Y
  mkWall(
    new PlaneGeometry(HALF_W * 2, TUNNEL_LEN),
    [0, -HALF_H, -TUNNEL_LEN / 2],
    [-Math.PI / 2, 0, 0],
    "tunnelFloor",
    [widthCells, lengthCells],
  );
  // Ceiling (y = +HALF_H), facing -Y
  mkWall(
    new PlaneGeometry(HALF_W * 2, TUNNEL_LEN),
    [0, HALF_H, -TUNNEL_LEN / 2],
    [Math.PI / 2, 0, 0],
    "tunnelCeiling",
    [widthCells, lengthCells],
  );
  // Left wall (x = -HALF_W), facing +X
  mkWall(
    new PlaneGeometry(TUNNEL_LEN, HALF_H * 2),
    [-HALF_W, 0, -TUNNEL_LEN / 2],
    [0, Math.PI / 2, 0],
    "tunnelLeft",
    [lengthCells, heightCells],
  );
  // Right wall (x = +HALF_W), facing -X
  mkWall(
    new PlaneGeometry(TUNNEL_LEN, HALF_H * 2),
    [HALF_W, 0, -TUNNEL_LEN / 2],
    [0, -Math.PI / 2, 0],
    "tunnelRight",
    [lengthCells, heightCells],
  );
}

function buildEdges(world: World, parent: Entity) {
  const box = new BoxGeometry(HALF_W * 2, HALF_H * 2, TUNNEL_LEN);
  const edges = new EdgesGeometry(box);
  const material = new LineBasicMaterial({
    color: 0x8cf3ff,
    transparent: true,
    opacity: 0.85,
  });
  const lines = new LineSegments(edges, material);
  lines.name = "tunnelEdges";
  lines.position.set(0, 0, -TUNNEL_LEN / 2);
  world.createTransformEntity(lines, parent);
}

function buildGoalFrames(world: World, parent: Entity) {
  const mk = (z: number, tint: number, name: string) => {
    const box = new BoxGeometry(HALF_W * 2, HALF_H * 2, 0.001);
    const edges = new EdgesGeometry(box);
    const material = new LineBasicMaterial({
      color: tint,
      transparent: true,
      opacity: 1.0,
    });
    const lines = new LineSegments(edges, material);
    lines.name = name;
    lines.position.set(0, 0, z);
    world.createTransformEntity(lines, parent);
  };
  mk(Z_PLAYER, PLAYER_TINT, "playerGoalFrame");
  mk(Z_AI, AI_TINT, "aiGoalFrame");
}

function buildPlayerPaddle(world: World, parent: Entity): Entity {
  const mesh = new Mesh(
    new BoxGeometry(PADDLE_W, PADDLE_H, PADDLE_THICKNESS),
    new MeshStandardMaterial({
      color: PLAYER_TINT,
      emissive: PLAYER_TINT,
      emissiveIntensity: 0.6,
      metalness: 0.2,
      roughness: 0.4,
      transparent: true,
      opacity: 0.9,
    }),
  );
  mesh.name = "playerPaddle";
  mesh.position.set(0, 0, Z_PLAYER);
  const entity = world.createTransformEntity(mesh, parent);
  entity.addComponent(PlayerPaddle);
  entity.addComponent(Interactable);
  entity.addComponent(OneHandGrabbable, {
    translate: true,
    translateMin: [
      -(HALF_W - PADDLE_HALF_W),
      -(HALF_H - PADDLE_HALF_H),
      Z_PLAYER,
    ],
    translateMax: [HALF_W - PADDLE_HALF_W, HALF_H - PADDLE_HALF_H, Z_PLAYER],
    rotate: false,
    rotateMin: [0, 0, 0],
    rotateMax: [0, 0, 0],
  });
  return entity;
}

function buildAIPaddle(world: World, parent: Entity): Entity {
  const mesh = new Mesh(
    new BoxGeometry(PADDLE_W, PADDLE_H, PADDLE_THICKNESS),
    new MeshStandardMaterial({
      color: AI_TINT,
      emissive: AI_TINT,
      emissiveIntensity: 0.6,
      metalness: 0.2,
      roughness: 0.4,
      transparent: true,
      opacity: 0.9,
    }),
  );
  mesh.name = "aiPaddle";
  mesh.position.set(0, 0, Z_AI);
  const entity = world.createTransformEntity(mesh, parent);
  entity.addComponent(AIPaddle, { difficulty: "medium" });
  return entity;
}

function buildBall(world: World, parent: Entity): Entity {
  const mesh = new Mesh(
    new SphereGeometry(BALL_R, 20, 16),
    new MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xbbeeff,
      emissiveIntensity: 2.5,
      metalness: 0,
      roughness: 0.3,
    }),
  );
  mesh.name = "ball";
  mesh.position.set(0, 0, -TUNNEL_LEN / 2);
  const entity = world.createTransformEntity(mesh, parent);
  entity.addComponent(Ball, {
    velocity: [0, 0, -BALL_SPEED_START],
  });
  return entity;
}

function buildPanel(world: World, parent: Entity): Entity {
  const host = new Object3D();
  host.name = "scorePanel";
  // In XR: hover right next to the player's goal plane, just outside the right
  // wall, turned toward the player. At ~1 m from the eye the panel acts like a
  // kiosk — easy to read and easy to ray-click without reaching.
  // Coordinates are tunnel-local; tunnelRoot is axis-aligned, so lookAt's
  // target lives in the same frame.
  host.position.set(HALF_W + 0.4, 0.1, Z_PLAYER);
  // Player head world pos ≈ (0, 1.65, 0); in tunnel-local that's
  // (0, 1.65 - TUNNEL_WORLD_Y, -TUNNEL_WORLD_Z) = (0, 0.25, 0.6).
  host.lookAt(new Vector3(0, 0.25, -TUNNEL_WORLD_Z));

  const entity = world.createTransformEntity(host, parent);
  entity
    .addComponent(PanelUI, {
      config: "./ui/welcome.json",
      maxWidth: 0.75,
      maxHeight: 0.5,
    })
    .addComponent(Interactable)
    .addComponent(ScreenSpace, {
      top: "16px",
      left: "auto",
      right: "16px",
      width: "320px",
      height: "auto",
    });
  return entity;
}
