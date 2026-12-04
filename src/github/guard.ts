import { RateLimitError } from './errors.js';
import type { RateLimitInfo } from './rate-limit.js';

export type GuardOptions = {
  threshold?: number;
  now?: () => number;
  // Called with every rate limit reading, for example to share it with other processes.
  onUpdate?: (info: RateLimitInfo) => void;
};

const DEFAULT_THRESHOLD = 50;

export class RateLimitGuard {
  private info: RateLimitInfo | null = null;
  private readonly threshold: number;
  private readonly now: () => number;
  private readonly onUpdate: ((info: RateLimitInfo) => void) | undefined;

  constructor(options: GuardOptions = {}) {
    this.threshold = options.threshold ?? DEFAULT_THRESHOLD;
    this.now = options.now ?? Date.now;
    this.onUpdate = options.onUpdate;
  }

  update(info: RateLimitInfo | null): void {
    if (info !== null) {
      this.info = info;
      this.onUpdate?.(info);
    }
  }

  check(): void {
    if (this.info === null) {
      return;
    }

    const resetMs = this.info.resetAt.getTime();

    if (this.info.remaining < this.threshold && this.now() < resetMs) {
      throw new RateLimitError(resetMs / 1000);
    }
  }
}
