export const RELAY_TOKEN_ROTATION_MIN_LEAD_MS = 60_000;
export const RELAY_TOKEN_ROTATION_JITTER_MS = 30_000;

export interface RelayTokenRotationHooks<Socket> {
  now: () => number;
  random: () => number;
  setTimer: (callback: () => void, delayMs: number) => unknown;
  clearTimer: (timer: unknown) => void;
  isCurrent: (socket: Socket, generation: number) => boolean;
  isSocketOpen: (socket: Socket) => boolean;
  rotate: (generation: number, reason: string) => void;
}

export interface RelayTokenRotationSchedule {
  delayMs: number;
  rotateAt: number;
}

interface ActiveRelayTokenRotation<Socket> {
  socket: Socket;
  generation: number;
  timer: unknown;
}

                                                                               
                                                                             
                                            
export class RelayTokenRotation<Socket> {
  private active: ActiveRelayTokenRotation<Socket> | null = null;

  constructor(private readonly hooks: RelayTokenRotationHooks<Socket>) {}

  schedule(socketExp: number | null, socket: Socket, generation: number): RelayTokenRotationSchedule | null {
    this.cancel();
    if (socketExp === null || !Number.isFinite(socketExp)) return null;

    const scheduledAt = this.hooks.now();
    const randomUnit = Math.min(0.999999999, Math.max(0, this.hooks.random()));
    const leadMs = RELAY_TOKEN_ROTATION_MIN_LEAD_MS
      + Math.floor(randomUnit * RELAY_TOKEN_ROTATION_JITTER_MS);
    const delayMs = Math.max(0, socketExp - scheduledAt - leadMs);
    const timer = this.hooks.setTimer(() => {
      const active = this.active;
      if (!active || active.socket !== socket || active.generation !== generation) return;
      this.active = null;
      if (!this.hooks.isCurrent(socket, generation) || !this.hooks.isSocketOpen(socket)) return;
      this.hooks.rotate(generation, 'token expiring');
    }, delayMs);
    this.active = { socket, generation, timer };
    return { delayMs, rotateAt: scheduledAt + delayMs };
  }

  socketClosed(socket: Socket, generation: number): void {
    if (this.active?.socket !== socket || this.active.generation !== generation) return;
    this.cancel();
  }

  cancel(): void {
    if (!this.active) return;
    this.hooks.clearTimer(this.active.timer);
    this.active = null;
  }

  hasPendingTimer(): boolean {
    return this.active !== null;
  }
}
