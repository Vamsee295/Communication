export type ChatThemeId =
  | "default"
  | "midnight"
  | "ocean"
  | "lavender"
  | "sunset"
  | "forest"
  | "minimal";

export type ChatWallpaperId = "doodle" | "plain" | "dots" | "grid" | "constellation" | "geometry";

export interface ChatThemeConfig {
  id: ChatThemeId;
  name: string;
  accentColor: string;
  /** Overrides the default outgoing bubble colour. Text colour never changes. */
  bubbleClass: string;
}

export interface ChatAppearanceSettings {
  themeId: ChatThemeId;
  wallpaperId: ChatWallpaperId;
  wallpaperOpacity: number; // 0.0 to 1.0
}

export const CHAT_THEMES: Record<ChatThemeId, ChatThemeConfig> = {
  default: {
    id: "default",
    name: "Ghostline Green",
    accentColor: "#008069",
    bubbleClass: "",
  },
  midnight: {
    id: "midnight",
    name: "Blue",
    accentColor: "#1f6fb2",
    bubbleClass: "[--out:#d8eafc] dark:[--out:#123f66]",
  },
  ocean: {
    id: "ocean",
    name: "Teal",
    accentColor: "#0b8793",
    bubbleClass: "[--out:#d2f1f4] dark:[--out:#0c4a52]",
  },
  lavender: {
    id: "lavender",
    name: "Lavender",
    accentColor: "#7a4fb5",
    bubbleClass: "[--out:#e9defa] dark:[--out:#43306a]",
  },
  sunset: {
    id: "sunset",
    name: "Rose",
    accentColor: "#c04468",
    bubbleClass: "[--out:#fde0e7] dark:[--out:#662a3d]",
  },
  forest: {
    id: "forest",
    name: "Lime",
    accentColor: "#5b8c1f",
    bubbleClass: "[--out:#e6f4cf] dark:[--out:#36511a]",
  },
  minimal: {
    id: "minimal",
    name: "Grey",
    accentColor: "#5b6b75",
    bubbleClass: "[--out:#dcdcdc] dark:[--out:#3d3d3d]",
  },
};

export const CHAT_WALLPAPERS: Record<ChatWallpaperId, { name: string; patternCss: string }> = {
  // Drawn by the .chat-doodle class rather than a gradient.
  doodle: {
    name: "Doodles",
    patternCss: "none",
  },
  plain: {
    name: "Plain",
    patternCss: "none",
  },
  dots: {
    name: "Dots",
    patternCss: "radial-gradient(currentColor 1px, transparent 1px)",
  },
  grid: {
    name: "Grid",
    patternCss:
      "linear-gradient(to right, currentColor 1px, transparent 1px), linear-gradient(to bottom, currentColor 1px, transparent 1px)",
  },
  constellation: {
    name: "Constellation",
    patternCss: "radial-gradient(currentColor 1.5px, transparent 1.5px)",
  },
  geometry: {
    name: "Geometric",
    patternCss: "repeating-linear-gradient(45deg, currentColor, currentColor 1px, transparent 0, transparent 20px)",
  },
};

const THEME_STORAGE_KEY_PREFIX = "ghostline_theme_";
const memoryThemeStore = new Map<string, ChatAppearanceSettings>();

export function getConversationAppearance(conversationId: string): ChatAppearanceSettings {
  if (memoryThemeStore.has(conversationId)) {
    return memoryThemeStore.get(conversationId)!;
  }
  try {
    if (typeof localStorage !== "undefined") {
      const raw = localStorage.getItem(`${THEME_STORAGE_KEY_PREFIX}${conversationId}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        memoryThemeStore.set(conversationId, parsed);
        return parsed;
      }
    }
  } catch {}
  return { themeId: "default", wallpaperId: "plain", wallpaperOpacity: 0.08 };
}

export function saveConversationAppearance(conversationId: string, settings: ChatAppearanceSettings): void {
  memoryThemeStore.set(conversationId, settings);
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(`${THEME_STORAGE_KEY_PREFIX}${conversationId}`, JSON.stringify(settings));
    }
  } catch {}
}
