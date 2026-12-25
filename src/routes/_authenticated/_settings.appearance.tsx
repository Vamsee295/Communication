import { createFileRoute } from "@tanstack/react-router";
import { PageFrame } from "@/components/app-shell";
import { Choice, Group, Line, SaveStatus, Toggle } from "@/components/settings/controls";
import { ThemePicker } from "@/components/settings/theme-picker";
import { choose, usePreferences } from "@/lib/my-preferences";

export const Route = createFileRoute("/_authenticated/_settings/appearance")({
  head: () => ({ meta: [{ title: "Appearance · Ghostline" }] }),
  component: AppearancePage,
});

const ACCENTS = [
  ["green", "Green", "#008069"],
  ["blue", "Blue", "#1a66c2"],
  ["purple", "Purple", "#7442c8"],
  ["rose", "Rose", "#c2255c"],
] as const;

function AppearancePage() {
  const { accent } = usePreferences();
  return (
    <PageFrame title="Appearance" back="/settings" actions={<SaveStatus />}>
      <Group title="Theme">
        <div>
          <ThemePicker />
        </div>
        <Line label="Colour">
          <div role="radiogroup" aria-label="Colour" className="flex gap-3">
            {ACCENTS.map(([id, name, colour]) => (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={accent === id}
                aria-label={name}
                title={name}
                onClick={() => void choose({ accent: id })}
                className={`tap h-8 w-8 rounded-full ring-offset-2 ring-offset-background ${accent === id ? "ring-2 ring-foreground" : ""}`}
                style={{ background: colour }}
              />
            ))}
          </div>
        </Line>
      </Group>
      <Group title="Reading">
        <Choice
          name="text_size"
          label="Text size"
          options={[
            ["small", "Small"],
            ["medium", "Medium"],
            ["large", "Large"],
          ]}
        />
        <Toggle name="compact" label="Compact" hint="Fit more messages and chats on the screen" />
        <Toggle name="high_contrast" label="High contrast" hint="Stronger lines and text, no see-through panels" />
        <Toggle name="reduce_motion" label="Reduce motion" hint="Always on if your device asks for it" />
      </Group>
      <p className="mt-6 max-w-lg text-sm text-muted-foreground">
        Wallpaper and bubble colours are chosen for each chat, from the + button beside its message box.
      </p>
    </PageFrame>
  );
}
