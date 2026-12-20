import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import type { CompanySettings } from "@/lib/database.types";
import { todayIn } from "@/lib/dates";

export const getCompanySettings = cache(async (): Promise<CompanySettings> => {
  const supabase = await createClient();
  const { data, error } = await supabase.from("company_settings").select("*").single();
  if (error || !data) throw new Error(`Could not load company settings: ${error?.message ?? "no row"}`);
  return data;
});

/** Today's date (YYYY-MM-DD) in the company time zone. */
export async function companyToday(): Promise<string> {
  const settings = await getCompanySettings();
  return todayIn(settings.timezone);
}
