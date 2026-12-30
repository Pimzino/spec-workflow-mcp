import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';

const FPS = 20;
const FRAME_MS = 1000 / FPS;
interface Point { x: number; y: number }

/**
 * Records a page frame by frame. The clock of the page stands still between two frames,
 * so the result does not depend on how fast this computer is.
 */
export class Camera {
  private frame = 0;
  private at: Point;
  private held = false;

  private constructor(readonly page: Page, private readonly dir: string, start: Point) {
    this.at = start;
  }

  get seconds(): number {
    return this.frame / FPS;
  }

  /** The time on the page. It falls behind the real time while recording. */
  now(): Promise<number> {
    return this.page.evaluate(() => Date.now());
  }

  static async start(page: Page, dir: string, start: Point): Promise<Camera> {
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    const camera = new Camera(page, dir, start);
    // A screenshot has no mouse pointer, so the page draws one. A popover is above everything, also above dialogs.
    await page.evaluate(({ x, y }) => {
      const box = document.createElement('div');
      box.id = 'pointer';
      box.popover = 'manual';
      box.style.cssText = 'position:fixed;inset:0;margin:0;border:0;padding:0;width:100vw;height:100vh;max-width:none;max-height:none;background:none;overflow:hidden;pointer-events:none';
      box.innerHTML = '<div id="pointer-ring" style="position:absolute;width:34px;height:34px;margin:-17px;border-radius:50%;background:#facc15;opacity:0"></div><svg id="pointer-arrow" width="24" height="30" viewBox="0 0 24 30" style="position:absolute"><path d="M2 1v22l6-5.5 4 9.5 4.5-2-4-9.2h8.5z" fill="#111" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></svg><kbd id="pointer-key" style="position:absolute;left:50%;bottom:28px;translate:-50%;padding:8px 18px;border-radius:8px;background:#facc15;color:#111;font:600 18px Inter Variable,sans-serif;display:none"></kbd>';
      document.body.append(box);
      Object.assign(window, {
        drawPointer(px: number, py: number, held: boolean) {
          if (document.querySelector('dialog[open]') && !box.dataset.above) { box.hidePopover(); box.showPopover(); box.dataset.above = '1'; }
          if (!document.querySelector('dialog[open]')) delete box.dataset.above;
          for (const id of ['pointer-arrow', 'pointer-ring']) Object.assign(document.getElementById(id)!.style, { left: `${px}px`, top: `${py}px` });
          document.getElementById('pointer-ring')!.style.opacity = held ? '0.55' : '0';
        },
      });
      box.showPopover();
      (window as unknown as { drawPointer(x: number, y: number, held: boolean): void }).drawPointer(x, y, false);
    }, start);
    await page.mouse.move(start.x, start.y);
    await page.clock.pauseAt(Date.now() + 1000);
    return camera;
  }

  private async shoot(): Promise<void> {
    await this.page.clock.runFor(FRAME_MS);
    await this.page.evaluate(([x, y, held]) => (window as unknown as { drawPointer(x: number, y: number, held: boolean): void }).drawPointer(x as number, y as number, held as boolean), [this.at.x, this.at.y, this.held]);
    const png = await this.page.screenshot({ animations: 'allow' });
    writeFileSync(join(this.dir, `${String(this.frame++).padStart(4, '0')}.png`), png);
  }

  async hold(seconds: number): Promise<void> {
    for (let i = Math.round(seconds * FPS); i > 0; i--) await this.shoot();
  }

  async moveTo(target: Locator | Point): Promise<void> {
    const box = 'x' in target ? undefined : await target.boundingBox();
    const to = 'x' in target ? target : { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 };
    const from = this.at;
    const steps = Math.round((0.35 + Math.hypot(to.x - from.x, to.y - from.y) / 1400) * FPS);
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const eased = t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2;
      this.at = { x: from.x + (to.x - from.x) * eased, y: from.y + (to.y - from.y) * eased };
      await this.page.mouse.move(this.at.x, this.at.y);
      await this.shoot();
    }
  }

  async click(target: Locator, settled?: Locator): Promise<void> {
    await this.moveTo(target);
    await this.hold(0.15);
    this.held = true;
    await this.page.mouse.down();
    await this.hold(0.1);
    await this.page.mouse.up();
    // Wait for the answer of the server without recording it
    if (settled) await this.until(settled);
    this.held = false;
  }

  /** Marks text the way a reader does: press, drag, let go. */
  async select(text: string): Promise<void> {
    const { from, to } = await this.page.locator('.doc').evaluate((doc, wanted) => {
      const walker = document.createTreeWalker(doc, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
        const at = node.data.indexOf(wanted);
        if (at < 0) continue;
        const range = document.createRange();
        range.setStart(node, at);
        range.setEnd(node, at + wanted.length);
        const { left, right, top, height } = range.getBoundingClientRect();
        return { from: { x: left + 1, y: top + height / 2 }, to: { x: right, y: top + height / 2 } };
      }
      throw new Error(`"${wanted}" is not in the document`);
    }, text);
    await this.moveTo(from);
    await this.hold(0.2);
    this.held = true;
    await this.page.mouse.down();
    await this.moveTo(to);
    await this.page.mouse.up();
    this.held = false;
    await this.hold(0.2);
  }

  async type(text: string): Promise<void> {
    for (const [i, letter] of [...text].entries()) {
      await this.page.keyboard.type(letter);
      await this.hold((i % 2 ? 1 : 2) / FPS);
    }
  }

  /** Presses a key and shows its name. Goes on when `settled` is visible, without recording the wait. */
  async press(key: string, name: string, settled: Locator): Promise<void> {
    const show = (text: string) => this.page.evaluate((value) => Object.assign(document.getElementById('pointer-key')!, { textContent: value }).style.setProperty('display', value ? 'block' : 'none'), text);
    await show(name);
    await this.hold(0.5);
    await this.page.keyboard.press(key);
    await this.until(settled);
    await show('');
    await this.hold(0.4);
  }

  /** Lets the page work until something is visible. */
  async until(target: Locator): Promise<void> {
    for (let i = 0; i < 300; i++) {
      await this.page.clock.runFor(FRAME_MS);
      if (await target.first().isVisible()) return;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error(`Did not appear: ${target}`);
  }

  /** In two steps, because one step would hold every frame in memory. */
  save(file: string): void {
    const palette = join(this.dir, 'palette.png');
    const run = (...args: string[]) =>
      execFileSync(process.env.FFMPEG_PATH ?? 'ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', join(this.dir, '%04d.png'), ...args]);
    run('-vf', 'palettegen=max_colors=128:stats_mode=full', '-update', '1', palette);
    run('-i', palette, '-lavfi', 'paletteuse=dither=none:diff_mode=rectangle', '-loop', '0', file);
  }
}
