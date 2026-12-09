import RAPIER from '@dimforge/rapier3d-compat';
import { GRAVITY } from './constants';

export type CollisionCallback = (
  handleA: number,
  handleB: number,
  started: boolean
) => void;

export type ContactForceCallback = (
  handleA: number,
  handleB: number,
  totalForceMagnitude: number,
  maxForceMagnitude: number
) => void;

export class PhysicsWorld {
  public rapier!: typeof RAPIER;
  public world!: RAPIER.World;
  private eventQueue!: RAPIER.EventQueue;
  private accumulator = 0;
  private readonly fixedStep = 1 / 60;

  private onCollision?: CollisionCallback;
  private onContactForce?: ContactForceCallback;

  public async init(): Promise<void> {
    await RAPIER.init();
    this.rapier = RAPIER;
    this.createWorld();
  }

  public createWorld(): void {
    if (this.world) {
      this.world.free();
    }
    if (this.eventQueue) {
      this.eventQueue.free();
    }
    this.world = new this.rapier.World({ x: 0, y: -GRAVITY, z: 0 });
    this.world.timestep = this.fixedStep;
    this.world.numSolverIterations = 8;
    this.world.numAdditionalFrictionIterations = 4;
    this.eventQueue = new this.rapier.EventQueue(true);
    this.accumulator = 0;
  }

  public setCallbacks(
    onCollision: CollisionCallback,
    onContactForce: ContactForceCallback
  ): void {
    this.onCollision = onCollision;
    this.onContactForce = onContactForce;
  }

  public step(deltaSec: number): void {
    const clamped = Math.min(deltaSec, 0.05);
    this.accumulator += clamped;
    while (this.accumulator >= this.fixedStep) {
      this.stepOnce();
      this.accumulator -= this.fixedStep;
    }
  }

  public stepOnce(emitEvents = true): void {
    this.world.step(this.eventQueue);
    if (!emitEvents) {
      this.eventQueue.drainCollisionEvents(() => {});
      this.eventQueue.drainContactForceEvents(() => {});
      return;
    }

    if (this.onCollision) {
      const cb = this.onCollision;
      this.eventQueue.drainCollisionEvents((h1, h2, started) => {
        cb(h1, h2, started);
      });
    } else {
      this.eventQueue.drainCollisionEvents(() => {});
    }

    if (this.onContactForce) {
      const cb = this.onContactForce;
      this.eventQueue.drainContactForceEvents((event) => {
        cb(
          event.collider1(),
          event.collider2(),
          event.totalForceMagnitude(),
          event.maxForceMagnitude()
        );
      });
    } else {
      this.eventQueue.drainContactForceEvents(() => {});
    }
  }

  public dispose(): void {
    if (this.eventQueue) this.eventQueue.free();
    if (this.world) this.world.free();
  }
}
