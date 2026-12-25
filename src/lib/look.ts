import type { Preferences } from "@/lib/preferences";

export const LOOK_KEY = "gl-preferences";

/** Colours, sizes and motion, as attributes on <html>. styles.css does the rest. */
export function applyLook(p: Pick<Preferences, "accent" | "text_size" | "compact" | "reduce_motion" | "high_contrast">) {
  const { dataset } = document.documentElement;
  dataset.accent = p.accent;
  dataset.text = p.text_size;
  dataset.density = p.compact ? "compact" : "comfortable";
  dataset.motion = p.reduce_motion ? "reduced" : "full";
  dataset.contrast = p.high_contrast ? "high" : "normal";
}

/** The same, before anything is drawn. */
export const LOOK_BOOT_SCRIPT = `try{var p=JSON.parse(localStorage.getItem("${LOOK_KEY}"));if(p){var d=document.documentElement.dataset;d.accent=p.accent;d.text=p.text_size;d.density=p.compact?"compact":"comfortable";d.motion=p.reduce_motion?"reduced":"full";d.contrast=p.high_contrast?"high":"normal"}}catch(e){}`;
