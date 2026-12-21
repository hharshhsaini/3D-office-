"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle, Lock, Paperclip, Send } from "lucide-react";
import { addReportAttachment, removeReportAttachment, saveDailyReport } from "@/app/actions/reports";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Textarea } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import { ACCEPT_ATTACHMENTS, AttachmentList, MAX_ATTACHMENT_BYTES } from "./attachments-panel";
import type { EditorMode, EditorReport } from "./types";

/**
 * The daily report, kept to one message (links go straight in the text) and optional files.
 * Older reports may still carry tasks, a status, blockers or links: those are passed through
 * unchanged on save so nothing written before is lost.
 */
export function ReportEditor({ userId, reportDate, report, mode }: { userId: string; reportDate: string; report: EditorReport | null; mode: EditorMode }) {
  const router = useRouter();
  const readOnly = mode.mode === "locked";
  const submitted = report?.status === "submitted";

  // re-sync from the server after each save (derived state, see React docs "storing information from previous renders")
  const version = `${reportDate}:${report?.updated_at ?? "new"}`;
  const [syncedVersion, setSyncedVersion] = useState(version);
  const [message, setMessage] = useState(report?.summary ?? "");
  const [dirty, setDirty] = useState(false);
  if (version !== syncedVersion) {
    setSyncedVersion(version);
    setMessage(report?.summary ?? "");
    setDirty(false);
  }

  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, startTransition] = useTransition();
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  /** Saves the message (keeping anything older reports hold) and returns the report id. */
  async function persist(submit: boolean): Promise<string | null> {
    const res = await saveDailyReport({
      report_date: reportDate,
      overall_status: report?.overall_status ?? "on_track",
      summary: message,
      blockers: report?.blockers ?? "",
      plan_tomorrow: report?.plan_tomorrow ?? "",
      links: report?.links ?? [],
      tasks: (report?.tasks ?? []).map((t) => ({
        id: t.id,
        title: t.title,
        description: t.description ?? "",
        project_id: t.project_id ?? "",
        status: t.status,
        minutes_spent: t.minutes_spent,
        deliverable_url: t.deliverable_url ?? "",
      })),
      submit,
    });
    if (!res.ok) {
      setResult({ ok: false, message: res.issues?.[0]?.message ?? res.message });
      return null;
    }
    setDirty(false);
    setResult({ ok: true, message: res.message });
    return res.reportId ?? report?.id ?? null;
  }

  function save(submit: boolean) {
    setResult(null);
    startTransition(async () => {
      if (await persist(submit)) router.refresh();
    });
  }

  function attach(files: FileList | null) {
    if (!files?.length) return;
    setResult(null);
    const list = Array.from(files);
    const bad = list.find((f) => !ACCEPT_ATTACHMENTS.includes(f.type) || f.size > MAX_ATTACHMENT_BYTES);
    if (bad) {
      setResult({ ok: false, message: `${bad.name}: use images, PDF, Office files, text, zip or video up to 20 MB.` });
      return;
    }
    startTransition(async () => {
      // files hang off the report, so a first attachment saves the draft
      const reportId = report?.id ?? (await persist(false));
      if (!reportId) return;
      const { createClient } = await import("@/lib/supabase/client");
      const supabase = createClient();
      for (const file of list) {
        const safeName = file.name.replace(/[^\w.\-]+/g, "_").slice(-120) || "file";
        const path = `${userId}/${reportId}/${crypto.randomUUID()}-${safeName}`;
        const { error } = await supabase.storage.from("report-attachments").upload(path, file, { contentType: file.type });
        if (error) {
          setResult({ ok: false, message: `Could not upload ${file.name}.` });
          continue;
        }
        const res = await addReportAttachment({ reportId, path, fileName: file.name.slice(0, 255), mimeType: file.type, size: file.size });
        if (!res.ok) setResult({ ok: false, message: res.message ?? `Could not attach ${file.name}.` });
      }
      if (fileInput.current) fileInput.current.value = "";
      router.refresh();
    });
  }

  function detach(id: string) {
    startTransition(async () => {
      const res = await removeReportAttachment(id);
      if (!res.ok) setResult({ ok: false, message: res.message ?? "Could not remove the file." });
      router.refresh();
    });
  }

  const attachments = report?.attachments ?? [];

  return (
    <Card>
      <div className="space-y-4 p-5">
        {readOnly ? (
          <p className="flex items-start gap-2 text-sm text-ink-400">
            <Lock className="mt-0.5 size-4 shrink-0" aria-hidden />
            This report is locked. Ask a founder if something important is missing.
          </p>
        ) : null}

        <label htmlFor="report-message" className="sr-only">
          Today&apos;s update
        </label>
        <Textarea
          id="report-message"
          value={message}
          readOnly={readOnly}
          onChange={(e) => {
            setMessage(e.target.value);
            setDirty(true);
          }}
          rows={7}
          maxLength={5000}
          placeholder={"What did you work on today?\nPaste any links right here."}
          className="min-h-40 text-[15px]"
        />

        {attachments.length ? <AttachmentList items={attachments} onRemove={readOnly ? undefined : detach} busy={pending} /> : null}

        {readOnly ? null : (
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={() => fileInput.current?.click()}>
              <Paperclip className="size-4" aria-hidden /> Attach file
            </Button>
            <input
              ref={fileInput}
              type="file"
              multiple
              accept={ACCEPT_ATTACHMENTS.join(",")}
              className="hidden"
              onChange={(e) => attach(e.target.files)}
            />
            <div className="min-w-0 flex-1 text-sm">
              {result ? <FormMessage state={result} /> : <span className="text-ink-500">{dirty ? "Unsaved changes" : submitted ? "Submitted · you can still edit it for a while" : ""}</span>}
            </div>
            {submitted ? null : (
              <Button type="button" variant="secondary" size="sm" disabled={pending} onClick={() => save(false)}>
                Save draft
              </Button>
            )}
            <Button type="button" size="sm" disabled={pending} onClick={() => save(true)}>
              {pending ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : <Send className="size-4" aria-hidden />}
              {submitted ? "Save" : "Submit"}
            </Button>
          </div>
        )}
      </div>
    </Card>
  );
}
