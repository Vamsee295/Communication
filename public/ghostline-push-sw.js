/* Ghostline's single Web Push service worker. No application data is cached. */
self.addEventListener("push", (event) => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch { /* generic notification is intentional */ }
  const conversationId = typeof payload.conversationId === "string" ? payload.conversationId : null;
  const senderName = typeof payload.senderName === "string" ? payload.senderName : null;
  const groupName = typeof payload.groupName === "string" ? payload.groupName : null;
  const notificationId = typeof payload.notificationId === "string" ? payload.notificationId : "unknown";
  
  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      let isFocused = false;
      for (const client of windows) {
        if (client.focused && conversationId && client.url.includes(`/chats/${conversationId}`)) {
          isFocused = true;
          break;
        }
      }
      
      if (isFocused) {
        // App is already open and focused on this conversation
        return Promise.resolve();
      }

      // The server has already followed what this person wants shown.
      const title = groupName ? groupName : (senderName ? senderName : (payload.title || "Ghostline"));
      const body = payload.body || "New message";

      return self.registration.showNotification(title, {
        body: body,
        icon: "/icon-192.png",
        badge: "/badge-96.png",
        tag: `ghostline-message-${notificationId}`,
        silent: payload.silent === true,
        data: { conversationId, path: typeof payload.path === "string" && payload.path.startsWith("/") && !payload.path.startsWith("//") ? payload.path : null },
      });
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const conversationId = event.notification.data?.conversationId;
  const target = conversationId ? `/chats/${encodeURIComponent(conversationId)}` : (event.notification.data?.path || "/");
  event.waitUntil(clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
    // Look for an existing window to focus
    for (const client of windows) {
      if (client.url.includes(target) && "focus" in client) {
        return client.focus();
      }
    }
    if (windows.length > 0 && "focus" in windows[0]) {
      return windows[0].focus().then(() => windows[0].navigate(target));
    }
    return clients.openWindow(target);
  }));
});
