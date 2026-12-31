/** `?replay` opens the list of saved replays, `?replay=<name>` one of them, `&event=<number>` at one of its events. The page plays recordings only: nobody logs in. */
export function replayRequested(): boolean {
    return typeof window !== "undefined" && new URLSearchParams(window.location?.search ?? "").has("replay");
}

export function requestedReplay(): string | undefined {
    return new URLSearchParams(window.location.search).get("replay") || undefined;
}

export function requestedEvent(): number | undefined {
    return Number(new URLSearchParams(window.location.search).get("event")) || undefined;
}

export function replayUrl(name?: string, event?: number): string {
    const params = new URLSearchParams(window.location.search);
    params.delete("replay");
    params.delete("event");
    const others = params.toString();
    return `${window.location.pathname}?replay${name ? `=${encodeURIComponent(name)}` : ""}${event ? `&event=${event}` : ""}${others ? `&${others}` : ""}`;
}
