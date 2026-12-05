import "./style.css";
import {
  BOX_D,
  BOX_H,
  BOX_W,
  LIMIT_GRAMS,
  catalogById,
  generatePile,
  orientedDims,
  type Dims,
  type Rot,
} from "@balikbayan/core";
import { chatLine, UI } from "./copy.ts";
import { randomSeed, todaysDailySeed } from "./game/seeds.ts";
import { Session, type ExportedLog } from "./game/session.ts";
import { footprintAt, nextRot, nudge, type Cell } from "./input/mapping.ts";
import { GameScene, webgl2Available } from "./scene/scene.ts";
import { DevPanel, saveLog } from "./ui/dev.ts";
import { h } from "./ui/dom.ts";
import { Hud } from "./ui/hud.ts";
import { noteScreen, noWebglScreen, resultScreen, startScreen } from "./ui/screens.ts";

const params = new URLSearchParams(location.search);
const DEV = params.has("dev");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
/** On touch, aim above the finger so the item isn't hidden under it. */
const TOUCH_LIFT_PX = 70;

declare global {
  interface Window {
    __bbLastLog?: ExportedLog;
  }
}

class App {
  private readonly ui = document.getElementById("ui")!;
  private readonly canvas = document.getElementById("game") as HTMLCanvasElement;
  private scene: GameScene | null = null;
  private session: Session | null = null;
  private hud: Hud | null = null;
  private dev: DevPanel | null = null;
  private selected: number | null = null;
  private rot: Rot = 0;
  private tip = false;
  private cell: Cell = { x: 0, z: 0 };
  private aiming = false;
  private dragFromTray = false;
  private dragPointer: number | null = null;
  private stampTimer = 0;

  start(): void {
    if (!webgl2Available()) {
      this.canvas.remove();
      this.ui.replaceChildren(noWebglScreen());
      return;
    }
    this.scene = new GameScene(this.canvas, reducedMotion);
    window.addEventListener("resize", () => this.scene?.resize());
    document.addEventListener("visibilitychange", () => {
      if (!this.session) return;
      if (document.hidden) this.session.pause();
      else this.session.resume();
    });
    window.addEventListener("keydown", (e) => this.onKey(e));
    this.canvas.addEventListener("pointerdown", (e) => this.onCanvasDown(e));
    window.addEventListener("pointermove", (e) => this.onPointerMove(e));
    window.addEventListener("pointerup", (e) => this.onPointerUp(e));
    window.addEventListener("pointercancel", () => this.endDrag());

    if (DEV) {
      this.dev = new DevPanel({
        startWithSeed: (seed) => this.showNote(seed),
        togglePause: () => {
          if (!this.session) return false;
          if (this.session.paused) this.session.resume();
          else this.session.pause();
          return this.session.paused;
        },
      });
      document.body.append(this.dev.root);
    }

    this.showStart();
    requestAnimationFrame((t) => this.frame(t));
  }

  private showStart(): void {
    this.session = null;
    this.scene?.setHighlight([]);
    this.scene?.hideGhost();
    this.ui.replaceChildren(
      startScreen(
        () => this.showNote(todaysDailySeed()),
        () => {
          const forced = DEV ? Number(params.get("seed")) : NaN;
          this.showNote(Number.isInteger(forced) && params.get("seed") !== null ? forced : randomSeed());
        },
      ),
    );
  }

  private showNote(seed: number): void {
    const pile = generatePile(seed);
    this.dev?.setPile(seed);
    this.session = null;
    this.ui.replaceChildren(noteScreen(pile, () => this.beginRun(seed)));
  }

  private beginRun(seed: number): void {
    const session = new Session(generatePile(seed), () => performance.now());
    this.session = session;
    this.selected = null;
    this.rot = 0;
    this.tip = false;
    this.cell = { x: 0, z: 0 };
    this.hud = new Hud({
      onTrayDown: (iid, e) => this.onTrayDown(iid, e),
      onIwan: (iid) => this.act(session.iwan(iid)),
      onRotate: () => this.rotate(),
      onTip: () => this.toggleTip(),
      onDrop: () => this.drop(),
      onSeal: () => this.seal(),
    });
    this.ui.replaceChildren(this.hud.root);
    this.scene!.setHighlight([]);
    this.scene!.sync(session.run, performance.now());
  }

  // ---- selection and moves -------------------------------------------------

  private ensureSelection(): void {
    const s = this.session;
    if (!s || s.run.phase !== "packing") {
      this.selected = null;
      return;
    }
    const tray = s.run.tray();
    if (this.selected === null || !tray.some((i) => i.iid === this.selected)) {
      this.selected = tray[0]?.iid ?? null;
      this.tip = false;
    }
  }

  private dims(): Dims | null {
    if (this.selected === null || !this.session) return null;
    const cat = catalogById(this.session.run.itemOf(this.selected)!.itemId);
    return orientedDims(cat, this.rot, this.tip && cat.tip);
  }

  private canTip(): boolean {
    if (this.selected === null || !this.session) return false;
    return catalogById(this.session.run.itemOf(this.selected)!.itemId).tip;
  }

  private rotate(): void {
    this.rot = nextRot(this.rot);
    this.reclamp();
  }

  private toggleTip(): void {
    if (!this.canTip()) return;
    this.tip = !this.tip;
    this.reclamp();
  }

  private reclamp(): void {
    const d = this.dims();
    if (d) this.cell = nudge(this.cell, 0, 0, d);
  }

  private drop(): void {
    const s = this.session;
    const d = this.dims();
    if (!s || !d || this.selected === null) return;
    const cat = catalogById(s.run.itemOf(this.selected)!.itemId);
    this.act(s.place(this.selected, this.cell.x, this.cell.z, this.rot, this.tip && cat.tip));
  }

  private seal(): void {
    if (this.session) this.act(this.session.seal());
  }

  private act(r: { ok: boolean }): void {
    if (!r.ok) {
      this.canvas.classList.remove("shake");
      void this.canvas.offsetWidth;
      this.canvas.classList.add("shake");
      return;
    }
    this.scene!.sync(this.session!.run, performance.now());
    this.ensureSelection();
    this.reclamp();
  }

  // ---- input ---------------------------------------------------------------

  private aimAt(clientX: number, clientY: number, lift: number): void {
    const d = this.dims();
    const g = this.scene!.pickGrid(clientX, clientY - lift);
    if (!d || !g) return;
    this.cell = footprintAt(g.gx, g.gz, d);
    this.aiming = g.gx > -2 && g.gx < BOX_W + 2 && g.gz > -2 && g.gz < BOX_D + 2;
  }

  private onTrayDown(iid: number, e: PointerEvent): void {
    if (this.selected !== iid) {
      this.selected = iid;
      this.tip = false;
      this.reclamp();
    }
    this.dragFromTray = true;
    this.dragPointer = e.pointerId;
    this.aiming = false;
  }

  private onCanvasDown(e: PointerEvent): void {
    const s = this.session;
    if (!s) return;
    if (s.run.phase === "unpacking") {
      const iid = this.scene!.pickItem(e.clientX, e.clientY);
      if (iid !== null) this.act(s.remove(iid));
      return;
    }
    if (s.run.phase !== "packing") return;
    this.dragFromTray = false;
    this.dragPointer = e.pointerId;
    this.aimAt(e.clientX, e.clientY, e.pointerType === "touch" ? TOUCH_LIFT_PX : 0);
  }

  private onPointerMove(e: PointerEvent): void {
    if (this.dragPointer !== e.pointerId) {
      if (e.pointerType === "mouse" && this.dragPointer === null && this.session?.run.phase === "packing" && e.target === this.canvas) {
        this.aimAt(e.clientX, e.clientY, 0);
      }
      return;
    }
    this.aimAt(e.clientX, e.clientY, e.pointerType === "touch" ? TOUCH_LIFT_PX : 0);
  }

  private onPointerUp(e: PointerEvent): void {
    if (this.dragPointer !== e.pointerId) return;
    if (this.dragFromTray && this.aiming) this.drop();
    this.endDrag();
  }

  private endDrag(): void {
    this.dragPointer = null;
    this.dragFromTray = false;
  }

  private onKey(e: KeyboardEvent): void {
    const s = this.session;
    if (!s || s.run.phase !== "packing" || e.target instanceof HTMLInputElement) return;
    const d = this.dims();
    let handled = true;
    switch (e.key) {
      case "ArrowLeft":
        if (d) this.cell = nudge(this.cell, -1, 0, d);
        break;
      case "ArrowRight":
        if (d) this.cell = nudge(this.cell, 1, 0, d);
        break;
      case "ArrowUp":
        if (d) this.cell = nudge(this.cell, 0, -1, d);
        break;
      case "ArrowDown":
        if (d) this.cell = nudge(this.cell, 0, 1, d);
        break;
      case "r":
      case "R":
        this.rotate();
        break;
      case "t":
      case "T":
        this.toggleTip();
        break;
      case " ":
      case "Enter":
        if (e.target instanceof HTMLButtonElement) return;
        this.drop();
        break;
      case "1":
      case "2":
      case "3": {
        const item = s.run.tray()[Number(e.key) - 1];
        if (item) {
          this.selected = item.iid;
          this.tip = false;
          this.reclamp();
        }
        break;
      }
      case "i":
      case "I":
        if (this.selected !== null) this.act(s.iwan(this.selected));
        break;
      default:
        handled = false;
    }
    if (handled) {
      this.aiming = true;
      e.preventDefault();
    }
  }

  // ---- frame loop ----------------------------------------------------------

  private frame(now: number): void {
    const s = this.session;
    const scene = this.scene!;
    if (s && this.hud) {
      const wasPacking = s.run.phase === "packing";
      const t = s.tick();
      t.chats.forEach((c) => {
        const k = s.pile.chats.indexOf(c);
        this.hud!.showChat(chatLine(c, k, s.pile.seed, s.pile.requests));
      });
      if (t.chats.length > 0) this.ensureSelection();

      if (wasPacking && s.run.phase !== "packing") this.onSealed(s);
      if (s.run.phase === "unpacking") {
        scene.setHighlight(s.run.box.placedIds().filter((id) => s.run.box.canRemove(id)));
        scene.sync(s.run, now);
      }
      if (t.finished && !this.stampTimer) this.onFinished(s);

      this.ensureSelection();
      const d = this.dims();
      if (s.run.phase === "packing" && d && this.aiming) {
        const p = s.run.box.probe(d, this.cell.x, this.cell.z);
        let y = 0;
        for (let x = 0; x < d.w; x++) for (let z = 0; z < d.d; z++) y = Math.max(y, s.run.box.columnHeight(this.cell.x + x, this.cell.z + z));
        scene.showGhost(d, this.cell.x, Math.min(y, BOX_H), this.cell.z, p.ok);
      } else {
        scene.hideGhost();
      }
      this.hud.update(s, this.selected, this.canTip());
      scene.setInsets(this.hud.topInset(), this.hud.bottomInset());
    } else {
      scene.setInsets(0, 0);
    }
    scene.render(now);
    this.dev?.frame(now, scene.drawCalls);
    requestAnimationFrame((t) => this.frame(t));
  }

  private onSealed(s: Session): void {
    this.hud!.setPackingControls(false);
    this.scene!.hideGhost();
    if (s.run.phase === "unpacking") {
      this.hud!.showBanner(UI.over, UI.overHelp);
    }
  }

  private onFinished(s: Session): void {
    const log = s.exportLog();
    window.__bbLastLog = log;
    if (DEV) saveLog(log);
    this.scene!.setHighlight([]);
    this.scene!.sync(s.run, performance.now());
    const under = log.result.grams <= LIMIT_GRAMS;
    if (under) this.hud!.showBanner(UI.under);
    this.stampTimer = window.setTimeout(() => {
      this.stampTimer = 0;
      this.session = null;
      this.hud = null;
      const extra = DEV
        ? h("p", { class: "dev-note", text: `seed ${log.seed} · ${log.events.length} events saved to the dev log` })
        : null;
      this.ui.replaceChildren(resultScreen(log.result, () => this.showStart(), extra));
    }, under ? 1400 : 800);
  }
}

new App().start();
