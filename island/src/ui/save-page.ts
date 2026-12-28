import type { SaveData } from '../game/save.ts';
import { printedAddress } from '../core/edition.ts';
import { hasProgress, loadBefore } from '../game/save.ts';
import { SAVE_HASH, readSaveCode, saveCode } from '../game/save-code.ts';
import type { CardChoice } from '../game/team-card.ts';
import { cardBlob } from './card-art.ts';
import { copyText } from './copy-text.ts';
import { icon, type IconName } from './icons.ts';
import { paintSave } from './save-art.ts';
import { saveFacts } from './save-facts.ts';

const PICTURE_TYPE = 'image/jpeg';
const MAX_FILE = 100_000;
const MAX_PICTURE = 60_000_000;
/** Shorter text in the field is still being typed. */
const MIN_TYPED = 12;

export interface SavePageOptions {
  save: SaveData;
  /** Puts this save in place of the one here. False when the browser could not store it. */
  onRestore: (next: SaveData) => boolean;
  /** Where the game is, as a full link. */
  address: string;
  choice: () => CardChoice;
}

const factsMarkup = (save: SaveData): string =>
  saveFacts(save)
    .map((f) => `<li>${icon(f.icon)}<span>${f.text}</span></li>`)
    .join('');

const button = (act: string, ico: IconName, text: string, main = false) =>
  `<button type="button" class="btn ${main ? 'btn-primary' : 'btn-soft'}" data-act="${act}" data-testid="save-${act}">
    <span class="btn-ico">${icon(ico)}</span><span>${text}</span>
  </button>`;

function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function canShareFiles(type: string): boolean {
  try {
    const probe = new File([new Uint8Array(1)], 'probe', { type });
    return typeof navigator.share === 'function' && navigator.canShare?.({ files: [probe] }) === true;
  } catch {
    return false;
  }
}

/** The page to carry the progress somewhere else, or to bring it here. */
export class SavePage {
  readonly el: HTMLElement;
  private field: HTMLInputElement;
  private file: HTMLInputElement;
  private note: HTMLElement;
  private canvas: HTMLCanvasElement;
  private painted: Promise<boolean> = Promise.resolve(false);
  private options: SavePageOptions | null = null;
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
      <div class="card keep-side keep-out">
        <h2>Take your progress with you</h2>
        <p>It is kept in this browser only. Send it to your other device, or keep a copy somewhere safe.</p>
        <ul class="keep-facts" data-facts="here"></ul>
        <div class="keep-actions">
          ${button('show', 'sparkle', 'Show QR code', true)}
          ${button('send', 'heart', 'Send link')}
          ${button('copy-link', 'home', 'Copy link')}
          ${button('copy-code', 'star', 'Copy code')}
        </div>
      </div>
      <div class="card keep-side keep-in">
        <div class="keep-ask">
          <h2>Bring your progress here</h2>
          <p>Open the picture of your save, or paste its link or code.</p>
          <input class="keep-field" type="text" autocomplete="off" autocapitalize="off" spellcheck="false"
            placeholder="Paste here" aria-label="Link or code of a save" data-testid="save-field" />
          <div class="keep-actions">
            ${button('paste', 'check', 'Paste')}
            ${button('open-file', 'book', 'Open picture')}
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
        <input type="file" accept="image/*,.txt,text/plain" hidden />
      </div>
      <div class="keep-show" hidden>
        <div class="keep-preview"><canvas role="img" aria-label="Your save as a picture with a QR code" data-testid="save-canvas"></canvas></div>
        <div class="card keep-side">
          <h2>Your save as a picture</h2>
          <p>Scan it with your phone's camera to move your save there.</p>
          <p>Or keep it as a backup. A screenshot works too.</p>
          <div class="keep-actions">
            ${button('save-picture', 'star', 'Save picture', true)}
            ${button('share-picture', 'heart', 'Share')}
            ${button('hide', 'check', 'Done')}
          </div>
        </div>
      </div>
      <p class="keep-note" data-testid="save-note" aria-live="polite"></p>`;
    this.field = this.el.querySelector('.keep-field')!;
    this.file = this.el.querySelector('input[type="file"]')!;
    this.canvas = this.el.querySelector('canvas')!;
    this.note = this.el.querySelector('.keep-note')!;
    this.field.addEventListener('input', () => void this.read(this.field.value, true));
    // The game blocks the menu that holds "Paste".
    this.field.addEventListener('contextmenu', (e) => e.stopPropagation());
    this.field.addEventListener('paste', (e) => {
      const picture = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith('image/'));
      if (!picture) return;
      e.preventDefault();
      void this.readFile(picture);
    });
    this.file.addEventListener('change', () => {
      const file = this.file.files?.[0];
      if (file) void this.readFile(file);
    });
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
    this.button('share-picture').hidden = !canShareFiles(PICTURE_TYPE);
    this.code = saveCode(save);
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
      case 'show':
        void this.showPicture();
        break;
      case 'hide':
        this.back();
        break;
      case 'save-picture':
      case 'share-picture':
        void this.givePicture(act === 'share-picture');
        break;
      case 'send':
        void this.send();
        break;
      case 'copy-link':
        void this.copy(this.link, 'Link copied. Open it on your other device.');
        break;
      case 'copy-code':
        void this.copy(this.code, 'Code copied. Keep it somewhere safe.');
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
    try {
      await navigator.share({ text: `My progress in Arcane Familiars: ${this.link}` });
    } catch (err) {
      if ((err as { name?: string }).name !== 'AbortError') await this.copy(this.link, 'Link copied instead.');
    }
  }

  private async copy(text: string, done: string): Promise<void> {
    try {
      await copyText(text);
      this.say(done);
    } catch {
      this.say('This browser did not allow copying. Try "Show QR code".');
    }
  }

  private fileName(): string {
    const now = new Date();
    const two = (n: number): string => String(n).padStart(2, '0');
    return `arcane-familiars-save-${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
  }

  private async showPicture(): Promise<void> {
    const { save, choice } = this.options!;
    this.say('');
    this.view('show');
    this.button('save-picture').focus({ preventScroll: true });
    const address = printedAddress();
    this.painted = paintSave(this.canvas, save, choice(), this.link, address, new Date()).then(
      () => true,
      (err: unknown) => {
        console.warn('save picture not painted', err);
        return false;
      }
    );
    if (!(await this.painted)) this.say('The picture did not work here. Try "Copy link".');
  }

  /** From the picture back to the page; false when it was not open. */
  back(): boolean {
    if ((this.el.querySelector('.keep-show') as HTMLElement).hidden) return false;
    this.say('');
    this.view(this.incoming ? 'found' : 'ask');
    this.button('show').focus({ preventScroll: true });
    return true;
  }

  private async givePicture(share: boolean): Promise<void> {
    const blob = (await this.painted) ? await cardBlob(this.canvas, PICTURE_TYPE) : null;
    if (!blob) return this.say('The picture did not work. Please try again.');
    const name = `${this.fileName()}.jpg`;
    if (!share) {
      download(blob, name);
      return this.say('Picture saved.');
    }
    try {
      await navigator.share({ files: [new File([blob], name, { type: PICTURE_TYPE })] });
    } catch (err) {
      if ((err as { name?: string }).name !== 'AbortError') this.say('Sharing did not work here. Try "Save picture".');
    }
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

  private async readFile(file: File): Promise<void> {
    if (!file.type.startsWith('image/')) return this.read(file.size > MAX_FILE ? '' : await file.text(), false);
    const token = ++this.token;
    this.say('Looking for your save...');
    // The reader is only fetched by those who need it.
    const text =
      file.size > MAX_PICTURE
        ? null
        : await import('./read-picture.ts').then((m) => m.readPicture(file)).catch(() => null);
    if (token !== this.token) return;
    if (text) await this.read(text, false, 'This code holds no whole save. Is it from this game?');
    else this.say('No QR code found. Is the whole code in the picture, and is it sharp?');
  }

  private async read(
    text: string,
    typed: boolean,
    broken = 'This is not a whole save. Copy it again from start to end.'
  ): Promise<void> {
    const token = ++this.token;
    if (typed && text.trim().length < MIN_TYPED) return this.say('');
    const { save } = this.options!;
    const found = await readSaveCode(text, save.settings);
    if (token !== this.token || !this.options) return;
    if (found) this.offer(found);
    else this.say(broken);
  }

  private offer(found: SaveData): void {
    this.incoming = found;
    this.say('');
    this.facts('found', found);
    this.el.querySelector('.keep-warn')!.textContent = hasProgress(this.options!.save)
      ? 'It takes the place of the progress on this device. You can put that back later.'
      : '';
    this.view('found');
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
    this.view('ask');
  }

  private view(view: 'ask' | 'found' | 'show'): void {
    const set = (part: string, on: boolean): void => {
      (this.el.querySelector(part) as HTMLElement).hidden = !on;
    };
    set('.keep-out', view !== 'show');
    set('.keep-in', view !== 'show');
    set('.keep-show', view === 'show');
    if (view === 'show') return;
    set('.keep-ask', view === 'ask');
    set('.keep-found', view === 'found');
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
      let top = NaN;
      for (const btn of group.querySelectorAll<HTMLElement>('.btn:not([hidden])')) {
        if (btn.offsetTop !== top) lines.push([]);
        top = btn.offsetTop;
        lines.at(-1)!.push(btn);
      }
    }
    return lines;
  }

  isField(el: Element | null): boolean {
    return el === this.field;
  }
}
