import type { Metadata } from "next";
import Link from "next/link";
import { Check, MailPlus, ShieldCheck, UserCheck, UserX, X } from "lucide-react";
import { createInvitation, revokeInvitation, setAccountStatus } from "@/app/actions/admin";
import { InvitationForm } from "@/components/admin/admin-forms";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClass } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { requireAdmin } from "@/lib/auth";
import { formatDay, timeAgo } from "@/lib/dates";
import { ACCOUNT_STATUS, ROLE_LABEL } from "@/lib/labels";
import { listDepartments } from "@/lib/queries/people";
import { BUCKETS, signedUrls } from "@/lib/storage";
import { createClient, type ServerSupabase } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "People & access" };

async function loadInvitations(supabase: ServerSupabase) {
  const { data } = await supabase.from("invitations").select("*").is("revoked_at", null).order("created_at", { ascending: false }).limit(50);
  const now = Date.now();
  const invites = data ?? [];
  return {
    open: invites.filter((i) => !i.accepted_at && Date.parse(i.expires_at) > now),
    accepted: invites.filter((i) => i.accepted_at).slice(0, 5),
  };
}

export default async function PeopleAdminPage() {
  const viewer = await requireAdmin();
  const supabase = await createClient();
  const [profilesRes, invitations, departments] = await Promise.all([
    supabase.from("profiles").select("*").order("created_at", { ascending: false }),
    loadInvitations(supabase),
    listDepartments(supabase),
  ]);
  if (profilesRes.error) throw new Error(profilesRes.error.message);
  const profiles = profilesRes.data ?? [];
  const pending = profiles.filter((p) => p.status === "pending");
  const others = profiles.filter((p) => p.status !== "pending").sort((a, b) => a.full_name.localeCompare(b.full_name));
  const deptName = new Map(departments.map((d) => [d.id, d.name]));
  const urls = await signedUrls(supabase, BUCKETS.avatars, profiles.map((p) => p.avatar_path));
  const openInvites = invitations.open;
  const accepted = invitations.accepted;

  return (
    <>
      <PageHeader title="People & access" description="Approve new accounts, invite teammates, and manage roles. Only founders/admins can do this." />

      <div className="grid gap-6 xl:grid-cols-[1.4fr_1fr]">
        <div className="space-y-6">
          <Card className={pending.length ? "border-warn/40" : undefined}>
            <CardHeader title={`Waiting for approval (${pending.length})`} description="New sign-ups can't see anything until approved." icon={<UserCheck className="size-4" />} />
            <CardBody>
              {pending.length === 0 ? (
                <p className="text-sm text-ink-500">No one is waiting.</p>
              ) : (
                <ul className="divide-y divide-ink-800">
                  {pending.map((p) => (
                    <li key={p.id} className="flex flex-wrap items-center gap-3 py-3">
                      <Avatar name={p.full_name} size="sm" />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium">{p.full_name || "No name given"}</p>
                        <p className="text-xs text-ink-500">
                          {p.work_email} · signed up {timeAgo(p.created_at)}
                        </p>
                      </div>
                      <form action={setAccountStatus.bind(null, p.id, "active")}>
                        <Button size="sm" type="submit">
                          <Check className="size-4" aria-hidden /> Approve
                        </Button>
                      </form>
                      <form action={setAccountStatus.bind(null, p.id, "suspended")}>
                        <Button size="sm" variant="ghost" type="submit">
                          <X className="size-4" aria-hidden /> Decline
                        </Button>
                      </form>
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title={`Everyone (${others.length})`} icon={<ShieldCheck className="size-4" />} />
            <CardBody className="p-0">
              {others.length === 0 ? (
                <div className="p-5">
                  <EmptyState title="No approved accounts yet" />
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="text-left text-xs font-medium text-ink-500">
                      <tr className="border-b border-ink-800">
                        <th className="px-5 py-3 font-medium">Name</th>
                        <th className="px-5 py-3 font-medium">Department</th>
                        <th className="px-5 py-3 font-medium">Role</th>
                        <th className="px-5 py-3 font-medium">Status</th>
                        <th className="px-5 py-3" />
                      </tr>
                    </thead>
                    <tbody>
                      {others.map((p) => (
                        <tr key={p.id} className="border-b border-ink-850 last:border-0">
                          <td className="px-5 py-3">
                            <div className="flex items-center gap-3">
                              <Avatar size="sm" name={p.full_name} src={p.avatar_path ? urls[p.avatar_path] : null} />
                              <div>
                                <p className="font-medium">{p.full_name || "No name"}{p.id === viewer.userId ? <span className="text-ink-500"> (you)</span> : null}</p>
                                <p className="text-xs text-ink-500">{p.job_title ?? p.work_email}</p>
                              </div>
                            </div>
                          </td>
                          <td className="px-5 py-3 text-ink-300">{p.department_id ? deptName.get(p.department_id) : <span className="text-ink-500">Not set</span>}</td>
                          <td className="px-5 py-3">{p.role === "admin" ? <Badge tone="accent">{ROLE_LABEL.admin}</Badge> : <span className="text-ink-400">{ROLE_LABEL.employee}</span>}</td>
                          <td className="px-5 py-3">
                            <Badge tone={ACCOUNT_STATUS[p.status].tone}>{ACCOUNT_STATUS[p.status].label}</Badge>
                          </td>
                          <td className="px-5 py-3 text-right">
                            <Link href={`/admin/people/${p.id}`} className={buttonClass("ghost", "sm")}>
                              Manage
                            </Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardBody>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Invite someone" description="They sign up with this email and get access once they confirm it: no manual approval." icon={<MailPlus className="size-4" />} />
            <CardBody>
              <InvitationForm action={createInvitation} departments={departments.map((d) => ({ id: d.id, name: d.name }))} />
              <p className="mt-4 text-xs text-ink-500">
                This records the invitation; send the person the sign-up link yourself ({`/signup`}). Invitations expire after 14 days.
              </p>
            </CardBody>
          </Card>
          <Card>
            <CardHeader title={`Open invitations (${openInvites.length})`} />
            <CardBody>
              {openInvites.length === 0 ? (
                <p className="text-sm text-ink-500">None open.</p>
              ) : (
                <ul className="space-y-2">
                  {openInvites.map((i) => (
                    <li key={i.id} className="flex items-center gap-3 rounded-lg border border-ink-800 px-3 py-2">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm">{i.email}</p>
                        <p className="text-xs text-ink-500">
                          {ROLE_LABEL[i.role]}
                          {i.department_id ? ` · ${deptName.get(i.department_id) ?? ""}` : ""} · expires {formatDay(i.expires_at.slice(0, 10), { weekday: false })}
                        </p>
                      </div>
                      <form action={revokeInvitation.bind(null, i.id)}>
                        <button type="submit" className="rounded-md p-1.5 text-ink-500 hover:bg-ink-800 hover:text-bad" title="Revoke invitation">
                          <UserX className="size-4" aria-hidden />
                          <span className="sr-only">Revoke invitation for {i.email}</span>
                        </button>
                      </form>
                    </li>
                  ))}
                </ul>
              )}
              {accepted.length ? (
                <p className="mt-4 text-xs text-ink-500">Recently accepted: {accepted.map((i) => i.email).join(", ")}</p>
              ) : null}
            </CardBody>
          </Card>
        </div>
      </div>
    </>
  );
}
