import { Check, CheckCheck } from "lucide-react";

/** One = sent, two grey = delivered, two blue = read. */
export function Ticks({
  receipt,
  readClass = "text-tick",
}: {
  receipt?: { delivered_at?: string | null; read_at?: string | null } | null;
  readClass?: string;
}) {
  if (receipt?.read_at) return <CheckCheck aria-label="Read" className={`h-4 w-4 shrink-0 ${readClass}`} />;
  if (receipt?.delivered_at) return <CheckCheck aria-label="Delivered" className="h-4 w-4 shrink-0" />;
  return <Check aria-label="Sent" className="h-4 w-4 shrink-0" />;
}
