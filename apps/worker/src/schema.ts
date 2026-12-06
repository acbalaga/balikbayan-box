/** Request schemas. Strict objects: an extra key anywhere rejects the request. */
import * as v from "valibot";
import { BOX_D, BOX_W, MAX_LOG_EVENTS, PACK_MS, UNPACK_MS } from "@balikbayan/core";
import { TOKEN_RE } from "./token.ts";

const T_MAX = PACK_MS + UNPACK_MS;
const int = (min: number, max: number) => v.pipe(v.number(), v.integer(), v.minValue(min), v.maxValue(max));
const t = int(0, T_MAX);
const id = int(0, 9999);

export const EventSchema = v.variant("op", [
  v.strictObject({
    t,
    op: v.literal("place"),
    id,
    x: int(0, BOX_W - 1),
    z: int(0, BOX_D - 1),
    rot: v.picklist([0, 1, 2, 3]),
    tip: v.boolean(),
  }),
  v.strictObject({ t, op: v.literal("iwan"), id }),
  v.strictObject({ t, op: v.literal("seal") }),
  v.strictObject({ t, op: v.literal("remove"), id }),
]);

export const SubmitSchema = v.strictObject({
  token: v.pipe(v.string(), v.regex(TOKEN_RE)),
  turnstile: v.pipe(v.string(), v.minLength(1), v.maxLength(2048)),
  events: v.pipe(v.array(EventSchema), v.minLength(1), v.maxLength(MAX_LOG_EVENTS)),
});

export type SubmitBody = v.InferOutput<typeof SubmitSchema>;

export const ModeSchema = v.picklist(["daily", "free"]);

/** Result ids: exactly 10 characters from [A-Za-z0-9]. Checked before any lookup. */
export const RESULT_ID_RE = /^[A-Za-z0-9]{10}$/;
