import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { getVapidPublicKey, savePushSubscription, removePushSubscription } from "@/lib/chat.functions";

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const clean = base64String.trim();
  const padding = "=".repeat((4 - (clean.length % 4)) % 4);
  const base64 = (clean + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function areKeyBuffersEqual(buf1: ArrayBuffer | null | undefined, arr2: Uint8Array): boolean {
  if (!buf1) return false;
  const arr1 = new Uint8Array(buf1);
  if (arr1.length !== arr2.length) return false;
  for (let i = 0; i < arr1.length; i++) {
    if (arr1[i] !== arr2[i]) return false;
  }
  return true;
}

/** Whether this browser gets notifications at all. What's in them is chosen per account. */
export function WebPushToggle() {
  const fetchVapidKey = useServerFn(getVapidPublicKey);
  const saveSub = useServerFn(savePushSubscription);
  const removeSub = useServerFn(removePushSubscription);

  const [supported, setSupported] = useState(true);
  const [permission, setPermission] = useState<NotificationPermission>("default");
  const [subscribed, setSubscribed] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator) || !("PushManager" in window)) {
      setSupported(false);
      return;
    }
    setPermission(Notification.permission);
    navigator.serviceWorker.getRegistration("/ghostline-push-sw.js").then((reg) => {
      if (reg) {
        reg.pushManager.getSubscription().then((sub) => {
          setSubscribed(!!sub);
        });
      }
    });
  }, []);

  const enablePush = async () => {
    setLoading(true);
    try {
      if (!supported) throw new Error("Push notifications are not supported in this browser");
      if (window.isSecureContext === false) {
        throw new Error("Push notifications require a secure (HTTPS) connection");
      }
      
      const perm = await Notification.requestPermission();
      setPermission(perm);
      if (perm !== "granted") {
        throw new Error("Notifications are blocked for Ghostline. Allow notifications in your browser settings and try again.");
      }

      const reg = await navigator.serviceWorker.register("/ghostline-push-sw.js", { scope: "/" });
      await navigator.serviceWorker.ready;

      const { public_key } = await fetchVapidKey();
      if (!public_key) {
        throw new Error("Push notifications are temporarily unavailable.");
      }
      const applicationServerKey = urlBase64ToUint8Array(public_key);

      // Check existing subscription
      const existingSub = await reg.pushManager.getSubscription();
      let sub = existingSub;

      const isSameKey = existingSub && areKeyBuffersEqual(existingSub.options?.applicationServerKey, applicationServerKey);

      if (!existingSub || !isSameKey) {
        if (existingSub) {
          try {
            await existingSub.unsubscribe();
          } catch (unsubErr) {
            console.warn("[WebPush] Stale subscription unsubscribe ignored:", unsubErr);
          }
        }
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: applicationServerKey as unknown as BufferSource,
        });
      }

      if (!sub) {
        throw new Error("Ghostline couldn't register this device for notifications. Please try again.");
      }

      const json = sub.toJSON();
      if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
        throw new Error("Invalid push subscription format from browser");
      }

      await saveSub({
        data: {
          endpoint: json.endpoint,
          p256dh: json.keys.p256dh,
          auth: json.keys.auth,
          user_agent: navigator.userAgent.slice(0, 500),
        },
      });

      setSubscribed(true);
      toast.success("Notifications turned on");
    } catch (err: unknown) {
      const error = err instanceof Error ? err : new Error(String(err));
      const errName = error.name;
      const errMsg = error.message.toLowerCase();

      console.error("[WebPush] Registration failed:", error);

      if (errName === "NotAllowedError" || errMsg.includes("permission") || errMsg.includes("blocked")) {
        toast.error("Notifications are blocked. Allow them in browser settings.");
      } else if (errMsg.includes("not configured") || errMsg.includes("unavailable") || errMsg.includes("vapid")) {
        toast.error("Push notifications are temporarily unavailable.");
      } else if (errName === "AbortError" || errMsg.includes("push service error")) {
        toast.error("Ghostline couldn't register this device for notifications. If using Brave, enable 'Google Services for push' in browser settings.");
      } else if (errName === "InvalidAccessError" || errName === "InvalidCharacterError") {
        toast.error("Ghostline encountered an invalid key format. Please try again.");
      } else if (errMsg.includes("network") || errMsg.includes("fetch") || errMsg.includes("connect")) {
        toast.error("Couldn't connect to the notification service. Please try again.");
      } else if (errMsg.includes("service worker") || errMsg.includes("serviceworker")) {
        toast.error("Ghostline couldn't start its notification service. Please reload and try again.");
      } else {
        toast.error(error.message || "Ghostline couldn't register this device for notifications. Please try again.");
      }
    } finally {
      setLoading(false);
    }
  };

  const disablePush = async () => {
    setLoading(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration("/ghostline-push-sw.js");
      if (reg) {
        const sub = await reg.pushManager.getSubscription();
        if (sub) {
          const endpoint = sub.endpoint;
          await sub.unsubscribe().catch(() => {});
          await removeSub({ data: { endpoint } }).catch(() => {});
        }
      }
      setSubscribed(false);
      toast.success("Notifications turned off");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not disable push");
    } finally {
      setLoading(false);
    }
  };

  const blocked = permission === "denied";
  const hint = !supported
    ? "Not supported in this browser"
    : blocked
      ? "Blocked. Allow notifications for this site in your browser settings"
      : "Get alerts when Ghostline is closed";

  return (
    <button
      role="switch"
      aria-checked={subscribed}
      onClick={subscribed ? disablePush : enablePush}
      disabled={loading || !supported || blocked}
      className="flex min-h-14 w-full items-center gap-4 py-3 text-left"
    >
      <span className="min-w-0 flex-1">
        <span className="block text-base">Notifications on this device</span>
        <span className="mt-0.5 block text-sm text-muted-foreground">{hint}</span>
      </span>
      {loading ? (
        <Loader2 className="h-5 w-5 shrink-0 animate-spin text-muted-foreground" />
      ) : (
        <span
          aria-hidden
          className={[
            "h-7 w-12 shrink-0 rounded-full p-0.5 transition-colors",
            subscribed ? "bg-primary" : "bg-foreground/20",
            !supported || blocked ? "opacity-40" : "",
          ].join(" ")}
        >
          <span className={`block h-6 w-6 rounded-full bg-white shadow-sm transition-transform ${subscribed ? "translate-x-5" : ""}`} />
        </span>
      )}
    </button>
  );
}
