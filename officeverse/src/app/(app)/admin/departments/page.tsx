import type { Metadata } from "next";
import { Network, Trash2 } from "lucide-react";
import { createDepartment, deleteDepartment, updateDepartment } from "@/app/actions/admin";
import { DepartmentForm } from "@/components/admin/admin-forms";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { requireAdmin } from "@/lib/auth";
import { listActivePeople, listDepartments } from "@/lib/queries/people";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Departments" };

export default async function DepartmentsPage() {
  await requireAdmin();
  const supabase = await createClient();
  const [departments, people] = await Promise.all([listDepartments(supabase), listActivePeople(supabase)]);
  const counts = new Map<string, number>();
  for (const p of people) if (p.department_id) counts.set(p.department_id, (counts.get(p.department_id) ?? 0) + 1);

  return (
    <>
      <PageHeader title="Departments & teams" description="Configure the company's real teams. The starting list is only an example." />
      <div className="grid gap-6 xl:grid-cols-[1.5fr_1fr]">
        <div className="space-y-4">
          {departments.map((d) => (
            <Card key={d.id}>
              <CardHeader
                title={<span style={{ color: d.color ?? undefined }}>{d.name}</span>}
                description={`${counts.get(d.id) ?? 0} active people`}
                action={
                  <form action={deleteDepartment.bind(null, d.id)}>
                    <button type="submit" className="rounded-md p-1.5 text-ink-500 hover:bg-ink-800 hover:text-bad" title="Delete department (people keep their profiles; their department becomes unset)">
                      <Trash2 className="size-4" aria-hidden />
                      <span className="sr-only">Delete {d.name}</span>
                    </button>
                  </form>
                }
              />
              <CardBody>
                <DepartmentForm action={updateDepartment.bind(null, d.id)} department={d} submitLabel="Save" />
              </CardBody>
            </Card>
          ))}
        </div>
        <Card className="h-fit">
          <CardHeader title="Add a department" icon={<Network className="size-4" />} />
          <CardBody>
            <DepartmentForm action={createDepartment} submitLabel="Add department" />
          </CardBody>
        </Card>
      </div>
    </>
  );
}
