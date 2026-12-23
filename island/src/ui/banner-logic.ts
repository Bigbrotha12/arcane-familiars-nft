export const DISCOVERY_MAX_WAITING = 3;

/** A one-at-a-time queue for discovery banners; extra discoveries beyond the wait cap are dropped. */
export class DiscoveryQueue<T> {
  private current: T | null = null;
  private waiting: T[] = [];

  get busy(): boolean {
    return this.current !== null;
  }

  get waitingCount(): number {
    return this.waiting.length;
  }

  /** Returns true when the item should show now, false when it waits or is dropped. */
  push(item: T): boolean {
    if (this.current === null) {
      this.current = item;
      return true;
    }
    if (this.waiting.length < DISCOVERY_MAX_WAITING) this.waiting.push(item);
    return false;
  }

  /** Finishes the current item and makes the next waiting one current. */
  next(): T | null {
    const item = this.waiting.shift() ?? null;
    this.current = item;
    return item;
  }
}
