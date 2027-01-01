/**
 * `?replay` opens the list of saved replays, `?replay=<name>` one of them, `&event=<number>` at one of its events; `?replays` and
 * `?replays=<name>` do the same with a player's own (::replays). The page plays recordings only: nobody logs in.
 */
export function replayRequested(): boolean {
    if (typeof window === "undefined") return false;
    const params = new URLSearchParams(window.location?.search ?? "");
    return params.has("replay") || params.has("replays");
}

/** The page shows what one player recorded, with the key from ::replays. */
export function ownReplays(): boolean {
    return new URLSearchParams(window.location.search).has("replays");
}

export function requestedReplay(): string | undefined {
    const params = new URLSearchParams(window.location.search);
    return params.get("replays") || params.get("replay") || undefined;
}

export function requestedEvent(): number | undefined {
    return Number(new URLSearchParams(window.location.search).get("event")) || undefined;
}

export function replayUrl(name?: string, event?: number): string {
    const page = ownReplays() ? "replays" : "replay";
    const params = new URLSearchParams(window.location.search);
    params.delete("replay");
    params.delete("replays");
    params.delete("event");
    const others = params.toString();
    return `${window.location.pathname}?${page}${name ? `=${encodeURIComponent(name)}` : ""}${event ? `&event=${event}` : ""}${others ? `&${others}` : ""}`;
}
