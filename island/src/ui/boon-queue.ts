export interface QueuedChoice<TChoice> {
  choices: TChoice;
  resolve: (id: string) => void;
}

/** Shows one choice at a time and keeps later requests waiting until the open one is picked or cleared. */
export class BoonQueue<TChoice> {
  private current: QueuedChoice<TChoice> | null = null;
  private waiting: QueuedChoice<TChoice>[] = [];

  get active(): QueuedChoice<TChoice> | null {
    return this.current;
  }

  get waitingCount(): number {
    return this.waiting.length;
  }

  /** Returns true when the request becomes the open choice, false when it waits behind one. */
  add(choices: TChoice, resolve: (id: string) => void): boolean {
    if (this.current) {
      this.waiting.push({ choices, resolve });
      return false;
    }
    this.current = { choices, resolve };
    return true;
  }

  /** Resolves the open choice with the picked id and returns the next waiting request, if any. */
  complete(id: string): QueuedChoice<TChoice> | null {
    const done = this.current;
    if (!done) return null;
    this.current = null;
    done.resolve(id);
    const next = this.waiting.shift() ?? null;
    if (next) this.current = next;
    return next;
  }

  /** Drops the open choice and everything waiting, resolving all with the fallback id. */
  clear(fallback = ''): void {
    const done = this.current;
    const waiting = this.waiting.splice(0);
    this.current = null;
    done?.resolve(fallback);
    for (const item of waiting) item.resolve(fallback);
  }
}
