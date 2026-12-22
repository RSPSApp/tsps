import { parseNumericTemplateValue } from "./numericTextTemplates";
import { textTemplateValueEnd } from "./textTemplateValueEnd";

/** Revision 243's conditional labels; cache expressions are data, never JavaScript. */
export function resolveConditionalTextTemplates(text: string): string {
    // A name may be defined more than once (the skill tooltip, script 395, defines int_0 twice):
    // a condition reads the closest definition before it, as the native formatter reads its
    // variables in text order. An int or long with none before it reads -1.
    const definitions: { name: string; at: number; value: boolean | bigint | string }[] = [];
    for (const match of text.matchAll(/<((?:bool|int|long)[a-z0-9_]+)=([^<>]*)>/gi)) {
        definitions.push({ name: match[1].toLowerCase(), at: match.index!, value: match[1].startsWith("bool") ? match[2] === "1" : parseNumericTemplateValue(match[1], match[2]) });
    }
    for (const match of text.matchAll(/<(str[a-z0-9_]+)=/gi)) {
        const from = match.index! + match[0].length;
        const end = textTemplateValueEnd(text, from);
        if (end >= 0) definitions.push({ name: match[1].toLowerCase(), at: match.index!, value: text.slice(from, end) });
    }
    definitions.sort((a, b) => a.at - b.at);
    let position = 0;
    const values = {
        get(name: string): boolean | bigint | string | undefined {
            let before: boolean | bigint | string | undefined;
            for (const definition of definitions) {
                if (definition.at >= position) break;
                if (definition.name === name) before = definition.value;
            }
            return before ?? (/^(?:int|long)/.test(name) ? -1n : undefined);
        },
    };
    const constants = new Map<string, bigint>([
        ["max_int", 2147483647n], ["min_int", -2147483648n],
        ["max_long", 9223372036854775807n], ["min_long", -9223372036854775808n],
    ]);
    const operand = (name: string) => /^-?\d+$/.test(name) && name.length <= 20 ? BigInt(name) : values.get(name) ?? constants.get(name);
    function condition(expression: string): boolean {
        const source = expression.trim();
        const direct = /^(!?)(bool[a-z0-9_]+|str[a-z0-9_]+)$/.exec(source);
        if (direct) {
            const value = values.get(direct[2]);
            const truth = typeof value === "boolean" ? value : typeof value === "string" && value.length > 0;
            // Native reads `!name` with getBoolean: a str name or a bool with no definition before
            // it is null there, and null is false.
            if (direct[1] && typeof value !== "boolean") return false;
            return direct[1] ? !truth : truth;
        }
        const comparison = /^([a-z][a-z0-9_]*)\s*(>=|<=|!=|==|=|>|<)\s*(-?\d+|[a-z][a-z0-9_]*)$/.exec(source);
        if (!comparison) return false;
        const a = operand(comparison[1]), b = operand(comparison[3]);
        if (a === undefined || b === undefined || typeof a !== typeof b) return false;
        switch (comparison[2]) {
            case "=": case "==": return a === b;
            case "!=": return a !== b;
            case "<": return a < b;
            case ">": return a > b;
            case "<=": return a <= b;
            case ">=": return a >= b;
            default: return false;
        }
    }
    function endOfConditional(start: number, depth = 0): number {
        if (depth > 32) return -1;
        // A comparison's '<' belongs to the condition, not a nested markup tag.
        const comma = text.indexOf(",", start + "<cond,".length);
        if (comma < 0) return -1;
        for (let at = comma + 1; at < text.length; at++) {
            if (text.startsWith("<cond,", at)) {
                const nested = endOfConditional(at, depth + 1);
                if (nested < 0) return -1;
                at = nested;
            } else if (text[at] === "<") {
                const close = text.indexOf(">", at + 1);
                if (close < 0) return -1;
                at = close;
            } else if (text[at] === ">") return at;
        }
        return -1;
    }
    let out = "", cursor = 0;
    while (cursor < text.length) {
        const start = text.indexOf("<cond,", cursor);
        if (start < 0) break;
        const end = endOfConditional(start);
        if (end < 0) break;
        out += text.slice(cursor, start);
        const fields = text.slice(start + 1, end).split(",");
        // The native formatter requires four comma fields, including 'cond'.
        position = start;
        if (fields.length === 4) out += fields[condition(fields[1]) ? 2 : 3];
        cursor = end + 1;
    }
    return (out + text.slice(cursor)).replace(/<bool[a-z0-9_]+=[01]>/gi, "");
}
