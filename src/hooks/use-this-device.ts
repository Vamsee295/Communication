import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getDeviceKey, guessDeviceName } from "@/lib/device-key";
import { registerDevice, registerDeviceKeys } from "@/lib/devices.functions";
import { loadDeviceKeys } from "@/lib/e2ee/key-store";
import { publicKeysOf } from "@/lib/e2ee/keys";

/** Lists this browser under Devices, and gives the server its public keys. Safe to repeat: it runs on every start. */
export function useThisDevice(userId: string) {
  const register = useServerFn(registerDevice);
  const registerKeys = useServerFn(registerDeviceKeys);
  const qc = useQueryClient();
  useEffect(() => {
    const deviceKey = getDeviceKey(userId);
    const native = (window as { Capacitor?: { getPlatform?: () => string } }).Capacitor?.getPlatform?.();
    (async () => {
      const device = await register({
        data: { device_key: deviceKey, device_name: guessDeviceName(), platform: native || "web", user_agent: navigator.userAgent.slice(0, 500) },
      });
      const keys = await loadDeviceKeys(userId, deviceKey);
      await registerKeys({ data: await publicKeysOf(keys, userId, device.id) });
      void qc.invalidateQueries({ queryKey: ["my-encryption"] }); // it may have looked before we were listed
    })().catch((err) => {
      // Nothing depends on it yet, and the next start tries again.
      console.warn("[Ghostline] This device couldn't set up its keys:", err);
    });
  }, [userId, register, registerKeys, qc]);
}
