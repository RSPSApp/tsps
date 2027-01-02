import type { ConfigStorage } from "./ConfigStorage";

export const CONFIG_PREFIX = "rl.config.";
const INDEX = "rl.profiles";
type Profile = { id: string; name: string };
type Index = { active: string; profiles: Profile[] };

function readIndex(storage: ConfigStorage): Index {
    const raw = storage.getItem(INDEX);
    if (raw) {
        try {
            const index: Index = JSON.parse(raw);
            if (Array.isArray(index.profiles) && index.profiles.every(p =>
                typeof p.id === "string" && /^[a-z0-9-]+$/.test(p.id) && typeof p.name === "string") &&
                index.profiles.some(p => p.id === index.active)) return index;
        } catch {}
    }
    return { active: "default", profiles: [{ id: "default", name: "Default" }] };
}

// Keep existing installations in place. Each other profile gets its own namespace.
function prefix(id: string): string {
    return id === "default" ? CONFIG_PREFIX : "rl.profile." + id + ".";
}

export function storedProfilePrefix(storage: ConfigStorage): string {
    return prefix(readIndex(storage).active);
}

function escapeProperty(value: string): string {
    return value.replace(/[\\:=#!\s]|[^\x20-\x7e]/g, c =>
        c === " " || c === "\\" || c === "=" || c === ":" || c === "#" || c === "!"
            ? "\\" + c : "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
}

function decodeProperty(value: string): string {
    return value.replace(/\\(u[\da-fA-F]{4}|.)/g, (_, code: string) =>
        code.length === 5 ? String.fromCharCode(parseInt(code.slice(1), 16))
            : ({ n: "\n", r: "\r", t: "\t", f: "\f" } as Record<string, string>)[code] ?? code);
}

export class ConfigProfiles {
    // Another tab may select a different profile. Keep this client's writes with its active plugins.
    active: string;

    constructor(private readonly storage: ConfigStorage) {
        this.active = readIndex(storage).active;
    }

    get prefix(): string { return prefix(this.active); }
    get list(): Profile[] { return readIndex(this.storage).profiles; }

    private save(profiles: Profile[], active = readIndex(this.storage).active): void {
        this.storage.setItem(INDEX, JSON.stringify({ active, profiles }));
    }

    select(id: string): void {
        const profiles = this.list;
        if (!profiles.some(p => p.id === id)) throw new Error("Profile no longer exists.");
        this.save(profiles, id);
        this.active = id;
    }

    settings(id: string): Map<string, string> {
        const base = prefix(id);
        const settings = new Map<string, string>();
        for (let i = 0; i < this.storage.length; i++) {
            const key = this.storage.key(i);
            if (key?.startsWith(base) && !key.startsWith(base + "migrated.")) {
                settings.set(key.slice(base.length), this.storage.getItem(key)!);
            }
        }
        return settings;
    }

    create(name = "New Profile", settings = new Map<string, string>()): string {
        const profiles = this.list;
        const id = crypto.getRandomValues(new Uint32Array(4)).join("-");
        const base = name.trim() || "New Profile";
        const names = new Set(profiles.map(p => p.name));
        let unique = base;
        for (let n = 1; names.has(unique); n++) unique = base + " (" + n + ")";
        try {
            for (const [key, value] of settings) this.storage.setItem(prefix(id) + key, value);
            this.save([...profiles, { id, name: unique }]);
        } catch (error) {
            for (const key of settings.keys()) this.storage.removeItem(prefix(id) + key);
            throw error;
        }
        return id;
    }

    rename(id: string, value: string): void {
        const profiles = this.list;
        const name = value.trim();
        if (!name || profiles.some(p => p.id !== id && p.name === name)) throw new Error("Choose a unique profile name.");
        this.save(profiles.map(p => p.id === id ? { id, name } : p));
    }

    move(id: string, position: number): void {
        const profiles = this.list;
        const from = profiles.findIndex(p => p.id === id);
        if (from < 0 || position < 0 || position >= profiles.length) return;
        profiles.splice(position, 0, ...profiles.splice(from, 1));
        this.save(profiles);
    }

    remove(id: string): void {
        const { active, profiles } = readIndex(this.storage);
        if (id === this.active || id === active) throw new Error("Switch away from this profile first.");
        if (!profiles.some(p => p.id === id)) return;
        const settings = this.settings(id);
        this.save(profiles.filter(p => p.id !== id));
        for (const key of settings.keys()) this.storage.removeItem(prefix(id) + key);
    }

    exportProperties(id: string): string {
        return "# LucidPS profile\n" + Array.from(this.settings(id), ([key, value]) =>
            escapeProperty(key) + "=" + escapeProperty(value)).join("\n");
    }

    importProperties(name: string, text: string): string {
        const settings = new Map<string, string>();
        for (const line of text.split(/\r\n?|\n/)) {
            if (/^\s*([#!]|$)/.test(line)) continue;
            const match = /^\s*((?:\\.|[^\\=:\s])+)\s*[=:]\s*(.*)$/.exec(line);
            if (!match) throw new Error("Invalid profile file.");
            const key = decodeProperty(match[1]);
            if (!/^[\w-]+\..+/.test(key) || key.startsWith("migrated.")) continue;
            settings.set(key, decodeProperty(match[2]));
        }
        if (!settings.size && !text.startsWith("# RSPS.app profile") && !text.startsWith("# LucidPS profile")) throw new Error("No plugin settings found.");
        return this.create(name, settings);
    }
}
