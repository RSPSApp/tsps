import { PluginContext } from "../../plugins/PluginContext";

// Runtime numbers are meaningful only for the current world's loaded bundles.
let ids = new Map<string, number>();
const owners = new Map<string, string>();
const skills = new Map<number, string>();
const items = new Map<number, string>();

export const pluginAliases = {
    install(entries: Map<string, number>, packages: ReadonlyMap<string, string> = new Map()): void {
        ids = new Map(entries);
        items.clear();
        skills.clear();
        owners.clear();
        for (const [key, id] of entries) {
            const [kind, namespace, local] = key.split(":");
            const owner = packages.get(namespace);
            if (owner && ["skill", "interface", "shop", "quest"].includes(kind)) owners.set(kind + ":" + id, owner);
            const name = namespace + ":" + local;
            if (kind === "skill") skills.set(id, name);
            if (kind === "item") items.set(id, name);
            ids.set(name, ids.has(name) ? -1 : id);
        }
    },

    mapEntries() {
        return Array.from(ids, ([key, id]) => {
            const [kind, namespace, local] = key.split(":");
            return local && (kind === "npc" || kind === "loc") ? { kind, id, alias: namespace + ":" + local } : undefined;
        }).filter(row => row !== undefined);
    },

    spawnId(kind: "loc" | "npc", alias: string): number | undefined {
        return ids.get(kind + ":" + alias);
    },

    owner(kind: string, id: number): string | undefined {
        return owners.get(kind + ":" + id);
    },

    assertOwner(kind: string, id: number): void {
        const owner = owners.get(kind + ":" + id);
        const current = PluginContext.current() ?? "server";
        if (owner && owner !== current) throw new Error(`${kind} ${id} belongs to ${owner}, rejected ${current}`);
    },

    resolve(kind: string | undefined, name: string): number {
        const id = ids.get(kind ? kind + ":" + name : name);
        if (id === undefined) throw new Error("Unknown plugin cache name: " + name);
        if (id === -1) throw new Error("Specify a cache kind for " + name);
        return id;
    },

    savedSkill(id: number, key: string): string {
        const alias = skills.get(id);
        if (alias) return alias;
        if (PluginContext.current()) throw new Error("Declare the skill in plugin.json before registration: " + key);
        return "server:" + key;
    },

    savedItem(id: number): number | string {
        return items.get(id) ?? id;
    },

    itemId(name: string): number | undefined {
        return ids.get("item:" + name);
    },
};
