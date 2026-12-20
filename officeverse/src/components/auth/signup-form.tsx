"use client";

import { useActionState } from "react";
import { signUp } from "@/app/actions/auth";
import { AvatarGenderChoice } from "@/components/profile/avatar-gender-choice";
import { Field, Input } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import { SubmitButton } from "@/components/ui/submit-button";

export function SignupForm() {
  const [state, action] = useActionState(signUp, null);
  if (state?.ok) return <FormMessage state={state} />;
  return (
    <form action={action} className="space-y-4" noValidate>
      <Field label="Full name" htmlFor="fullName" error={state?.fieldErrors?.fullName}>
        <Input id="fullName" name="fullName" autoComplete="name" required />
      </Field>
      <Field label="Work email" htmlFor="email" error={state?.fieldErrors?.email} hint="Use your @bhaktilok.app email address.">
        <Input id="email" name="email" type="email" autoComplete="email" required placeholder="name@bhaktilok.app" />
      </Field>
      <Field label="Password" htmlFor="password" error={state?.fieldErrors?.password} hint="At least 8 characters.">
        <Input id="password" name="password" type="password" autoComplete="new-password" required minLength={8} />
      </Field>
      <fieldset>
        <legend className="mb-1.5 text-sm font-medium text-ink-200">Your avatar in the 3D office</legend>
        <AvatarGenderChoice name="avatarGender" />
        {state?.fieldErrors?.avatarGender ? <p className="mt-1 text-xs text-bad">{state.fieldErrors.avatarGender[0]}</p> : null}
      </fieldset>
      <FormMessage state={state} />
      <SubmitButton className="w-full" pendingLabel="Creating account…">
        Create account
      </SubmitButton>
    </form>
  );
}
