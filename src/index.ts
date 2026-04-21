import {
  DomeGradient,
  IBLGradient,
  SessionMode,
  VisibilityState,
  World,
} from "@iwsdk/core";
import { signal, type Signal } from "@preact/signals-core";

import { PanelSystem } from "./panel.js";
import { buildArena } from "./arena.js";
import { BallPhysicsSystem } from "./ball.js";
import { AIPaddleSystem } from "./paddle.js";
import { BouncePulseSystem } from "./pulse.js";
import { AIPaddle } from "./components.js";

World.create(document.getElementById("scene-container") as HTMLDivElement, {
  assets: {},
  xr: {
    sessionMode: SessionMode.ImmersiveVR,
    offer: "always",
    features: { handTracking: true, layers: true },
  },
  features: {
    locomotion: false,
    grabbing: true,
    physics: false,
    sceneUnderstanding: false,
    environmentRaycast: false,
  },
}).then((world) => {
  const globals = world.globals as Record<string, unknown>;
  globals.playerScore = signal(0);
  globals.aiScore = signal(0);
  globals.aiDifficulty = signal("medium");
  globals.resampleAIOnHit = signal(0);

  const arena = buildArena(world);
  globals.tunnelRoot = arena.tunnelRoot;

  // Cinematic 3/4 shot for browser preview. XR overwrites the camera pose
  // every frame from the head, so this only affects non-immersive rendering.
  const setBrowserCamera = () => {
    world.camera.position.set(-1.8, 2.0, 1.2);
    world.camera.lookAt(0, 1.4, -2.2);
    world.camera.updateProjectionMatrix();
  };
  setBrowserCamera();

  const levelRoot = world.activeLevel.value;
  if (levelRoot) {
    levelRoot.addComponent(DomeGradient, {
      sky: [0.02, 0.03, 0.08, 1.0],
      equator: [0.01, 0.02, 0.05, 1.0],
      ground: [0.0, 0.0, 0.0, 1.0],
      intensity: 1.0,
    });
    levelRoot.addComponent(IBLGradient, {
      sky: [0.25, 0.3, 0.45, 1.0],
      equator: [0.15, 0.18, 0.28, 1.0],
      ground: [0.05, 0.05, 0.08, 1.0],
      intensity: 0.8,
    });
  }

  // Attract mode: drive the blue paddle with AI until the user enters XR.
  // Blue-side AI stays easy so the idle demo is pleasant; the pink paddle
  // follows world.globals.aiDifficulty (user-selectable from the panel).
  const difficultySig = globals.aiDifficulty as Signal<string>;
  arena.playerPaddle.addComponent(AIPaddle, { difficulty: "easy" });
  // Sync the pink paddle's difficulty to the signal. Re-apply whenever the signal changes.
  arena.aiPaddle.setValue(AIPaddle, "difficulty", difficultySig.value);
  difficultySig.subscribe((d) => {
    arena.aiPaddle.setValue(AIPaddle, "difficulty", d);
  });

  world.visibilityState.subscribe((state) => {
    const immersive = state !== VisibilityState.NonImmersive;
    const hasAI = arena.playerPaddle.hasComponent(AIPaddle);
    if (immersive && hasAI) {
      arena.playerPaddle.removeComponent(AIPaddle);
    } else if (!immersive && !hasAI) {
      arena.playerPaddle.addComponent(AIPaddle, { difficulty: "easy" });
    }
    // XR leaves the camera at the last head pose on exit; restore the preview shot.
    // Defer one frame so the XR teardown finishes before we overwrite the camera.
    if (!immersive) requestAnimationFrame(setBrowserCamera);
  });

  world
    .registerSystem(PanelSystem)
    .registerSystem(AIPaddleSystem, { priority: 1 })
    .registerSystem(BallPhysicsSystem, { priority: 10 })
    .registerSystem(BouncePulseSystem, { priority: 25 });
});
