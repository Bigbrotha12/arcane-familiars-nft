import type { SaveData } from '../game/save.ts';
import { STAGE_IDS, hasProgress, loadBefore } from '../game/save.ts';
import { BADGES } from '../game/badges.ts';
import { bondLevel } from '../game/bond.ts';
import { SAVE_HASH, readSaveCode, saveCode } from '../game/save-code.ts';
import { WILD_PLAYABLE_ORDER } from '../game/tuning.ts';
import { icon } from './icons.ts';

const FILE_NAME = 'arcane-familiars-save.txt';
const MAX_FILE = 100_000;
/** Shorter text in the field is still being typed. */
const MIN_TYPED = 12;

export interface SavePageOptions {
  save: SaveData;
  /** Puts this save in place of the one here. False when the browser could not store it. */
  onRestore: (next: SaveData) => boolean;
  address: string;
}

export interface SaveFacts {
  guardians: string;
  familiars: string;
  badges: string;
  bond: string;
  night: string | null;
}

export function saveFacts(save: SaveData): SaveFacts {
  const freed = STAGE_IDS.filter((id) => save.stages[id]?.cleared || (id === 'meadow' && save.bestSeconds !== null));
  const nights = STAGE_IDS.filter((id) => save.second[id]?.cleared).length;
  const best = Math.max(1, ...Object.values(save.bonds).map((b) => bondLevel(b.xp)));
  return {
    guardians: `${freed.length} of ${STAGE_IDS.length} guardians freed`,
    familiars: `${save.tamed.length} of ${WILD_PLAYABLE_ORDER.length} wild familiars`,
    badges: `${save.feats.badges.length} of ${BADGES.length} badges`,
    bond: `Highest bond level: ${best}`,
    night: nights > 0 ? `Second Journey: ${nights} of ${STAGE_IDS.length}` : null,
  };
}

function factsMarkup(save: SaveData): string {
  const f = saveFacts(save);
  return [
    ['star', f.guardians],
    ['leaf', f.familiars],
    ['trophy', f.badges],
    ['heart', f.bond],
    ['sparkle', f.night],
  ]
    .filter(([, text]) => text)
    .map(([ico, text]) => `<li>${icon(ico as 'star')}<span>${text}</span></li>`)
    .join('');
}

const button = (
  act: string,
  ico: 'star' | 'heart' | 'home' | 'book' | 'restart' | 'check' | 'x',
  text: string,
  main = false
) =>
  `<button type="button" class="btn ${main ? 'btn-primary' : 'btn-soft'}" data-act="${act}" data-testid="save-${act}">
    <span class="btn-ico">${icon(ico)}</span><span>${text}</span>
  </button>`;

/** The page to carry the progress somewhere else, or to bring it here. */
export class SavePage {
  readonly el: HTMLElement;
  private field: HTMLInputElement;
  private file: HTMLInputElement;
  private note: HTMLElement;
  private options: SavePageOptions | null = null;
  /** Made ahead of time: browsers allow copying only straight after the click. */
  private code = '';
  private incoming: SaveData | null = null;
  private token = 0;

  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'keep-page keep-save';
    this.el.setAttribute('role', 'tabpanel');
    this.el.setAttribute('aria-label', 'Your save');
    this.el.dataset.testid = 'save-page';
    this.el.innerHTML = `
      <div class="card keep-side">
        <h2>Take your progress with you</h2>
        <p>It is kept in this browser only. Send it to your other device, or keep a copy somewhere safe.</p>
        <ul class="keep-facts" data-facts="here"></ul>
        <div class="keep-actions">
          ${button('send', 'heart', 'Send link', true)}
          ${button('copy-link', 'home', 'Copy link', true)}
          ${button('copy-code', 'star', 'Copy code')}
          ${button('save-file', 'book', 'Save as file')}
        </div>
      </div>
      <div class="card keep-side">
        <div class="keep-ask">
          <h2>Bring your progress here</h2>
          <p>Paste the link or code from your other device, or open the file.</p>
          <input class="keep-field" type="text" autocomplete="off" autocapitalize="off" spellcheck="false"
            placeholder="Paste here" aria-label="Link or code of a save" data-testid="save-field" />
          <div class="keep-actions">
            ${button('paste', 'check', 'Paste')}
            ${button('open-file', 'book', 'Open file')}
            ${button('undo', 'restart', 'Put the old save back')}
          </div>
        </div>
        <div class="keep-found" hidden>
          <h2>Use this save?</h2>
          <ul class="keep-facts" data-facts="found"></ul>
          <p class="keep-warn"></p>
          <div class="keep-actions">
            ${button('use', 'check', 'Use this save', true)}
            ${button('drop', 'x', 'No, keep mine')}
          </div>
        </div>
        <input type="file" accept=".txt,text/plain" hidden />
      </div>
      <p class="keep-note" data-testid="save-note" aria-live="polite"></p>`;
    this.field = this.el.querySelector('.keep-field')!;
    this.file = this.el.querySelector('input[type="file"]')!;
    this.note = this.el.querySelector('.keep-note')!;
    this.field.addEventListener('input', () => void this.read(this.field.value, true));
    // The game blocks the menu that holds "Paste".
    this.field.addEventListener('contextmenu', (e) => e.stopPropagation());
    this.file.addEventListener('change', () => void this.readFile());
  }

  render(options: SavePageOptions): void {
    this.options = options;
    this.say('');
    this.close();
    this.refresh();
  }

  /** A save that came with the link the game was opened with. */
  receive(text: string): Promise<void> {
    return this.read(text, false);
  }

  private refresh(): void {
    const { save } = this.options!;
    this.facts('here', save);
    this.button('undo').hidden = !loadBefore(save.settings);
    this.button('paste').hidden = typeof navigator.clipboard?.readText !== 'function';
    const share = typeof navigator.share === 'function' && window.matchMedia('(pointer: coarse)').matches;
    this.button('send').hidden = !share;
    this.button('copy-link').hidden = share;
    this.code = '';
    void saveCode(save).then((code) => (this.code = code));
  }

  private button(act: string): HTMLButtonElement {
    return this.el.querySelector(`[data-act="${act}"]`)!;
  }

  private facts(where: 'here' | 'found', save: SaveData): void {
    this.el.querySelector(`[data-facts="${where}"]`)!.innerHTML = factsMarkup(save);
  }

  private get link(): string {
    return `${this.options!.address}${SAVE_HASH}${this.code}`;
  }

  /** True when the button belongs to this page. */
  act(act: string): boolean {
    switch (act) {
      case 'send':
        void this.send();
        break;
      case 'copy-link':
        void this.copy(this.link, 'Link copied. Open it on your other device.');
        break;
      case 'copy-code':
        void this.copy(this.code, 'Code copied. Keep it somewhere safe.');
        break;
      case 'save-file':
        this.giveFile();
        break;
      case 'paste':
        void this.paste();
        break;
      case 'open-file':
        this.file.value = '';
        this.file.click();
        break;
      case 'undo': {
        const before = loadBefore(this.options!.save.settings);
        if (before) this.offer(before);
        break;
      }
      case 'use':
        this.use();
        break;
      case 'drop':
        this.close();
        this.field.focus({ preventScroll: true });
        break;
      default:
        return false;
    }
    return true;
  }

  // --- going out ---

  private async send(): Promise<void> {
    if (!this.code) return;
    try {
      await navigator.share({ text: `My progress in Arcane Familiars: ${this.link}` });
    } catch (err) {
      if ((err as { name?: string }).name !== 'AbortError') await this.copy(this.link, 'Link copied instead.');
    }
  }

  private async copy(text: string, done: string): Promise<void> {
    if (!this.code) return;
    try {
      await navigator.clipboard.writeText(text);
      this.say(done);
    } catch {
      this.say('This browser did not allow copying. Try "Save as file".');
    }
  }

  private giveFile(): void {
    if (!this.code) return;
    const url = URL.createObjectURL(new Blob([this.code], { type: 'text/plain' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = FILE_NAME;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    this.say('File saved.');
  }

  // --- coming in ---

  private async paste(): Promise<void> {
    try {
      await this.read(await navigator.clipboard.readText(), false);
    } catch {
      this.field.focus({ preventScroll: true });
      this.say('This browser did not allow it. Paste into the field instead.');
    }
  }

  private async readFile(): Promise<void> {
    const file = this.file.files?.[0];
    if (!file) return;
    await this.read(file.size > MAX_FILE ? '' : await file.text(), false);
  }

  private async read(text: string, typed: boolean): Promise<void> {
    const token = ++this.token;
    if (typed && text.trim().length < MIN_TYPED) return this.say('');
    const { save } = this.options!;
    const found = await readSaveCode(text, save.settings);
    if (token !== this.token || !this.options) return;
    if (found) this.offer(found);
    else this.say('This is not a whole save. Copy it again from start to end.');
  }

  private offer(found: SaveData): void {
    this.incoming = found;
    this.say('');
    this.facts('found', found);
    this.el.querySelector('.keep-warn')!.textContent = hasProgress(this.options!.save)
      ? 'It takes the place of the progress on this device. You can put that back later.'
      : '';
    this.show(true);
    this.button('use').focus({ preventScroll: true });
  }

  private use(): void {
    const next = this.incoming;
    if (!next || !this.options) return;
    const ok = this.options.onRestore(next);
    this.close();
    this.refresh();
    this.say(ok ? 'Done. Your progress is here.' : 'This browser did not allow storing it. Nothing was changed.');
    this.button(this.button('undo').hidden ? 'open-file' : 'undo').focus({ preventScroll: true });
  }

  private close(): void {
    this.token++;
    this.incoming = null;
    this.field.value = '';
    this.show(false);
  }

  private show(found: boolean): void {
    (this.el.querySelector('.keep-ask') as HTMLElement).hidden = found;
    (this.el.querySelector('.keep-found') as HTMLElement).hidden = !found;
  }

  private say(text: string): void {
    this.note.textContent = text;
  }

  // --- keys and pads ---

  /** Lines of stops from top to bottom. */
  stops(): HTMLElement[][] {
    const lines: HTMLElement[][] = [];
    for (const group of this.el.querySelectorAll<HTMLElement>('.keep-actions, .keep-field')) {
      if (group.closest('[hidden]')) continue;
      if (group === this.field) {
        lines.push([this.field]);
        continue;
      }
      const all = [...group.querySelectorAll<HTMLElement>('.btn:not([hidden])')];
      for (let i = 0; i < all.length; i += 2) lines.push(all.slice(i, i + 2));
    }
    return lines;
  }

  isField(el: Element | null): boolean {
    return el === this.field;
  }
}
