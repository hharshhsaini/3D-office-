import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Eye, Lock } from "lucide-react";
import { updateEmployeeAdminFields } from "@/app/actions/admin";
import { EmployeeAdminForm } from "@/components/admin/admin-forms";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { requireAdmin } from "@/lib/auth";
import { timeAgo } from "@/lib/dates";
import { ACCOUNT_STATUS } from "@/lib/labels";
import { listActivePeople, listDepartments } from "@/lib/queries/people";
import { BUCKETS, signedUrls } from "@/lib/storage";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Manage employee" };

export default async function ManageEmployeePage({ params }: PageProps<"/admin/people/[id]">) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  await requireAdmin();
  const supabase = await createClient();
  const { data: profile } = await supabase.from("profiles").select("*").eq("id", id).maybeSingle();
  if (!profile) notFound();
  const [departments, people, privateRes, urls] = await Promise.all([
    listDepartments(supabase),
    listActivePeople(supabase),
    supabase.from("profile_private").select("*").eq("profile_id", id).maybeSingle(),
    signedUrls(supabase, BUCKETS.avatars, [profile.avatar_path]),
  ]);
  const priv = privateRes.data;
  const privateRows: [string, string | null | undefined][] = [
    ["Personal email", priv?.personal_email],
    ["Phone", priv?.phone],
    ["Emergency contact", priv?.emergency_contact_name],
    ["Emergency phone", priv?.emergency_contact_phone],
    ["Address", priv?.address],
  ];

  return (
    <>
      <PageHeader
        eyebrow="People & access"
        title={
          <span className="flex items-center gap-3">
            <Avatar name={profile.full_name} src={profile.avatar_path ? urls[profile.avatar_path] : null} />
            {profile.full_name || profile.work_email}
            <Badge tone={ACCOUNT_STATUS[profile.status].tone}>{ACCOUNT_STATUS[profile.status].label}</Badge>
          </span>
        }
        description={`${profile.work_email} · joined the app ${timeAgo(profile.created_at)}`}
        actions={
          <>
            <Link href="/admin/people" className={buttonClass("ghost")}>
              <ArrowLeft className="size-4" aria-hidden /> Back
            </Link>
            {profile.status === "active" ? (
              <Link href={`/employees/${profile.id}`} className={buttonClass("secondary")}>
                <Eye className="size-4" aria-hidden /> Profile
              </Link>
            ) : null}
          </>
        }
      />
      <div className="grid gap-6 xl:grid-cols-[1.4fr_1fr]">
        <Card>
          <CardHeader title="Admin-managed fields" description="Employees can't change these themselves." />
          <CardBody>
            <EmployeeAdminForm
              action={updateEmployeeAdminFields.bind(null, profile.id)}
              profile={profile}
              departments={departments.map((d) => ({ id: d.id, name: d.name }))}
              people={people.map((p) => ({ id: p.id, name: p.full_name || "Unnamed" }))}
            />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Private details" description="Visible to the employee and founders/admins only." icon={<Lock className="size-4" />} />
          <CardBody>
            <dl className="divide-y divide-ink-800 text-sm">
              {privateRows.map(([label, value]) => (
                <div key={label} className="flex justify-between gap-4 py-2">
                  <dt className="text-ink-400">{label}</dt>
                  <dd className="text-right">{value || <span className="text-ink-500">Not given</span>}</dd>
                </div>
              ))}
            </dl>
          </CardBody>
        </Card>
      </div>
    </>
  );
}
