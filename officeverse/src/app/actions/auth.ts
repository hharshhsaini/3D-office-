"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { emailSchema, fieldErrors, passwordSchema, signInSchema, signUpSchema } from "@/lib/validation";
import { landingPath } from "@/lib/landing";
import { safeNext, siteUrl } from "@/lib/site";
import type { FormState } from "@/components/ui/form-message";

export async function signIn(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = signInSchema.safeParse({ email: formData.get("email"), password: formData.get("password") });
  if (!parsed.success) return { ok: false, message: "Check the highlighted fields.", fieldErrors: fieldErrors(parsed.error) };

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) {
    if (/confirm/i.test(error.message)) return { ok: false, message: "Confirm your email first: open the link we sent you." };
    return { ok: false, message: "Email or password is incorrect." };
  }
  const { data: profile } = await supabase.from("profiles").select("role, status, job_title").eq("id", data.user.id).maybeSingle();
  const landing = landingPath(profile);
  // a link that sent them to sign in wins (unless they still have to finish joining); otherwise
  // founders start in the 3D office
  const next = safeNext(formData.get("next"), landing);
  redirect(landing === "/welcome" || next === "/dashboard" || next === "/" ? landing : next);
}

export async function signUp(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = signUpSchema.safeParse({
    fullName: formData.get("fullName"),
    email: formData.get("email"),
    password: formData.get("password"),
    avatarGender: formData.get("avatarGender"),
  });
  if (!parsed.success) return { ok: false, message: "Check the highlighted fields.", fieldErrors: fieldErrors(parsed.error) };

  const supabase = await createClient();
  const { data: allowed, error: checkError } = await supabase.rpc("signup_email_allowed", { p_email: parsed.data.email });
  if (checkError) return { ok: false, message: "Sign-up is not available right now. Please try again later." };
  if (!allowed) {
    return { ok: false, message: "Use your company email address to sign up.", fieldErrors: { email: ["Not a company email address"] } };
  }

  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      data: { full_name: parsed.data.fullName, avatar_gender: parsed.data.avatarGender },
      emailRedirectTo: `${await siteUrl()}/auth/callback?next=/welcome`,
    },
  });
  if (error) {
    if (/already registered/i.test(error.message)) return { ok: false, message: "An account with this email already exists. Sign in instead." };
    if (/password/i.test(error.message)) return { ok: false, message: error.message };
    return { ok: false, message: "Could not create the account. Please try again." };
  }
  // with email confirmation turned off Supabase signs the user in straight away
  if (data.session) redirect("/welcome");
  return {
    ok: true,
    message: "Check your inbox: confirm your email, then a founder/admin approves your access (invited emails are approved automatically).",
  };
}

export async function requestPasswordReset(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = emailSchema.safeParse(formData.get("email"));
  if (!parsed.success) return { ok: false, message: "Enter a valid email address.", fieldErrors: { email: ["Enter a valid email address"] } };
  const supabase = await createClient();
  await supabase.auth.resetPasswordForEmail(parsed.data, {
    redirectTo: `${await siteUrl()}/auth/callback?next=/update-password`,
  });
  // same answer whether or not the account exists
  return { ok: true, message: "If an account exists for that email, a reset link is on its way." };
}

export async function updatePassword(_prev: FormState, formData: FormData): Promise<FormState> {
  const password = passwordSchema.safeParse(formData.get("password"));
  if (!password.success) return { ok: false, message: "Choose a stronger password.", fieldErrors: { password: password.error.issues.map((i) => i.message) } };
  if (formData.get("password") !== formData.get("confirm")) {
    return { ok: false, message: "The passwords do not match.", fieldErrors: { confirm: ["Does not match"] } };
  }
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) return { ok: false, message: "Your reset link has expired. Request a new one." };
  const { error } = await supabase.auth.updateUser({ password: password.data });
  if (error) return { ok: false, message: error.message.length < 160 ? error.message : "Could not update the password." };
  redirect("/");
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
