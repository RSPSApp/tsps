const ESCAPES: Readonly<Record<string, string>> = { "<": "<lt>", ">": "<gt>", "@": "<at>", "\n": "<br>", "\r": "" };
const UNESCAPES: Readonly<Record<string, string>> = { lt: "<", gt: ">", at: "@", nbh: "-", br: "\n", n: "\n" };

/** RuneLite's net.runelite.client.util.Text, the parts ported plugins use. */
export const Text = {
    /** Strips `<col=…>`, `<br>` and every other tag (RuneLite's removeTags). */
    removeTags(text: string): string {
        return text.replace(/<[^>]*>/g, "");
    },

    /** Text to show as it is typed: `<` and `>` are no tags. */
    escapeJagex(text: string): string {
        return text.replace(/[<>@\n\r]/g, (c) => ESCAPES[c]);
    },

    /** The text as it is shown: `<lt>`, `<gt>`, `<at>`, `<nbh>` and line breaks as themselves, other tags gone. */
    unescapeJagex(text: string): string {
        return text.replace(/<([^>]*)>/g, (_, tag: string) => (Object.hasOwn(UNESCAPES, tag) ? UNESCAPES[tag] : ""));
    },

    /** Strips every tag but the ones that stand for a character. */
    removeFormattingTags(text: string): string {
        return text.replace(/<[^>]*>/g, (tag) => (/^<(lt|gt|at|nbh)>$/.test(tag) ? tag : ""));
    },

    /** A player's name without the icon before it, and with plain spaces. */
    sanitize(name: string): string {
        return (name.includes("<img") ? name.slice(name.lastIndexOf(">") + 1) : name).replace(/\u00A0/g, " ");
    },

    /** An enum's name to show: `TOP_LEFT` is "Top Left". */
    titleCase(name: string): string {
        return name.toLowerCase().replace(/_/g, " ").replace(/(^| )[^ ]/g, (start) => start.toUpperCase());
    },

    /** Whether each of the terms is in a keyword, or nearly the same as one. */
    matchesSearchTerms(terms: Iterable<string>, keywords: readonly string[]): boolean {
        return [...terms].every((term) => keywords.some((keyword) => keyword.includes(term) || similarity(keyword, term) > 0.9));
    },

    /**
     * RuneLite's sanitizeMultilineText: a hyphenated line break joins its word, other `<br>` and
     * `<n>` breaks become spaces, runs of spaces collapse to one, then every tag goes. Not trimmed.
     */
    sanitizeMultilineText(text: string): string {
        return Text.removeTags(
            text.replace(/-<br>/g, "-").replace(/<br>/g, " ").replace(/-<n>/g, "-").replace(/<n>/g, " ").replace(/ +/g, " "),
        );
    },

    /** RuneLite's fromCSV: the comma-separated parts of a line, each trimmed, empty ones dropped. */
    fromCSV(csv: string): string[] {
        return csv.split(",").map((part) => part.trim()).filter((part) => part.length > 0);
    },

    /** The parts with commas between them, without spaces. */
    toCSV(parts: Iterable<string>): string {
        return [...parts].join(",");
    },

    /** RuneLite's standardize: lower case, no tags, collapsed whitespace, for comparing names. */
    standardize(text: string): string {
        return Text.removeTags(text).replace(/ /g, " ").replace(/\s+/g, " ").trim().toLowerCase();
    },

    /** RuneLite's toJagexName: non-breaking spaces, underscores and hyphens to spaces, other non-ASCII characters gone, trimmed. */
    toJagexName(text: string): string {
        return text.replace(/[\u00A0_-]/g, " ").replace(/[^\x00-\x7f]/g, "").trim();
    },
};

/** Jaro-Winkler as Apache's commons-text 1.2 has it: 1 for the same text, 0 for nothing in common. */
function similarity(a: string, b: string): number {
    const [short, long] = a.length > b.length ? [b, a] : [a, b];
    const range = Math.max(0, (long.length >> 1) - 1);
    const taken = new Set<number>();
    const matched = [...short].filter((letter, i) => {
        for (let j = Math.max(0, i - range); j <= Math.min(long.length - 1, i + range); j++) {
            if (taken.has(j) || long[j] !== letter) continue;
            taken.add(j);
            return true;
        }
        return false;
    });
    const count = matched.length;
    if (count === 0) return 0;
    const inOrder = [...taken].sort((x, y) => x - y).map((j) => long[j]);
    const swapped = matched.filter((letter, i) => letter !== inOrder[i]).length >> 1;
    const jaro = (count / a.length + count / b.length + (count - swapped) / count) / 3;
    let prefix = 0;
    while (prefix < short.length && a[prefix] === b[prefix]) prefix++;
    return jaro < 0.7 ? jaro : jaro + Math.min(0.1, 1 / long.length) * prefix * (1 - jaro);
}
