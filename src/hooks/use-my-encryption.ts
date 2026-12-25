import { useQuery } from "@tanstack/react-query";
import { loadMyEncryption } from "@/lib/my-encryption";

/** My recovery key and devices. `on` is false while encrypted messages are switched off. */
export const useMyEncryption = () => useQuery({ queryKey: ["my-encryption"], queryFn: loadMyEncryption, staleTime: 60_000 });
