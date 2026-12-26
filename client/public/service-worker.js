// Only shows notifications. Keep it without a "fetch" listener: with one that answered page loads alone,
// WebKit downloaded the scripts and WebAssembly again on every reload (7 to 11 MB).
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

// Plugin notifications (RuneLite's Notifier) of browsers that show none from a page.
self.addEventListener("message", (event) => {
    const { title, body } = event.data;
    event.waitUntil(self.registration.showNotification(title, { body, data: event.source.id }));
});

// A click brings the tab that notified forward, or another one of the game if that is gone.
self.addEventListener("notificationclick", (event) => {
    event.notification.close();
    event.waitUntil(
        self.clients
            .matchAll({ type: "window", includeUncontrolled: true })
            .then((windows) => {
                const scope = self.registration.scope;
                const open = windows.find((client) => client.id === event.notification.data)
                    ?? windows.find((client) => client.url.startsWith(scope) && "focus" in client);
                if (open) return open.focus();
                return self.clients.openWindow ? self.clients.openWindow(self.registration.scope) : undefined;
            })
            .catch(() => {}),
    );
});
