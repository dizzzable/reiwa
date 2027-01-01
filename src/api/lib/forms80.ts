import { z } from "zod/v4";

const fieldName = z.string().regex(/^[a-z][a-z0-9_]{0,30}$/);
const token = z.string().regex(/^[a-z][a-zA-Z0-9]{0,31}$/);
const values = z
  .record(fieldName, z.string().max(40960))
  .refine((v) => Object.keys(v).length <= 8 && JSON.stringify(v).length <= 48000);
export const formAction80 = z.strictObject({
  action: z.literal("forms"),
  id: z.uuid(),
  revision: z.int().positive(),
  sequence: z.int().nonnegative(),
  command: z.discriminatedUnion("type", [
    z.strictObject({ type: z.literal("list") }),
    z.strictObject({ type: z.literal("receipt"), requestId: z.uuid() }),
    z.strictObject({ type: z.literal("withdraw"), requestId: z.uuid() }),
    z.strictObject({
      type: z.literal("submit"),
      requestId: z.uuid(),
      form: token,
      replaces: z.uuid().optional(),
      confirm: z.literal(true),
      host: z.string().max(253).nullable(),
      values,
    }),
  ]),
});

const localized = z.strictObject({ ru: z.string().min(1).max(80), en: z.string().min(1).max(80) });
export const formsReply80 = z
  .strictObject({
    accountId: z.string().min(1).max(96),
    id: z.uuid(),
    revision: z.int().positive(),
    sequence: z.int().nonnegative(),
    forms: z
      .array(
        z.strictObject({
          id: token,
          title: localized,
          host: z
            .string()
            .regex(/^[a-z0-9.-]{1,253}$/)
            .nullable(),
          fields: z
            .array(
              z.strictObject({
                name: fieldName,
                label: localized,
                required: z.boolean(),
                type: z.enum(["text", "integer", "checkbox", "select", "image"]),
                options: z.array(z.string().max(64)).max(12).optional(),
              }),
            )
            .min(1)
            .max(8),
        }),
      )
      .max(4),
    workflow: z.literal(true).optional(),
    share: z.literal(true).optional(),
    requests: z
      .array(
        z.strictObject({
          id: z.uuid(),
          form: token,
          state: z.enum(["pending", "withdrawn", "accepted", "declined"]),
          delivery: z.enum(["local", "delivered", "unconfirmed"]),
          created: z.string().max(32),
          clarify: fieldName.optional(),
          expires: z.iso.datetime().optional(),
          receipt: z
            .string()
            .regex(/^[a-f0-9]{64}$/)
            .optional(),
        }),
      )
      .max(24),
  })
  .refine((r) =>
    r.workflow
      ? r.requests.every((x) => !!x.receipt && !!x.expires && (!x.clarify || x.state === "pending"))
      : !r.share && r.requests.every((x) => !x.clarify && !x.expires && !x.receipt),
  );
