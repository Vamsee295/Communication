import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { ChevronDown, ChevronUp, Copy, Forward, Search, Star, Trash2, X } from "lucide-react";
import type { Say } from "@/components/chat/conversation/use-notice";
import { IconButton } from "@/components/ui/button";
import { searchMessagesInConversation } from "@/lib/sealed-messages";

const BAR = "relative z-20 flex items-center gap-2 border-b border-border bg-card px-3 py-2";

/** Finds messages in this chat and steps through them. */
export function SearchBar({
  conversationId,
  say,
  onHit,
  onClose,
}: {
  conversationId: string;
  say: Say;
  /** The result being looked at, or undefined when there is none. */
  onHit: (id: string | undefined) => void;
  onClose: () => void;
}) {
  const search = useServerFn(searchMessagesInConversation);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<string[]>([]);
  const [at, setAt] = useState(0);

  const go = (ids: string[], index: number) => {
    setHits(ids);
    setAt(index);
    onHit(ids[index]);
  };
  const run = async () => {
    if (!q.trim()) return go([], 0);
    try {
      const found = await search({ data: { conversation_id: conversationId, q } });
      go(found.map((m) => m.id), 0);
      if (found.length === 0) say("No matches");
    } catch {
      say("Search failed");
    }
  };
  const step = (by: number) => hits.length > 0 && go(hits, (at + by + hits.length) % hits.length);

  return (
    <div className={BAR}>
      <Search className="h-4 w-4 text-muted-foreground" />
      <input
        autoFocus
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") void run();
          if (e.key === "Escape") onClose();
        }}
        placeholder="Search in chat"
        aria-label="Search in chat"
        className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground sm:text-sm"
      />
      {hits.length > 0 && (
        <span className="text-xs tabular-nums text-muted-foreground">
          {at + 1}/{hits.length}
        </span>
      )}
      <IconButton size="sm" label="Previous" onClick={() => step(-1)}>
        <ChevronUp className="h-4 w-4" />
      </IconButton>
      <IconButton size="sm" label="Next" onClick={() => step(1)}>
        <ChevronDown className="h-4 w-4" />
      </IconButton>
      <IconButton size="sm" label="Close" onClick={onClose}>
        <X className="h-4 w-4" />
      </IconButton>
    </div>
  );
}

/** Sits under the header while messages are selected. */
export function SelectionBar({
  count,
  onForward,
  onStar,
  onCopy,
  onDelete,
  onClose,
}: {
  count: number;
  onForward: () => void;
  onStar: () => void;
  onCopy: () => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  return (
    <div className={BAR}>
      <IconButton size="sm" label="Cancel selection" onClick={onClose}>
        <X className="h-4 w-4" />
      </IconButton>
      <p className="flex-1 text-sm font-semibold">{count} selected</p>
      <IconButton size="sm" label="Forward" onClick={onForward}>
        <Forward className="h-4 w-4" />
      </IconButton>
      <IconButton size="sm" label="Star" onClick={onStar}>
        <Star className="h-4 w-4" />
      </IconButton>
      <IconButton size="sm" label="Copy" onClick={onCopy}>
        <Copy className="h-4 w-4" />
      </IconButton>
      <IconButton size="sm" tone="danger" label="Delete" onClick={onDelete}>
        <Trash2 className="h-4 w-4" />
      </IconButton>
    </div>
  );
}
