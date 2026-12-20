/** Turns Supabase/Postgres errors into messages that are safe and useful to show. */
export function friendlyError(error: { message?: string; code?: string } | null | undefined, fallback = "Something went wrong. Please try again."): string {
  if (!error) return fallback;
  const message = error.message ?? "";
  if (error.code === "23505") return "That already exists.";
  if (/row-level security|permission denied/i.test(message)) return "You don't have permission to do that.";
  if (/check constraint/i.test(message)) return "Some values are not valid. Check links (they must start with https://) and text lengths.";
  if (/violates foreign key/i.test(message)) return "A linked record no longer exists. Refresh and try again.";
  // messages raised by our own database guards are written for people
  if (error.code === "42501" || error.code === "22023") return message;
  if (/locked|future|older than|cannot|only|required/i.test(message) && message.length < 200) return message;
  return fallback;
}
