// Builds data/definitions/npc-combat-sounds.json from the rsprox.net captures
// (https://rsprox.net/database). It imports a .ts file, so it needs Node 22.18 or later (type stripping on by
// default); on 22.6-22.17 run it as `node --experimental-strip-types scripts/mine-npc-combat-sounds.mjs`.
//
// INPUT FORMATS. Either the text RSProx's own decoder, the
// `net.rsprox.proxy.cli.BinaryToStringCommandKt` class in the RSProx launcher repository, writes for a
// `.bin` recording: one file per recording, packet lines of the form `[tick] <- PacketName(fields)`:
//   [176] <- SynthSound(id=2811, loops=1, delay=20)
//   [176] <- NpcInfo(updates={904=Active(x=3431, ..., extendedInfo=[SequenceExtendedInfo(id=1517, delay=0)])})
// To get them, run that class over the `.bin` files from the database (java -cp "*"
// net.rsprox.proxy.cli.BinaryToStringCommandKt -name=<recording>, from the launcher's repository folder,
// with user.home pointing at a folder that holds the recording), then:
//
//   rg -N --with-filename --glob "*.txt" "^\[[0-9]+\] <- (NpcInfo|SynthSound)" <decoded dir> \
//     | node scripts/mine-npc-combat-sounds.mjs --out data/definitions/npc-combat-sounds.json
//
// It also reads the transcripts RSProx's TranscribeCommandKt writes (the `rsprox_transcripts/<rev>/<rec>.txt`
// files of rsprox_index.py in osrs-captures), where every NPC line names its id and every animation its gameval:
//   [322]
//       [synth_sound] id=dark_beast_attack (389), delay=20
//       [npc_info_small_v5]
//           [walk] npc=(index=26936, id=mourning_dark_beast (4005), coord=(3227, 12394, 0)), ...
//               [sequence] id=dark_beast_update_attack (2731)
//               [hit] id=16, value=4, limit=8
// Feed it every tick header, packet header, NPC line and NPC sequence/hit line:
//
//   rg -N --with-filename --glob "*.txt" "^(\[[0-9]+\]$| {4}\[| {8}\[[a-z_]+\] npc=| {12}\[(sequence|hit)\] )" \
//     <rsprox_transcripts dir> | node scripts/mine-npc-combat-sounds.mjs --out data/definitions/npc-combat-sounds.json
//
// `--out` writes the file only once the run is checked. The run is refused (exit 1, the file left as it
// is) if it read no NpcInfo or no SynthSound lines, or built no NPCs: a plain `>` redirect would empty
// the table when the input is in another format.
//
// `--check-table` reads no captures and exits 1 when a committed entry is a sound the scan would drop
// (run by tests/mine-npc-combat-sounds.test.cjs).
//
// `--apply-recorded` reads no captures either: it writes the rows of scripts/npc-recorded-sounds.json into the
// committed table, as a full run does at its end. Run it after adding a row there.
//
// Live sends an NPC's combat sounds as private synths (SynthSound) to the player in the fight, in
// the same tick as the NPC's own update: a hit sound when the NPC is hit, an attack sound when it
// plays an attack animation, a death sound when it plays its death animation. The packet names no
// NPC, so a sound is tied to an NPC id by how reliably it shows up in that NPC's ticks:
//   - a tick counts for "hit" when the NPC took a hitsplat and played no attack animation, for
//     "attack" when it played an attack animation and took no hitsplat, for "death" when it played
//     its death animation (animations are classed by a gameval name that says attack or death first, with
//     NpcDefinitionLoader's rule: `dark_beast_update_attack` is an attack; then by
//     npc-captured-animations.json. The BinaryToString text names no animation, so there only the captured
//     classes count);
//   - a sound is kept for an NPC when it is in at least MIN_SHARE of that NPC's ticks of the kind,
//     at least MIN_TICKS times;
//   - a sound is NPC-specific only if the NPCs it was kept for account for at least
//     MIN_SPECIFIC of every tick it was sent in (counting each of their ticks of the event, also those
//     that mixed an attack with a hit): that drops weapon swings, armour and voices that
//     happen to ride along with whatever the player was fighting.
// A sound's delay is its most common delay in the captures.
//   - a sound the server already plays somewhere else (a boss plugin, Sound.ts, another data file) is
//     left out, so it is never sent twice; only code counts (digits in comments and strings don't), and the
//     quest plugins don't, as their scenes play sounds for scripted actors outside combat. SCOPED_SOUNDS
//     narrows a plugin's sound to the NPCs it plays it for.
import fs from "node:fs";
import readline from "node:readline";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { animationRoleByName } from "../src/main/typescript/elvarg/game/definition/CombatAnimationRoles.ts";

const MIN_TICKS_OF_KIND = 12;
const MIN_CO = 8;
const MIN_SHARE = 0.6;
const MIN_SPECIFIC = 0.3;
// A variant no capture shows fighting sounds as the same monster that one does (variant -> that id): the
// Wilderness Slayer Cave's abyssal demon (11239) and jelly (11241), only ever recorded walking past or not at all.
// The Chambers of Xeric forms no capture shows dying take the rows of the form one does (Vespula, Tekton, the
// large Muttadile, the melee Vanguard, the other shamans).
const SOUNDS_AS = new Map([[11239, 415], [11241, 437], [7530, 7531], [7532, 7531], [7540, 7542], [7543, 7542], [7544, 7542],
    [7545, 7542], [7541, 7542], [7549, 7548], [7561, 7563], [7525, 7527], [7526, 7527], [7744, 7573], [7745, 7574]]);
/**
 * A variant the captures miss some of the kinds of, taken from the monster it is a form of (variant -> that
 * id); what it already has of its own is kept. The Inferno's summoned Jal-Xil, Jal-Zek and JalTok-Jad
 * (7702-7704) are only ever met inside TzKal-Zuk's fight, which no public capture reaches, so none of the
 * three is seen dying - live plays the death sound the same monster plays in the waves.
 */
const SOUNDS_LIKE = new Map([
    // Each Scavenger beast died once in the captures (rsprox 3389), with the same sound: one of them was in the table.
    [7548, 7549],
    [7702, 7698], [7703, 7699], [7704, 7700],
    // Warriors' Guild basement Cyclopes (2137-2142) share the same hit/attack/death sounds as 2140
    // and upstairs 2463-2468 (rev-243 15a777e3384040ec96e4dc50bd78824b@4759,4763,4812,4887); public
    // captures miss attack/death ticks on some of the other five basement variants.
    [2137, 2140], [2138, 2140], [2139, 2140], [2141, 2140], [2142, 2140],
    // Fire Giants 2075-2077 inherit any missing hit 451 / attack 447 / death 450 sounds from 2078.
    [2075, 2078], [2076, 2078], [2077, 2078],
    // Catacombs Greater Demon 7246 and Wilderness Slayer Cave Greater Demons 7871-7873 keep any mined
    // sounds (e.g. hit 399) and inherit missing hit 399 / attack 397 / death 398 from 7244.
    [7246, 7244], [7871, 7244], [7872, 7244], [7873, 7244],
    // Hellhound 104 (rev-243 4e067f435fb347878b852d8f71da2924@3312,3316 proves attack 3717 and @3385
    // proves death 3718) and POH Hellhound 135 keep their mined hit 3719 and inherit missing attack 3717 +
    // death 3718 from 105; Wilderness Slayer Cave Hellhound 7877 inherits missing sounds from 7256.
    [104, 105], [135, 105], [7877, 7256],
    // Turoth variants 427 (slayer_turoth_dad: 623cd003d8a14b56939d3c8c8717beb8@8187 hit 875,
    // @8188,8196 attack 873, @8198 death 874), 428, and 430 (slayer_turoth_baby: @8019,8023 attack 873,
    // @8022 hit 875) inherit missing hit 875 / attack 873 / death 874 from Turoth 429.
    [427, 429], [428, 429], [430, 429],
    // Aberrant & Abhorrent Spectres (2-7, 7402; variants 3, 6, 7, 7402) inherit missing
    // hit 275 / attack 272 / death 274 from Aberrant Spectre 5.
    [3, 5], [6, 5], [7, 5], [7402, 5],
    // Black Demons (240, 2048-2049, 2051-2052, 5874-5877, 7242-7243, 7876) inherit hit 404 / attack 400 /
    // death 403 from Black Demon 2050 (rev-243 normal de7311f958034c389df17888a319070e@5558-5564 proves
    // 5874 plays attack 400, hit 404 and death 403).
    [240, 2050], [2048, 2050], [2049, 2050], [2051, 2050], [2052, 2050],
    [5874, 2050], [5875, 2050], [5876, 2050], [5877, 2050], [7242, 2050], [7243, 2050], [7876, 2050],
    // Catacombs and Wilderness Slayer Cave Lesser Demons (7247-7248, 7865-7867) inherit hit 404 /
    // attack 400 / death 403 from Lesser Demon 2005 (rev-243 normal
    // cb8f268e2ce7447ab66be3701d09505d@11498-11566 proves 7247 plays 400/404/403).
    [7247, 2005], [7248, 2005], [7865, 2005], [7866, 2005], [7867, 2005],
    // Smoke Dungeon (423) and Wilderness Slayer Cave (11238) Dust Devils inherit hit 416 / attack 414 /
    // death 415 from Catacombs Dust Devil 7249 (rev-243 normal
    // a2400302a3fb4b8f892795cd970ce45d@3461-3494 proves 423 plays 416/414/415).
    [423, 7249], [11238, 7249],
    // Wyrmlings (13031, 16296, 16297) inherit full hit 4084 / attack 4085 / death 4105 from Wyrmling 13032;
    // Wyrms (8610, 8611) and Shadow / Bloodthirsty Shadow Wyrms (10398, 10399, 12584, 12585; sibling-inferred
    // from Wyrm 8610/8611, not directly recorded) inherit hit 4084 and death 4105 while SCOPED_SOUNDS filters
    // out attack 4085 because Wyrms.plugin.js sends melee [4085, 0] vs magic [4085, 5] + [1965, 20] itself.
    [8610, 13032], [8611, 13032], [10398, 13032], [10399, 13032], [12584, 13032], [12585, 13032],
    [13031, 13032], [16296, 13032], [16297, 13032],
]);
/**
 * Recorded combat sounds that seasonal/non-normal captures dilute below MIN_SHARE or miss on an otherwise
 * mined NPC (npc id -> { kind: [[sound, delay], ...] }); filled only when the NPC already appears in the run,
 * the kind is missing, and the server does not already play the sound for that NPC.
 */
const RECORDED_SOUNDS = new Map([
    // Melzar's Maze lesser demon, normal rev 243 ad3d17b3bc2a41959eb0c3ca0f646ab4.
    // Sequence 64 with private 3746 every four ticks at 19373–19413, then 67 with 3747 at 19416.
    [3982, { attack: [[3746, 0]], death: [[3747, 0]] }],
    // Mithril dragon 2919: sequence 92 and synth 409 together on normal worlds (rev 243).
    // rsprox.com a916d5c954c6446296b251aa6bdfc54e@6185, 9d2729d2b4e6440a9ecc7e8781d5c267@6761.
    [2919, { death: [[409, 0]] }],
    // Blue dragon 267: normal rev-243 sequence 92 and synth 409 on the same tick
    // (rsprox.com db1de8c79abf40dcbc4a6e81251646b3@2208, 7540d1398ade4e04aee69237b00be6fd@3720).
    [267, { death: [[409, 0]] }],
    // Dharok the Wretched (1673): 16 seasonal/non-normal recordings contain ~1,370 attack ticks without
    // synth 1319, diluting it below MIN_SHARE, whereas normal-world rev-243 captures play 1319 on 46/46
    // attacks (rsprox.com 13a4d17371a943bf84cc50321d52be97@1025-1039,
    // 5d4fad13f5f447e281cab63cdba12507@9061-9075, 243/922226 t9061).
    [1673, { attack: [[1319, 0]] }],
    // Greater Demons (2025-2032, 7244-7245): rev-243 normal captures play black_demon_attack (397)
    // (2d599546cf384c9abd116c85896e6256@2978,2982,2986,3014,
    // 55dab8621ea54ba9ba9343b851c84465@2332,2336,2340,2344).
    ...[2025, 2026, 2027, 2028, 2029, 2030, 2031, 2032, 7244, 7245].map((id) => [id, { attack: [[397, 0]] }]),
    // Hellhounds (105, 7256): rev-243 normal capture c8384a71b3a34dcdb26735b9f8076897@28,32,36 proves
    // dog_attack (3717) on Stronghold Hellhound 105 (and 4e067f435fb347878b852d8f71da2924@3312,3316 proves
    // 3717, with @3385 proving death 3718, on Hellhound 104); 7256 (kourend_hellhound) is the Catacombs
    // sibling already sharing hit 3719, death 3718, and attack sequence 6562 (dog_update_small_dog_attack).
    ...[105, 7256].map((id) => [id, { attack: [[3717, 0]] }]),
    // Pyrefiends & Pyrelords (433-436, 3139, 6762, 6795): rev-243 normal captures play pyrefiend_attack (696)
    // (1d894207cf6a4b4b9ba1940ab435f098@9433,9447,9451,9455).
    ...[433, 434, 435, 436, 3139, 6762, 6795].map((id) => [id, { attack: [[696, 0]] }]),
    // Fire Giants (2078-2083, 7251-7252): rev-243 normal captures play 447 on both unarmed (4666) and sword (4667)
    // attacks (4bb7d9a434a049a4ad93afb12063c704@12205,12210,12215,12296,12301).
    ...[2078, 2079, 2080, 2081, 2082, 2083, 7251, 7252].map((id) => [id, { attack: [[447, 0]] }]),
    // Turoth (429): in rev-243 normal capture 623cd003d8a14b56939d3c8c8717beb8, 429 (slayer_turoth_child)
    // plays hit 875 @8211 and attack 873 @8213; sibling 427 (slayer_turoth_dad) plays hit 875 @8187,
    // attack 873 @8188,8196 and death 874 @8198; sibling 430 (slayer_turoth_baby) plays attack 873
    // @8019,8023 and hit 875 @8022.
    [429, { attack: [[873, 0]], death: [[874, 0]] }],
    // Aberrant & Abhorrent Spectres (2-7, 7402): rev-243 normal capture 7b53bcc897d643bd9606cc6f70948d09@10209,10213,10217,10221
    // proves attack 272 on 5; 2 and 4 share identical hit 275, death 274 and attack sequence 1507 (3, 6, 7, 7402 inherit via SOUNDS_LIKE).
    ...[2, 4, 5].map((id) => [id, { attack: [[272, 0]] }]),
    // Black Demon (2050): rev-243 normal capture de7311f958034c389df17888a319070e@5558-5564 proves 5874
    // plays attack 400, hit 404 and death 403; donor 2050 already has hit 404 and attack 400.
    [2050, { death: [[403, 0]] }],
    // Wyrmling (13032): scoping 4085 off magic-capable Wyrms (8610, 8611, 10398, 10399, 12584, 12585)
    // leaves their 4085 ticks in soundTicks.get(4085), dropping 13032's share below MIN_SPECIFIC on a
    // full-corpus rerun, whereas 13032 plays 4085@0 on 133/135 recorded melee ticks (8270) and propagates
    // to Wyrmlings 13031, 16296, 16297 via SOUNDS_LIKE while !isKnown still strips 4085 from magic-capable Wyrms.
    [13032, { attack: [[4085, 0]] }],
]);

const here = path.dirname(fileURLToPath(import.meta.url));

/**
 * The text of a JS/TS file with every digit inside a comment or string literal blanked, so a capture note
 * ("ticks 154, 389") or a line of dialogue ("1,500 coins") next to the word "sound" is no sound id. Words
 * stay, so a quoted key (`"sound": 433`) still names its sound.
 */
function codeDigitsOnly(text) {
    const out = text.split("");
    let state = null; // null (code), "//", "/*", or the quote that opened a string
    for (let i = 0; i < out.length; i++) {
        const c = text[i];
        if (state === null) {
            if (c === "/" && text[i + 1] === "/") { state = "//"; i++; }
            else if (c === "/" && text[i + 1] === "*") { state = "/*"; i++; }
            else if (c === "'" || c === '"' || c === "`") state = c;
            continue;
        }
        if (state === "//" ? c === "\n" : state === "/*" ? c === "*" && text[i + 1] === "/"
            : c === state || (c === "\n" && state !== "`")) {
            if (state === "/*") i++;
            state = null;
            continue;
        }
        if (c === "\\" && state !== "//" && state !== "/*") { i++; continue; }
        if (c >= "0" && c <= "9") out[i] = " ";
    }
    return out.join("");
}

/** Quest plugins play their sounds in scenes for scripted actors, not through the combat hooks this table feeds. */
const QUESTS = path.join(here, "..", "plugins", "quests");
const skipDir = (dir, name) => name === "node_modules" || name === "dist" || path.join(dir, name) === QUESTS;

/**
 * Sound ids the server already sends: any number in the code of a `sound` statement, outside
 * data/definitions and the quest plugins (a Watchtower cutscene playing the dragon hit sound 410 is no
 * reason for every dragon to fight in silence).
 */
function knownSounds() {
    const known = new Set();
    const walk = (dir) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const file = path.join(dir, entry.name);
            if (entry.isDirectory()) { if (!skipDir(dir, entry.name)) walk(file); continue; }
            if (!/\.(js|ts)$/.test(entry.name)) continue;
            const text = codeDigitsOnly(fs.readFileSync(file, "utf8"));
            for (const m of text.matchAll(/sound/gi)) {
                let end = m.index;
                let depth = 0;
                for (; end < Math.min(text.length, m.index + 600); end++) {
                    const c = text[end];
                    // Brackets of every kind: `HIT_SOUND = Object.freeze({\n  mirrorback: [4020, 9],` spans lines.
                    if (c === "[" || c === "{" || c === "(") depth++;
                    else if (c === "]" || c === "}" || c === ")") depth--;
                    else if ((c === "\n" || c === ";") && depth <= 0) break;
                }
                for (const n of text.slice(m.index, end).matchAll(/(?<![\w.])(\d{1,5})(?![\w.])/g)) known.add(Number(n[1]));
            }
        }
    };
    for (const dir of ["src", "plugins"]) walk(path.join(here, "..", dir));
    // JSON data beside the plugins: numbers under any key containing "sound", but not one that names a
    // property of a sound (grotesque-guardians.json's `"soundDelay": 230` is a delay, not sound 230).
    const isSoundKey = (k) => /sound/i.test(k) && !/sounds?_?(delay|range|radius|ticks|step|points|attenuation|at)$/i.test(k);
    const json = (value, inSound) => {
        if (Array.isArray(value)) value.forEach((v) => json(v, inSound));
        else if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) json(v, inSound || isSoundKey(k));
        else if (typeof value === "number" && inSound) known.add(value);
    };
    const walkJson = (dir) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const file = path.join(dir, entry.name);
            if (entry.isDirectory()) { if (!skipDir(dir, entry.name)) walkJson(file); continue; }
            if (entry.name.endsWith(".json")) { try { json(JSON.parse(fs.readFileSync(file, "utf8")), false); } catch { /* not data */ } }
        }
    };
    walkJson(path.join(here, "..", "plugins"));
    return known;
}
const known = knownSounds();
/**
 * Sounds a plugin plays for some NPCs only: left out for those, kept for every other NPC that makes them.
 * An empty list is a send that never goes with the combat hooks' own for any NPC this table names: one
 * tied to no NPC's own hit, attack or death (a projectile landing, a trap), or one a
 * scripted fight sends from its own script while its NPC never attacks through the combat hooks.
 *
 * Every sound the scan finds that this table still sends needs a line here: `--check-table` (run by
 * tests/mine-npc-combat-sounds.test.cjs) fails on any table entry the scan would drop on the next run, so
 * a plugin that starts playing one of the table's sounds cannot quietly make the table unreproducible.
 */
const SCOPED_SOUNDS = new Map([
    // The Chambers of Xeric's jewelled crabs shatter with it (minigames/cox); other NPCs keep their death sound.
    [719, [7576, 7577, 7578, 7579]],
    // The quest Elvarg plays her own area sounds. Other dragons keep their private death sound.
    [409, [816, 8033]],
    [4020, [13671]], // the Araxxor Mirrorback's hit (bosses/araxxor); Nylocas and other araxytes keep it
    // Vorkath's ranged shot landing (bosses/vorkath), then the Inferno's four, whose plugin sends the
    // rock, magic and arrow sounds itself, the arrow 50 cycles late (plugins/minigames/inferno).
    [3403, [8059, 8061, 7693, 7694, 7695]], // the rock landing: Vorkath, Jal-Ak, Jal-AkRek-Mej, Jal-AkRek-Xil
    [595, [7693, 7694, 7695]], // the blob's magic: Jal-Ak, Jal-AkRek-Mej, Jal-AkRek-Xil; Jal-AkRek-Ket keeps it
    [598, [7698]], // Jal-Xil's shot; Jal-Zek and every other shooter keep it
    // Akkha's own hit reaction: the Path of Het's boss room sends toa_akkha_defend_01 itself, as live
    // does - an area sound of range 10 at the NPC, where this table's sounds are private synths on
    // the attacker. Live's rev 227 and rev 243 captures both carry it as a sound_area_v2 on the hit
    // tick, so nothing here should send it as a synth again; every other NPC keeps it.
    [5688, [
        11789, 11790, 11791, 11792, 11793, 11794, 11795, 11796, 11797, 11798, 11799, // Akkha's forms, then his shadows
    ]],
    // Mage Arena I's Kolodion (minigames/magearena) plays his own: a death sound per form and a cast sound
    // per god spell. Giants keep their hit 451, the NPCs that make 399 keep it, the battle mages their casts.
    [451, [1606]], [399, [1609]], // KOLODION_4's and KOLODION_7's deaths
    [1652, [1605, 1606, 1607, 1608, 1609]], [1654, [1605, 1606, 1607, 1608, 1609]], // Claws of Guthix, Flames of Zamorak
    [448, [8736]], // the Iorwerth moss giant's attack (npcs/IorwerthMossGiants); other giants keep it
    [397, [3130]], // Tstanon Karlak's attack (bosses/godwars/Zamorak.GodWars); Greater Demons keep it
    [3717, [7935]], // Revenant hellhound's attack (npcs/revenants/Data.Revenants); Hellhounds keep it
    [696, [7932]], // Revenant pyrefiend's attack (npcs/revenants/Data.Revenants); Pyrefiends & Pyrelords keep it
    [600, [12818]], // the Colosseum Manticore's hit, an area sound (minigames/colosseum); the TzHaar keep it
    [822, [7859]], // Derwen's summon (Mage Arena II followers); the tanglefoot keeps it
    [272, [499]], // Thermonuclear smoke devil's attack (bosses/data/thermonuclear-smoke-devil.json, Fight.ThermonuclearSmokeDevil.js); Aberrant & Abhorrent Spectres (2-7, 7402) keep it
    [274, [5867, 5868, 5869]], // Cerberus's summoned souls leaving (bosses/data/cerberus.json); Aberrant & Abhorrent Spectres (2-7, 7402) keep it
    [4085, [8610, 8611, 10398, 10399, 12584, 12585]], // magic-capable Wyrms (npcs/Wyrms.plugin.js sends melee [4085, 0] vs magic [4085, 5] + [1965, 20]); Wyrmlings keep it
    [276, [7410]], // the greater abyssal demon's every attack (npcs/superiors/GreaterAbyssalDemon.Superiors.js); the other abyssal demons keep it
    [1075, []], // the Supreme pet in a house's pet arena, an area sound (skills/construction/Menagerie.Construction.js); Dagannoth Rex keeps his attack
    [312, []], // Darkmeyer Frank's petting sound (npcs/DarkmeyerFrank)
    [2714, []], // a player's granite maul (Sound.ts); an NPC with one keeps it as its attack
    [713, []], // a cat pet's catch of a rat, the same rat_hit synth (npcs/pets/Chase.Pets); the rats' own hit keeps it
    [606, []], [607, []], // the Hunter lizard trap's spook and escape (skills/hunter/Dungeon.Hunter)
    [882, []], // a juvenile vampyre dusting when cured (npcs/vampyrejuveniles), not a combat death
    [1980, []], // a blocked hit on a player's Neitiznot shield (plugins/combat/data/block-sounds.json); the Feud's bandit 738 keeps it as its hit
    [512, []], // Wintertodt's pyromancer falling, an area sound at the brazier (minigames/wintertodt); humans keep their death synth
    // Scripted fights whose sounds the combat hooks don't add: the Echo Dusk's cone, on the same id (7888) the
    // normal Grotesque Guardians fight attacks with (its hook swing says it plays its own sounds); Kephri's
    // throw, her room resetting her combat;
    // Tithe Farm's watering graphic, on a line that also names its sounds; as a sound 410 is dragon_hit.
    [410, []],
    // Ba-Ba's boulder wave and rockfall, area sounds of her room's script (the Wardens' Ba-Ba keeps 6014).
    [428, []], [1471, []], [6435, []], [5960, []], [6014, []],
    // The Wardens' room (minigames/toa/Wardens.TombsOfAmascut.js) sends each of these once, with the sequence it belongs to:
    // Tumeken's Warden (11749) is struck only as the second phase wakes, and its attacks are the platforms' specials.
    ...[6065, 6205, 6249, 6167, 6150, 6091, 6178, 6101, 6037].map((sound) => [sound, [11749]]), // the waking
    ...[6142, 6085, 6043, 6155, 6226, 6061, 6220, 6261].map((sound) => [sound, [11749]]), // a full platform's special
    ...[6228, 6109, 6196].map((sound) => [sound, [11755]]), // the second phase's end
    [233, []], // no sound there: the delay of the waking's 6091 (WAKE_SOUNDS); the abyssal walker keeps its attack
]);
/**
 * Rows read off single recordings (scripts/npc-recorded-sounds.json: npc, kind, sound, delay, the ticks of
 * that kind which carried it, and where). They fill a kind the scan left out: a monster the captures of a
 * full run show too rarely, or whose sound a plugin plays for some other NPC (a Bandos bodyguard's 469 is
 * every hobgoblin's attack). Nothing else on the server plays these for the NPC they name.
 */
const RECORDED_ROWS = JSON.parse(fs.readFileSync(path.join(here, "npc-recorded-sounds.json"), "utf8")).rows;
// A variant in SOUNDS_AS takes the rows of the monster it sounds as too.
for (const [variant, id] of SOUNDS_AS) {
    RECORDED_ROWS.push(...RECORDED_ROWS.filter((row) => row.npc === id).map((row) => ({ ...row, npc: variant })));
}
const recordedKeys = new Set(RECORDED_ROWS.map((row) => `${row.npc}|${row.kind}|${row.sound}`));
/** Fills the kinds `table` has no sound for; one it has stays. */
function fillRecorded(table) {
    const filled = new Set();
    for (const { npc, kind, sound, delay } of RECORDED_ROWS) {
        const key = `${npc}|${kind}`;
        if (table[npc]?.[kind] && !filled.has(key)) continue;
        filled.add(key);
        const list = ((table[npc] ??= {})[kind] ??= []);
        list.push([sound, delay]);
        list.sort((a, b) => a[0] - b[0]);
    }
}
const isKnown = (sound, npc, kind) => {
    if (recordedKeys.has(`${npc}|${kind}|${sound}`)) return false;
    // 2548 is also a player weapon/web slash. Only the recorded key skeleton gets an exception.
    if (sound === 2548 && npc === 3972 && kind === "attack") return false;
    return known.has(sound) && (SCOPED_SOUNDS.get(sound)?.includes(npc) ?? true);
};
// `--check-table`: read no captures; list every entry of the committed table that this scan would leave out
// on the next run (exit 1 if any), so the table stays what a rerun on the same captures writes.
if (process.argv.includes("--check-table")) {
    const table = JSON.parse(fs.readFileSync(path.join(here, "../data/definitions/npc-combat-sounds.json"), "utf8")).npcs;
    const dropped = [];
    for (const [npc, kinds] of Object.entries(table)) {
        for (const [kind, list] of Object.entries(kinds)) {
            for (const [sound] of list) if (isKnown(sound, Number(npc), kind)) dropped.push(`${npc} ${kind} ${sound}`);
        }
    }
    if (dropped.length) {
        console.error(`mine-npc-combat-sounds: ${dropped.length} table entries are sounds the server already plays and `
            + `would be left out on the next run; scope them in SCOPED_SOUNDS (or leave them out of the table):\n  ${dropped.join("\n  ")}`);
        process.exit(1);
    }
    console.log("mine-npc-combat-sounds: the table agrees with the already-played scan.");
    process.exit(0);
}
/** Fixed key order, so a rerun on the same captures gives the same bytes whatever order rg read the files in. */
function tableText(comment, table) {
    const ordered = (npc) => Object.fromEntries(["hit", "attack", "death"].filter((kind) => npc[kind]).map((kind) => [kind, npc[kind]]));
    return "{\n \"$comment\": " + JSON.stringify(comment) + ",\n \"npcs\": {\n"
        + Object.entries(table).sort((a, b) => Number(a[0]) - Number(b[0]))
            .map(([id, npc]) => `  "${id}": ${JSON.stringify(ordered(npc))}`).join(",\n") + "\n }\n}\n";
}
if (process.argv.includes("--apply-recorded")) {
    const file = path.join(here, "../data/definitions/npc-combat-sounds.json");
    const table = JSON.parse(fs.readFileSync(file, "utf8"));
    fillRecorded(table.npcs);
    fs.writeFileSync(file, tableText(table.$comment, table.npcs));
    process.exit(0);
}
const captured = JSON.parse(fs.readFileSync(path.join(here, "../data/definitions/npc-captured-animations.json"), "utf8")).npcs;
const animKind = new Map();
for (const [id, npc] of Object.entries(captured)) {
    const kinds = new Map();
    for (const [anim, v] of Object.entries(npc.seen ?? {})) {
        const best = Math.max(v[0], v[1], v[2]);
        if (best < 2) continue;
        kinds.set(Number(anim), v[0] === best ? "death" : v[2] === best ? "attack" : "block");
    }
    animKind.set(Number(id), kinds);
}

/**
 * "attack", "death" or null for an animation an NPC played. A gameval name that says attack or death comes
 * first (`dog_update_wolf_attack` is an attack, though a dire wolf's few captured sightings class it a
 * block), then the captured class: a name that only says block doesn't overrule it (`scarab_parry` is the
 * scarab swarm's death, 23 captured sightings).
 */
function animationKind(npc, anim, name) {
    const named = animationRoleByName(name ?? null);
    const role = named === "attack" || named === "death" ? named : animKind.get(npc)?.get(anim) ?? null;
    return role === "attack" || role === "death" ? role : null;
}

const inc = (map, key, by = 1) => map.set(key, (map.get(key) ?? 0) + by);
const co = new Map(); // `${sound}|${kind}:${npc}` -> ticks
const soundTicks = new Map();
const kindTicks = new Map(); // `${kind}:${npc}` -> ticks
const delays = new Map(); // `${sound}|${delay}` -> count
let file = null;
let index = new Map();
let tick = null;
let sounds = new Set();
let kinds = new Set();
let tickNpcs = new Map(); // transcript input: npc id -> { attack, death, hit } this tick
let block = null; // transcript input: the packet the current indented lines belong to
let transcriptNpc = null; // transcript input: the NPC the current extended-info lines belong to
let transcriptIndex = null; // transcript input: that NPC's index
let lastHitMine = new Map(); // transcript input: npc index -> whether its last hitsplat was the recording player's

const npcState = (map, npc) => {
    let state = map.get(npc);
    if (!state) map.set(npc, (state = { attack: false, death: false, hit: false }));
    return state;
};

function addKinds(seen) {
    for (const [npc, s] of seen) {
        if (s.death) kinds.add(`death:${npc}`);
        else if (s.hit && !s.attack) kinds.add(`hit:${npc}`);
        else if (s.attack && !s.hit) kinds.add(`attack:${npc}`);
        // Every tick the NPC attacked or was hit, whatever else it did: what the specificity test credits.
        if (!s.death && s.attack) kinds.add(`any-attack:${npc}`);
        if (!s.death && s.hit) kinds.add(`any-hit:${npc}`);
    }
}

function flush() {
    if (tick === null) return;
    // A death counts once the tick's hits are read: not when the NPC's last hitsplat was another player's.
    for (const state of tickNpcs.values()) {
        if (state.deathAt) state.death = state.deathAt.some((i) => lastHitMine.get(i) !== false);
    }
    addKinds(tickNpcs);
    tickNpcs = new Map();
    for (const key of kinds) inc(kindTicks, key);
    for (const sound of sounds) {
        inc(soundTicks, sound);
        for (const key of kinds) inc(co, `${sound}|${key}`);
    }
    tick = null;
    sounds = new Set();
    kinds = new Set();
}

function readNpcInfo(line) {
    const starts = [];
    const entry = /(?:\{|, )(\d+)=([A-Za-z]+)/g;
    let match;
    while ((match = entry.exec(line))) starts.push([match.index, Number(match[1]), match[2]]);
    const seen = new Map(); // npc id -> { attack, death, hit }
    for (let i = 0; i < starts.length; i++) {
        const [from, slot, type] = starts[i];
        const body = line.slice(from, i + 1 < starts.length ? starts[i + 1][0] : line.length);
        if (type === "HighResolutionToLowResolution") { index.delete(slot); continue; }
        if (type === "LowResolutionToHighResolution") {
            const id = body.match(/id=(\d+)/);
            if (id) index.set(slot, Number(id[1]));
        }
        const npc = index.get(slot);
        if (npc === undefined) continue;
        const state = npcState(seen, npc);
        for (const m of body.matchAll(/SequenceExtendedInfo\(id=(\d+)/g)) {
            const kind = animationKind(npc, Number(m[1]), null);
            if (kind) state[kind] = true;
        }
        if (body.includes("HitExtendedInfo")) state.hit = true;
    }
    addKinds(seen);
}

/**
 * Hitsplat types that show another player's hit (RuneLite's HitsplatID: BLOCK_OTHER 13, DAMAGE_OTHER 17 and
 * its cyan/orange/yellow/white 19/21/23/25, poise 54, and the poison tsps sends others, 66). The sound of
 * such a hit goes to that player, so the tick is no hit tick for the recording, and an NPC whose last
 * hitsplat was such a hit dies as that player's kill.
 */
const OTHER_HITSPLATS = new Set([13, 17, 19, 21, 23, 25, 54, 66]);

/** One transcript line (tick header, packet, NPC or NPC extended info); returns false for any other line. */
function readTranscriptLine(line) {
    const header = line.match(/^\[(\d+)\]\s*$/);
    if (header) {
        const t = Number(header[1]);
        if (tick !== null && t !== tick) flush();
        tick = t;
        block = null;
        transcriptNpc = null;
        return true;
    }
    const packet = line.match(/^ {4}\[([a-z0-9_]+)\](.*)$/);
    if (packet) {
        block = packet[1];
        transcriptNpc = null;
        if (block.startsWith("npc_info")) npcInfoLines++;
        if (block === "synth_sound" && tick !== null) {
            synthLines++;
            const id = packet[2].match(/id=(?:[^,(]*\()?(\d+)\)?/);
            const delay = packet[2].match(/delay=(\d+)/);
            if (!id) return true;
            sounds.add(Number(id[1]));
            inc(delays, `${id[1]}|${delay ? delay[1] : 0}`);
        }
        return true;
    }
    if (!block?.startsWith("npc_info")) return /^ {8}/.test(line);
    const entity = line.match(/^ {8}\[[a-z_]+\] npc=\(index=(\d+), id=(?:[^,(]*\()?(\d+)\)?/);
    if (entity) { transcriptNpc = Number(entity[2]); transcriptIndex = Number(entity[1]); return true; }
    const info = line.match(/^ {12}\[(sequence|hit)\] (.*)$/);
    if (!info) return /^ {8}/.test(line);
    if (transcriptNpc === null) return true;
    const state = npcState(tickNpcs, transcriptNpc);
    if (info[1] === "hit") {
        const type = info[2].match(/^id=(?:[^,(]*\()?(\d+)\)?/);
        const mine = !type || !OTHER_HITSPLATS.has(Number(type[1]));
        lastHitMine.set(transcriptIndex, mine);
        if (mine) state.hit = true;
        return true;
    }
    const seq = info[2].match(/^id=(?:([A-Za-z0-9_]+) \()?(-?\d+)\)?/);
    if (!seq || Number(seq[2]) < 0) return true;
    const kind = animationKind(transcriptNpc, Number(seq[2]), seq[1]);
    if (kind === "death") (state.deathAt ??= []).push(transcriptIndex);
    else if (kind) state[kind] = true;
    return true;
}

let npcInfoLines = 0;
let synthLines = 0;
const lines = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
for await (const raw of lines) {
    let line = raw;
    const prefixed = raw.match(/^([^:]*\.txt):(.*)$/s);
    if (prefixed) {
        if (prefixed[1] !== file) {
            flush();
            file = prefixed[1];
            index = new Map();
            block = null;
            transcriptNpc = null;
            lastHitMine = new Map();
        }
        line = prefixed[2];
    }
    if (!line.startsWith("[") || /^\[\d+\]\s*$/.test(line)) { readTranscriptLine(line); continue; }
    const m = line.match(/^\[(\d+)\] <- (NpcInfo|SynthSound)/);
    if (!m) continue;
    const t = Number(m[1]);
    if (tick !== null && t !== tick) flush();
    tick = t;
    if (m[2] === "SynthSound") {
        synthLines++;
        const s = line.match(/id=(\d+), loops=\d+, delay=(\d+)/);
        sounds.add(Number(s[1]));
        inc(delays, `${s[1]}|${s[2]}`);
    } else {
        npcInfoLines++;
        readNpcInfo(line);
    }
}
flush();

const modalDelay = new Map();
for (const [key, count] of delays) {
    const [sound, delay] = key.split("|").map(Number);
    const best = modalDelay.get(sound);
    if (!best || count > best.count) modalDelay.set(sound, { delay, count });
}

// Candidate (sound, kind, npc) triples.
const candidates = new Map(); // sound -> [{ kind, npc, co }]
for (const [key, c] of co) {
    if (c < MIN_CO) continue;
    const [sound, target] = key.split("|");
    if (target.startsWith("any-") || isKnown(Number(sound), Number(target.split(":")[1]))) continue;
    const ticks = kindTicks.get(target);
    if (ticks < MIN_TICKS_OF_KIND || c / ticks < MIN_SHARE) continue;
    const [kind, npc] = target.split(":");
    if (!candidates.has(sound)) candidates.set(sound, []);
    candidates.get(sound).push({ kind, npc: Number(npc), co: c });
}

const npcs = {};
for (const [sound, list] of candidates) {
    // One sound belongs to one kind per NPC: the kind it follows most closely.
    const bestPerNpc = new Map();
    for (const item of list) {
        const share = item.co / kindTicks.get(`${item.kind}:${item.npc}`);
        const cur = bestPerNpc.get(item.npc);
        if (!cur || share > cur.share) bestPerNpc.set(item.npc, { ...item, share });
    }
    const kept = [...bestPerNpc.values()];
    // A sound counts as following its NPCs in every tick of their event, also those that mixed it with
    // another (the dark beast's attack sound mostly plays as the player's hit lands on it).
    const covered = kept.reduce((total, item) => total
        + (item.kind === "death" ? item.co : co.get(`${sound}|any-${item.kind}:${item.npc}`) ?? item.co), 0);
    if (covered / soundTicks.get(Number(sound)) < MIN_SPECIFIC) continue;
    for (const item of kept) {
        const npc = (npcs[item.npc] ??= {});
        (npc[item.kind] ??= []).push([Number(sound), modalDelay.get(Number(sound)).delay]);
    }
}
for (const npc of Object.values(npcs)) for (const list of Object.values(npc)) list.sort((a, b) => a[0] - b[0]);
// Short key-carrier fights in Melzar's Maze, normal rev 243 ad3d17b3bc2a41959eb0c3ca0f646ab4.
// Require each event and its own synth together. The skeleton slashes (2548) at 19202–19230
// every four ticks, one tick before the player's stab (2549). Death 19233. Ghost 19164–19169.
// The Eagles' Peak kebbit, rsprox 243/930060: hits 1267/1271, attacks 1269/1273. Its death isn't recorded.
for (const [id, cues] of [
    [1494, { hit: 1504, attack: 1502 }],
    [3972, { hit: 779, attack: 2548, death: 777 }],
    [3975, { hit: 3757, attack: 3755, death: 3756 }],
    [3980, { hit: 3765, attack: 3763, death: 3764 }], // Zombie hits 19293/19297/19301, attack 19295, death 19302.
]) {
    for (const [kind, sound] of Object.entries(cues)) {
        if (npcs[id]?.[kind] || isKnown(sound, id, kind) || !co.has(`${sound}|${kind}:${id}`)) continue;
        (npcs[id] ??= {})[kind] = [[sound, 0]];
    }
}
for (const [id, kinds] of RECORDED_SOUNDS) {
    const npc = npcs[id];
    if (!npc) continue;
    for (const [kind, list] of Object.entries(kinds)) {
        if (npc[kind]) continue;
        const kept = list.filter(([sound]) => !isKnown(sound, id)).map((entry) => [...entry]).sort((a, b) => a[0] - b[0]);
        if (kept.length) npc[kind] = kept;
    }
}
for (const [variant, id] of SOUNDS_AS) {
    if (!npcs[variant] && npcs[id]) {
        const copied = {};
        for (const [k, list] of Object.entries(npcs[id])) {
            const kept = list.filter(([sound]) => !isKnown(sound, variant)).map((e) => [...e]);
            if (kept.length) copied[k] = kept;
        }
        if (Object.keys(copied).length) npcs[variant] = copied;
    }
}
for (const [variant, id] of SOUNDS_LIKE) {
    if (!npcs[id]) continue;
    for (const [kind, list] of Object.entries(npcs[id])) {
        if (npcs[variant]?.[kind]) continue;
        const kept = list.filter(([sound]) => !isKnown(sound, variant)).map((e) => [...e]);
        if (kept.length) (npcs[variant] ??= {})[kind] = kept;
    }
}

const comment = "NPC combat sounds from rsprox.net captures, built by scripts/mine-npc-combat-sounds.mjs. npcs[id] has hit (the NPC took a hit), attack and death: lists of [sound, delay], one picked at random per event.";
if (npcInfoLines === 0 || synthLines === 0 || Object.keys(npcs).length === 0) {
    console.error(`mine-npc-combat-sounds: read ${npcInfoLines} NpcInfo and ${synthLines} SynthSound lines and built `
        + `${Object.keys(npcs).length} NPCs; the input is neither RSProx's BinaryToString text nor its transcripts (see the header). Nothing written.`);
    process.exit(1);
}
fillRecorded(npcs);
const text = tableText(comment, npcs);
const outIndex = process.argv.indexOf("--out");
if (outIndex > 0) fs.writeFileSync(path.resolve(process.argv[outIndex + 1]), text);
else process.stdout.write(text);
