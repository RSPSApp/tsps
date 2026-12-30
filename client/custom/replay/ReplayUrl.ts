/** `?replay` opens the list of saved replays, `?replay=<name>` one of them. The page plays recordings only: nobody logs in. */
export function replayRequested(): boolean {
    return typeof window !== "undefined" && new URLSearchParams(window.location?.search ?? "").has("replay");
}

export function requestedReplay(): string | undefined {
    return new URLSearchParams(window.location.search).get("replay") || undefined;
}

export function replayUrl(name?: string): string {
    const params = new URLSearchParams(window.location.search);
    params.delete("replay");
    const others = params.toString();
    return `${window.location.pathname}?replay${name ? `=${encodeURIComponent(name)}` : ""}${others ? `&${others}` : ""}`;
}
