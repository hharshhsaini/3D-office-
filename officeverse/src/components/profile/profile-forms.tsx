"use client";

import { useActionState } from "react";
import { updateOwnProfile, updatePrivateProfile } from "@/app/actions/profile";
import { AvatarGenderChoice } from "@/components/profile/avatar-gender-choice";
import { Field, Input, Textarea } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import { SubmitButton } from "@/components/ui/submit-button";
import type { Profile, ProfilePrivate } from "@/lib/database.types";

export function OwnProfileForm({ profile }: { profile: Profile }) {
  const [state, action] = useActionState(updateOwnProfile, null);
  return (
    <form action={action} className="space-y-4">
      <Field label="Full name" htmlFor="full_name" error={state?.fieldErrors?.full_name}>
        <Input id="full_name" name="full_name" defaultValue={profile.full_name} required maxLength={120} />
      </Field>
      <fieldset>
        <legend className="mb-1.5 text-sm font-medium text-ink-200">Your avatar in the 3D office</legend>
        <AvatarGenderChoice name="avatar_gender" defaultValue={profile.avatar_gender} required={false} />
        {state?.fieldErrors?.avatar_gender ? <p className="mt-1 text-xs text-bad">{state.fieldErrors.avatar_gender[0]}</p> : null}
      </fieldset>
      <Field label="Responsibilities" htmlFor="responsibilities" error={state?.fieldErrors?.responsibilities} hint="One per line.">
        <Textarea id="responsibilities" name="responsibilities" defaultValue={profile.responsibilities.join("\n")} rows={4} />
      </Field>
      <Field label="Bio" htmlFor="bio" error={state?.fieldErrors?.bio} hint="Optional. A few lines about you, your skills and tools.">
        <Textarea id="bio" name="bio" defaultValue={profile.bio ?? ""} maxLength={2000} rows={3} />
      </Field>
      <FormMessage state={state} />
      <SubmitButton pendingLabel="Saving…">Save profile</SubmitButton>
    </form>
  );
}

export function PrivateDetailsForm({ details }: { details: ProfilePrivate | null }) {
  const [state, action] = useActionState(updatePrivateProfile, null);
  return (
    <form action={action} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Personal email" htmlFor="personal_email" error={state?.fieldErrors?.personal_email}>
          <Input id="personal_email" name="personal_email" type="email" defaultValue={details?.personal_email ?? ""} />
        </Field>
        <Field label="Phone" htmlFor="phone" error={state?.fieldErrors?.phone}>
          <Input id="phone" name="phone" type="tel" defaultValue={details?.phone ?? ""} />
        </Field>
        <Field label="Emergency contact" htmlFor="emergency_contact_name" error={state?.fieldErrors?.emergency_contact_name}>
          <Input id="emergency_contact_name" name="emergency_contact_name" defaultValue={details?.emergency_contact_name ?? ""} />
        </Field>
        <Field label="Emergency phone" htmlFor="emergency_contact_phone" error={state?.fieldErrors?.emergency_contact_phone}>
          <Input id="emergency_contact_phone" name="emergency_contact_phone" type="tel" defaultValue={details?.emergency_contact_phone ?? ""} />
        </Field>
      </div>
      <Field label="Address" htmlFor="address" error={state?.fieldErrors?.address}>
        <Textarea id="address" name="address" defaultValue={details?.address ?? ""} rows={2} />
      </Field>
      <FormMessage state={state} />
      <SubmitButton variant="secondary" pendingLabel="Saving…">
        Save private details
      </SubmitButton>
    </form>
  );
}
