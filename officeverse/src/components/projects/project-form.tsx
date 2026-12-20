"use client";

import { useActionState } from "react";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { FormMessage, type FormState } from "@/components/ui/form-message";
import { SubmitButton } from "@/components/ui/submit-button";
import type { Project } from "@/lib/database.types";
import { PROJECT_STATUS, PROJECT_STATUS_ORDER } from "@/lib/labels";

type Option = { id: string; name: string };

export function ProjectForm({
  action,
  project,
  departments,
  people,
  submitLabel,
}: {
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  project?: Project;
  departments: Option[];
  people: Option[];
  submitLabel: string;
}) {
  const [state, formAction] = useActionState(action, null);
  const e = state?.fieldErrors ?? {};
  return (
    <form action={formAction} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" htmlFor="name" error={e.name}>
          <Input id="name" name="name" required maxLength={120} defaultValue={project?.name} />
        </Field>
        <Field label="Status" htmlFor="status" error={e.status}>
          <Select id="status" name="status" defaultValue={project?.status ?? "active"}>
            {PROJECT_STATUS_ORDER.map((s) => (
              <option key={s} value={s}>
                {PROJECT_STATUS[s].label}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field label="Description" htmlFor="description" error={e.description}>
        <Textarea id="description" name="description" rows={3} maxLength={4000} defaultValue={project?.description ?? ""} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Team / department" htmlFor="department_id" error={e.department_id}>
          <Select id="department_id" name="department_id" defaultValue={project?.department_id ?? ""}>
            <option value="">No department</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Project owner" htmlFor="owner_id" error={e.owner_id}>
          <Select id="owner_id" name="owner_id" defaultValue={project?.owner_id ?? ""}>
            <option value="">No owner</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Start date" htmlFor="start_date" error={e.start_date}>
          <Input id="start_date" name="start_date" type="date" defaultValue={project?.start_date ?? ""} />
        </Field>
        <Field label="Deadline (optional)" htmlFor="deadline" error={e.deadline}>
          <Input id="deadline" name="deadline" type="date" defaultValue={project?.deadline ?? ""} />
        </Field>
      </div>
      <FormMessage state={state} />
      <SubmitButton pendingLabel="Saving…">{submitLabel}</SubmitButton>
    </form>
  );
}

export function AddMemberForm({
  action,
  candidates,
}: {
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  candidates: Option[];
}) {
  const [state, formAction] = useActionState(action, null);
  if (!candidates.length) return <p className="text-sm text-ink-500">Everyone active is already on this project.</p>;
  return (
    <form action={formAction} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-[1fr_10rem_auto] sm:items-end">
        <Field label="Person" htmlFor="profile_id" error={state?.fieldErrors?.profile_id}>
          <Select id="profile_id" name="profile_id" defaultValue="">
            <option value="" disabled>
              Choose…
            </option>
            {candidates.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Role (optional)" htmlFor="member_role">
          <Input id="member_role" name="member_role" maxLength={60} placeholder="e.g. Editor" />
        </Field>
        <SubmitButton variant="secondary" pendingLabel="Adding…">
          Add
        </SubmitButton>
      </div>
      <FormMessage state={state} />
    </form>
  );
}
