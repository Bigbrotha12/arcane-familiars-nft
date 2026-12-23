import { describe, expect, it } from 'vitest';
import { BoonQueue } from './boon-queue.ts';

describe('boon choice queue', () => {
  it('queues a second choice instead of resolving the open one', () => {
    const queue = new BoonQueue<string[]>();
    const picked: string[] = [];
    expect(queue.add(['a', 'b'], (id) => picked.push(`first:${id}`))).toBe(true);
    expect(queue.add(['c', 'd'], (id) => picked.push(`second:${id}`))).toBe(false);
    expect(picked).toEqual([]);
    expect(queue.waitingCount).toBe(1);

    const next = queue.complete('a');
    expect(picked).toEqual(['first:a']);
    expect(next?.choices).toEqual(['c', 'd']);
    expect(queue.active?.choices).toEqual(['c', 'd']);

    expect(queue.complete('d')).toBeNull();
    expect(picked).toEqual(['first:a', 'second:d']);
    expect(queue.active).toBeNull();
  });

  it('drops the open choice and waiting choices cleanly', () => {
    const queue = new BoonQueue<string[]>();
    const picked: string[] = [];
    queue.add(['a'], (id) => picked.push(`first:${id}`));
    queue.add(['b'], (id) => picked.push(`second:${id}`));
    queue.add(['c'], (id) => picked.push(`third:${id}`));

    queue.clear('');
    expect(picked).toEqual(['first:', 'second:', 'third:']);
    expect(queue.active).toBeNull();
    expect(queue.waitingCount).toBe(0);
    expect(queue.complete('x')).toBeNull();
  });
});
