import type { KeyMode } from './keys.ts';

/** The button/sentence wording for a curio prompt on each input mode. */
export function curioButtonLabel(mode: KeyMode): string {
  return mode === 'touch' ? 'the button' : 'F';
}

export function curioPromptSentence(text: string, mode: KeyMode): string {
  const label = curioButtonLabel(mode);
  let out = String(text ?? '').trim();
  out = out.replace(/\bthe tame button\b/gi, label).replace(/\btame button\b/gi, label);
  if (mode === 'touch') {
    out = out.replace(/\bHold F\b/g, 'Hold the button').replace(/\bpress F\b/gi, 'press the button');
  } else {
    out = out.replace(/\bHold the button\b/gi, 'Hold F').replace(/\bpress the button\b/gi, 'press F');
  }
  const namesButton = mode === 'touch' ? /\bbutton\b/i.test(out) : /\bF\b/.test(out);
  if (!namesButton) {
    out = out.length > 0 ? `${out.replace(/[.!?]+$/, '')}. Hold ${label}.` : `Hold ${label}.`;
  }
  return out;
}
