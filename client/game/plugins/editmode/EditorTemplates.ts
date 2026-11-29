type Template = {
    about?: string;
    width: number;
    height: number;
    objects: unknown[];
    tiles: unknown[];
    source: { x: number; y: number; planes: number[] };
};
type TemplateCatalogEntry = Omit<Template, "objects" | "tiles"> & { name: string; objects: number; tiles: number };
type TemplateContext = { (key: string): Template; keys(): string[] };
declare const require: { context(directory: string, recursive: boolean, pattern: RegExp): TemplateContext };
export type DevelopmentTemplates = (name?: string) => Promise<unknown>;
const NAME = /^[a-z0-9][a-z0-9_-]{0,47}$/;
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));

/** The context is supplied by webpack in the app and a directory adapter in Node tests. */
export function createEditorTemplateLibrary(context: TemplateContext, development?: DevelopmentTemplates) {
    const templates = new Map(context.keys().filter(key => /^\.\/[a-z0-9][a-z0-9_-]{0,47}\.json$/.test(key))
        .map(key => [key.slice(2, -5), context(key)]));
    return {
        async catalog(): Promise<TemplateCatalogEntry[]> {
            const catalog = new Map([...templates].map(([name, template]) => [name, {
                name, about: template.about, width: template.width, height: template.height,
                objects: template.objects.length, tiles: template.tiles.length, source: template.source,
            }]));
            if (development) {
                try {
                    const entries = await development();
                    if (!Array.isArray(entries)) throw new Error("Invalid template catalog");
                    for (const entry of entries) {
                        if (typeof entry?.name !== "string" || !NAME.test(entry.name) ||
                            !Number.isInteger(entry.width) || entry.width < 1 || !Number.isInteger(entry.height) || entry.height < 1) continue;
                        catalog.set(entry.name, entry);
                    }
                } catch { /* Bundled templates remain usable when the development server is offline. */ }
            }
            return clone([...catalog.values()].sort((a, b) => a.name.localeCompare(b.name)));
        },
        async load(name: string): Promise<unknown> {
            if (!NAME.test(name)) throw new Error(`No template "${name}"`);
            if (development) {
                try { return clone(await development(name)); }
                catch { /* A bundled copy is still available offline. */ }
            }
            if (!templates.has(name)) throw new Error(`No template "${name}"`);
            return clone(templates.get(name));
        },
    };
}

export function loadEditorTemplateCatalog(development?: DevelopmentTemplates) {
    return createEditorTemplateLibrary(require.context("./generation/templates", false, /\.json$/), development).catalog();
}

export function loadEditorTemplate(name: string, development?: DevelopmentTemplates): Promise<unknown> {
    return createEditorTemplateLibrary(require.context("./generation/templates", false, /\.json$/), development).load(name);
}
