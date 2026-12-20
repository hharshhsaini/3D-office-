import type { Metadata } from "next";
import { AlertTriangle, Settings } from "lucide-react";
import { updateCompanySettings } from "@/app/actions/admin";
import { SettingsForm } from "@/components/admin/admin-forms";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { requireAdmin } from "@/lib/auth";
import { getCompanySettings } from "@/lib/settings";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  await requireAdmin();
  const settings = await getCompanySettings();
  const zones = Intl.supportedValuesOf("timeZone");
  const timeZones = zones.includes(settings.timezone) ? zones : [settings.timezone, ...zones];
  return (
    <>
      <PageHeader title="Company settings" description="Rules for sign-up and daily reporting. The database enforces them, not just this page." />
      {settings.allowed_email_domains.length === 0 ? (
        <div className="mb-6 flex items-start gap-3 rounded-xl border border-warn/30 bg-warn/5 px-4 py-3 text-sm text-warn">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          No company email domain is set, so anyone can sign up (they still need approval). Add your domain below to restrict sign-ups.
        </div>
      ) : null}
      <Card>
        <CardHeader title="Settings" icon={<Settings className="size-4" />} />
        <CardBody>
          <SettingsForm action={updateCompanySettings} settings={settings} timeZones={timeZones} />
        </CardBody>
      </Card>
    </>
  );
}
