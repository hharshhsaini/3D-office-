"use client";

import { useActionState, useState } from "react";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { FormMessage, type FormState } from "@/components/ui/form-message";
import { SubmitButton } from "@/components/ui/submit-button";
import type { AvatarRegistryEntry, CompanySettings, Department, Profile } from "@/lib/database.types";
import { ACCOUNT_STATUS, ROLE_LABEL } from "@/lib/labels";

type Action = (prev: FormState, formData: FormData) => Promise<FormState>;
type Option = { id: string; name: string };

export function InvitationForm({ action, departments }: { action: Action; departments: Option[] }) {
  const [state, formAction] = useActionState(action, null);
  const e = state?.fieldErrors ?? {};
  return (
    <form action={formAction} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Work email" htmlFor="inv-email" error={e.email}>
          <Input id="inv-email" name="email" type="email" required placeholder="name@company.com" />
        </Field>
        <Field label="Role" htmlFor="inv-role" error={e.role}>
          <Select id="inv-role" name="role" defaultValue="employee">
            <option value="employee">{ROLE_LABEL.employee}</option>
            <option value="admin">{ROLE_LABEL.admin}</option>
          </Select>
        </Field>
        <Field label="Department" htmlFor="inv-dept" error={e.department_id}>
          <Select id="inv-dept" name="department_id" defaultValue="">
            <option value="">Decide later</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Job title" htmlFor="inv-title" error={e.job_title}>
          <Input id="inv-title" name="job_title" maxLength={120} />
        </Field>
      </div>
      <FormMessage state={state} />
      <SubmitButton pendingLabel="Inviting…">Record invitation</SubmitButton>
    </form>
  );
}

export function EmployeeAdminForm({
  action,
  profile,
  departments,
  people,
}: {
  action: Action;
  profile: Profile;
  departments: Option[];
  people: Option[];
}) {
  const [state, formAction] = useActionState(action, null);
  const e = state?.fieldErrors ?? {};
  return (
    <form action={formAction} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Job title" htmlFor="job_title" error={e.job_title}>
          <Input id="job_title" name="job_title" defaultValue={profile.job_title ?? ""} maxLength={120} />
        </Field>
        <Field label="Department / team" htmlFor="department_id" error={e.department_id}>
          <Select id="department_id" name="department_id" defaultValue={profile.department_id ?? ""}>
            <option value="">Not set</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Reporting manager" htmlFor="manager_id" error={e.manager_id}>
          <Select id="manager_id" name="manager_id" defaultValue={profile.manager_id ?? ""}>
            <option value="">None</option>
            {people
              .filter((p) => p.id !== profile.id)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
          </Select>
        </Field>
        <Field label="Date of joining" htmlFor="date_of_joining" error={e.date_of_joining}>
          <Input id="date_of_joining" name="date_of_joining" type="date" defaultValue={profile.date_of_joining ?? ""} />
        </Field>
        <Field label="Role" htmlFor="role" error={e.role} hint="Founders/admins can see every report and manage people.">
          <Select id="role" name="role" defaultValue={profile.role}>
            <option value="employee">{ROLE_LABEL.employee}</option>
            <option value="admin">{ROLE_LABEL.admin}</option>
          </Select>
        </Field>
        <Field label="Account status" htmlFor="status" error={e.status}>
          <Select id="status" name="status" defaultValue={profile.status}>
            {(["pending", "active", "suspended"] as const).map((s) => (
              <option key={s} value={s}>
                {ACCOUNT_STATUS[s].label}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field label="Responsibilities" htmlFor="responsibilities" error={e.responsibilities} hint="One per line. The employee can edit these too.">
        <Textarea id="responsibilities" name="responsibilities" rows={4} defaultValue={profile.responsibilities.join("\n")} />
      </Field>
      <FormMessage state={state} />
      <SubmitButton pendingLabel="Saving…">Save employee</SubmitButton>
    </form>
  );
}

export function DepartmentForm({ action, department, submitLabel }: { action: Action; department?: Department; submitLabel: string }) {
  const [state, formAction] = useActionState(action, null);
  const e = state?.fieldErrors ?? {};
  return (
    <form action={formAction} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-[1fr_8rem_6rem]">
        <Field label="Name" htmlFor={`name-${department?.id ?? "new"}`} error={e.name}>
          <Input id={`name-${department?.id ?? "new"}`} name="name" defaultValue={department?.name} required maxLength={80} />
        </Field>
        <Field label="Colour" htmlFor={`color-${department?.id ?? "new"}`} error={e.color}>
          <Input id={`color-${department?.id ?? "new"}`} name="color" type="color" defaultValue={department?.color ?? "#5ee6c8"} className="px-1" />
        </Field>
        <Field label="Order" htmlFor={`order-${department?.id ?? "new"}`} error={e.sort_order}>
          <Input id={`order-${department?.id ?? "new"}`} name="sort_order" type="number" defaultValue={department?.sort_order ?? 0} />
        </Field>
      </div>
      <Field label="Description" htmlFor={`desc-${department?.id ?? "new"}`} error={e.description}>
        <Input id={`desc-${department?.id ?? "new"}`} name="description" defaultValue={department?.description ?? ""} maxLength={500} />
      </Field>
      <FormMessage state={state} />
      <SubmitButton variant={department ? "secondary" : "primary"} size="sm" pendingLabel="Saving…">
        {submitLabel}
      </SubmitButton>
    </form>
  );
}

export function SettingsForm({ action, settings, timeZones }: { action: Action; settings: CompanySettings; timeZones: string[] }) {
  const [state, formAction] = useActionState(action, null);
  const e = state?.fieldErrors ?? {};
  return (
    <form action={formAction} className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Company name" htmlFor="company_name" error={e.company_name}>
          <Input id="company_name" name="company_name" defaultValue={settings.company_name} required maxLength={120} />
        </Field>
        <Field label="Time zone" htmlFor="timezone" error={e.timezone} hint="Defines what “today” means for daily reports.">
          <Select id="timezone" name="timezone" defaultValue={settings.timezone}>
            {timeZones.map((tz) => (
              <option key={tz} value={tz}>
                {tz}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field
        label="Allowed sign-up email domains"
        htmlFor="allowed_email_domains"
        error={e.allowed_email_domains}
        hint="Comma separated, e.g. spacewire.tech. Leave empty to allow any domain (new accounts still need approval)."
      >
        <Input id="allowed_email_domains" name="allowed_email_domains" defaultValue={settings.allowed_email_domains.join(", ")} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Who can read submitted reports" htmlFor="report_visibility" error={e.report_visibility} hint="Drafts are always private.">
          <Select id="report_visibility" name="report_visibility" defaultValue={settings.report_visibility}>
            <option value="all_employees">All active employees</option>
            <option value="admins_only">Only the author and founders/admins</option>
          </Select>
        </Field>
        <Field label="Edit window after submitting (hours)" htmlFor="report_edit_window_hours" error={e.report_edit_window_hours} hint="0–168. After this the report locks.">
          <Input id="report_edit_window_hours" name="report_edit_window_hours" type="number" min={0} max={168} defaultValue={settings.report_edit_window_hours} />
        </Field>
        <Field label="Days employees may backfill" htmlFor="report_backfill_days" error={e.report_backfill_days} hint="0–60 days into the past.">
          <Input id="report_backfill_days" name="report_backfill_days" type="number" min={0} max={60} defaultValue={settings.report_backfill_days} />
        </Field>
      </div>
      <FormMessage state={state} />
      <SubmitButton pendingLabel="Saving…">Save settings</SubmitButton>
    </form>
  );
}

/** A seat from the office layout, with where an employee placed there stands. */
export type SeatOption = { id: string; label: string; position: [number, number, number]; rotationYDeg: number; takenBy: string | null };

const NUMBER_FIELDS = [
  ["position_x", "X (m, east)", "0.01"],
  ["position_y", "Y (m, up)", "0.01"],
  ["position_z", "Z (m, south)", "0.01"],
  ["rotation_x_deg", "Rot X°", "1"],
  ["rotation_y_deg", "Rot Y°", "1"],
  ["rotation_z_deg", "Rot Z°", "1"],
  ["scale", "Scale", "0.01"],
] as const;
type NumberField = (typeof NUMBER_FIELDS)[number][0];

export function AvatarForm({ action, people, entry, seats }: { action: Action; people: Option[]; entry?: AvatarRegistryEntry; seats: SeatOption[] }) {
  const [state, formAction] = useActionState(action, null);
  const e = state?.fieldErrors ?? {};
  const id = entry?.id ?? "new";
  const [seatId, setSeatId] = useState(entry?.seat_id ?? "");
  const [values, setValues] = useState<Record<NumberField, string>>(() =>
    Object.fromEntries(NUMBER_FIELDS.map(([name]) => [name, entry ? String(entry[name]) : name === "scale" ? "1" : "0"])) as Record<NumberField, string>,
  );

  const pickSeat = (value: string) => {
    setSeatId(value);
    const seat = seats.find((s) => s.id === value);
    if (!seat) return;
    setValues((v) => ({
      ...v,
      position_x: String(seat.position[0]),
      position_y: String(seat.position[1]),
      position_z: String(seat.position[2]),
      rotation_x_deg: "0",
      rotation_y_deg: String(seat.rotationYDeg),
      rotation_z_deg: "0",
    }));
  };

  return (
    <form action={formAction} className="space-y-4">
      {entry ? (
        <input type="hidden" name="employee_id" value={entry.employee_id} />
      ) : (
        <Field label="Employee" htmlFor={`employee-${id}`} error={e.employee_id}>
          <Select id={`employee-${id}`} name="employee_id" defaultValue="">
            <option value="" disabled>
              Choose…
            </option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </Field>
      )}
      <Field
        label="Seat in the office"
        htmlFor={`seat-${id}`}
        error={e.seat_id}
        hint={seats.length ? "Fills in the position and facing from the office layout (just behind the chair). Fine-tune below if needed." : "The office layout (public/office/office-layout.json) is missing, so enter coordinates by hand."}
      >
        <Select id={`seat-${id}`} name="seat_id" value={seatId} onChange={(ev) => pickSeat(ev.target.value)} disabled={!seats.length}>
          <option value="">No seat (custom position)</option>
          {seats.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
              {s.takenBy ? ` (${s.takenBy})` : ""}
            </option>
          ))}
        </Select>
      </Field>
      <div className="grid grid-cols-3 gap-3">
        {NUMBER_FIELDS.map(([name, label, step]) => (
          <Field key={name} label={label} htmlFor={`${name}-${id}`} error={e[name]}>
            <Input
              id={`${name}-${id}`}
              name={name}
              type="number"
              step={step}
              value={values[name]}
              onChange={(ev) => setValues((v) => ({ ...v, [name]: ev.target.value }))}
            />
          </Field>
        ))}
      </div>
      <Field
        label="Model URL (GLB, optional)"
        htmlFor={`model-${id}`}
        error={e.model_url}
        hint="A path like /avatars/name.glb (file in public/avatars) or an https:// URL. Leave empty until the model exists: the office shows a labelled placeholder."
      >
        <Input id={`model-${id}`} name="model_url" defaultValue={entry?.model_url ?? ""} />
      </Field>
      <Field label="Animation clip (optional)" htmlFor={`anim-${id}`} error={e.animation} hint="Name of the clip in the GLB to loop, e.g. Idle. Empty = the model's first clip.">
        <Input id={`anim-${id}`} name="animation" defaultValue={entry?.animation ?? ""} maxLength={80} />
      </Field>
      <Field label="Notes" htmlFor={`notes-${id}`} error={e.notes}>
        <Input id={`notes-${id}`} name="notes" defaultValue={entry?.notes ?? ""} maxLength={500} placeholder="e.g. desk in the Tech room" />
      </Field>
      <label className="flex items-center gap-2 text-sm text-ink-300">
        <input type="checkbox" name="enabled" defaultChecked={entry?.enabled ?? true} className="size-4 accent-[var(--color-accent)]" />
        Show in the 3D office
      </label>
      <FormMessage state={state} />
      <SubmitButton size="sm" variant={entry ? "secondary" : "primary"} pendingLabel="Saving…">
        {entry ? "Save placement" : "Place employee"}
      </SubmitButton>
    </form>
  );
}
