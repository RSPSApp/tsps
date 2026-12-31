/** What the list of replays and the bar both show. */
export function clock(seconds: number): string {
    const total = Math.max(0, Math.floor(seconds));
    const hours = Math.floor(total / 3600);
    const rest = `${String(Math.floor((total % 3600) / 60)).padStart(hours ? 2 : 1, "0")}:${String(total % 60).padStart(2, "0")}`;
    return hours ? `${hours}:${rest}` : rest;
}

const LINES = {
    rename: "M4 20h4L19 9l-4-4L4 16zM13 7l4 4",
    download: "M12 4v11M7 11l5 5 5-5M5 20h14",
    delete: "M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13",
    copy: "M9 9h11v11H9zM15 9V4H4v11h5",
    done: "M5 13l5 5L20 7",
    npc: "M12 3l7 4v5c0 5-3 8-7 9-4-1-7-4-7-9V7z",
    player: "M12 4a4 4 0 100 8 4 4 0 000-8M4 20c1-5 4-7 8-7s7 2 8 7",
    object: "M12 3l8 4.500v9L12 21l-8-4.500v-9zM4 7.500l8 4.500 8-4.500M12 12v9",
    tile: "M12 6l9 6-9 6-9-6z",
    interface: "M4 5h16v14H4zM14 5v14",
};

export function LineIcon({ name }: { name: keyof typeof LINES }) {
    return <svg className="replay-line-icon" viewBox="0 0 24 24" aria-hidden="true"><path d={LINES[name]} /></svg>;
}
