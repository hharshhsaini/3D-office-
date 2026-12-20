import { z } from "zod";

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const HTTP_RE = /^https?:\/\/\S+$/i;

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(320)
  .refine((v) => EMAIL_RE.test(v), "Enter a valid email address");

export const passwordSchema = z
  .string()
  .min(8, "Use at least 8 characters")
  .max(72, "Use at most 72 characters");

export const avatarGenderSchema = z.enum(["male", "female"], { message: "Choose male or female" });

export const signUpSchema = z.object({
  fullName: z.string().trim().min(2, "Enter your full name").max(120),
  email: emailSchema,
  password: passwordSchema,
  // picks the look of their 3D avatar in the office
  avatarGender: avatarGenderSchema,
});

export const seatChoiceSchema = z.object({
  seat_id: z.string().regex(/^[a-z0-9-]{1,40}$/, "Pick a seat on the map"),
  avatar_gender: avatarGenderSchema,
});

export const signInSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Enter your password"),
});

export const httpUrl = z
  .string()
  .trim()
  .max(2000)
  .refine((v) => HTTP_RE.test(v), "Links must start with https:// (or http://)");

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep this under ${max} characters`)
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional();

/** Comma or newline separated list -> trimmed, unique, non-empty entries */
export const listFromText = (maxItems: number, maxLen: number) =>
  z
    .string()
    .optional()
    .transform((v) =>
      [...new Set((v ?? "").split(/[,\n]/).map((s) => s.trim()).filter(Boolean))],
    )
    .pipe(z.array(z.string().max(maxLen, `Each entry must be under ${maxLen} characters`)).max(maxItems, `At most ${maxItems} entries`));

export const ownProfileSchema = z.object({
  full_name: z.string().trim().min(2, "Enter your full name").max(120),
  avatar_gender: avatarGenderSchema.nullable(),
  bio: optionalText(2000),
  responsibilities: listFromText(30, 200),
});

/** What a new joiner tells us right after sign-up. */
export const onboardingSchema = z.object({
  job_title: z.string().trim().min(2, "Enter your role").max(120),
  manager_id: z.union([z.literal(""), z.uuid("Pick your manager from the list")]).transform((v) => v || null),
  responsibilities: listFromText(30, 200).refine((l) => l.length > 0, "Add at least one responsibility"),
  bio: optionalText(2000),
});

export const privateProfileSchema = z.object({
  personal_email: z
    .string()
    .trim()
    .max(320)
    .refine((v) => v === "" || EMAIL_RE.test(v), "Enter a valid email address")
    .transform((v) => (v === "" ? null : v.toLowerCase())),
  phone: optionalText(40),
  emergency_contact_name: optionalText(120),
  emergency_contact_phone: optionalText(40),
  address: optionalText(500),
});

const uuid = z.string().uuid();
const optionalUuid = z
  .string()
  .optional()
  .transform((v) => (v ? v : null))
  .pipe(uuid.nullable());
const optionalDate = z
  .string()
  .optional()
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || /^\d{4}-\d{2}-\d{2}$/.test(v), "Use a valid date");

export const adminProfileSchema = z.object({
  job_title: optionalText(120),
  department_id: optionalUuid,
  manager_id: optionalUuid,
  date_of_joining: optionalDate,
  role: z.enum(["employee", "admin"]),
  status: z.enum(["pending", "active", "suspended"]),
  responsibilities: listFromText(30, 200),
});

export const taskSchema = z.object({
  id: z.string().uuid().optional().or(z.literal("")),
  title: z.string().trim().min(1, "Give the task a title").max(200),
  description: z.string().trim().max(4000).optional().default(""),
  project_id: z.string().uuid().optional().or(z.literal("")),
  status: z.enum(["not_started", "in_progress", "completed", "blocked"]),
  minutes_spent: z
    .union([z.number().int().min(0).max(1440), z.literal(""), z.null()])
    .optional()
    .transform((v) => (v === "" || v == null ? null : v)),
  deliverable_url: z
    .string()
    .trim()
    .max(2000)
    .optional()
    .default("")
    .refine((v) => v === "" || HTTP_RE.test(v), "Deliverable links must start with https://"),
});

export const reportSchema = z.object({
  report_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date"),
  overall_status: z.enum(["on_track", "needs_attention", "blocked", "day_off"]),
  summary: z.string().trim().max(5000, "Keep the summary under 5000 characters").default(""),
  blockers: z.string().trim().max(4000).default(""),
  plan_tomorrow: z.string().trim().max(4000).default(""),
  links: z.array(httpUrl).max(20, "At most 20 links").default([]),
  tasks: z.array(taskSchema).max(30, "At most 30 tasks per report").default([]),
  submit: z.boolean(),
});
export type ReportInput = z.input<typeof reportSchema>;

export const projectSchema = z
  .object({
    name: z.string().trim().min(1, "Name the project").max(120),
    description: optionalText(4000),
    department_id: optionalUuid,
    owner_id: optionalUuid,
    status: z.enum(["planned", "active", "on_hold", "completed", "archived"]),
    start_date: optionalDate,
    deadline: optionalDate,
  })
  .refine((p) => !p.deadline || !p.start_date || p.deadline >= p.start_date, {
    message: "The deadline must be after the start date",
    path: ["deadline"],
  });

export const departmentSchema = z.object({
  name: z.string().trim().min(1, "Name the department").max(80),
  description: optionalText(500),
  color: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v ? v : null))
    .refine((v) => v === null || /^#[0-9a-fA-F]{6}$/.test(v), "Use a hex colour like #5ee6c8"),
  sort_order: z.coerce.number().int().min(-1000).max(1000).default(0),
});

export const invitationSchema = z.object({
  email: emailSchema,
  role: z.enum(["employee", "admin"]),
  department_id: optionalUuid,
  job_title: optionalText(120),
});

export const settingsSchema = z.object({
  company_name: z.string().trim().min(1).max(120),
  allowed_email_domains: listFromText(20, 253).pipe(
    z.array(z.string().regex(/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i, "Enter domains like spacewire.tech")),
  ),
  timezone: z.string().trim().min(1).max(64),
  report_visibility: z.enum(["admins_only", "all_employees"]),
  report_edit_window_hours: z.coerce.number().int().min(0).max(168),
  report_backfill_days: z.coerce.number().int().min(0).max(60),
});

const coord = z.coerce.number().finite().min(-10000).max(10000);
export const avatarSchema = z.object({
  employee_id: uuid,
  // empty = no model yet: the office shows a labelled placeholder
  model_url: z
    .string()
    .trim()
    .max(1000)
    .refine((v) => v === "" || v.startsWith("/") || HTTP_RE.test(v), "Use a path like /avatars/name.glb or an https:// URL")
    .transform((v) => (v === "" ? null : v)),
  animation: optionalText(80),
  seat_id: optionalText(40),
  position_x: coord,
  position_y: coord,
  position_z: coord,
  rotation_x_deg: z.coerce.number().min(-360).max(360),
  rotation_y_deg: z.coerce.number().min(-360).max(360),
  rotation_z_deg: z.coerce.number().min(-360).max(360),
  scale: z.coerce.number().gt(0).max(100),
  enabled: z.boolean(),
  notes: optionalText(500),
});

export function fieldErrors(error: z.ZodError): Record<string, string[] | undefined> {
  return z.flattenError(error).fieldErrors as Record<string, string[] | undefined>;
}
