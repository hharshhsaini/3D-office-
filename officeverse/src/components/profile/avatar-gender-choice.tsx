import type { AvatarGender } from "@/lib/database.types";

const OPTIONS: { value: AvatarGender; label: string }[] = [
  { value: "male", label: "Male" },
  { value: "female", label: "Female" },
];

/** Male / female choice for the person's 3D avatar (the outfit is picked for them). */
export function AvatarGenderChoice({ name, defaultValue, required = true }: { name: string; defaultValue?: AvatarGender | null; required?: boolean }) {
  return (
    <div className="grid grid-cols-2 gap-2">
      {OPTIONS.map((o) => (
        <label
          key={o.value}
          className="flex cursor-pointer items-center gap-2 rounded-lg border border-ink-700 bg-ink-850 px-3 py-2 text-sm text-ink-200 has-[:checked]:border-accent has-[:checked]:bg-accent/10 has-[:checked]:text-ink-50"
        >
          <input type="radio" name={name} value={o.value} defaultChecked={defaultValue === o.value} required={required} className="accent-[var(--color-accent)]" />
          {o.label}
        </label>
      ))}
    </div>
  );
}
