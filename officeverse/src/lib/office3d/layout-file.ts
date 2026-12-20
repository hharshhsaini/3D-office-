import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { AvatarGender } from "@/lib/database.types";
import { parseOfficeLayout } from "./layout";
import type { OfficeLayout } from "./types";

const PUBLIC = path.join(process.cwd(), "public");

/**
 * The office layout that ships with the app (public/office/office-layout.json, copied from
 * blender/ by `npm run office:export`). Null when the file is missing or unreadable.
 */
export async function readOfficeLayout(): Promise<OfficeLayout | null> {
  try {
    return parseOfficeLayout(JSON.parse(await readFile(path.join(PUBLIC, "office", "office-layout.json"), "utf8")));
  } catch {
    return null;
  }
}

export type SeatedAvatars = Record<AvatarGender, string[]>;

/** Seated avatar GLBs by gender (public/avatars/seated/manifest.json, from blender/export_avatars.py). */
export async function readSeatedAvatars(): Promise<SeatedAvatars> {
  try {
    const json = JSON.parse(await readFile(path.join(PUBLIC, "avatars", "seated", "manifest.json"), "utf8")) as Partial<SeatedAvatars>;
    const urls = (v: unknown) => (Array.isArray(v) ? v.filter((u): u is string => typeof u === "string" && u.startsWith("/")) : []);
    return { male: urls(json.male), female: urls(json.female) };
  } catch {
    return { male: [], female: [] };
  }
}

/**
 * One of the outfits for this person's avatar, picked from their id: random across the team,
 * but the same person always gets the same clothes.
 */
export function pickSeatedAvatar(avatars: SeatedAvatars, gender: AvatarGender | null, personId: string): string | null {
  const options = gender ? avatars[gender] : [];
  if (!options.length) return null;
  let hash = 2166136261;
  for (let i = 0; i < personId.length; i++) {
    hash ^= personId.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return options[(hash >>> 0) % options.length];
}
