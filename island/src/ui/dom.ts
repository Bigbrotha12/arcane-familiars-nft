import type { Settings } from '../core/contracts.ts';
import { icon, type IconName } from './icons.ts';

export function markupEl(markup: string): HTMLElement {
  const tpl = document.createElement('template');
  tpl.innerHTML = markup.trim();
  return tpl.content.firstElementChild as HTMLElement;
}

export function iconSpan(name: IconName, cls = ''): HTMLElement {
  return markupEl(icon(name, cls));
}

export function clearChildren(node: Element): void {
  while (node.firstChild) node.removeChild(node.firstChild);
}

export function cloneSettings(s: Settings): Settings {
  return {
    music: s.music,
    sfx: s.sfx,
    shake: s.shake,
    quality: s.quality,
    aim: s.aim,
    fixedStick: s.fixedStick,
    holdRepeats: s.holdRepeats,
  };
}

export function keycapEl(label: string, cls = ''): HTMLElement {
  const k = document.createElement('kbd');
  k.className = `keycap${cls ? ` ${cls}` : ''}`;
  k.textContent = label;
  return k;
}

export function focusableIn(container: HTMLElement): HTMLElement[] {
  const nodes = container.querySelectorAll<HTMLElement>(
    'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
  );
  return Array.from(nodes).filter((n) => {
    if (n.hasAttribute('hidden') || n.closest('[hidden]')) return false;
    const style = window.getComputedStyle(n);
    return style.visibility !== 'hidden' && style.display !== 'none';
  });
}

/** Keeps Tab navigation inside a dialog. Returns true when the event was handled. */
export function trapTabKey(container: HTMLElement, event: KeyboardEvent): boolean {
  if (event.key !== 'Tab') return false;
  const items = focusableIn(container);
  if (items.length === 0) return false;
  const first = items[0];
  const last = items[items.length - 1];
  const active = document.activeElement as HTMLElement | null;
  if (!active || !container.contains(active)) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
    return true;
  }
  if (event.shiftKey && active === first) {
    event.preventDefault();
    last.focus();
    return true;
  }
  if (!event.shiftKey && active === last) {
    event.preventDefault();
    first.focus();
    return true;
  }
  return false;
}

export function makeFocusableContainer(node: HTMLElement): void {
  if (!node.hasAttribute('tabindex')) node.setAttribute('tabindex', '-1');
}
