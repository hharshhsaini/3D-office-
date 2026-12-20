"use client";

import { useActionState } from "react";
import { completeOnboarding } from "@/app/actions/profile";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import { SubmitButton } from "@/components/ui/submit-button";

export function OnboardingForm({
  managers,
  defaultBio,
}: {
  managers: { id: string; full_name: string; job_title: string | null }[];
  defaultBio: string;
}) {
  const [state, action] = useActionState(completeOnboarding, null);
  return (
    <form action={action} className="space-y-4">
      <Field label="Your role" htmlFor="job_title" error={state?.fieldErrors?.job_title} hint="e.g. Video editor, Frontend developer, HR executive">
        <Input id="job_title" name="job_title" required maxLength={120} autoFocus />
      </Field>
      <Field label="Your manager" htmlFor="manager_id" error={state?.fieldErrors?.manager_id}>
        <Select id="manager_id" name="manager_id" defaultValue="">
          <option value="">Not sure yet</option>
          {managers.map((m) => (
            <option key={m.id} value={m.id}>
              {m.full_name || "Unnamed"}
              {m.job_title ? ` · ${m.job_title}` : ""}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Responsibilities" htmlFor="responsibilities" error={state?.fieldErrors?.responsibilities} hint="What you're responsible for, one per line.">
        <Textarea id="responsibilities" name="responsibilities" rows={4} required />
      </Field>
      <Field label="Bio" htmlFor="bio" error={state?.fieldErrors?.bio} hint="Optional. A few lines about you, your skills and tools.">
        <Textarea id="bio" name="bio" rows={3} maxLength={2000} defaultValue={defaultBio} />
      </Field>
      <FormMessage state={state} />
      <SubmitButton className="w-full" pendingLabel="Saving…">
        Continue
      </SubmitButton>
    </form>
  );
}
