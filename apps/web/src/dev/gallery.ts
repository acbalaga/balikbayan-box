/**
 * Dev-only item gallery (gallery.html, served by `vite`, never built): every
 * catalog item laid out on a room's floor, for reviewing the looks.
 * ?tip shows the tippable items tipped; ?tier=staple|comfort|awkward|wildcard filters;
 * ?only=id,id picks items; ?min=N sets the smallest framed span in cells;
 * ?loc=dubai|milan|tokyo|la shows that city's local items in its room.
 */
import { ACESFilmicToneMapping, PCFShadowMap, PerspectiveCamera, Scene, SRGBColorSpace, WebGLRenderer } from "three";
import { CATALOG, isLocationId, orientedDims, type Rot } from "@balikbayan/core";
import "../style.css";
import { buildRoom } from "../scene/room.ts";
import { ItemLayer, type Shown } from "../scene/items/instanced.ts";
import { markAtlas } from "../scene/items/labels.ts";

const q = new URLSearchParams(location.search);
const tip = q.has("tip");
const rot = (Number(q.get("rot") ?? 0) % 4) as Rot;
const tier = q.get("tier");
const only = q.get("only")?.split(",");
const loc = q.get("loc");
const items = CATALOG.filter((c) => !tier || c.tier === tier).filter((c) => !tip || c.tip).filter((c) => !only || only.includes(c.id)).filter((c) => !isLocationId(loc) || c.location === loc);

const canvas = document.getElementById("c") as HTMLCanvasElement;
const renderer = new WebGLRenderer({ canvas, antialias: true });
renderer.outputColorSpace = SRGBColorSpace;
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = PCFShadowMap;
renderer.toneMapping = ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
const scene = new Scene();
buildRoom(scene, isLocationId(loc) ? loc : "dubai");
const atlas = markAtlas();
const layer = new ItemLayer(atlas, true);
if (q.has("atlas")) {
  const img = atlas.image as HTMLCanvasElement;
  img.style.cssText = "position:fixed;left:0;top:0;width:1024px;height:1024px;background:#333";
  document.body.append(img);
}
scene.add(layer.group);

// Rows across the floor, in grid cells, centred on the box's spot.
const shown: Shown[] = [];
const ROW_W = Number(q.get("w") ?? 26);
let x = 0;
let z = 0;
let rowD = 0;
items.forEach((c, i) => {
  const dims = orientedDims(c, rot, tip);
  if (x + dims.w > ROW_W) {
    x = 0;
    z += rowD + 1;
    rowD = 0;
  }
  shown.push({ iid: i, itemId: c.id, placement: { x: x - ROW_W / 2 + 4, y: 0, z: z - 6, dims }, pose: { rot, tip } });
  x += dims.w + 1;
  rowD = Math.max(rowD, dims.d);
});
layer.show(shown, 0);

const camera = new PerspectiveCamera(32, 1, 0.1, 300);
// Frame the laid-out items from their bounds (grid cells → world, box centred at 0).
const xs = shown.flatMap((e) => [e.placement.x - 4, e.placement.x + e.placement.dims.w - 4]);
const zs = shown.flatMap((e) => [e.placement.z - 3, e.placement.z + e.placement.dims.d - 3]);
const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
const cz = (Math.min(...zs) + Math.max(...zs)) / 2;
// ?min=N tightens the framing (default 6 cells); the review sheet uses a small value for one item.
const tallest = Math.max(...items.map((c) => orientedDims(c, rot, tip).h));
const span = Math.max(Math.max(...xs) - Math.min(...xs), (Math.max(...zs) - Math.min(...zs)) * 1.6, tallest * 1.3, Number(q.get("min") ?? 6));
function frame() {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  const dist = (span * 0.62) / Math.tan((camera.fov * Math.PI) / 360) / Math.min(1, camera.aspect) / camera.aspect + 2;
  camera.position.set(cx, dist * 0.78, cz + dist * 0.62);
  camera.lookAt(cx, Math.max(0.5, tallest * 0.45), cz);
  renderer.render(scene, camera);
  (window as unknown as { __galleryReady: boolean }).__galleryReady = true;
}
document.fonts.ready.then(() => requestAnimationFrame(frame));
addEventListener("resize", frame);
