import "server-only";
import type { ServerSupabase } from "@/lib/supabase/server";

export const BUCKETS = { avatars: "profile-pictures", attachments: "report-attachments" } as const;

/** Short-lived signed URLs for private files, created with the viewer's own session. */
export async function signedUrls(
  supabase: ServerSupabase,
  bucket: (typeof BUCKETS)[keyof typeof BUCKETS],
  paths: (string | null | undefined)[],
  expiresIn = 60 * 60,
): Promise<Record<string, string>> {
  const unique = [...new Set(paths.filter((p): p is string => Boolean(p)))];
  if (!unique.length) return {};
  const { data, error } = await supabase.storage.from(bucket).createSignedUrls(unique, expiresIn);
  if (error || !data) return {};
  const out: Record<string, string> = {};
  for (const item of data) {
    if (item.path && item.signedUrl) out[item.path] = item.signedUrl;
  }
  return out;
}
