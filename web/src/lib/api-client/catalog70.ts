import { z } from "zod/v4";

const slot = z.enum(["home","subscriptions","plans","support","referrals","transactions","notifications","faq","promo","events"]);
const item = z.strictObject({
  id:z.uuid(), revision:z.int().positive(), kind:z.enum(["game","app"]),
  title:z.strictObject({ru:z.string().min(1).max(128),en:z.string().min(1).max(128)}),
  places:z.array(z.enum(["profile","bonuses",...slot.options])).min(1).max(12),
  sections:z.array(z.strictObject({place:slot,position:z.enum(["before","after"]),order:z.int().min(0).max(99),replace:z.boolean()})).max(10),
}).refine(row => new Set(row.places).size === row.places.length &&
  new Set(row.sections.map(s=>s.place)).size === row.sections.length &&
  row.sections.every(s => row.places.includes(s.place)) &&
  row.places.every(place => place === "profile" || place === "bonuses" || row.sections.some(s => s.place === place)));
export const directory70 = z.strictObject({
  version:z.literal(1), items:z.array(item).max(24).refine(rows=>new Set(rows.map(r=>r.id)).size === rows.length),
});
export const favoritesReply80 = z.strictObject({
  accountId:z.string().min(1).max(96),
  items:z.array(z.strictObject({id:z.uuid(),revision:z.int().positive()})).max(24)
    .refine(rows=>new Set(rows.map(row=>row.id)).size===rows.length),
})

export type CatalogItem = z.infer<typeof item>;
export type CatalogSlot = z.infer<typeof slot>;
