/**
 * The invented label names, drawn once into a small atlas at load (no image
 * download): 4 × 16 slots of 256 × 64, white lettering on transparent. The
 * item shader samples a slot and tints it with the instance's ink colour.
 * Redrawn when the display font finishes loading.
 */
import { CanvasTexture, LinearMipmapLinearFilter, type Texture } from "three";
import { MARKS } from "./looks.ts";

export const ATLAS_COLS = 4;
export const ATLAS_ROWS = 16;
const SLOT_W = 256;
const SLOT_H = 64;
const FONT = '"Big Shoulders Display", "Arial Narrow", sans-serif';

export function markAtlas(): Texture {
  const canvas = document.createElement("canvas");
  canvas.width = ATLAS_COLS * SLOT_W;
  canvas.height = ATLAS_ROWS * SLOT_H;
  const tex = new CanvasTexture(canvas);
  tex.minFilter = LinearMipmapLinearFilter;
  tex.anisotropy = 4;
  const draw = () => {
    const c = canvas.getContext("2d");
    if (!c) return;
    c.clearRect(0, 0, canvas.width, canvas.height);
    c.fillStyle = "#ffffff";
    c.textAlign = "center";
    c.textBaseline = "middle";
    MARKS.forEach((name, i) => {
      const x = (i % ATLAS_COLS) * SLOT_W + SLOT_W / 2;
      const y = Math.floor(i / ATLAS_COLS) * SLOT_H + SLOT_H / 2 + 1;
      // Largest size that fits the slot with a margin.
      let px = 40;
      c.font = `700 ${px}px ${FONT}`;
      const w = c.measureText(name).width;
      if (w > SLOT_W - 32) {
        px = Math.floor((px * (SLOT_W - 32)) / w);
        c.font = `700 ${px}px ${FONT}`;
      }
      c.fillText(name, x, y);
    });
    tex.needsUpdate = true;
  };
  draw();
  void document.fonts?.load(`700 40px "Big Shoulders Display"`).then(draw, () => undefined);
  return tex;
}
