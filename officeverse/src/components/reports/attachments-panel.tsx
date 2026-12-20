"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FileText, LoaderCircle, Paperclip, Trash2 } from "lucide-react";
import { addReportAttachment, removeReportAttachment } from "@/app/actions/reports";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";
import type { EditorAttachment } from "./types";

const MAX_BYTES = 20 * 1024 * 1024;
const ACCEPT = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "application/pdf",
  "text/plain",
  "text/csv",
  "application/zip",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "video/mp4",
  "video/quicktime",
];

export function formatBytes(bytes: number | null): string {
  if (bytes == null) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function AttachmentList({ items, onRemove, busy }: { items: EditorAttachment[]; onRemove?: (id: string) => void; busy?: boolean }) {
  if (!items.length) return <p className="text-sm text-ink-500">No attachments.</p>;
  return (
    <ul className="grid gap-2 sm:grid-cols-2">
      {items.map((a) => {
        const isImage = a.mime_type?.startsWith("image/");
        return (
          <li key={a.id} className="flex items-center gap-3 rounded-lg border border-ink-700 bg-ink-850 p-2">
            {isImage && a.url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={a.url} alt="" className="size-12 shrink-0 rounded-md object-cover" />
            ) : (
              <span className="grid size-12 shrink-0 place-items-center rounded-md bg-ink-800 text-ink-400">
                <FileText className="size-5" aria-hidden />
              </span>
            )}
            <div className="min-w-0 flex-1">
              {a.url ? (
                <a href={a.url} target="_blank" rel="noreferrer" className="block truncate text-sm text-ink-100 hover:text-accent">
                  {a.file_name}
                </a>
              ) : (
                <span className="block truncate text-sm text-ink-300">{a.file_name}</span>
              )}
              <span className="text-xs text-ink-500">{formatBytes(a.size_bytes)}</span>
            </div>
            {onRemove ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => onRemove(a.id)}
                className="rounded-md p-1.5 text-ink-500 hover:bg-ink-800 hover:text-bad disabled:opacity-50"
                title={`Remove ${a.file_name}`}
              >
                <Trash2 className="size-4" aria-hidden />
                <span className="sr-only">Remove {a.file_name}</span>
              </button>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

/** Uploads straight to "<user>/<report>/..." in the private bucket, then records the file. */
export function AttachmentsPanel({
  userId,
  reportId,
  items,
  editable,
}: {
  userId: string;
  reportId: string | null;
  items: EditorAttachment[];
  editable: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, startTransition] = useTransition();

  if (!reportId) return <p className="text-sm text-ink-500">Save a draft first, then you can attach screenshots and files.</p>;

  function upload(files: FileList | null) {
    if (!files?.length || !reportId) return;
    setError(null);
    const list = Array.from(files);
    const bad = list.find((f) => !ACCEPT.includes(f.type) || f.size > MAX_BYTES);
    if (bad) return setError(`${bad.name}: use images, PDF, Office files, text, zip or video up to 20 MB.`);
    startTransition(async () => {
      const supabase = createClient();
      for (const file of list) {
        const safeName = file.name.replace(/[^\w.\-]+/g, "_").slice(-120) || "file";
        const path = `${userId}/${reportId}/${crypto.randomUUID()}-${safeName}`;
        const { error: uploadError } = await supabase.storage.from("report-attachments").upload(path, file, { contentType: file.type });
        if (uploadError) {
          setError(`Could not upload ${file.name}.`);
          continue;
        }
        const res = await addReportAttachment({ reportId, path, fileName: file.name.slice(0, 255), mimeType: file.type, size: file.size });
        if (!res.ok) setError(res.message ?? `Could not attach ${file.name}.`);
      }
      if (input.current) input.current.value = "";
      router.refresh();
    });
  }

  function remove(id: string) {
    startTransition(async () => {
      const res = await removeReportAttachment(id);
      if (!res.ok) setError(res.message ?? "Could not remove the file.");
      router.refresh();
    });
  }

  return (
    <div className="space-y-3">
      <AttachmentList items={items} onRemove={editable ? remove : undefined} busy={busy} />
      {editable ? (
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={() => input.current?.click()}>
            {busy ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : <Paperclip className="size-4" aria-hidden />}
            Attach files
          </Button>
          <span className="text-xs text-ink-500">Screenshots, PDFs, Office files, zip or short videos · max 20 MB each</span>
          <input ref={input} type="file" multiple accept={ACCEPT.join(",")} className="hidden" onChange={(e) => upload(e.target.files)} />
        </div>
      ) : null}
      {error ? (
        <p className="text-xs text-bad" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
