import { createSystem, Entity } from "@iwsdk/core";
import type { Signal } from "@preact/signals-core";
import {
  HALF_H,
  HALF_W,
  PADDLE_HALF_H,
  PADDLE_HALF_W,
  TUNNEL_LEN,
} from "./arena-constants.js";
import { AIPaddle, Ball, PlayerPaddle } from "./components.js";

export { AIPaddle, PlayerPaddle };

type DifficultyParams = {
  tau: number;
  maxSpeed: number;
  lookahead: "none" | "straight" | "reflected";
  noiseRange: number;
  undershoot: number; // 0 = no pullback, 1 = full center pullback when ball is far
};

const PARAMS: Record<string, DifficultyParams> = {
  easy: { tau: 0.3, maxSpeed: 1.2, lookahead: "none", noiseRange: 0.2, undershoot: 0.6 },
  medium: { tau: 0.12, maxSpeed: 2.0, lookahead: "straight", noiseRange: 0.08, undershoot: 0 },
  hard: { tau: 0.04, maxSpeed: 3.5, lookahead: "reflected", noiseRange: 0.02, undershoot: 0 },
};

const X_CLAMP = HALF_W - PADDLE_HALF_W;
const Y_CLAMP = HALF_H - PADDLE_HALF_H;

function clamp(v: number, min: number, max: number) {
  return v < min ? min : v > max ? max : v;
}

// triangle-wave fold: reflects a raw coord back into [-bound, +bound]
function foldToRange(raw: number, bound: number): number {
  const span = 2 * bound;
  let p = ((raw + bound) % span + span) % span; // [0, span)
  p = p / span; // [0, 1)
  // map to triangle: 0→0, 0.5→1, 1→0 in normalized; scale to [-bound, +bound]
  const tri = p < 0.5 ? p * 2 : (1 - p) * 2; // [0, 1]
  return tri * span - bound;
}

const FAR_HALF = TUNNEL_LEN / 2;

export class AIPaddleSystem extends createSystem({
  aiPaddles: { required: [AIPaddle] },
  balls: { required: [Ball] },
}) {
  update(delta: number) {
    const ball = this.firstEntity(this.queries.balls);
    if (!ball) return;

    const ballPos = ball.object3D!.position;
    const ballVelView = ball.getVectorView(Ball, "velocity") as Float32Array;
    const bvx = ballVelView[0];
    const bvy = ballVelView[1];
    const bvz = ballVelView[2];

    const resampleSig = this.globals.resampleAIOnHit as
      | Signal<number>
      | undefined;
    const resampleKey = resampleSig ? resampleSig.value : 0;

    for (const paddle of this.queries.aiPaddles.entities) {
      this.stepPaddle(paddle, delta, ballPos, bvx, bvy, bvz, resampleKey);
    }
  }

  private stepPaddle(
    paddle: Entity,
    delta: number,
    ballPos: { x: number; y: number; z: number },
    bvx: number,
    bvy: number,
    bvz: number,
    resampleKey: number,
  ) {
    const difficulty = paddle.getValue(AIPaddle, "difficulty") as string;
    const params = PARAMS[difficulty] ?? PARAMS.medium;

    const pos = paddle.object3D!.position;
    const defendZ = pos.z;

    // Resample noise once per rally event (shared signal; every paddle resamples on bump)
    const lastKey = paddle.getValue(AIPaddle, "lastResampleKey") as number;
    if (resampleKey !== lastKey) {
      paddle.setValue(
        AIPaddle,
        "noiseX",
        (Math.random() * 2 - 1) * params.noiseRange,
      );
      paddle.setValue(
        AIPaddle,
        "noiseY",
        (Math.random() * 2 - 1) * params.noiseRange,
      );
      paddle.setValue(AIPaddle, "lastResampleKey", resampleKey);
    }

    // Is the ball approaching THIS defender?
    const approaching = bvz * (defendZ - ballPos.z) > 0;

    let predictedX: number;
    let predictedY: number;
    if (params.lookahead === "none" || !approaching || bvz === 0) {
      predictedX = ballPos.x;
      predictedY = ballPos.y;
    } else {
      const t = (defendZ - ballPos.z) / bvz;
      const rawX = ballPos.x + bvx * t;
      const rawY = ballPos.y + bvy * t;
      if (params.lookahead === "reflected") {
        predictedX = foldToRange(rawX, HALF_W - 0.02);
        predictedY = foldToRange(rawY, HALF_H - 0.02);
      } else {
        predictedX = clamp(rawX, -HALF_W + 0.02, HALF_W - 0.02);
        predictedY = clamp(rawY, -HALF_H + 0.02, HALF_H - 0.02);
      }
    }

    // Undershoot when the ball is in the FAR half relative to this defender
    if (params.undershoot > 0 && Math.abs(ballPos.z - defendZ) > FAR_HALF) {
      predictedX *= 1 - params.undershoot;
      predictedY *= 1 - params.undershoot;
    }

    const noiseX = paddle.getValue(AIPaddle, "noiseX") as number;
    const noiseY = paddle.getValue(AIPaddle, "noiseY") as number;
    const targetX = clamp(predictedX + noiseX, -X_CLAMP, X_CLAMP);
    const targetY = clamp(predictedY + noiseY, -Y_CLAMP, Y_CLAMP);

    const alpha = 1 - Math.exp(-delta / params.tau);
    const prevX = paddle.getValue(AIPaddle, "targetX") as number;
    const prevY = paddle.getValue(AIPaddle, "targetY") as number;
    const smoothedX = prevX + (targetX - prevX) * alpha;
    const smoothedY = prevY + (targetY - prevY) * alpha;
    paddle.setValue(AIPaddle, "targetX", smoothedX);
    paddle.setValue(AIPaddle, "targetY", smoothedY);

    const maxDelta = params.maxSpeed * delta;
    const dx = smoothedX - pos.x;
    const dy = smoothedY - pos.y;
    pos.x += clamp(dx, -maxDelta, maxDelta);
    pos.y += clamp(dy, -maxDelta, maxDelta);
    pos.x = clamp(pos.x, -X_CLAMP, X_CLAMP);
    pos.y = clamp(pos.y, -Y_CLAMP, Y_CLAMP);
  }

  private firstEntity(query: { entities: Set<Entity> }): Entity | undefined {
    for (const e of query.entities) return e;
    return undefined;
  }
}
