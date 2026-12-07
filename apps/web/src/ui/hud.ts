/** In-game HUD: top bar, Nanay's list, chat bubble, tray and action buttons. */
import { LIMIT_GRAMS, catalogById, locationById, fillPercent, type Dims, type PileItem } from "@balikbayan/core";
import { isoShape } from "./shape.ts";
import { requestLine, shortName, UI, type ChatMessage } from "../copy.ts";
import { TIER_COLORS } from "../scene/scene.ts";
import type { Session } from "../game/session.ts";
import { clock, h, kg, setText } from "./dom.ts";
import { Dial } from "./dial.ts";

export interface HudHandlers {
  onTrayDown(iid: number, e: PointerEvent): void;
  onLeave(iid: number): void;
  onRotate(): void;
  onTip(): void;
  onDrop(): void;
  onSeal(): void;
  onZoom(dir: 1 | -1): void;
  /** Current orientation of a tray item (each item remembers its own). */
  dimsOf(iid: number): Dims;
}

const SVG = "http://www.w3.org/2000/svg";

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}

/** Isometric block icon in the item's colour. Presentation attributes only (CSP-safe). */
function shapeIcon(d: Dims, color: string): SVGSVGElement {
  const size = 48;
  const s = isoShape(d, size);
  const root = svg("svg", { viewBox: `0 0 ${size} ${size}`, width: size, height: size, class: "shape", "aria-hidden": "true" });
  root.append(
    svg("polygon", { points: s.left, fill: color, "fill-opacity": 0.75, stroke: "#2b1d12", "stroke-width": 1, "stroke-linejoin": "round" }),
    svg("polygon", { points: s.right, fill: color, "fill-opacity": 0.55, stroke: "#2b1d12", "stroke-width": 1, "stroke-linejoin": "round" }),
    svg("polygon", { points: s.top, fill: color, stroke: "#2b1d12", "stroke-width": 1, "stroke-linejoin": "round" }),
  );
  for (const [x1, y1, x2, y2] of s.lines) {
    root.append(svg("line", { x1, y1, x2, y2, stroke: "#2b1d12", "stroke-opacity": 0.35, "stroke-width": 0.75 }));
  }
  return root;
}

export class Hud {
  readonly root: HTMLElement;
  private readonly timer = h("span", { class: "stat-value" });
  private readonly scale = h("span", { class: "stat-value" });
  private readonly fill = h("span", { class: "stat-value" });
  private readonly scaleBox: HTMLElement;
  private readonly list = h("ul", { class: "requests-list", attrs: { id: "requests-list" } });
  private readonly chipCount = h("span", { class: "chip-count" });
  private readonly chip: HTMLButtonElement;
  private readonly requests: HTMLElement;
  private readonly place = h("div", { class: "place" });
  private readonly bubble = h("div", { class: "bubble", attrs: { role: "status", "aria-live": "polite" } });
  private readonly tray = h("div", { class: "tray", attrs: { "aria-label": "Next items" } });
  private readonly banner = h("div", { class: "banner hidden", attrs: { role: "alert" } });
  readonly dial = new Dial();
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
    // Key hints show only where there is a keyboard and a mouse (CSS: hover and fine pointer).
    const key = (k: string) => h("kbd", { class: "key", text: k, attrs: { "aria-hidden": "true" } });
    this.rotateBtn = h("button", { class: "btn", attrs: { "aria-label": "Rotate (E)", "aria-keyshortcuts": "E" }, on: { click: () => handlers.onRotate() } }, h("span", { text: `\u21bb ${UI.rotate}` }), key("E"));
    this.tipBtn = h("button", { class: "btn", attrs: { "aria-label": "Tip on its side (R)", "aria-keyshortcuts": "R" }, on: { click: () => handlers.onTip() } }, h("span", { text: UI.tip }), key("R"));
    this.dropBtn = h("button", { class: "btn btn-primary", attrs: { "aria-label": "Drop (Space)", "aria-keyshortcuts": "Space" }, on: { click: () => handlers.onDrop() } }, h("span", { text: UI.drop }), key("Space"));
    this.sealBtn = h("button", { class: "btn btn-seal", text: UI.seal, on: { click: () => this.sealClick() } });
    this.actions = h("div", { class: "actions" }, this.rotateBtn, this.tipBtn, this.dropBtn, this.sealBtn);
    this.chip = h(
      "button",
      { class: "chip", attrs: { "aria-expanded": "false", "aria-controls": "requests-list" }, on: { click: () => this.toggleRequests() } },
      h("span", { text: UI.requests }),
      this.chipCount,
    );
    this.requests = h("section", { class: "requests", attrs: { "aria-label": UI.requests } }, this.chip, this.list);
    // Phones start with the list folded so the box has room; wide screens show it.
    if (window.innerWidth >= 700) this.toggleRequests();
    const zoom = h(
      "div",
      { class: "zoom", attrs: { role: "group", "aria-label": "Zoom" } },
      h("button", { class: "btn btn-zoom", text: "+", attrs: { "aria-label": "Zoom in" }, on: { click: () => handlers.onZoom(1) } }),
      h("button", { class: "btn btn-zoom", text: "\u2212", attrs: { "aria-label": "Zoom out" }, on: { click: () => handlers.onZoom(-1) } }),
    );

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
      this.requests,
      this.place,
      zoom,
      this.bubble,
      this.banner,
      this.dial.root,
      (this.bottomBar = h("div", { class: "bottom" }, this.fit, this.tray, this.actions)),
    );
  }

  private toggleRequests(): void {
    const open = this.requests.classList.toggle("open");
    this.chip.setAttribute("aria-expanded", String(open));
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

  showBanner(text: string, sub = "", low = false): void {
    this.banner.replaceChildren(h("strong", { text }), ...(sub ? [h("span", { text: sub })] : []));
    this.banner.classList.toggle("low", low);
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
    setText(this.place, locationById(s.pile.location).city);
    const unpackLeft = s.unpackLeft();
    setText(this.timer, clock(unpackLeft ?? s.timeLeft()));
    setText(this.scale, `${kg(run.grams)} / ${kg(LIMIT_GRAMS)} kg`);
    this.scaleBox.classList.toggle("over", run.grams > LIMIT_GRAMS);
    setText(this.fill, `${fillPercent(run.filledCells)}%`);
    this.tipBtn.disabled = !canTip;

    const reqs = run.activeRequests();
    setText(this.chipCount, `${reqs.filter((r) => r.met).length}/${reqs.length}`);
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
    const trayKey =
      tray.map((i) => { const d = this.handlers.dimsOf(i.iid); return `${i.iid}:${d.w}${d.d}${d.h}`; }).join(",") +
      `|${selected}|${run.grams > LIMIT_GRAMS}`;
    if (trayKey !== this.trayKey) {
      this.trayKey = trayKey;
      this.tray.replaceChildren(...tray.map((item, i) => this.card(item, i, item.iid === selected, run.grams)));
    }
  }

  private card(item: PileItem, index: number, selected: boolean, grams: number): HTMLElement {
    const cat = catalogById(item.itemId);
    const d = this.handlers.dimsOf(item.iid);
    const heavy = grams + item.grams > LIMIT_GRAMS;
    const name = shortName(item.itemId);
    const color = TIER_COLORS[cat.tier];
    const swatch = h("span", { class: "swatch" });
    swatch.style.setProperty("background", color);
    const icon = h("span", { class: "card-icon" }, shapeIcon(d, color), selected ? h("span", { class: "rotate-badge", text: "\u21bb", attrs: { "aria-hidden": "true" } }) : null);
    return h(
      "div",
      {
        class: `card${selected ? " selected" : ""}`,
        attrs: {
          role: "button",
          tabindex: "0",
          "aria-pressed": String(selected),
          "aria-label": `${name}, ${d.w} by ${d.d} by ${d.h}, ${kg(item.grams)} kg. ${selected ? "Tap to rotate, or drag into the box." : "Tap to pick, or drag into the box."}`,
          "data-iid": String(item.iid),
        },
        on: { pointerdown: (e) => this.handlers.onTrayDown(item.iid, e) },
      },
      swatch,
      h("kbd", { class: "key key-card", text: String(index + 1), attrs: { "aria-hidden": "true" } }),
      icon,
      h(
        "span",
        { class: "card-text" },
        h("span", { class: "card-name", text: name }),
        h("span", { class: "card-meta" + (heavy ? " heavy" : ""), text: `${d.w}\u00d7${d.d}\u00d7${d.h} \u00b7 ${kg(item.grams)} kg` }),
      ),
      h("button", {
        class: "leave",
        text: UI.leave,
        attrs: { "aria-label": `Leave ${name} behind`, title: "Leave behind (L)" },
        on: {
          pointerdown: (e) => e.stopPropagation(),
          click: (e) => {
            e.stopPropagation();
            this.handlers.onLeave(item.iid);
          },
        },
      }),
    );
  }
}
