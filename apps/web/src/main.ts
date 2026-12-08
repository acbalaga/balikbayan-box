import "./style.css";
import {
  BOX_D,
  BOX_H,
  BOX_W,
  LIMIT_GRAMS,
  catalogById,
  dailySeed,
  generatePile,
  isLocationId,
  locationOf,
  manilaDate,
  type LocationId,
  orientedDims,
  type Dims,
  type Rot,
} from "@balikbayan/core";
import { chatMessage, COUNTER, UI } from "./copy.ts";
import { fetchTicket, submitRun, type Mode, type SubmitResult, type Ticket } from "./game/api.ts";
import { Session, type ExportedLog } from "./game/session.ts";
import { isTap, pinchZoom, stepZoom, type Point } from "./input/gestures.ts";
import { footprintAt, nextRot, nudge, stickyFootprint, type Cell } from "./input/mapping.ts";
import { GameScene, webgl2Available } from "./scene/scene.ts";
import { sealDuration, sealPose, type SealKind } from "./scene/sequences.ts";
import { DevPanel, saveLog } from "./ui/dev.ts";
import { h, setText } from "./ui/dom.ts";
import { Hud } from "./ui/hud.ts";
import { cardInfo, makeCardFile, shareControls, shareTextFor, SHOT_H, SHOT_W, type ShareControls } from "./ui/share.ts";
import { loadingScreen, noteScreen, noWebglScreen, resultScreen, serverDownScreen, startScreen } from "./ui/screens.ts";

const params = new URLSearchParams(location.search);

/** The start screen shows the room of today's Daily Box, so what you see is what Daily Box gives you. */
function landingLocation(): LocationId {
  const forced = DEV ? params.get("loc") : null;
  if (isLocationId(forced)) return forced;
  return locationOf(dailySeed(manilaDate(Date.now())));
}
const DEV = params.has("dev");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
/** On touch, aim above the finger so the item isn't hidden under it. */
const TOUCH_LIFT_PX = 90;

declare global {
  interface Window {
    __bbLastLog?: ExportedLog;
    /** Dev only: a clean still of the scene (scripts/still.ts). */
    __bbCapture?: (w: number, h: number, type?: string, quality?: number) => string;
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
  private aim = { gx: BOX_W / 2, gz: BOX_D / 2 };
  /** Each tray item remembers how the player turned it. */
  private orient = new Map<number, { rot: Rot; tip: boolean }>();
  private trayDown: { iid: number; at: Point; wasSelected: boolean; moved: boolean } | null = null;
  private pointers = new Map<number, Point>();
  private pinch: { dist: number; zoom: number } | null = null;
  private zoom = 1;
  private onBox = false;
  private showPreview = false;
  private dragFromTray = false;
  private dragPointer: number | null = null;
  private stampTimer = 0;
  /** The run was still in the packing phase last frame. */
  private packing = false;
  /** The seal and weigh-in playing now (scene/sequences.ts), if any. */
  private sealSeq: { kind: SealKind; start: number; bannered: boolean } | null = null;
  /** The signed seed for this run; null for a dev practice seed (not submitted). */
  private ticket: Ticket | null = null;

  start(): void {
    if (!webgl2Available()) {
      this.canvas.remove();
      document.getElementById("vignette")?.remove();
      this.ui.replaceChildren(noWebglScreen());
      return;
    }
    this.scene = new GameScene(this.canvas, reducedMotion, landingLocation());
    // Compile the item shaders now, while the start screen and Nanay's note are up.
    void this.scene.warmUp().catch(() => undefined);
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
    window.addEventListener("pointercancel", (e) => {
      this.pointers.delete(e.pointerId);
      this.pinch = null;
      this.endDrag();
    });
    this.canvas.addEventListener("wheel", (e) => this.onWheel(e), { passive: false });
    this.canvas.addEventListener("contextmenu", (e) => e.preventDefault());

    if (DEV) {
      window.__bbCapture = (w, h, type?: string, q?: number) => this.scene!.captureFrame(w, h, type, q);
      this.dev = new DevPanel({
        startWithSeed: (seed) => this.showNote(seed, null),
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
    this.scene?.setLocation(landingLocation());
    this.scene?.setHighlight([]);
    this.scene?.hidePreview();
    this.ui.replaceChildren(
      startScreen(
        () => void this.requestTicket("daily"),
        () => {
          const forced = DEV ? Number(params.get("seed")) : NaN;
          if (Number.isInteger(forced) && params.get("seed") !== null) this.showNote(forced, null);
          else void this.requestTicket("free");
        },
      ),
    );
  }

  /** Every real run starts with a signed seed from the server. */
  private async requestTicket(mode: Mode): Promise<void> {
    this.ui.replaceChildren(loadingScreen());
    try {
      const ticket = await fetchTicket(mode);
      this.showNote(ticket.seed, ticket);
    } catch {
      this.ui.replaceChildren(
        serverDownScreen(
          () => void this.requestTicket(mode),
          () => this.showStart(),
        ),
      );
    }
  }

  private showNote(seed: number, ticket: Ticket | null): void {
    const pile = generatePile(seed);
    this.scene?.setLocation(pile.location);
    this.ticket = ticket;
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
    this.aim = { gx: BOX_W / 2, gz: BOX_D / 2 };
    this.cell = { x: 0, z: 0 };
    this.showPreview = true;
    this.orient.clear();
    this.setZoom(1);
    this.hud = new Hud({
      onTrayDown: (iid, e) => this.onTrayDown(iid, e),
      onLeave: (iid) => this.act(session.leave(iid)),
      onRotate: () => this.rotate(),
      onTip: () => this.toggleTip(),
      onDrop: () => this.drop(),
      onSeal: () => this.seal(),
      onZoom: (dir) => this.setZoom(stepZoom(this.zoom, dir)),
      dimsOf: (iid) => this.dimsFor(iid),
    });
    this.ui.replaceChildren(this.hud.root);
    this.sealSeq = null;
    this.packing = true;
    this.scene!.setSeal(null);
    this.scene!.setHighlight([]);
    this.scene!.sync(session.run, performance.now(), (iid) => session.poseOf(iid));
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
      this.select(tray[0]?.iid ?? null);
    }
  }

  private select(iid: number | null): void {
    if (iid === this.selected) return;
    this.selected = iid;
    const o = iid === null ? undefined : this.orient.get(iid);
    this.rot = o?.rot ?? 0;
    this.tip = o?.tip ?? false;
    this.recentre();
  }

  private remember(): void {
    if (this.selected !== null) this.orient.set(this.selected, { rot: this.rot, tip: this.tip });
  }

  private dimsFor(iid: number): Dims {
    const cat = catalogById(this.session!.run.itemOf(iid)!.itemId);
    const o = this.orient.get(iid);
    return orientedDims(cat, o?.rot ?? 0, (o?.tip ?? false) && cat.tip);
  }

  private dims(): Dims | null {
    if (this.selected === null || !this.session) return null;
    const cat = catalogById(this.session.run.itemOf(this.selected)!.itemId);
    return orientedDims(cat, this.rot, this.tip && cat.tip);
  }

  private setZoom(z: number): void {
    this.zoom = z;
    this.scene?.setZoom(z);
    this.canvas.dataset["zoom"] = z.toFixed(2);
  }

  private canTip(): boolean {
    if (this.selected === null || !this.session) return false;
    return catalogById(this.session.run.itemOf(this.selected)!.itemId).tip;
  }

  private rotate(): void {
    this.rot = nextRot(this.rot);
    this.remember();
    this.recentre();
  }

  private toggleTip(): void {
    if (!this.canTip()) return;
    this.tip = !this.tip;
    this.remember();
    this.recentre();
  }

  /** Keep the item centred on the same spot after a turn, instead of pivoting on a corner. */
  private recentre(): void {
    const d = this.dims();
    if (d) this.cell = footprintAt(this.aim.gx, this.aim.gz, d);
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
    this.scene!.sync(this.session!.run, performance.now(), (iid) => this.session?.poseOf(iid));
    this.ensureSelection();
    this.recentre();
  }

  // ---- input ---------------------------------------------------------------
  //
  // Tray cards: tap to pick an item; tap the picked one again to rotate it (the
  // card's block icon shows the current orientation). Drag a card and release
  // over the box to drop it; release over the tray to cancel.
  // Box: drag with one finger to aim (no drop; use Drop). Pinch to zoom, or the
  // + and - buttons. While dragging a card, a second finger tap rotates.
  // Desktop: R or right click rotates, the wheel zooms.

  private aimAt(clientX: number, clientY: number, lift: number): void {
    const d = this.dims();
    const g = this.scene!.pickGrid(clientX, clientY - lift);
    if (!d || !g) return;
    this.aim = g;
    this.onBox = g.gx > -1.5 && g.gx < BOX_W + 1.5 && g.gz > -1.5 && g.gz < BOX_D + 1.5;
    this.cell = stickyFootprint(this.cell, g.gx, g.gz, d);
    this.showPreview = true;
  }

  private lift(e: PointerEvent): number {
    return e.pointerType === "touch" ? TOUCH_LIFT_PX : 0;
  }

  private onTrayDown(iid: number, e: PointerEvent): void {
    // Touch pointers are captured by the card; release so moves and the final
    // pointerup reach the window even if the tray re-renders mid-drag.
    (e.target as Element).releasePointerCapture?.(e.pointerId);
    this.trayDown = { iid, at: { x: e.clientX, y: e.clientY }, wasSelected: this.selected === iid, moved: false };
    this.select(iid);
    this.dragFromTray = true;
    this.dragPointer = e.pointerId;
    this.onBox = false;
  }

  private onCanvasDown(e: PointerEvent): void {
    const s = this.session;
    if (!s) return;
    if (s.run.phase === "unpacking") {
      // Wait for the flaps to pop back open.
      if (this.sealSeq) return;
      const iid = this.scene!.pickItem(e.clientX, e.clientY);
      if (iid !== null) this.act(s.remove(iid));
      return;
    }
    if (s.run.phase !== "packing") return;
    if (this.dragFromTray && this.dragPointer !== null && e.pointerId !== this.dragPointer) {
      this.rotate(); // second finger while dragging a card
      return;
    }
    if (e.button === 2) {
      this.rotate();
      return;
    }
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pointers.size === 2) {
      // Two fingers on the box: pinch zoom, and stop aiming.
      const [a, b] = [...this.pointers.values()];
      this.pinch = { dist: Math.hypot(a!.x - b!.x, a!.y - b!.y), zoom: this.zoom };
      this.dragPointer = null;
      return;
    }
    this.dragFromTray = false;
    this.dragPointer = e.pointerId;
    this.aimAt(e.clientX, e.clientY, this.lift(e));
  }

  private onPointerMove(e: PointerEvent): void {
    if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pinch && this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      this.setZoom(pinchZoom(this.pinch.zoom, this.pinch.dist, Math.hypot(a!.x - b!.x, a!.y - b!.y)));
      return;
    }
    if (this.dragPointer === e.pointerId) {
      if (this.trayDown && !this.trayDown.moved) {
        if (isTap(this.trayDown.at, { x: e.clientX, y: e.clientY })) return;
        this.trayDown.moved = true;
      }
      this.aimAt(e.clientX, e.clientY, this.lift(e));
    } else if (e.pointerType === "mouse" && this.dragPointer === null && e.target === this.canvas && this.session?.run.phase === "packing") {
      this.aimAt(e.clientX, e.clientY, 0);
    }
  }

  private onPointerUp(e: PointerEvent): void {
    this.pointers.delete(e.pointerId);
    if (this.pointers.size < 2) this.pinch = null;
    if (this.dragPointer !== e.pointerId) return;
    const td = this.trayDown;
    if (td && !td.moved) {
      // A tap on a card: pick it, or rotate it if it was already picked.
      if (td.wasSelected) this.rotate();
      this.showPreview = true;
    } else {
      const cancelled = this.hud?.isOverBottom(e.clientY) ?? true;
      if (this.dragFromTray && this.onBox && !cancelled) this.drop();
    }
    this.endDrag();
  }

  private endDrag(): void {
    this.dragPointer = null;
    this.dragFromTray = false;
    this.trayDown = null;
  }

  private onWheel(e: WheelEvent): void {
    if (!this.session) return;
    e.preventDefault();
    if (Math.abs(e.deltaY) > 4) this.setZoom(stepZoom(this.zoom, e.deltaY < 0 ? 1 : -1));
  }

  private onKey(e: KeyboardEvent): void {
    const s = this.session;
    if (!s || s.run.phase !== "packing" || e.target instanceof HTMLInputElement) return;
    const d = this.dims();
    const move = (dx: number, dz: number) => {
      if (!d) return;
      this.cell = nudge(this.cell, dx, dz, d);
      this.aim = { gx: this.cell.x + d.w / 2, gz: this.cell.z + d.d / 2 };
    };
    let handled = true;
    switch (e.key) {
      case "ArrowLeft":
        move(-1, 0);
        break;
      case "ArrowRight":
        move(1, 0);
        break;
      case "ArrowUp":
        move(0, -1);
        break;
      case "ArrowDown":
        move(0, 1);
        break;
      case "e":
      case "E":
        this.rotate();
        break;
      case "r":
      case "R":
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
        if (item) this.select(item.iid);
        break;
      }
      case "l":
      case "L":
        if (this.selected !== null) this.act(s.leave(this.selected));
        break;
      default:
        handled = false;
    }
    if (handled) {
      this.showPreview = true;
      e.preventDefault();
    }
  }

  // ---- frame loop ----------------------------------------------------------

  private frame(now: number): void {
    const s = this.session;
    const scene = this.scene!;
    if (s && this.hud) {
      const t = s.tick();
      t.chats.forEach((c) => {
        const k = s.pile.chats.indexOf(c);
        this.hud!.showChat(chatMessage(c, k, s.pile.seed, s.pile.requests));
      });

      // Seen across frames: a tap on Seal changes the phase between them.
      if (this.packing && s.run.phase !== "packing") this.onSealed(s);
      this.packing = s.run.phase === "packing";
      if (s.run.phase === "unpacking") {
        scene.setHighlight(s.run.box.placedIds().filter((id) => s.run.box.canRemove(id)));
        scene.sync(s.run, now, (iid) => s.poseOf(iid));
      }
      if (t.finished && !this.stampTimer) this.onFinished(s);
      this.playSeal(s, now);

      this.ensureSelection();
      const d = this.dims();
      const hidden = this.dragPointer !== null && !this.onBox;
      if (s.run.phase === "packing" && d && this.selected !== null && this.showPreview && !hidden) {
        const p = s.run.box.probe(d, this.cell.x, this.cell.z);
        let y = 0;
        for (let x = 0; x < d.w; x++) for (let z = 0; z < d.d; z++) y = Math.max(y, s.run.box.columnHeight(this.cell.x + x, this.cell.z + z));
        const item = s.run.itemOf(this.selected)!;
        scene.showPreview(item.itemId, d, this.cell.x, Math.min(y, BOX_H), this.cell.z, p.ok);
        scene.setFocus(this.cell.x + d.w / 2, this.cell.z + d.d / 2);
        this.hud.setFit(!p.ok ? "tooTall" : s.run.grams + item.grams > LIMIT_GRAMS ? "overLimit" : "fits");
      } else {
        scene.hidePreview();
        this.hud.setFit(s.run.phase === "packing" ? "hint" : null);
      }
      this.hud.update(s, this.selected, this.canTip());
      scene.setInsets(this.hud.topInset(), this.hud.bottomInset());
    } else {
      scene.setInsets(0, 0);
    }
    scene.render(now);
    this.dev?.frame(now, scene.drawCalls, `q${scene.quality.index} ${scene.quality.current.name}`);
    requestAnimationFrame((t) => this.frame(t));
  }

  private onSealed(s: Session): void {
    this.hud!.setPackingControls(false);
    this.scene!.hidePreview();
    this.setZoom(1);
    // Under the limit the run is over this same frame, and onFinished plays the pass.
    if (s.run.phase === "unpacking") this.startSeal("over");
  }

  private startSeal(kind: SealKind): void {
    // A tap on Seal ends the run inside the click, so the frame loop may never
    // see the packing phase end: hide the packing controls here as well.
    this.hud!.setPackingControls(false);
    this.scene!.hidePreview();
    this.hud!.hideBanner();
    this.sealSeq = { kind, start: performance.now(), bannered: false };
  }

  /** Pose the flaps, tape, stamp and dial for the sequence playing now. */
  private playSeal(s: Session, now: number): void {
    const hud = this.hud!;
    const seq = this.sealSeq;
    if (!seq) {
      // After "Sobra po": the needle follows the weight down as items come out.
      if (s.run.phase === "unpacking") hud.dial.follow(s.run.grams, reducedMotion ? 1 : 0.15);
      return;
    }
    const t = now - seq.start;
    const pose = sealPose(seq.kind, t, reducedMotion);
    this.scene!.setSeal(pose);
    if (pose.dial) hud.dial.set(s.run.grams, pose.needle);
    if (pose.banner && !seq.bannered) {
      seq.bannered = true;
      // Low on the screen, clear of the stamp on the lid.
      if (seq.kind === "over") hud.showBanner(COUNTER.over, UI.overHelp, true);
      else hud.showBanner(seq.kind === "pass" ? COUNTER.under : COUNTER.still, "", true);
    }
    // The over sequence hands the box back for the unpack; the others hold their last pose.
    if (seq.kind === "over" && t >= sealDuration("over", reducedMotion)) {
      this.scene!.setSeal(null);
      this.sealSeq = null;
    }
  }

  private onFinished(s: Session): void {
    const log = s.exportLog();
    window.__bbLastLog = log;
    if (DEV) saveLog(log);
    this.scene!.setHighlight([]);
    this.scene!.sync(s.run, performance.now(), (iid) => s.poseOf(iid));
    const under = log.result.grams <= LIMIT_GRAMS;
    const kind: SealKind = under ? "pass" : "fail";
    this.startSeal(kind);
    const ticket = this.ticket;
    this.ticket = null;
    // Submit while the sequence plays; the server's numbers replace the local ones.
    const submitOnce = (): Promise<SubmitResult> | null => (ticket ? submitRun(ticket, log.events) : null);
    const first = submitOnce();
    this.stampTimer = window.setTimeout(() => {
      this.stampTimer = 0;
      this.session = null;
      this.hud = null;
      const status = h("p", { class: "verify", attrs: { "aria-live": "polite", "data-state": first ? "pending" : "practice" }, text: first ? UI.verifying : UI.practice });
      const retry = h("button", { class: "btn", text: UI.retry, attrs: { hidden: "" } });
      const devNote = DEV ? h("p", { class: "dev-note", text: `seed ${log.seed} · ${log.events.length} events saved to the dev log` }) : null;
      // One frame of the sealed box for the share card, taken while it's on screen.
      const shot = this.scene!.captureFrame(SHOT_W, SHOT_H, "image/jpeg", 0.92);
      const mode = ticket ? ticket.mode : "practice";
      let share: ShareControls | null = null;
      let link: string | null = null;
      const show = (r: typeof log.result) => {
        const now = Date.now();
        share = shareControls(makeCardFile(shot, cardInfo(r, mode, now, location.host)), shareTextFor(r, mode));
        if (link) share.setLink(link);
        this.ui.replaceChildren(resultScreen(r, () => this.showStart(), h("div", {}, share.el, status, retry, devNote)));
      };
      const settle = (v: SubmitResult) => {
        if (v.ok) {
          if (JSON.stringify(v.result) !== JSON.stringify(log.result)) {
            if (DEV) console.warn("server result differs from local replay", v.result, log.result);
            show(v.result);
          }
          status.dataset.state = "ok";
          status.dataset.resultId = v.id;
          setText(status, UI.verified);
          status.after(h("a", { class: "result-link", text: UI.resultLink, attrs: { href: `/r/${v.id}` } }));
          link = `${location.origin}/r/${v.id}`;
          share?.setLink(link);
          return;
        }
        status.dataset.state = "fail";
        status.dataset.error = v.error;
        // These failures leave the seed token unused, so the same run can be sent again.
        const transient = v.error === "rate_limited" || v.error === "network" || v.error === "turnstile" || v.error === "server" || v.error.startsWith("db") || v.error.startsWith("http_5");
        setText(status, v.error === "expired" ? UI.expired : transient ? UI.busy : UI.notVerified);
        // The server's short reason code, so a failed check can be reported in one word.
        status.append(h("small", { class: "verify-code", text: v.error }));
        retry.hidden = !transient;
      };
      retry.addEventListener("click", () => {
        retry.hidden = true;
        status.dataset.state = "pending";
        setText(status, UI.verifying);
        void submitOnce()?.then(settle);
      });
      show(log.result);
      void first?.then(settle);
      // A beat on the finished box before the result comes up over it.
    }, sealDuration(kind, reducedMotion) + (under ? 700 : 500));
  }
}

new App().start();
