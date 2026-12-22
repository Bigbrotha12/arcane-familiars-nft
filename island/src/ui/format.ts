export const DODGE_REFILL_SECONDS = 0.7;

export function formatCooldown(seconds: number): string {
  const s = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
  if (s <= 0.001) return '';
  if (s >= 1) return String(Math.ceil(s));
  return Math.max(0.1, Math.floor(s * 10 + 1e-6) / 10).toFixed(1);
}

/** [fill 0..1, fill 0..1] for the two dodge charge pips, including the partial refill pip. */
export function dodgePipFills(
  charges: number,
  dodgeSeconds: number,
  refillSeconds = DODGE_REFILL_SECONDS
): [number, number] {
  const c = clamp(Number.isFinite(charges) ? charges : 0, 0, 2);
  const ds = Number.isFinite(dodgeSeconds) ? Math.max(0, dodgeSeconds) : 0;
  const full = Math.floor(c + 1e-4);
  const frac = clamp(c - full, 0, 1);
  const refill = ds > 0 ? clamp(1 - ds / Math.max(0.05, refillSeconds), 0, 1) : 0;
  const out: [number, number] = [0, 0];
  for (let i = 0; i < 2; i++) {
    if (i < full) out[i] = 1;
    else if (i === full) out[i] = Math.max(frac, refill);
    else out[i] = 0;
  }
  return out;
}

export function progressRatio(progress: number, goal: number): number {
  if (!Number.isFinite(progress) || !Number.isFinite(goal) || goal <= 0) return 0;
  return clamp(progress / goal, 0, 1);
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function formatTime(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

export type HintToken = { kind: 'text'; text: string } | { kind: 'key'; label: string };

/** Splits "[W] move" style hint strings into text and key-cap tokens. */
export function parseHintTokens(text: string): HintToken[] {
  const out: HintToken[] = [];
  const re = /\[([^\]]+)\]/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push({ kind: 'text', text: text.slice(last, m.index) });
    out.push({ kind: 'key', label: m[1].trim() });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ kind: 'text', text: text.slice(last) });
  return out;
}

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}
