import { ChevronDown, ImagePlus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { z } from "zod/v4";
import { gameRequestId } from "@/lib/api-client/extension-game";
import { apiClient } from "@/lib/api-client/transport";
import { formsReply80, formAction80 } from "@/lib/api-client/forms80";

import type { RequestResult90 } from "./runtime40/bridge";

type Reply = z.infer<typeof formsReply80>;
type Scope = Pick<Reply, "accountId" | "id" | "revision" | "sequence">;
type Command = z.infer<typeof formAction80>["command"];
type Form = Reply["forms"][number];
const control =
  "min-h-11 w-full min-w-0 rounded-[var(--radius-card)] border border-(--color-border-soft) bg-(--brand-surface-high) px-3 py-2 text-base text-(--brand-foreground) focus-visible:outline-(--brand-primary)";
const action =
  "min-h-11 rounded-[var(--radius-pill)] bg-(--brand-primary) px-4 py-2 text-sm font-medium text-(--brand-primary-fg) disabled:opacity-50 motion-safe:transition-opacity";
const hint = "text-sm text-(--brand-muted-foreground)";

// Only local static PNGs. Re-encode pixels and remove ancillary metadata.
// The file name and the original bytes are never sent to the host or guest.
async function image80(file: File) {
  if (file.type !== "image/png" || file.size > 2 * 1024 * 1024) throw Error();
  const header = new DataView(await file.arrayBuffer());
  if (
    header.getUint32(0) !== 0x89504e47 ||
    header.getUint32(4) !== 0x0d0a1a0a ||
    header.getUint32(8) !== 13 ||
    header.getUint32(12) !== 0x49484452 ||
    !header.getUint32(16) ||
    !header.getUint32(20) ||
    header.getUint32(16) > 2048 ||
    header.getUint32(20) > 2048
  )
    throw Error();
  // Reject animated PNG before native decoding. The screenshot submitted
  // must be the one static image the sender can review in the dialog.
  for (let at = 8; at + 12 <= header.byteLength; ) {
    const length = header.getUint32(at);
    const type = header.getUint32(at + 4);
    if (
      at + length + 12 > header.byteLength ||
      type === 0x6163544c ||
      type === 0x6663544c ||
      type === 0x66644154
    )
      throw Error();
    at += length + 12;
  }
  const img = new Image();
  const url = URL.createObjectURL(file);
  try {
    img.src = url;
    await img.decode();
    if (!img.width || !img.height || img.width > 2048 || img.height > 2048) throw Error();
    const canvas = document.createElement("canvas");
    for (let i = 0; i < 5; i++) {
      const ratio = Math.min(1, 512 / img.width, 256 / img.height) * 0.72 ** i;
      canvas.width = Math.max(1, Math.floor(img.width * ratio));
      canvas.height = Math.max(1, Math.floor(img.height * ratio));
      const context = canvas.getContext("2d");
      if (!context) throw Error();
      context.drawImage(img, 0, 0, canvas.width, canvas.height);
      const png = atob(canvas.toDataURL("image/png").split(",")[1]);
      let out = png.slice(0, 8);
      for (let at = 8; at + 12 <= png.length; ) {
        const len =
          png.charCodeAt(at) * 2 ** 24 +
          png.charCodeAt(at + 1) * 65536 +
          png.charCodeAt(at + 2) * 256 +
          png.charCodeAt(at + 3) +
          12;
        if (["IHDR", "IDAT", "IEND"].includes(png.slice(at + 4, at + 8))) out += png.slice(at, at + len);
        at += len;
      }
      if (out.length <= 30720) return btoa(out);
    }
    throw Error();
  } finally {
    URL.revokeObjectURL(url);
  }
}

function invalidText(value: string) {
  return value.length > 256 || /[\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u.test(value);
}

type Props = {
  scope: Scope;
  locale: string;
  receiptPortRef?: { current: ((result: RequestResult90) => void) | null };
};
export default function Forms80(props: Props) {
  const { accountId, id, revision, sequence } = props.scope;
  return <RequestDialog key={JSON.stringify([accountId, id, revision, sequence])} {...props} />;
}

function RequestDialog({ scope, locale, receiptPortRef }: Props) {
  const lang = locale === "ru" ? "ru" : "en";
  const t = (ru: string, en: string) => (lang === "ru" ? ru : en);
  const dialog = useRef<HTMLDialogElement>(null);
  const [replaces, replace] = useState<string>();
  const [checking, reconcile] = useState(false);
  const [notice, explain] = useState("");
  const [number, find] = useState("");
  const [data, setData] = useState<Reply>();
  const [busy, working] = useState(false);
  const [error, warn] = useState(false);
  const [draft, edit] = useState<Form>();
  const [values, set] = useState<Record<string, string>>({});
  const [consent, agree] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      pending.current?.abort();
      pending.current = null;
    },
    [],
  );
  const [imageError, setImageError] = useState(false);
  const [imageRevision, renewImage] = useState(0);
  function close() {
    pending.current?.abort();
    pending.current = null;
    working(false);
    replace(undefined);
    reconcile(false);
    explain("");
    find("");
    edit(undefined);
    set({});
    setData(undefined);
    agree(false);
    setImageError(false);
    warn(false);
  }
  const change = (name: string, value: string) => {
    agree(false);
    set((prev) => ({ ...prev, [name]: value }));
  };
  async function send(command: Command, share?: RequestResult90) {
    if (pending.current || !dialog.current?.open) return;
    // Consent belongs to the running instance the user chose, even if the
    // app restarts while the server is checking the receipt.
    const receiver = share ? receiptPortRef?.current : null;
    const request = new AbortController();
    pending.current = request;
    warn(false);
    explain("");
    working(true);
    async function read(cmd: Command) {
      const answer = await apiClient.post(
        "/me/extension-forms",
        { ...scope, action: "forms", command: cmd },
        { timeout: 15000, signal: request.signal },
      );
      const r = formsReply80.parse(answer.data);
      if (
        request.signal.aborted ||
        !dialog.current?.open ||
        r.accountId !== scope.accountId ||
        r.id !== scope.id ||
        r.sequence !== scope.sequence ||
        r.revision !== scope.revision
      )
        throw Error();
      return r;
    }
    try {
      let result: Reply;
      try {
        result = await read(command);
      } catch (error) {
        if (request.signal.aborted || command.type !== "submit" || !data?.workflow) throw error;
        // A timeout may happen after COMMIT. Never repeat a write or an external POST.
        reconcile(true);
        find(command.requestId);
        result = await read({ type: "receipt", requestId: command.requestId });
        explain(
          result.requests.some((x) => x.id === command.requestId)
            ? t("Заявка найдена. Повторно не отправляли.", "Request found. No resubmission.")
            : t("Квитанции пока нет. Проверьте номер ещё раз.", "No receipt yet. Check the ID again."),
        );
      }
      if (request.signal.aborted || !dialog.current?.open) return;
      if (command.type === "receipt") {
        const current = result.requests.find((x) => x.id === command.requestId);
        if (!current) explain(t("Заявка не найдена.", "Request not found."));
        else if (!share) explain(t("Текущий статус", "Current status") + " · " + status[current.state]);
        else {
          if (
            result.share &&
            current.form === share.form &&
            current.state === share.state &&
            !document.hidden &&
            receiver &&
            receiver === receiptPortRef?.current
          ) {
            receiver({ form: current.form, state: share.state });
            explain(t("Статус передан приложению.", "Status shared with the app."));
          } else explain(t("Запустите приложение и проверьте доступ.", "Start the app and check access."));
        }
      }
      setData(result);
      edit(undefined);
      replace(undefined);
      set({});
    } catch {
      if (request.signal.aborted) return;
      warn(true);
      setData(undefined);
      edit(undefined);
      set({});
    } finally {
      if (pending.current === request) {
        pending.current = null;
        working(false);
        reconcile(false);
      }
    }
  }
  function begin(f: Form, previous?: string) {
    dialog.current?.scrollTo?.(0, 0);
    replace(previous);
    edit(f);
    setImageError(false);
    explain("");
    set(Object.fromEntries(f.fields.map((item) => [item.name, item.type === "checkbox" ? "false" : ""])));
    agree(false);
  }
  const status = {
    pending: t("На рассмотрении", "Pending"),
    accepted: t("Принята", "Accepted"),
    declined: t("Отклонена", "Declined"),
    withdrawn: t("Отозвана", "Withdrawn"),
  };
  const sizeExceeded = new TextEncoder().encode(JSON.stringify(values)).length > 48000;
  const valid =
    !sizeExceeded &&
    draft?.fields.every((f) => {
      const v = values[f.name];
      return (
        (!v && !f.required) ||
        (!!v?.trim() &&
          (f.type === "image" || !invalidText(v)) &&
          (f.type !== "checkbox" || !f.required || v === "true") &&
          (f.type !== "integer" || (/^-?(0|[1-9]\d{0,8})$/.test(v) && v !== "-0")) &&
          (f.type !== "select" || f.options?.includes(v)))
      );
    });
  if (typeof HTMLDialogElement === "undefined" || !HTMLDialogElement.prototype.showModal)
    return (
      <p className={hint}>{t("Для заявок обновите браузер.", "Update your browser to use requests.")}</p>
    );
  return (
    <>
      <button
        className={control}
        type="button"
        disabled={busy}
        onClick={() => {
          if (!dialog.current?.showModal) return;
          close();
          dialog.current.showModal();
          void send({ type: "list" });
        }}
      >
        {t("Заявки и статусы", "Requests and status")}
      </button>
      {createPortal(
        <dialog
          ref={dialog}
          onClose={() => {
            if (!dialog.current?.open) close();
          }}
          style={{
            top: "var(--app-safe-top,env(safe-area-inset-top,0px))",
            bottom: "env(safe-area-inset-bottom,0px)",
            maxHeight:
              "min(85dvh,calc(100dvh - var(--app-safe-top,env(safe-area-inset-top,0px)) - env(safe-area-inset-bottom,0px) - 1.5rem))",
          }}
          className="m-auto max-h-[85dvh] w-[min(92vw,28rem)] overflow-auto rounded-[var(--radius-card)] border border-(--color-border-soft) bg-(--brand-surface) p-4 text-(--brand-foreground) backdrop:bg-black/50 backdrop:backdrop-blur-sm motion-safe:open:animate-in motion-safe:open:fade-in"
          aria-label={t("Заявки", "Requests")}
        >
          <div className="grid min-w-0 grid-cols-1 gap-3 [overflow-wrap:anywhere]">
            <div className="flex items-center justify-between gap-2">
              <strong className="text-lg">{draft?.title[lang] ?? t("Заявки", "Requests")}</strong>
              <button
                type="button"
                aria-label={t("Закрыть", "Close")}
                className="grid size-11 shrink-0 place-items-center rounded-[var(--radius-pill)] bg-(--brand-surface-high) focus-visible:outline-(--brand-primary)"
                onClick={() => {
                  close();
                  dialog.current?.close();
                }}
              >
                <X aria-hidden className="size-5" />
              </button>
            </div>
            {notice && (
              <p role="status" className={hint}>
                {notice}
              </p>
            )}
            {busy && (
              <p role="status">
                {checking ? t("Проверяем квитанцию…", "Checking receipt…") : t("Подождите…", "Working…")}
              </p>
            )}
            {error && (
              <p role="alert">
                {t(
                  "Проверьте доступ и поля. Перед повтором обновите список.",
                  "Check access and fields. Refresh before retrying.",
                )}
              </p>
            )}
            {!draft && (
              <>
                {data?.forms.map((f) => (
                  <button
                    type="button"
                    className={control}
                    key={f.id}
                    disabled={busy || data.requests.some((r) => r.form === f.id && r.state === "pending")}
                    onClick={() => begin(f)}
                  >
                    {f.title[lang]}
                  </button>
                ))}
                {!!data && !data.forms.length && !data.requests.length && (
                  <p>{t("Доступных форм нет", "No forms available")}</p>
                )}
                {(data?.workflow || number) && (
                  <details className={hint}>
                    <summary className="cursor-pointer py-3">
                      {t("Найти заявку по номеру", "Find a request by ID")}
                    </summary>
                    <div className="grid gap-2">
                      <input
                        className={control}
                        value={number}
                        maxLength={36}
                        autoComplete="off"
                        disabled={busy}
                        aria-label={t("Номер заявки", "Request ID")}
                        onChange={(event) => find(event.target.value)}
                      />
                      <button
                        type="button"
                        className={control}
                        disabled={busy || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(number)}
                        onClick={() => void send({ type: "receipt", requestId: number.toLowerCase() })}
                      >
                        {t("Проверить квитанцию", "Check receipt")}
                      </button>
                    </div>
                  </details>
                )}
                {data?.requests.map((r) => (
                  <article className="grid gap-2 border-t border-(--color-border-soft) pt-3" key={r.id}>
                    <strong>
                      {data.forms.find((f) => f.id === r.form)?.title[lang] ?? r.form} · {status[r.state]}
                    </strong>
                    <p className={hint}>
                      {new Date(r.created).toLocaleString(lang)} · {r.id.slice(0, 8)}
                    </p>
                    {r.receipt && (
                      <details className={hint}>
                        <summary className="cursor-pointer py-2">{t("Квитанция", "Receipt")}</summary>
                        <p className="select-all">{r.id}</p>
                        <p>{t("Метка проверки (HMAC)", "Server authentication tag (HMAC)")}</p>
                        <code className="select-all">{r.receipt}</code>
                        {r.expires && (
                          <p>
                            {t("Удаление", "Deletion")} · {new Date(r.expires).toLocaleString(lang)}
                          </p>
                        )}
                      </details>
                    )}
                    {r.clarify &&
                      r.state === "pending" &&
                      data.forms
                        .filter((f) => f.id === r.form)
                        .map((f) => (
                          <div key={f.id}>
                            <p>
                              {t("Уточните поле", "Clarify field")} ·{" "}
                              {f.fields.find((x) => x.name === r.clarify)?.label[lang]}
                            </p>
                            <button
                              type="button"
                              disabled={busy}
                              className={control}
                              onClick={() => begin(f, r.id)}
                            >
                              {t("Заполнить заново", "Revise request")}
                            </button>
                          </div>
                        ))}
                    {data.share && r.state !== "pending" && (
                      <button
                        type="button"
                        className={control}
                        disabled={busy}
                        onClick={() => {
                          if (r.state !== "pending")
                            void send({ type: "receipt", requestId: r.id }, { form: r.form, state: r.state });
                        }}
                      >
                        {t(
                          "Передать приложению тип заявки и статус",
                          "Share only form type and status with app",
                        )}
                      </button>
                    )}
                    {r.delivery !== "local" && (
                      <p className={hint}>
                        {r.delivery === "delivered"
                          ? t("Сервис подтвердил получение", "Service confirmed receipt")
                          : t(
                              "Получение сервисом не подтверждено. Не отправляйте повторно.",
                              "Delivery unconfirmed. Do not resubmit.",
                            )}
                      </p>
                    )}
                    {r.state === "pending" && (
                      <button
                        type="button"
                        disabled={busy}
                        className={control}
                        onClick={() => {
                          if (
                            window.confirm(
                              t(
                                "Отозвать заявку? Уже переданные копии останутся у получателей.",
                                "Withdraw? Copies already sent will remain with recipients.",
                              ),
                            )
                          )
                            void send({ type: "withdraw", requestId: r.id });
                        }}
                      >
                        {t("Отозвать", "Withdraw")}
                      </button>
                    )}
                  </article>
                ))}
                <button
                  type="button"
                  className={control}
                  disabled={busy}
                  onClick={() => void send({ type: "list" })}
                >
                  {t("Обновить", "Refresh")}
                </button>
              </>
            )}
            {draft && (
              <>
                <p className={hint}>
                  {t(
                    "Не вводите пароли, коды входа или платёжные данные. Обязательные поля отмечены звёздочкой.",
                    "Never enter passwords, login codes or payment data. Required fields have an asterisk.",
                  )}
                </p>
                {replaces && (
                  <p className={hint}>
                    {t(
                      "Заполните все поля заново. После отправки прежняя заявка будет отозвана. Внешний сервис может хранить старую копию.",
                      "Re-enter all fields. Submitting withdraws the previous request. An external service may keep its old copy.",
                    )}
                  </p>
                )}
                {imageError && (
                  <p role="alert">
                    {t(
                      "Выберите PNG до 2 МиБ и 2048 × 2048 пикселей.",
                      "Select a PNG up to 2 MiB and 2048 × 2048 pixels.",
                    )}
                  </p>
                )}
                {sizeExceeded && (
                  <p role="alert">
                    {t(
                      "Данные не помещаются в заявку. Сократите текст или выберите снимок меньшего размера.",
                      "Request too large. Shorten the text or choose a smaller image.",
                    )}
                  </p>
                )}
                <fieldset disabled={busy} className="grid min-w-0 grid-cols-1 gap-3">
                  {draft.fields.map((f) => (
                    <label key={f.name} className="grid min-w-0 gap-1 text-sm">
                      <span>
                        {f.label[lang]}
                        {f.required ? " *" : ""}
                      </span>
                      {f.type === "image" ? (
                        <>
                          <span className={hint}>
                            {t(
                              "PNG до 2 МиБ. Проверьте уменьшенную копию.",
                              "PNG up to 2 MiB. Check the resized copy.",
                            )}
                          </span>
                          <span
                            className={
                              control +
                              " relative flex items-center justify-center gap-2 focus-within:outline-2 focus-within:outline-(--brand-primary)"
                            }
                          >
                            <ImagePlus aria-hidden className="size-4 shrink-0" />
                            {values[f.name]
                              ? t("Заменить снимок", "Replace image")
                              : t("Выбрать снимок", "Choose image")}
                            <input
                              type="file"
                              key={imageRevision}
                              accept="image/png"
                              aria-required={f.required}
                              className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                              onChange={async (ev) => {
                                const file = ev.target.files?.[0];
                                setImageError(false);
                                change(f.name, "");
                                if (!file || pending.current) return;
                                const request = new AbortController();
                                pending.current = request;
                                working(true);
                                warn(false);
                                try {
                                  const pixels = await image80(file);
                                  if (!request.signal.aborted && dialog.current?.open) change(f.name, pixels);
                                } catch {
                                  if (request.signal.aborted) return;
                                  ev.target.value = "";
                                  setImageError(true);
                                } finally {
                                  if (pending.current === request) {
                                    pending.current = null;
                                    working(false);
                                  }
                                }
                              }}
                            />
                          </span>
                          {values[f.name] && (
                            <img
                              className="max-w-full"
                              alt={f.label[lang]}
                              src={"data:image/png;base64," + values[f.name]}
                            />
                          )}
                        </>
                      ) : f.type === "checkbox" ? (
                        <input
                          type="checkbox"
                          required={f.required}
                          className="size-6 accent-(--brand-primary)"
                          checked={values[f.name] === "true"}
                          onChange={(ev) => change(f.name, String(ev.target.checked))}
                        />
                      ) : f.type === "select" ? (
                        <span className="relative min-w-0">
                          <select
                            required={f.required}
                            className={control + " appearance-none truncate pe-10"}
                            value={values[f.name]}
                            onChange={(ev) => change(f.name, ev.target.value)}
                          >
                            <option value="">—</option>
                            {f.options?.map((opt) => (
                              <option key={opt}>{opt}</option>
                            ))}
                          </select>
                          <ChevronDown
                            aria-hidden
                            className="pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-(--brand-muted-foreground)"
                          />
                        </span>
                      ) : (
                        <input
                          type="text"
                          autoComplete="off"
                          required={f.required}
                          aria-invalid={
                            invalidText(values[f.name] ?? "") ||
                            (f.type === "integer" &&
                              !!values[f.name] &&
                              !/^(?:0|-?[1-9]\d{0,8})$/.test(values[f.name]))
                          }
                          autoCapitalize="off"
                          spellCheck={false}
                          inputMode={f.type === "integer" ? "numeric" : "text"}
                          maxLength={f.type === "integer" ? 10 : 256}
                          className={control}
                          value={values[f.name]}
                          onChange={(ev) => change(f.name, ev.target.value)}
                        />
                      )}
                      {f.type === "integer" && (
                        <span className={hint}>
                          {t("Целое число до 9 цифр.", "Enter a whole number of up to nine digits.")}
                        </span>
                      )}
                      {f.type === "text" && invalidText(values[f.name] ?? "") && (
                        <span role="alert">
                          {t(
                            "Удалите управляющие символы из текста.",
                            "Remove control characters from the text.",
                          )}
                        </span>
                      )}
                    </label>
                  ))}
                  {draft.fields
                    .filter((f) => f.type === "image" && !!values[f.name])
                    .map((f) => (
                      <button
                        key={f.name}
                        type="button"
                        className={control}
                        onClick={() => {
                          change(f.name, "");
                          renewImage((n) => n + 1);
                        }}
                      >
                        {t("Убрать снимок", "Remove image")}
                      </button>
                    ))}
                  <p className={hint}>
                    {t(
                      "Получатель — оператор сервиса. Срок хранения до 30 дней.",
                      "Recipient — service operator. Kept for up to 30 days.",
                    )}
                    {draft.host && (
                      <>
                        {" "}
                        {t("Также отправим на ", "Also sent to ")}
                        <bdi className="font-bold">{draft.host}</bdi>
                      </>
                    )}
                  </p>
                  {draft.host && (
                    <p className="text-sm">{draft.fields.map((f) => f.label[lang]).join(" · ")}</p>
                  )}
                  <label className="flex min-h-11 items-center gap-3 text-sm">
                    <input
                      className="size-5 shrink-0 accent-(--brand-primary)"
                      type="checkbox"
                      checked={consent}
                      onChange={(ev) => agree(ev.target.checked)}
                    />
                    {t(
                      "Согласен передать эти поля для заявки",
                      "I agree to share these fields for the request",
                    )}
                  </label>
                  <button
                    type="button"
                    className={action}
                    disabled={!valid || !consent}
                    onClick={() =>
                      void send({
                        type: "submit",
                        form: draft.id,
                        ...(replaces && { replaces }),
                        values,
                        host: draft.host,
                        confirm: true,
                        requestId: gameRequestId(),
                      })
                    }
                  >
                    {t("Отправить заявку", "Submit request")}
                  </button>
                  <button
                    type="button"
                    className={control}
                    onClick={() => {
                      edit(undefined);
                      set({});
                      warn(false);
                    }}
                  >
                    {t("Назад", "Back")}
                  </button>
                </fieldset>
              </>
            )}
          </div>
        </dialog>,
        document.body,
      )}
    </>
  );
}
