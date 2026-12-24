import { Button, IconButton } from "@/components/ui/button";
import { Dialog, DialogTitle } from "@/components/ui/dialog";
import { useState } from "react";
import { X, Palette, Check, Image as ImageIcon } from "lucide-react";
import {
  CHAT_THEMES,
  CHAT_WALLPAPERS,
  type ChatThemeId,
  type ChatWallpaperId,
  type ChatAppearanceSettings,
} from "@/lib/chat-themes";

interface ChatAppearanceModalProps {
  currentSettings?: ChatAppearanceSettings | null;
  onClose: () => void;
  onSave: (newSettings: ChatAppearanceSettings) => void;
}

export function ChatAppearanceModal({ currentSettings, onClose, onSave }: ChatAppearanceModalProps) {
  const [selectedTheme, setSelectedTheme] = useState<ChatThemeId>(currentSettings?.themeId ?? "default");
  const [selectedWallpaper, setSelectedWallpaper] = useState<ChatWallpaperId>(currentSettings?.wallpaperId ?? "plain");
  const [opacity, setOpacity] = useState<number>(currentSettings?.wallpaperOpacity ?? 0.08);

  const handleApply = () => {
    onSave({
      themeId: selectedTheme,
      wallpaperId: selectedWallpaper,
      wallpaperOpacity: opacity,
    });
    onClose();
  };

  return (
    <Dialog onClose={onClose} layout="sheet">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border/50 px-5 py-4">
          <div className="flex items-center gap-2">
            <div className="grid h-8 w-8 place-items-center rounded-xl bg-primary/10 text-primary">
              <Palette className="h-4 w-4" />
            </div>
            <div>
              <DialogTitle>Chat theme</DialogTitle>
              <p className="text-xs text-muted-foreground">Only you see this</p>
            </div>
          </div>
          <IconButton label="Close" size="sm"
            onClick={onClose}
          >
            <X className="h-4 w-4" />
          </IconButton>
        </div>

        <div className="max-h-[70vh] overflow-y-auto p-5 flex flex-col gap-5">
          {/* Themes list */}
          <div>
            <label className="text-[11px] font-semibold text-muted-foreground">
              Colour
            </label>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {Object.values(CHAT_THEMES).map((theme) => {
                const isSelected = selectedTheme === theme.id;
                return (
                  <button
                    key={theme.id}
                    type="button"
                    onClick={() => setSelectedTheme(theme.id)}
                    className={[
                      "flex items-center gap-2.5 rounded-2xl p-2.5 text-left border transition",
                      isSelected
                        ? "border-primary bg-primary/10 font-semibold shadow-sm"
                        : "border-border/60 hover:bg-muted/50 text-foreground",
                    ].join(" ")}
                  >
                    <span
                      className="h-4 w-4 rounded-full shadow shrink-0"
                      style={{ backgroundColor: theme.accentColor }}
                    />
                    <span className="text-xs truncate flex-1">{theme.name}</span>
                    {isSelected && <Check className="h-3.5 w-3.5 text-primary shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Wallpapers */}
          <div>
            <label className="text-[11px] font-semibold text-muted-foreground">
              Wallpaper
            </label>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {Object.entries(CHAT_WALLPAPERS).map(([id, wp]) => {
                const isSelected = selectedWallpaper === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setSelectedWallpaper(id as ChatWallpaperId)}
                    className={[
                      "flex flex-col items-center justify-center gap-1 rounded-2xl p-3 text-center border transition",
                      isSelected
                        ? "border-primary bg-primary/10 text-primary font-semibold"
                        : "border-border/60 hover:bg-muted/50 text-muted-foreground",
                    ].join(" ")}
                  >
                    <ImageIcon className="h-4 w-4" />
                    <span className="text-[11px] truncate w-full">{wp.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Wallpaper Opacity */}
          {selectedWallpaper !== "plain" && (
            <div>
              <div className="flex items-center justify-between text-[11px] font-semibold text-muted-foreground">
                <span>Strength</span>
                <span className="font-mono">{Math.round(opacity * 100)}%</span>
              </div>
              <input
                type="range"
                min="0.02"
                max="0.25"
                step="0.01"
                value={opacity}
                onChange={(e) => setOpacity(parseFloat(e.target.value))}
                className="mt-2 w-full accent-primary"
              />
            </div>
          )}

          {/* Live Preview Card */}
          <div>
            <label className="text-[11px] font-semibold text-muted-foreground">
              Preview
            </label>
            <div className="mt-2 flex flex-col gap-2 rounded-2xl bg-chat p-4">
              <div className="flex justify-start">
                <div className="bubble-in px-3 py-1.5 text-sm">
                  Hello! How does this look?
                </div>
              </div>
              <div className="flex justify-end">
                <div
                  className={[
                    "bubble-out px-3 py-1.5 text-sm",
                    CHAT_THEMES[selectedTheme].bubbleClass,
                  ].join(" ")}
                >
                  Looks good to me.
                </div>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-border/40">
            <Button variant="quiet"
              onClick={onClose}
            >
              Cancel
            </Button>
            <Button
              onClick={handleApply}
            >
              <Check className="h-3.5 w-3.5" /> Save
            </Button>
          </div>
        </div>
      </Dialog>
  );
}
