import { fetchContent, getContentApiBase } from "../network/serverConnection/contentApi";
import { fromBase64, Replay, type LiveReplay, type ReplayEvent, type ReplayInfo } from "./ReplayFile";
import { ownReplays } from "./ReplayUrl";

const REPLAYS = "/api/replays";
const KEY = "replays-key";
const LIVE_POLL_MS = 500;
/** The server is asked this often in vain before a live recording counts as lost. */
const LIVE_TRIES = 10;

export type ReplayLists = { replays: ReplayInfo[]; recording: ReplayInfo[]; player?: string };

let entering: Promise<void> | undefined;

/** ::replays opened this page with a code after the #. It is swapped for a key, once, which this browser keeps. */
async function enter(): Promise<void> {
    const code = /^#([\w-]{32})$/.exec(window.location.hash)?.[1];
    if (!code) return;
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
    const { key } = await post<{ key: string }>(`${REPLAYS}/session?code=${code}`);
    window.localStorage.setItem(KEY, key);
}

/**
 * Where the server has it (server/plugins/tools/replays): everything for a page on its own computer, with a key what that player
 * recorded.
 */
async function address(path: string, query: Record<string, string> = {}): Promise<string> {
    const params = new URLSearchParams(query);
    if (ownReplays()) {
        await (entering ??= enter());
        params.set("key", window.localStorage.getItem(KEY) ?? "none");
    }
    return `${REPLAYS}${path}?${params}`;
}

const read = async (path: string, query?: Record<string, string>) => fetchContent(await address(path, query));
const pathOf = (name: string) => `/${encodeURIComponent(name)}`;

export const listReplays = (): Promise<ReplayLists> => read("");

/** The file, which comes in parts; from the start again when it changed meanwhile: an event placed in it. */
export async function fetchReplay(name: string): Promise<ArrayBuffer> {
    const parts: ArrayBuffer[] = [];
    let [length, version] = [0, ""];
    for (;;) {
        const part: { data: string; bytes: number; version: string } = await read(pathOf(name), { from: String(length) });
        if (length && part.version !== version) {
            parts.length = length = 0;
            continue;
        }
        version = part.version;
        const data = fromBase64(part.data);
        parts.push(data);
        length += data.byteLength;
        if (length >= part.bytes) return new Blob(parts).arrayBuffer();
        if (!data.byteLength) throw new Error(`"${name}" could not be read whole.`);
    }
}

const fetchLive = (name: string, from: number): Promise<LiveReplay> => read(`${pathOf(name)}/live`, { from: String(from) });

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
async function post<T>(path: string): Promise<T> {
    const response = await fetch(`${getContentApiBase()}${path}`, { method: "POST" });
    const { error, ...result } = await response.json();
    if (error) throw new Error(error);
    return result;
}

const change = async <T>(name: string, action: string, query?: Record<string, string>): Promise<T> => post(await address(`${pathOf(name)}/${action}`, query));

export const deleteReplay = (name: string) => change(name, "delete");
export const renameReplay = (name: string, to: string) => change(name, "rename", { to });
export const stopRecording = (name: string) => change(name, "stop");

export async function fetchEvents(name: string): Promise<ReplayEvent[]> {
    return (await read(`${pathOf(name)}/events`)).events;
}

/** Each answers with the events there are then. */
async function changeEvents(name: string, action: string, details: object): Promise<ReplayEvent[]> {
    const query = Object.fromEntries(Object.entries(details).filter(([, value]) => value !== undefined).map(([key, value]) => [key, String(value)]));
    return (await change<{ events: ReplayEvent[] }>(name, action, query)).events;
}

export const addEvent = (name: string, text: string, moment: Omit<ReplayEvent, "id" | "text" | "by">) =>
    changeEvents(name, "event", { ...moment, highlights: moment.highlights && JSON.stringify(moment.highlights), text });
export const changeEventText = (name: string, id: number, text: string) => changeEvents(name, "event-text", { id, text });
export const deleteEvent = (name: string, id: number) => changeEvents(name, "event-delete", { id });
