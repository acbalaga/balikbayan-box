/** In-game HUD: top bar, Nanay's list, chat bubble, tray and action buttons. */
import { LIMIT_GRAMS, catalogById, fillPercent, type PileItem } from "@balikbayan/core";
import { requestLine, shortName, UI, type ChatMessage } from "../copy.ts";
import { TIER_COLORS } from "../scene/scene.ts";
import type { Session } from "../game/session.ts";
import { clock, h, kg, setText } from "./dom.ts";

export interface HudHandlers {
  onTrayDown(iid: number, e: PointerEvent): void;
  onLeave(iid: number): void;
  onRotate(): void;
  onTip(): void;
  onDrop(): void;
  onSeal(): void;
}

export class Hud {
  readonly root: HTMLElement;
  private readonly timer = h("span", { class: "stat-value" });
  private readonly scale = h("span", { class: "stat-value" });
  private readonly fill = h("span", { class: "stat-value" });
  private readonly scaleBox: HTMLElement;
  private readonly list = h("ul", { class: "requests", attrs: { "aria-label": "Requests" } });
  private readonly bubble = h("div", { class: "bubble", attrs: { role: "status", "aria-live": "polite" } });
  private readonly tray = h("div", { class: "tray", attrs: { "aria-label": "Next items" } });
  private readonly banner = h("div", { class: "banner hidden", attrs: { role: "alert" } });
  private readonly fit = h("div", { class: "fit", attrs: { "aria-live": "polite" } });
  readonly rotateBtn: HTMLButtonElement;
  readonly tipBtn: HTMLButtonElement;
  readonly dropBtn: HTMLButtonElement;
  readonly sealBtn: HTMLButtonElement;
  readonly actions: HTMLElement;
  private readonly topbar: HTMLElement;
  private readonly bottomBar: HTMLElement;
  private trayKey = "";
  private listKey = "";
  private bubbleTimer = 0;
  private sealArmed = 0;

  constructor(private readonly handlers: HudHandlers) {
    this.scaleBox = h("div", { class: "stat" }, h("span", { class: "stat-label", text: UI.scale }), this.scale);
    this.rotateBtn = h("button", { class: "btn", text: `\u21bb ${UI.rotate}`, attrs: { "aria-label": "Rotate (R)" }, on: { click: () => handlers.onRotate() } });
    this.tipBtn = h("button", { class: "btn", text: UI.tip, attrs: { "aria-label": "Tip on its side (T)" }, on: { click: () => handlers.onTip() } });
    this.dropBtn = h("button", { class: "btn btn-primary", text: UI.drop, attrs: { "aria-label": "Drop (Space)" }, on: { click: () => handlers.onDrop() } });
    this.sealBtn = h("button", { class: "btn btn-seal", text: UI.seal, on: { click: () => this.sealClick() } });
    this.actions = h("div", { class: "actions" }, this.rotateBtn, this.tipBtn, this.dropBtn, this.sealBtn);

    this.root = h(
      "div",
      { class: "hud" },
      (this.topbar = h(
        "div",
        { class: "topbar" },
        h("div", { class: "stat" }, h("span", { class: "stat-label", text: UI.time }), this.timer),
        this.scaleBox,
        h("div", { class: "stat" }, h("span", { class: "stat-label", text: UI.fill }), this.fill),
      )),
      this.list,
      this.bubble,
      this.banner,
      (this.bottomBar = h("div", { class: "bottom" }, this.fit, this.tray, this.actions)),
    );
  }

  topInset(): number {
    return this.topbar.getBoundingClientRect().bottom;
  }

  bottomInset(): number {
    return window.innerHeight - this.bottomBar.getBoundingClientRect().top;
  }

  private sealClick(): void {
    const now = performance.now();
    if (now - this.sealArmed < 3000) {
      this.sealArmed = 0;
      this.handlers.onSeal();
    } else {
      this.sealArmed = now;
      setText(this.sealBtn, UI.sealConfirm);
      window.setTimeout(() => {
        if (this.sealArmed !== 0 && performance.now() - this.sealArmed >= 3000) setText(this.sealBtn, UI.seal);
      }, 3100);
    }
  }

  showChat(msg: ChatMessage): void {
    this.bubble.replaceChildren(h("strong", { class: "bubble-from", text: msg.from }), h("span", { text: msg.text }));
    this.bubble.classList.add("show");
    window.clearTimeout(this.bubbleTimer);
    this.bubbleTimer = window.setTimeout(() => this.bubble.classList.remove("show"), 6000);
  }

  showBanner(text: string, sub = ""): void {
    this.banner.replaceChildren(h("strong", { text }), ...(sub ? [h("span", { text: sub })] : []));
    this.banner.classList.remove("hidden");
  }

  hideBanner(): void {
    this.banner.classList.add("hidden");
  }

  /** Status of the held item at its current spot. */
  setFit(state: "fits" | "tooTall" | "overLimit" | "hint" | null): void {
    const text = state === null ? "" : state === "hint" ? UI.dragHint : UI[state];
    setText(this.fit, text);
    this.fit.dataset["state"] = state ?? "";
  }

  /** Is this screen point over the bottom bar (tray and buttons)? Releasing there cancels a drag. */
  isOverBottom(clientY: number): boolean {
    return clientY >= this.bottomBar.getBoundingClientRect().top;
  }

  setPackingControls(on: boolean): void {
    this.fit.classList.toggle("hidden", !on);
    this.actions.classList.toggle("hidden", !on);
    this.tray.classList.toggle("hidden", !on);
  }

  update(s: Session, selected: number | null, canTip: boolean): void {
    const run = s.run;
    const unpackLeft = s.unpackLeft();
    setText(this.timer, clock(unpackLeft ?? s.timeLeft()));
    setText(this.scale, `${kg(run.grams)} / ${kg(LIMIT_GRAMS)} kg`);
    this.scaleBox.classList.toggle("over", run.grams > LIMIT_GRAMS);
    setText(this.fill, `${fillPercent(run.filledCells)}%`);
    this.tipBtn.disabled = !canTip;

    const reqs = run.activeRequests();
    const listKey = reqs.map((r) => `${r.itemId}:${r.met}`).join("|");
    if (listKey !== this.listKey) {
      this.listKey = listKey;
      this.list.replaceChildren(
        ...reqs.map((r) =>
          h("li", { class: r.met ? "met" : "", attrs: { "aria-label": `${requestLine(r)}, ${r.met ? "packed" : "not packed yet"}` } },
            h("span", { class: "tick", text: r.met ? "✓" : "○", attrs: { "aria-hidden": "true" } }),
            h("span", { text: requestLine(r) }),
          ),
        ),
      );
    }

    const tray = run.tray();
    const trayKey = tray.map((i) => i.iid).join(",") + `|${selected}|${run.grams > LIMIT_GRAMS}`;
    if (trayKey !== this.trayKey) {
      this.trayKey = trayKey;
      this.tray.replaceChildren(...tray.map((item) => this.card(item, item.iid === selected, run.grams)));
    }
  }

  private card(item: PileItem, selected: boolean, grams: number): HTMLElement {
    const cat = catalogById(item.itemId);
    const heavy = grams + item.grams > LIMIT_GRAMS;
    const swatch = h("span", { class: "swatch" });
    swatch.style.setProperty("background", TIER_COLORS[cat.tier]);
    const card = h(
      "div",
      {
        class: `card${selected ? " selected" : ""}`,
        attrs: { role: "button", tabindex: "0", "aria-pressed": String(selected), "data-iid": String(item.iid) },
        on: { pointerdown: (e) => this.handlers.onTrayDown(item.iid, e) },
      },
      swatch,
      h("span", { class: "card-name", text: shortName(item.itemId) }),
      h("span", { class: "card-meta" + (heavy ? " heavy" : ""), text: `${cat.w}×${cat.d}×${cat.h} · ${kg(item.grams)} kg` }),
      h("button", {
        class: "iwan",
        text: UI.leave,
        attrs: { "aria-label": `Leave ${shortName(item.itemId)} behind` },
        on: {
          pointerdown: (e) => e.stopPropagation(),
          click: (e) => {
            e.stopPropagation();
            this.handlers.onLeave(item.iid);
          },
        },
      }),
    );
    return card;
  }
}
