/**
 * The cache's own copies of real items, handed out by content that lends a kit (Last Man Standing, Pete Kayer's
 * Challenges): br_ items, and fake_ runes and arrows. They have ids of their own, but the same name, model, slot and
 * category as the item they copy. Registered as its alias (ItemAliases), a copy has the special attack, ranged weapon,
 * ammunition and weapon profile of the real item (rsprox: claws specials, crossbow and bolt shots, javelins and arrows
 * all fire in Last Man Standing). The potions ("Saradomin brew(4)" to "(1)") are registered with the Potions plugin as
 * copies of the potion of that name, drunk down to a vial of their own (captured there: "You drink some of your Sanfew
 * Serum."). Whatever lends them registers them itself, as a world may run without the others; twice does no harm.
 */
const PREFIXES = ["br_", "fake_"];
const DOSE = /^(.*[^ ])\((\d)\)$/;
const EMPTY_VIAL = "br_vial_empty";

const isCopy = (gameval) => PREFIXES.some((prefix) => gameval.startsWith(prefix));

/** What makes two items the same object: the cache's name, model, slot and category. */
function signature(type) {
  return type ? `${type.name}|${type.model}|${type.wearPos ?? -1}|${type.category ?? -1}` : null;
}

/** Every copy against its real item, found by signature among the items that aren't copies. */
function registerAliases({ CacheDefinitions, ItemAliases }) {
  const copies = [];
  const originals = new Map();
  for (const [id, gameval] of CacheDefinitions.getObjNames()) {
    const type = CacheDefinitions.getItem(id);
    if (!type?.name || type.name === "null" || type.noteTemplate > 0 || type.placeholderTemplate > 0) continue;
    if (isCopy(gameval)) copies.push([id, type]);
    else {
      const key = signature(type);
      // The tradeable item first (the copies' own untradeable variants share models too).
      if (!originals.has(key) || (type.isTradable && !originals.get(key).tradable)) originals.set(key, { id, tradable: type.isTradable });
    }
  }
  for (const [id, type] of copies) {
    const original = originals.get(signature(type));
    if (original) ItemAliases.register(id, original.id);
  }
}

let chains = null;

/** Each potion's copies, most doses first, by the name they share ("Saradomin brew"). Read once: a kit asks every time. */
function potionChains({ CacheDefinitions }) {
  if (chains) return chains;
  const families = new Map();
  for (const [id, gameval] of CacheDefinitions.getObjNames()) {
    const type = CacheDefinitions.getItem(id);
    if (!isCopy(gameval) || type?.noteTemplate > 0 || type?.placeholderTemplate > 0) continue;
    const match = DOSE.exec(type?.name ?? "");
    if (!match) continue;
    const doses = families.get(match[1]) ?? [];
    doses[Number(match[2])] = id;
    families.set(match[1], doses);
  }
  chains = new Map();
  for (const [name, doses] of families) chains.set(name, doses.filter((id) => id > 0).reverse());
  return chains;
}

const emptyVial = ({ CacheDefinitions }) => CacheDefinitions.getObjId(EMPTY_VIAL);

function registerPotions(api) {
  const emptyItemId = emptyVial(api.core);
  for (const [name, chain] of potionChains(api.core)) api.emitCustomEvent("potions:register-copy", { name, chain, emptyItemId });
}

function registerCopies(api) {
  registerAliases(api.core);
  registerPotions(api);
}

/** Everything a kit of copies is or can become: a potion pours into its other doses, and leaves a vial. */
function withDoses(core, ids) {
  const all = new Set(ids);
  for (const chain of potionChains(core).values()) {
    if (chain.some((id) => all.has(id))) [...chain, emptyVial(core)].forEach((id) => all.add(id));
  }
  return all;
}

module.exports = { isCopy, signature, registerAliases, registerPotions, registerCopies, potionChains, withDoses };
