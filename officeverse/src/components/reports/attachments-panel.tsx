import { FileText, Trash2 } from "lucide-react";
import type { EditorAttachment } from "./types";

/** Uploads go straight from the browser to "<user>/<report>/..." in the private bucket (see ReportEditor). */
export const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;
export const ACCEPT_ATTACHMENTS = [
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
