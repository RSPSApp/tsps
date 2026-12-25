import { getClientConfig } from "./config/clientEnv";

// The build writes process.env.* in as text; a browser has no `process` to ask for.
const serviceWorkerBase = (process.env.PUBLIC_URL ?? "").replace(/\/$/, "");
// The host caches JS for a year; change the URL when updating the worker.
const SERVICE_WORKER_URL = `${serviceWorkerBase}/service-worker.js?v=6`;

export function registerServiceWorker(): void {
    if (!getClientConfig().useServiceWorker) return;
    if (process.env.NODE_ENV !== "production") return;
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;

    window.addEventListener("load", () => {
        navigator.serviceWorker
            .register(SERVICE_WORKER_URL)
            .then((registration) => registration.update())
            .catch((err) => {
                console.warn("[sw] registration failed", err);
            });
    });
}

export function unregisterServiceWorker(): void {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.ready.then((registration) => registration.unregister()).catch(() => {});
}
