// Runtime numbers are meaningful only for the current world's loaded bundles.
let ids = new Map<string, number>();
const items = new Map<number, string>();

export const pluginAliases = {
    install(entries: Map<string, number>): void {
        ids = new Map(entries);
        items.clear();
        for (const [key, id] of entries) {
            const [kind, namespace, local] = key.split(":");
            const name = namespace + ":" + local;
            if (kind === "item") items.set(id, name);
            ids.set(name, ids.has(name) ? -1 : id);
        }
    },

    resolve(kind: string | undefined, name: string): number {
        const id = ids.get(kind ? kind + ":" + name : name);
        if (id === undefined) throw new Error("Unknown plugin cache name: " + name);
        if (id === -1) throw new Error("Specify a cache kind for " + name);
        return id;
    },

    savedItem(id: number): number | string {
        return items.get(id) ?? id;
    },

    itemId(name: string): number | undefined {
        return ids.get("item:" + name);
    },
};
