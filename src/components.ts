import { createComponent, Types } from "@iwsdk/core";
import { BALL_SPEED_START } from "./arena-constants.js";

export const Ball = createComponent("Ball", {
  velocity: { type: Types.Vec3, default: [0, 0, -BALL_SPEED_START] },
});

export const PlayerPaddle = createComponent("PlayerPaddle", {});

export const AIPaddle = createComponent("AIPaddle", {
  difficulty: {
    type: Types.Enum,
    enum: { Easy: "easy", Medium: "medium", Hard: "hard" },
    default: "medium",
  },
  targetX: { type: Types.Float32, default: 0 },
  targetY: { type: Types.Float32, default: 0 },
  noiseX: { type: Types.Float32, default: 0 },
  noiseY: { type: Types.Float32, default: 0 },
  lastResampleKey: { type: Types.Float32, default: 0 },
});
