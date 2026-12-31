import { fetchContent, getContentApiBase } from "../network/serverConnection/contentApi";
import { fromBase64, Replay, type LiveReplay, type ReplayEvent, type ReplayInfo } from "./ReplayFile";

/** The replays on the game server, for a page on its own computer (server/plugins/agent/mcp/Replays.AgentMcp.js). */
const address = (name: string) => `/api/replays/${encodeURIComponent(name)}`;
const LIVE_POLL_MS = 500;
/** The server is asked this often in vain before a live recording counts as lost. */
const LIVE_TRIES = 10;

export function listReplays(): Promise<{ replays: ReplayInfo[]; recording: ReplayInfo[] }> {
    return fetchContent("/api/replays");
}

export async function fetchReplay(name: string): Promise<ArrayBuffer> {
    return fromBase64((await fetchContent(address(name))).data);
}

const fetchLive = (name: string, from: number): Promise<LiveReplay> => fetchContent(`${address(name)}/live?from=${from}`);

/** A saved replay, or one that is being recorded, up to now. */
export async function openReplay(name: string): Promise<Replay> {
    const replay = await readReplay(name);
    replay.onServer = true;
    return replay;
}

async function readReplay(name: string): Promise<Replay> {
    const file = await fetchReplay(name).catch(() => undefined);
    if (file) return Replay.read(file);
    const live = await fetchLive(name, 0).catch(() => { throw new Error(`There is no replay "${name}" on this server.`); });
    const replay = await Replay.readLive(live);
    // A long recording comes in several answers.
    for (let from = -1; from < replay.info.ticks;) {
        from = replay.info.ticks;
        const more = await fetchLive(name, from).catch(() => undefined);
        if (!more || more.info.ticks - from < 2) break;
        replay.append(more);
    }
    return replay;
}

/** Keeps a live recording up to date until it is saved, or `active` says nobody watches it any more. */
export async function keepLive(replay: Replay, active: () => boolean, onChange: () => void): Promise<void> {
    const { name } = replay.info;
    let failed = 0;
    while (replay.live) {
        await new Promise((resolve) => setTimeout(resolve, LIVE_POLL_MS));
        if (!active()) return;
        const more = await fetchLive(name, replay.info.ticks).catch(() => undefined);
        const file = more ? undefined : await fetchReplay(name).catch(() => undefined);
        if (!active()) return;
        failed = more || file ? 0 : failed + 1;
        if (more) replay.append(more);
        else if (file) replay.finish(file);
        else if (failed >= LIVE_TRIES) replay.live = false;
        onChange();
    }
}

/** Without a body, so that the browser needs no permission of the server first. */
async function change<T>(path: string): Promise<T> {
    const response = await fetch(`${getContentApiBase()}${path}`, { method: "POST" });
    const { error, ...result } = await response.json();
    if (error) throw new Error(error);
    return result;
}

export const deleteReplay = (name: string) => change(`${address(name)}/delete`);
export const renameReplay = (name: string, to: string) => change(`${address(name)}/rename?to=${encodeURIComponent(to)}`);
export const stopRecording = (name: string) => change(`${address(name)}/stop`);

export async function fetchEvents(name: string): Promise<ReplayEvent[]> {
    return (await fetchContent(`${address(name)}/events`)).events;
}

/** Each answers with the events there are then. */
async function changeEvents(name: string, action: string, details: object): Promise<ReplayEvent[]> {
    const query = new URLSearchParams(Object.entries(details).filter(([, value]) => value !== undefined).map(([key, value]) => [key, String(value)]));
    return (await change<{ events: ReplayEvent[] }>(`${address(name)}/${action}?${query}`)).events;
}

export const addEvent = (name: string, text: string, moment: Omit<ReplayEvent, "id" | "text" | "by">) =>
    changeEvents(name, "event", { ...moment, highlights: moment.highlights && JSON.stringify(moment.highlights), text });
export const changeEventText = (name: string, id: number, text: string) => changeEvents(name, "event-text", { id, text });
export const deleteEvent = (name: string, id: number) => changeEvents(name, "event-delete", { id });
