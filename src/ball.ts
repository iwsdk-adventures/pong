import {
  createSystem,
  Vector3,
  VisibilityState,
  Entity,
} from "@iwsdk/core";
import type { Signal } from "@preact/signals-core";
import {
  BALL_ENGLISH,
  BALL_R,
  BALL_SPEED_MAX,
  BALL_SPEED_RAMP,
  BALL_SPEED_START,
  HALF_H,
  HALF_W,
  PADDLE_HALF_H,
  PADDLE_HALF_W,
  PLAYER_TINT,
  AI_TINT,
  Z_AI,
  Z_PLAYER,
} from "./arena-constants.js";
import { AIPaddle, Ball, PlayerPaddle } from "./components.js";
import { spawnPulse } from "./pulse.js";

export { Ball };

const NORMAL_RIGHT = new Vector3(-1, 0, 0);
const NORMAL_LEFT = new Vector3(1, 0, 0);
const NORMAL_TOP = new Vector3(0, -1, 0);
const NORMAL_BOTTOM = new Vector3(0, 1, 0);
const NORMAL_PLAYER = new Vector3(0, 0, -1);
const NORMAL_AI = new Vector3(0, 0, 1);

// Ball respawn tuning
const RESPAWN_Z = -2.5;
const SERVE_YAW_RANGE = 0.6; // ±0.3 rad horizontal spread
const SERVE_PITCH_RANGE = 0.4; // ±0.2 rad vertical spread

export class BallPhysicsSystem extends createSystem({
  balls: { required: [Ball] },
  playerPaddles: { required: [PlayerPaddle] },
  // Exclude PlayerPaddle: in attract mode the player paddle is AI-driven and
  // therefore carries an AIPaddle component too, but physics needs the far-end
  // pink paddle for z=-5 collision — not the blue one at z=0.
  aiPaddles: { required: [AIPaddle], excluded: [PlayerPaddle] },
}) {
  private velTmp!: Vector3;
  private pausedVel!: Vector3;
  private pausedByVisibility = false;
  private tunnelRoot: Entity | undefined;
  private resampleSig: Signal<number> | undefined;
  private playerScoreSig: Signal<number> | undefined;
  private aiScoreSig: Signal<number> | undefined;

  init() {
    this.velTmp = new Vector3();
    this.pausedVel = new Vector3();
    this.tunnelRoot = this.globals.tunnelRoot as Entity | undefined;
    this.resampleSig = this.globals.resampleAIOnHit as
      | Signal<number>
      | undefined;
    this.playerScoreSig = this.globals.playerScore as
      | Signal<number>
      | undefined;
    this.aiScoreSig = this.globals.aiScore as Signal<number> | undefined;

    this.cleanupFuncs.push(
      this.world.visibilityState.subscribe((state) => {
        const shouldPause = state === VisibilityState.VisibleBlurred;
        if (shouldPause && !this.pausedByVisibility) {
          const ball = firstEntity(this.queries.balls);
          if (ball) {
            const view = ball.getVectorView(Ball, "velocity") as Float32Array;
            this.pausedVel.fromArray(view);
            view[0] = 0;
            view[1] = 0;
            view[2] = 0;
          }
          this.pausedByVisibility = true;
        } else if (!shouldPause && this.pausedByVisibility) {
          const ball = firstEntity(this.queries.balls);
          if (ball) {
            const view = ball.getVectorView(Ball, "velocity") as Float32Array;
            this.pausedVel.toArray(view);
          }
          this.pausedByVisibility = false;
        }
      }),
    );
  }

  update(delta: number) {
    const ball = firstEntity(this.queries.balls);
    if (!ball) return;
    const playerPaddle = firstEntity(this.queries.playerPaddles);
    const aiPaddle = firstEntity(this.queries.aiPaddles);
    if (!playerPaddle || !aiPaddle) return;

    const pos = ball.object3D!.position;
    const velView = ball.getVectorView(Ball, "velocity") as Float32Array;
    this.velTmp.fromArray(velView);

    const speed = this.velTmp.length();
    if (speed <= 0) return;

    // Sub-step so the ball never tunnels through a wall at max speed.
    const maxStep = BALL_R * 0.5;
    const steps = Math.max(1, Math.ceil((speed * delta) / maxStep));
    const dt = delta / steps;

    for (let s = 0; s < steps; s++) {
      pos.x += this.velTmp.x * dt;
      pos.y += this.velTmp.y * dt;
      pos.z += this.velTmp.z * dt;

      this.resolveWalls(pos);

      // Paddle collisions (player at z=0, AI at z=-5).
      this.resolvePaddleHit(
        pos,
        playerPaddle,
        Z_PLAYER,
        +1,
        NORMAL_PLAYER,
        PLAYER_TINT,
      );
      this.resolvePaddleHit(
        pos,
        aiPaddle,
        Z_AI,
        -1,
        NORMAL_AI,
        AI_TINT,
      );

      // Goal detection — a small margin past the plane confirms the miss.
      if (pos.z > Z_PLAYER + BALL_R * 2) {
        if (this.aiScoreSig) this.aiScoreSig.value++;
        this.resetBall(pos, this.velTmp, +1);
        break;
      }
      if (pos.z < Z_AI - BALL_R * 2) {
        if (this.playerScoreSig) this.playerScoreSig.value++;
        this.resetBall(pos, this.velTmp, -1);
        break;
      }
    }

    this.velTmp.toArray(velView);
  }

  private resolveWalls(pos: Vector3): void {
    const v = this.velTmp;
    const root = this.tunnelRoot;

    if (pos.x > HALF_W - BALL_R) {
      pos.x = HALF_W - BALL_R;
      v.x = -Math.abs(v.x);
      if (root) spawnPulse(this.world, root, pos, NORMAL_RIGHT, PLAYER_TINT);
    } else if (pos.x < -HALF_W + BALL_R) {
      pos.x = -HALF_W + BALL_R;
      v.x = Math.abs(v.x);
      if (root) spawnPulse(this.world, root, pos, NORMAL_LEFT, PLAYER_TINT);
    }

    if (pos.y > HALF_H - BALL_R) {
      pos.y = HALF_H - BALL_R;
      v.y = -Math.abs(v.y);
      if (root) spawnPulse(this.world, root, pos, NORMAL_TOP, PLAYER_TINT);
    } else if (pos.y < -HALF_H + BALL_R) {
      pos.y = -HALF_H + BALL_R;
      v.y = Math.abs(v.y);
      if (root) spawnPulse(this.world, root, pos, NORMAL_BOTTOM, PLAYER_TINT);
    }
  }

  /**
   * Handle a ball ↔ paddle collision for one defender. `approachSign` is +1 if
   * the paddle defends the +z end (player) and -1 if it defends the -z end (AI).
   *
   * The ball's `pos` at this point is at the END of the sub-step, usually already
   * slightly past the plane. For a fast diagonal trajectory that also has lateral
   * velocity, the ball's x/y at the END of the sub-step can be outside the paddle
   * AABB even when its x/y at the exact moment its leading edge touched the
   * plane was inside. Interpolate back to the crossing moment before checking so
   * grazing hits count.
   */
  private resolvePaddleHit(
    pos: Vector3,
    paddle: Entity,
    planeZ: number,
    approachSign: 1 | -1,
    pulseNormal: Vector3,
    pulseTint: number,
  ): void {
    const v = this.velTmp;
    if (v.z * approachSign <= 0) return;
    if (approachSign > 0 ? pos.z + BALL_R < planeZ : pos.z - BALL_R > planeZ)
      return;

    // Ball's center z at the moment its leading edge first touched the plane.
    const planeCrossZ = planeZ - BALL_R * approachSign;
    // Seconds since that crossing (positive — we're past the plane by now).
    const tau = (pos.z - planeCrossZ) / v.z;
    const xAtTouch = pos.x - v.x * tau;
    const yAtTouch = pos.y - v.y * tau;

    const pp = paddle.object3D!.position;
    const dx = xAtTouch - pp.x;
    const dy = yAtTouch - pp.y;
    if (
      Math.abs(dx) >= PADDLE_HALF_W + BALL_R ||
      Math.abs(dy) >= PADDLE_HALF_H + BALL_R
    )
      return;

    // Snap the ball to the crossing plane so subsequent sub-steps see a clean
    // post-bounce state, then reflect and apply offset-based english.
    pos.x = xAtTouch;
    pos.y = yAtTouch;
    pos.z = planeCrossZ;
    v.z = -approachSign * Math.abs(v.z);
    v.x += dx * BALL_ENGLISH;
    v.y += dy * BALL_ENGLISH;
    const newSpeed = Math.min(v.length() * BALL_SPEED_RAMP, BALL_SPEED_MAX);
    v.setLength(newSpeed);

    if (this.tunnelRoot)
      spawnPulse(this.world, this.tunnelRoot, pos, pulseNormal, pulseTint);
    // Rally bump → all AI paddles resample their noise.
    if (this.resampleSig) this.resampleSig.value++;
  }

  private resetBall(pos: Vector3, vel: Vector3, serveDir: 1 | -1): void {
    pos.set(0, 0, RESPAWN_Z);
    // Scorer serves toward the opponent, with small random spread.
    const yaw = (Math.random() - 0.5) * SERVE_YAW_RANGE;
    const pitch = (Math.random() - 0.5) * SERVE_PITCH_RANGE;
    vel.set(
      Math.sin(yaw) * BALL_SPEED_START,
      Math.sin(pitch) * BALL_SPEED_START,
      serveDir * Math.cos(yaw) * Math.cos(pitch) * BALL_SPEED_START,
    );
    if (this.resampleSig) this.resampleSig.value++;
  }
}

function firstEntity(query: { entities: Set<Entity> }): Entity | undefined {
  for (const e of query.entities) return e;
  return undefined;
}
