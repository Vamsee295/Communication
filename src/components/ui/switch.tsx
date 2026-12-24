import * as Radix from "@radix-ui/react-switch";

export function Switch({
  label,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <Radix.Root
      aria-label={label}
      checked={checked}
      onCheckedChange={onChange}
      disabled={disabled}
      className="tap h-7 w-12 shrink-0 rounded-full bg-foreground/20 p-0.5 transition-colors disabled:opacity-40 data-[state=checked]:bg-primary"
    >
      <Radix.Thumb className="block h-6 w-6 rounded-full bg-white shadow-sm transition-transform data-[state=checked]:translate-x-5" />
    </Radix.Root>
  );
}
