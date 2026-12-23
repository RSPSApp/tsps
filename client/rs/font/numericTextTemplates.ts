/** The native formatter maps malformed/overflowing declarations to zero. */
export function parseNumericTemplateValue(name: string, digits: string): bigint {
    if (!/^-?\d+$/.test(digits) || digits.length > 20) return 0n;
    const value = BigInt(digits);
    const isInt = name.toLowerCase().startsWith("int");
    const min = isInt ? -2147483648n : -9223372036854775808n;
    const max = isInt ? 2147483647n : 9223372036854775807n;
    return value >= min && value <= max ? value : 0n;
}
/** Integer templates emitted by revision 243 client scripts. Values stay exact above 2^53. */
export function resolveNumericTextTemplates(text: string): string {
    // One pass in text order, as the native formatter does: a reference reads the closest
    // definition before it (the skill tooltip, script 395, defines int_0 as the XP and then as the
    // next level's XP), and one with no definition before it reads -1.
    const values = new Map<string, bigint>();
    return text.replace(/<((?:int|long)[a-z0-9_]+)(?:=([^<>]*)|:([a-z0-9_]+))?>/gi, (_, name: string, defined: string | undefined, format: string | undefined) => {
        if (defined !== undefined) {
            values.set(name.toLowerCase(), parseNumericTemplateValue(name, defined));
            return "";
        }
        // A name with no definition before it reads -1 (native getInt/getLong), formatted as a
        // defined int would be; a long draws it plainly.
        const known = values.get(name.toLowerCase());
        if (known === undefined && !/^int/i.test(name)) return "-1";
        const value = known ?? -1n;
        if (format === "percent") return `${value}%`;
        const spacer = /^spacer(?:_(\d+)(_z)?)?$/.exec(format ?? "");
        if (!spacer) return value.toString();
        const places = Number(spacer[1] ?? 0);
        if (places > 18) return value.toString();
        const negative = value < 0n;
        const digits = (negative ? -value : value).toString().padStart(places + 1, "0");
        const whole = (places ? digits.slice(0, -places) : digits).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
        const fraction = places ? (spacer[2] ? digits.slice(-places) : digits.slice(-places).replace(/0+$/, "")) : "";
        return `${negative ? "-" : ""}${whole}${fraction ? "." + fraction : ""}`;
    });
}
