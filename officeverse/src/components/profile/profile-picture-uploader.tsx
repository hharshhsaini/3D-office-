"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ImageUp, LoaderCircle, Trash2 } from "lucide-react";
import { setProfilePicture } from "@/app/actions/profile";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";

const MAX_BYTES = 5 * 1024 * 1024;
const TYPES = ["image/jpeg", "image/png", "image/webp"];

/** Uploads straight to the private "profile-pictures" bucket with the user's own session. */
export function ProfilePictureUploader({ userId, name, currentUrl }: { userId: string; name: string; currentUrl: string | null }) {
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, startTransition] = useTransition();

  function pick(file: File | undefined) {
    if (!file) return;
    setError(null);
    if (!TYPES.includes(file.type)) return setError("Use a JPG, PNG or WebP image.");
    if (file.size > MAX_BYTES) return setError("Images must be 5 MB or smaller.");
    startTransition(async () => {
      const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
      const path = `${userId}/avatar-${Date.now()}.${ext}`;
      const supabase = createClient();
      const { error: uploadError } = await supabase.storage.from("profile-pictures").upload(path, file, { contentType: file.type, upsert: false });
      if (uploadError) return setError("Upload failed. Please try again.");
      const result = await setProfilePicture(path);
      if (!result.ok) {
        await supabase.storage.from("profile-pictures").remove([path]);
        return setError(result.message ?? "Could not save the picture.");
      }
      router.refresh();
    });
  }

  function remove() {
    startTransition(async () => {
      const result = await setProfilePicture(null);
      if (!result.ok) setError(result.message ?? "Could not remove the picture.");
      router.refresh();
    });
  }

  return (
    <div className="flex items-center gap-5">
      <Avatar src={currentUrl} name={name} size="xl" ring="var(--color-accent)" />
      <div className="space-y-2">
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={() => input.current?.click()}>
            {busy ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : <ImageUp className="size-4" aria-hidden />}
            {currentUrl ? "Change picture" : "Upload picture"}
          </Button>
          {currentUrl ? (
            <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={remove}>
              <Trash2 className="size-4" aria-hidden />
              Remove
            </Button>
          ) : null}
        </div>
        <p className="text-xs text-ink-500">JPG, PNG or WebP, up to 5 MB. Visible to colleagues.</p>
        {error ? (
          <p className="text-xs text-bad" role="alert">
            {error}
          </p>
        ) : null}
        <input ref={input} type="file" accept={TYPES.join(",")} className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
      </div>
    </div>
  );
}
