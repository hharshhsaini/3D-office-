import type { Metadata } from "next";
import { Box, Eye, Lock, ShieldCheck, UserRound } from "lucide-react";
import { OwnProfileForm, PrivateDetailsForm } from "@/components/profile/profile-forms";
import { ProfilePictureUploader } from "@/components/profile/profile-picture-uploader";
import { LinkButton } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { requireActiveViewer } from "@/lib/auth";
import { formatDay } from "@/lib/dates";
import { ROLE_LABEL } from "@/lib/labels";
import { BUCKETS, signedUrls } from "@/lib/storage";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "My profile" };

export default async function MyProfilePage() {
  const viewer = await requireActiveViewer();
  const profile = viewer.profile;
  const supabase = await createClient();

  const [privateRes, deptRes, managerRes, avatarRes, urls] = await Promise.all([
    supabase.from("profile_private").select("*").eq("profile_id", profile.id).maybeSingle(),
    profile.department_id ? supabase.from("departments").select("name").eq("id", profile.department_id).maybeSingle() : Promise.resolve({ data: null }),
    profile.manager_id ? supabase.from("profiles").select("full_name").eq("id", profile.manager_id).maybeSingle() : Promise.resolve({ data: null }),
    supabase.from("avatar_registry").select("model_url, enabled").eq("employee_id", profile.id).maybeSingle(),
    signedUrls(supabase, BUCKETS.avatars, [profile.avatar_path]),
  ]);

  const managed: [string, string | null][] = [
    ["Job title", profile.job_title],
    ["Department", deptRes.data?.name ?? null],
    ["Reporting manager", managerRes.data?.full_name ?? null],
    ["Date of joining", profile.date_of_joining ? formatDay(profile.date_of_joining, { year: true, weekday: false }) : null],
    ["Work email", profile.work_email],
    ["Role", ROLE_LABEL[profile.role]],
  ];

  return (
    <>
      <PageHeader
       
        title="My profile"
        description="Keep your professional profile current. Colleagues see it in the directory and the 3D office."
        actions={
          <LinkButton href={`/employees/${profile.id}`} variant="secondary">
            <Eye className="size-4" aria-hidden />
            View as colleagues see it
          </LinkButton>
        }
      />
      <div className="grid gap-6 xl:grid-cols-[1.4fr_1fr]">
        <div className="space-y-6">
          <Card>
            <CardHeader title="Profile picture" icon={<UserRound className="size-4" />} />
            <CardBody>
              <ProfilePictureUploader userId={profile.id} name={profile.full_name} currentUrl={profile.avatar_path ? urls[profile.avatar_path] ?? null : null} />
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="About you" description="Fields you can edit yourself." />
            <CardBody>
              <OwnProfileForm profile={profile} />
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Private details" description="Visible only to you and founders/admins." icon={<Lock className="size-4" />} />
            <CardBody>
              <PrivateDetailsForm details={privateRes.data ?? null} />
            </CardBody>
          </Card>
        </div>
        <div className="space-y-6">
          <Card>
            <CardHeader title="Managed by founders/admins" description="Ask an admin if something here is wrong." icon={<ShieldCheck className="size-4" />} />
            <CardBody>
              <dl className="divide-y divide-ink-800">
                {managed.map(([label, value]) => (
                  <div key={label} className="flex justify-between gap-4 py-2.5 text-sm">
                    <dt className="text-ink-400">{label}</dt>
                    <dd className="text-right text-ink-100">{value ?? <span className="text-ink-500">Not set</span>}</dd>
                  </div>
                ))}
              </dl>
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="3D avatar" description="Set by admins in the avatar registry." icon={<Box className="size-4" />} />
            <CardBody className="text-sm">
              {avatarRes.data ? (
                <div className="space-y-1">
                  <p className="break-all font-mono text-xs text-ink-200">{avatarRes.data.model_url}</p>
                  <p className="text-ink-500">{avatarRes.data.enabled ? "Shown in the 3D office." : "Registered but hidden."}</p>
                </div>
              ) : (
                <p className="text-ink-400">No avatar model registered yet.</p>
              )}
            </CardBody>
          </Card>
        </div>
      </div>
    </>
  );
}
