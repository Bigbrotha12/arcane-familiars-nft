import { describe, expect, it } from 'vitest';
import { DISCOVERY_MAX_WAITING, DiscoveryQueue } from './banner-logic.ts';

describe('discovery banner queue', () => {
  it('shows the first discovery at once and queues later ones', () => {
    const queue = new DiscoveryQueue<string>();
    expect(queue.push('a')).toBe(true);
    expect(queue.busy).toBe(true);
    expect(queue.push('b')).toBe(false);
    expect(queue.push('c')).toBe(false);
    expect(queue.waitingCount).toBe(2);
    expect(queue.next()).toBe('b');
    expect(queue.next()).toBe('c');
    expect(queue.next()).toBeNull();
    expect(queue.busy).toBe(false);
  });

  it('keeps at most three waiting discoveries', () => {
    const queue = new DiscoveryQueue<string>();
    expect(DISCOVERY_MAX_WAITING).toBe(3);
    expect(queue.push('showing')).toBe(true);
    for (const id of ['one', 'two', 'three', 'four', 'five']) queue.push(id);
    expect(queue.waitingCount).toBe(3);
    expect(queue.next()).toBe('one');
    expect(queue.next()).toBe('two');
    expect(queue.next()).toBe('three');
    expect(queue.next()).toBeNull();
  });
});
