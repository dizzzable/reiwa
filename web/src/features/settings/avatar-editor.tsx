import { useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Camera } from "lucide-react";
import { useTranslation } from "react-i18next";

import { ProfileAvatar } from "@/components/layout/profile-avatar";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { useProfileAvatar, type Avatar } from "@/hooks/use-profile-avatar";
import { apiClient } from "@/lib/api-client/transport";
import type { ReiwaSession } from "@/types/api";

const centered = { zoom: 1, x: 50, y: 50 };

export function AvatarEditor({ session, name }: { session: ReiwaSession; name: string }) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const avatar = useProfileAvatar(session, true);
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File>();
  const [image, setImage] = useState<HTMLImageElement>();
  const [crop, setCrop] = useState(centered);
  const [error, setError] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    const photo = new Image();
    photo.onload = () => {
      if (photo.naturalWidth * photo.naturalHeight > 64_000_000) setError(true);
      else setImage(photo);
    };
    photo.onerror = () => setError(true);
    photo.src = url;
    return () => {
      photo.onload = photo.onerror = null;
      URL.revokeObjectURL(url);
    };
  }, [file]);

  useEffect(() => {
    if (!image || !canvas.current) return;
    const ctx = canvas.current.getContext("2d");
    if (!ctx) return;
    const { naturalWidth: w, naturalHeight: h } = image;
    const side = Math.min(w, h) / crop.zoom;
    ctx.clearRect(0, 0, 512, 512);
    ctx.drawImage(image, (w - side) * crop.x / 100, (h - side) * crop.y / 100, side, side, 0, 0, 512, 512);
  }, [image, crop]);

  function reset() {
    setImage(undefined);
    setFile(undefined);
    setError(false);
    setCrop(centered);
  }

  const save = useMutation({
    mutationFn: async (value: string | null) =>
      (await apiClient.patch<Avatar>("/session/avatar", { image: value })).data,
    onSuccess: async (result) => {
      const [, id] = avatar.queryKey;
      await client.cancelQueries({ queryKey: ["profile-avatar", id] });
      client.setQueryData(["profile-avatar", id, "thumbnail"], result);
      client.setQueryData(avatar.queryKey, result);
      void client.invalidateQueries({ queryKey: avatar.queryKey });
      reset();
      setOpen(false);
    },
  });

  const picture = <ProfileAvatar name={name} src={avatar.src} className="size-24 text-2xl" />;
  if (!avatar.canUpload && !avatar.custom && !avatar.src) return picture;
  return (
    <Sheet open={open} onOpenChange={next => {
      if (save.isPending) return;
      reset();
      save.reset();
      setOpen(next);
    }}>
      <SheetTrigger asChild>
        <button type="button" aria-label={t("avatar.title")} className="relative rounded-full focus-visible:outline-2 focus-visible:outline-offset-4">
          {picture}
          {avatar.canUpload && (
            <span className="absolute bottom-0 right-0 grid size-8 place-items-center rounded-full bg-(--brand-primary) text-(--brand-primary-fg) ring-2 ring-(--brand-bg-primary)">
              <Camera aria-hidden className="size-4" />
            </span>
          )}
        </button>
      </SheetTrigger>
      <SheetContent side="bottom">
        <SheetHeader>
          <SheetTitle>{t("avatar.title")}</SheetTitle>
          <SheetDescription>{t(avatar.canUpload ? "avatar.hint" : "avatar.view")}</SheetDescription>
        </SheetHeader>
        {image ? (
          <>
            <canvas ref={canvas} width={512} height={512} aria-label={t("avatar.preview")}
              className="mx-auto size-44 rounded-full ring-1 ring-(--color-border-soft)" />
            {(["zoom", "x", "y"] as const).map(key => (
              <label key={key} className="flex items-center justify-between gap-3">
                {t(`avatar.${key}`)}
                <input type="range" min={key === "zoom" ? 1 : 0} max={key === "zoom" ? 4 : 100}
                  step={key === "zoom" ? 0.05 : 1} value={crop[key]} className="h-8 w-1/2 accent-(--brand-primary)"
                  onChange={e => setCrop({ ...crop, [key]: e.target.valueAsNumber })} />
              </label>
            ))}
            <Button disabled={save.isPending || !avatar.canUpload} onClick={() => {
              const data = canvas.current?.toDataURL("image/webp", 0.92).split(",")[1];
              if (data && data.length <= 900_000) save.mutate(data);
              else setError(true);
            }}>{t("avatar.save")}</Button>
          </>
        ) : (
          <ProfileAvatar name={name} src={avatar.src} className="mx-auto size-44 text-4xl" />
        )}
        {avatar.canUpload && (
          <>
            <input hidden ref={input} type="file" accept="image/jpeg,image/png,image/webp" onChange={e => {
              const selected = e.target.files?.[0];
              e.target.value = "";
              if (!selected) return;
              reset();
              save.reset();
              if (selected.size > 10 * 1024 * 1024 || !["image/png", "image/jpeg", "image/webp"].includes(selected.type)) {
                setError(true);
              } else setFile(selected);
            }} />
            <Button variant={image ? "outline" : "default"} disabled={save.isPending} onClick={() => input.current?.click()}>
              {t(avatar.custom || image ? "avatar.replace" : "avatar.upload")}
            </Button>
          </>
        )}
        {avatar.custom && !image && (
          <Button variant="outline" className="h-auto min-h-11 whitespace-normal" disabled={save.isPending} onClick={() => save.mutate(null)}>
            {t(avatar.hasTelegram ? "avatar.restore" : "avatar.remove")}
          </Button>
        )}
        {(error || save.isError) && <p role="alert" className="text-center text-(--brand-foreground)">
          {t(error ? "avatar.invalid" : "avatar.failed")}
        </p>}
      </SheetContent>
    </Sheet>
  );
}
