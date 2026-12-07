/**
 * The cargo counter's scale, as a dial in the HUD: 0 to 60 kg, red past 40.
 * Drawn once in SVG; each frame only turns the needle and sets the readout.
 * Presentation attributes only (CSP-safe).
 */
import { DIAL_MAX_GRAMS, DIAL_SWEEP_DEG, LIMIT_ANGLE, needleAngle } from "../scene/sequences.ts";
import { LIMIT_GRAMS } from "@balikbayan/core";
import { h, kg, setText } from "./dom.ts";

const SVG = "http://www.w3.org/2000/svg";
const CX = 60;
const CY = 58;
const R = 46;

function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>): SVGElementTagNameMap[K] {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}

/** Point on the dial at `deg` from straight up, radius r. */
function at(deg: number, r: number): [number, number] {
  const a = (deg * Math.PI) / 180;
  return [CX + r * Math.sin(a), CY - r * Math.cos(a)];
}

function arc(from: number, to: number, r: number): string {
  const [x0, y0] = at(from, r);
  const [x1, y1] = at(to, r);
  return `M${x0.toFixed(2)} ${y0.toFixed(2)} A${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

export class Dial {
  readonly root: HTMLElement;
  private readonly needle: SVGGElement;
  private readonly readout = h("span", { class: "dial-kg" });
  private shownDeg = -DIAL_SWEEP_DEG / 2;

  constructor() {
    const half = DIAL_SWEEP_DEG / 2;
    const face = el("svg", { viewBox: "0 0 120 92", width: 120, height: 92, "aria-hidden": "true" });
    face.append(
      el("circle", { cx: CX, cy: CY, r: R + 6, fill: "#fffaf1", stroke: "#2b1d12", "stroke-width": 2 }),
      el("path", { d: arc(-half, LIMIT_ANGLE, R - 3), fill: "none", stroke: "#3c8f5a", "stroke-width": 6 }),
      el("path", { d: arc(LIMIT_ANGLE, half, R - 3), fill: "none", stroke: "#c0392b", "stroke-width": 6 }),
    );
    for (let g = 0; g <= DIAL_MAX_GRAMS; g += 10_000) {
      const d = needleAngle(g);
      const [x0, y0] = at(d, R - 8);
      const [x1, y1] = at(d, R);
      face.append(el("line", { x1: x0, y1: y0, x2: x1, y2: y1, stroke: "#2b1d12", "stroke-width": g === LIMIT_GRAMS ? 2.5 : 1.5 }));
      const [tx, ty] = at(d, R - 15);
      const label = el("text", { x: tx, y: ty + 3, "text-anchor": "middle", "font-size": 9, fill: "#2b1d12", "font-weight": g === LIMIT_GRAMS ? 700 : 400 });
      label.textContent = String(g / 1000);
      face.append(label);
    }
    this.needle = el("g", {});
    this.needle.append(
      el("line", { x1: CX, y1: CY + 6, x2: CX, y2: CY - R + 4, stroke: "#b3261e", "stroke-width": 2.5, "stroke-linecap": "round" }),
    );
    face.append(this.needle, el("circle", { cx: CX, cy: CY, r: 4, fill: "#2b1d12" }));
    this.root = h("div", { class: "dial hidden", attrs: { role: "img", "aria-label": "Scale" } }, face, this.readout);
    this.turn(this.shownDeg);
  }

  private turn(deg: number): void {
    this.shownDeg = deg;
    this.needle.setAttribute("transform", `rotate(${deg.toFixed(2)} ${CX} ${CY})`);
  }

  /**
   * Show the dial with the needle `swing` (0..1, may overshoot) of the way
   * from zero to `grams`.
   */
  set(grams: number, swing: number): void {
    const zero = -DIAL_SWEEP_DEG / 2;
    this.turn(zero + (needleAngle(grams) - zero) * swing);
    this.show(grams);
  }

  /** Ease the needle toward `grams` (the live weight during the unpack). */
  follow(grams: number, k: number): void {
    this.turn(this.shownDeg + (needleAngle(grams) - this.shownDeg) * k);
    this.show(grams);
  }

  private show(grams: number): void {
    this.root.classList.remove("hidden");
    this.root.classList.toggle("over", grams > LIMIT_GRAMS);
    setText(this.readout, `${kg(grams)} kg`);
    this.root.setAttribute("aria-label", `Scale: ${kg(grams)} kg of ${kg(LIMIT_GRAMS)}`);
  }

  hide(): void {
    this.root.classList.add("hidden");
  }
}
