// Reads which RuneLite API a plugin's Java source uses. It resolves receivers by their declared
// types, which is enough for a coverage count. It is not a Java compiler: a receiver it cannot
// type is only counted when a single imported RuneLite type has the method.

/** A type as written, reduced to its name and, for arrays and collections, what it holds. */
type Ref = { name: string; elem?: string };
/** A type's own methods (name to written return type) and the types it extends. */
export type JavaType = { extends: string[]; methods: Record<string, string> };
export type JavaTypes = Map<string, JavaType>;
export type Usage = { events: string[]; methods: string[]; classes: string[]; services: string[] };

const MODIFIERS = /\b(?:public|protected|private|static|final|abstract|default|synchronized|native|transient|volatile|strictfp)\b/g;
/** Every object has these. */
const OBJECT = new Set("equals hashCode toString getClass name ordinal compareTo".split(" "));
/** Collection methods that return an element, and those that keep holding the same elements. */
const ELEMENT = new Set("get next getFirst getLast orElse orElseThrow orElseGet poll peek pop byIndex getOrDefault".split(" "));
const SAME = new Set(("stream parallelStream filter iterator findFirst findAny sorted values limit skip distinct min max " +
    "reversed subList of ofNullable").split(" "));

/** Comments and the contents of literals removed, so braces and names in them don't count. */
export function stripJava(source: string): string {
    return source.replace(
        /\/\*[\s\S]*?\*\/|\/\/[^\n]*|"""[\s\S]*?"""|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g,
        (match) => (match[0] === "/" ? " " : '""'),
    );
}

function matching(text: string, open: number, pair = "{}"): number {
    let depth = 0;
    for (let i = open; i < text.length; i++) {
        if (text[i] === pair[0]) depth++;
        else if (text[i] === pair[1] && --depth === 0) return i;
    }
    return text.length;
}

/** `List<NPC>` holds NPC, `Map<K, V>` holds V, `NPC[]` holds NPC. */
function ref(written: string): Ref {
    const text = written.replace(/\s+/g, "").replace(/\?extends/g, "");
    if (text.endsWith("[]")) return { name: "[]", elem: text.slice(0, -2) };
    const generic = text.indexOf("<");
    const path = generic < 0 ? text : text.slice(0, generic);
    // RuneLite has nested classes called Entry too.
    const name = path.endsWith("Map.Entry") ? "Map.Entry" : path.split(".").pop()!;
    if (generic < 0) return { name };
    let depth = 0;
    let start = generic + 1;
    let last = "";
    for (let i = start; i < text.length; i++) {
        if (text[i] === "<") depth++;
        else if (text[i] === "," && depth === 0) start = i + 1;
        else if (text[i] === ">" && depth-- === 0) last = text.slice(start, i);
    }
    return { name, elem: last };
}

/** Lombok's getter and setter for a field. A boolean's `isOn` is a property called `on`. */
const accessorNames = (type: string, field: string): [getter: string, setter: string] => {
    const property = type === "boolean" && /^is[A-Z]/.test(field) ? field.slice(2) : field[0].toUpperCase() + field.slice(1);
    return [(type === "boolean" ? "is" : "get") + property, `set${property}`];
};

/** Every class, interface and enum in a file with its methods, including Lombok's getters and setters. */
export function parseJavaTypes(source: string): JavaTypes {
    const types: JavaTypes = new Map();
    const text = stripJava(source);
    const header = /\b(class|interface|enum)\s+(\w+)\s*(<[^{]*?>)?\s*((?:extends|implements)[^{]*)?\{/g;
    for (let match = header.exec(text); match; match = header.exec(text)) {
        const open = match.index + match[0].length - 1;
        // Method bodies and nested types become `;`, which leaves this type's own declarations.
        let body = "";
        for (let i = open + 1, end = matching(text, open); i < end; i++) {
            if (text[i] === "{") {
                body += ";";
                i = matching(text, i);
            } else body += text[i];
        }
        const methods: Record<string, string> = {};
        const before = text.slice(Math.max(0, match.index - 300), match.index).split(/[;}]/).pop()!;
        const allGetters = /@(Data|Value|Getter)\b/.test(before);
        const allSetters = /@(Data|Setter)\b/.test(before);
        for (const statement of body.split(";")) {
            const getter = allGetters || /@Getter\b/.test(statement);
            const plain = statement.replace(/@[\w.]+(?:\s*\([^()]*\))?/g, " ").replace(MODIFIERS, " ").trim();
            const method = /^(?:<[^(]*?>\s*)?([\w.]+(?:\s*<[^(]*>)?(?:\s*\[\])*)\s+(\w+)\s*\(/.exec(plain);
            if (method) {
                methods[method[2]] = method[1].replace(/\s+/g, "");
                continue;
            }
            const setter = (allSetters || /@Setter\b/.test(statement)) && !/\bfinal\b/.test(statement);
            const field = (getter || setter) && !/\bstatic\b/.test(statement) &&
                /^([\w.]+(?:\s*<[^=]*>)?(?:\s*\[\])*)\s+(\w+(?:\s*,\s*\w+)*)\s*(?:=|$)/.exec(plain);
            if (!field) continue;
            for (const name of field[2].split(/\s*,\s*/)) {
                const [get, set] = accessorNames(field[1], name);
                if (getter) methods[get] ??= field[1].replace(/\s+/g, "");
                if (setter) methods[set] ??= "void";
            }
        }
        const parents = (match[4] ?? "").replace(/<[^<>]*>/g, "").replace(/<[^<>]*>/g, "")
            .split(/\bextends\b|\bimplements\b|,/).map((name) => name.trim().split(".").pop()!).filter(Boolean);
        types.set(match[2], { extends: parents, methods });
    }
    return types;
}

/** The type that declares a method, walking up from `name`; null when none does. */
export function declaringType(types: JavaTypes, name: string, method: string, seen = new Set<string>()): string | null {
    const type = types.get(name);
    if (!type || seen.has(name)) return null;
    if (Object.hasOwn(type.methods, method)) return name;
    seen.add(name);
    for (const parent of type.extends) {
        const found = declaringType(types, parent, method, seen);
        if (found) return found;
    }
    return null;
}

type Imports = { named: Map<string, string>; wildcard: boolean };

function readImports(text: string): Imports {
    const named = new Map<string, string>();
    let wildcard = false;
    for (const [, isStatic, path] of text.matchAll(/\bimport\s+(static\s+)?([\w.]+(?:\.\*)?)\s*;/g)) {
        const parts = path.split(".");
        if (isStatic) parts.pop();
        const last = parts.pop()!;
        if (last === "*") wildcard ||= path.startsWith("net.runelite.");
        else named.set(last, path);
    }
    return { named, wildcard };
}

/** The game id classes an import path or expression names: `ItemID`, or `ItemID.Cert` for one inside it. */
const gameIds = (path: string): string | undefined => /\.gameval\.(\w+(?:\.(?:[A-Z]|_\d)\w*[a-z]\w*)?)/.exec(path)?.[1];

/** What a plugin uses, from all its files. `api` is RuneLite's own types. */
export function analysePlugin(files: string[], api: JavaTypes, eventNames: ReadonlySet<string>): Usage {
    const sources = files.map(stripJava);
    const own: JavaTypes = new Map();
    const typesOf = files.map(parseJavaTypes);
    for (const types of typesOf) for (const [name, type] of types) own.set(name, type);

    const events = new Set<string>();
    const methods = new Set<string>();
    const classes = new Set<string>();
    const services = new Set<string>();

    const declaration = /(?<![\w.])((?:\w+\.)*[A-Z]\w*(?:\s*<[^;(){}=]*>)?(?:\s*\[\s*\])*)\s+(\w+)\s*(?=[=;,):]|&&|\|\|)/g;
    // A field a class inherits from another file: used when every file agrees on the type.
    const shared = new Map<string, string | null>();
    /** Of those, the ones with a RuneLite type in the file that declares them: the class that inherits one need not import it. */
    const sharedApi = new Set<string>();
    const isApiIn = (imports: ReturnType<typeof readImports>, name: string): boolean => {
        if (!api.has(name)) return false;
        const path = imports.named.get(name);
        return path ? path.startsWith("net.runelite.") : imports.wildcard && !own.has(name);
    };
    const declared = sources.map((text) => {
        const imports = readImports(text);
        const found = new Map<string, { at: number; type: string }[]>();
        for (const match of text.matchAll(declaration)) {
            const [, type, name] = match;
            if (/^(return|new|throw|else|case)$/.test(type)) continue;
            if (!found.has(name)) found.set(name, []);
            found.get(name)!.push({ at: match.index, type });
            const known = shared.get(name);
            shared.set(name, known === undefined || known === type ? type : null);
            const { name: typeName, elem } = ref(type);
            if (isApiIn(imports, typeName) || (elem && isApiIn(imports, ref(elem).name))) sharedApi.add(name);
        }
        return found;
    });

    sources.forEach((text, index) => {
        const imports = readImports(text);
        const isApi = (name: string): boolean => isApiIn(imports, name);
        for (const [name, path] of imports.named) if (path.startsWith("net.runelite.") && !own.has(name)) classes.add(gameIds(path) ?? name);
        const allGameIds = /\bimport\s+net\.runelite\.api\.gameval\.\*/.test(text);
        if (allGameIds) for (const [, name] of text.matchAll(/(?<![\w.])([A-Z]\w*[a-z]\w*ID)\./g)) if (!imports.named.has(name) && !own.has(name)) classes.add(name);
        for (const [, path, outer, nested] of text.matchAll(/(?<![\w.])((?:\w+\.)*)(\w+ID)\.((?:[A-Z]|_\d)\w*[a-z]\w*)\b/g)) {
            const from = path ? `.${path}${outer}` : imports.named.get(outer) ?? (allGameIds ? `.gameval.${outer}` : "");
            if (gameIds(from) === outer) classes.add(`${outer}.${nested}`);
        }
        if (imports.wildcard) {
            for (const [name] of text.matchAll(/(?<!\.)\b[A-Z]\w+/g)) if (!imports.named.has(name) && isApi(name)) classes.add(name);
        }
        for (const [, type] of text.matchAll(/@Subscribe\s*(?:\([^)]*\))?\s*(?:@[\w.]+\s*(?:\([^)]*\))?\s*)*(?:public |protected |private |final )*void\s+\w+\s*\(\s*(?:final\s+)?([\w.]+)/g)) {
            const name = type.split(".").pop()!;
            if (eventNames.has(name)) events.add(name);
        }
        const inject = (type: string): void => {
            const { name, elem } = ref(type);
            const target = (name === "Provider" || name === "Lazy") && elem ? ref(elem).name : name;
            if (isApi(target)) services.add(target);
        };
        for (const [, type] of text.matchAll(/@Inject\s+(?:@[\w.]+\s*(?:\([^)]*\))?\s*)*(?:(?:public|protected|private|final)\s+)*([\w.]+(?:<[^;()]*>)?)\s+\w+\s*;/g)) inject(type);
        for (const [, params] of text.matchAll(/@Inject\s+(?:(?:public|protected|private)\s+)?\w+\s*\(([^)]*)\)/g)) {
            for (const [, type] of params.matchAll(/(?:^|,)\s*(?:@[\w.]+\s*(?:\([^)]*\))?\s*)*(?:final\s+)?([\w.]+(?:<[^,]*>)?)\s+\w+/g)) inject(type);
        }

        const tokens = [...text.matchAll(/\w+|::|->|[^\s\w]/g)].map((match) => ({ text: match[0], at: match.index }));
        const vars = new Map<string, { at: number; type?: Ref; viaApi: boolean }[]>();
        const at = (i: number): string => tokens[i]?.text ?? "";
        const closes = (i: number): number => {
            const pair = at(i) === "(" ? "()" : "[]";
            let depth = 0;
            for (; i < tokens.length; i++) {
                if (at(i) === pair[0]) depth++;
                else if (at(i) === pair[1] && --depth === 0) return i;
            }
            return tokens.length;
        };
        const local = (name: string, position: number) => [...(vars.get(name) ?? [])].reverse().find((entry) => entry.at < position);
        const variable = (name: string, position: number): Ref | undefined => {
            const known = local(name, position);
            if (known?.type) return known.type;
            const here = declared[index].get(name);
            const type = here ? ([...here].reverse().find((entry) => entry.at < position) ?? here[0]).type : shared.get(name);
            return type ? ref(type) : undefined;
        };
        /** Whether the variable's type is RuneLite's without an import here: a `var` from RuneLite's API, or an inherited field. */
        const isApiVariable = (name: string, position: number): boolean => {
            const known = local(name, position);
            return known?.type ? known.viaApi : !declared[index].has(name) && sharedApi.has(name);
        };
        const lookup = (name: string): JavaTypes | undefined => (isApi(name) ? api : own.has(name) ? own : undefined);
        /** Types reached through RuneLite's own signatures need no import. */
        const call = (receiver: Ref | undefined, viaApi: boolean, method: string): { type?: Ref; viaApi: boolean } => {
            if (OBJECT.has(method)) return { viaApi: false };
            if (!receiver) {
                // A plugin holds the client and the managers in fields of their type, so it isn't one of those.
                const candidates = [...classes].filter((name) => !/^Client$|Manager$/.test(name) && isApi(name) && declaringType(api, name, method));
                const owners = new Set(candidates.map((name) => declaringType(api, name, method)!));
                if (owners.size !== 1) return { viaApi: false };
                const owner = [...owners][0];
                methods.add(`${owner}.${method}`);
                return { type: ref(api.get(owner)!.methods[method]), viaApi: true };
            }
            const types = viaApi && api.has(receiver.name) ? api : lookup(receiver.name);
            const owner = types && declaringType(types, receiver.name, method);
            if (types && owner) {
                if (types === api) methods.add(`${receiver.name}.${method}`);
                return { type: ref(types.get(owner)!.methods[method]), viaApi: types === api };
            }
            // A plugin class extending a RuneLite one (an Overlay calling setPosition).
            if (types === own) {
                for (const parent of own.get(receiver.name)!.extends) {
                    if (isApi(parent) && declaringType(api, parent, method)) return call({ name: parent }, true, method);
                }
            }
            if (receiver.elem && ELEMENT.has(method)) return { type: ref(receiver.elem), viaApi };
            if (receiver.elem && SAME.has(method)) return { type: receiver, viaApi };
            return { viaApi: false };
        };
        /** Follows `.a().b[0].c()` from token `i`, recording each call. */
        const chain = (start: number, type: Ref | undefined, viaApi: boolean): { type: Ref; viaApi: boolean } | undefined => {
            let i = start;
            let current = type;
            for (;;) {
                if (at(i) === "[") {
                    current = current?.name === "[]" ? ref(current.elem!) : undefined;
                    i = closes(i) + 1;
                } else if (at(i) === "." && at(i + 2) === "(") {
                    ({ type: current, viaApi } = call(current, viaApi, at(i + 1)));
                    i = closes(i + 2) + 1;
                } else if (at(i) === "." && /^\w/.test(at(i + 1))) {
                    // A constant of an enum has the enum's type; other fields are unknown.
                    current = current && /^[A-Z][A-Z0-9_]*$/.test(at(i + 1)) && lookup(current.name) ? { name: current.name } : undefined;
                    if (!current && at(i + 2) !== "[") {
                        const field = variable(at(i + 1), tokens[i].at);
                        if (at(i - 1) === "this") [current, viaApi] = [field, isApiVariable(at(i + 1), tokens[i].at)];
                        else if (shared.get(at(i + 1))) [current, viaApi] = [ref(shared.get(at(i + 1))!), sharedApi.has(at(i + 1))];
                    }
                    i += 2;
                } else {
                    if (at(i) === "::" && current) call(current, viaApi, at(i + 1));
                    return current && { type: current, viaApi };
                }
            }
        };
        for (let i = 0; i < tokens.length; i++) {
            const word = at(i);
            let result: { type: Ref; viaApi: boolean } | undefined;
            if (word === "(" && at(i + 1) === "(" && /^[A-Z]/.test(at(i + 2)) && at(i + 3) === ")") {
                chain(closes(i) + 1, { name: at(i + 2) }, false);
                continue;
            }
            if (!/^[A-Za-z_]/.test(word) || at(i - 1) === "." || at(i - 1) === "::") continue;
            if (word === "new") continue;
            if (word === "var" && (at(i + 2) === "=" || at(i + 2) === ":")) {
                // Unknown until its value is read, so an earlier `var` of that name no longer counts.
                const name = at(i + 1);
                if (!vars.has(name)) vars.set(name, []);
                vars.get(name)!.push({ at: tokens[i].at, viaApi: false });
                continue;
            }
            if (at(i + 1) === "(") {
                if (at(i - 1) === "new") result = chain(closes(i + 1) + 1, { name: word }, false);
                else {
                    // The class's own method, its RuneLite parent's, or one of a plugin class it extends.
                    const declares = (type: JavaType): boolean => Object.hasOwn(type.methods, word);
                    const here = [...typesOf[index].values()].find(declares);
                    const parent = here ? undefined : [...parseParents(text)].find((name) => isApi(name) && declaringType(api, name, word));
                    const owner = here ?? (parent ? undefined : [...own.values()].find(declares));
                    if (owner) result = chain(closes(i + 1) + 1, ref(owner.methods[word]), false);
                    else if (parent) methods.add(`${parent}.${word}`);
                }
            } else if (at(i + 1) === "." || at(i + 1) === "[" || at(i + 1) === "::") {
                const type = word === "this" ? undefined : variable(word, tokens[i].at) ?? (/^[A-Z]/.test(word) ? { name: word } : undefined);
                if (word === "this" || !type) {
                    // `x.y()` on an unknown x is resolved by the method name alone.
                    result = chain(i + 1, undefined, false);
                } else result = chain(i + 1, type, isApiVariable(word, tokens[i].at));
            }
            // `var x = <chain>` or `var x = new X()`: x has the type the chain ends with. `for (var x : <chain>)`: that of its elements.
            const before = at(i - 1) === "new" ? i - 2 : i - 1;
            if (result && at(before - 2) === "var") {
                const type = at(before) === "=" ? result.type : at(before) === ":" && result.type.elem ? ref(result.type.elem) : undefined;
                if (type) vars.get(at(before - 1))!.push({ at: tokens[i].at, type, viaApi: result.viaApi });
            }
        }
    });
    const sorted = (set: Set<string>): string[] => [...set].sort();
    return { events: sorted(events), methods: sorted(methods), classes: sorted(classes), services: sorted(services) };
}

function* parseParents(text: string): Generator<string> {
    for (const [, name] of text.matchAll(/\bclass\s+\w+(?:<[^{]*?>)?\s+extends\s+(\w+)/g)) yield name;
}
