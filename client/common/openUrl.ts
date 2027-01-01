import { replayRequested } from "../replay/ReplayUrl";

/** Browser counterpart of native OPENURL; popup policy remains browser-owned. A relative address is a page of this client. */
export function openClientUrl(
    url: string,
    newWindow = true,
    open: (url: string, target: string, features: string) => unknown =
        (url, target, features) => window.open(url, target, features),
): boolean {
    // A recording opens no pages: nobody clicked, and its file can come from anyone.
    if (replayRequested()) return false;
    let parsed: URL;
    try { parsed = new URL(url, typeof window === "undefined" ? undefined : window.location?.href); } catch { return false; }
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
    open(parsed.href, newWindow ? "_blank" : "_self", "noopener,noreferrer");
    return true;
}
