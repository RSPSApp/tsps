const common = require('./Common.Charting');
const portTasks = require('../porttasks/Common.PortTasks');
const Ironman = require('../../../modes/ironman/Common.Ironman');
const Stats = require('./DrinkStats.Charting');
function quest(player, key) { const q = { player, key, complete: null }; common.api().emitCustomEvent('quest:is-complete', q); return q.complete === true; }
function eligibleDock(player, dock, level, requirement) {
    return player.getSkillManager().getMaxLevel(common.core().Skill.SAILING) >= level && (!requirement || quest(player, requirement)) ? dock : 'port_sarim';
}
/** Only the captain's boat moves. A guest's drink never relocates another player's vessel. */
function relocate(player, dock, to) {
    const { Sailing, Location } = common.core();
    const boat = Sailing.instanceAboard(player), owned = boat && Sailing.activeBoat(player);
    if (owned) {
        if (Sailing.disembark(player, dock) !== null)
            return false;
        owned.location = { kind: 'docked', dock };
        const crates = [];
        owned.cargo = owned.cargo.map(slot => {
            if (!slot || !portTasks.isCrate(slot.id))
                return slot;
            crates.push({ id: slot.id, amount: slot.amount ?? 1 });
            return null;
        });
        if (crates.length)
            common.api().emitCustomEvent('sailing:cargo-lost', { player, boat: owned, crates });
    }
    const landing = Sailing.getDock(dock)?.landing;
    const destination = to ? new Location(...to) : landing ? new Location(landing.x, landing.y, landing.z) : null;
    if (!owned && Sailing.guestBoat(player)) {
        if (!destination || !Sailing.ejectGuest(player, destination))
            return false;
    }
    else if (destination)
        player.moveTo(destination);
    return true;
}
function outsideHouse(player) {
    const request = { player, option: 'outside', destination: null };
    const owns = { player, owns: false };
    common.api().emitCustomEvent('construction:owns-house', owns);
    if (owns.owns === true)
        common.api().emitCustomEvent('construction:house-tablet', request);
    const landing = require('../../construction/data/house-locations.json')[0];
    const at = request.destination ?? new (common.core().Location)(landing.x, landing.y, 0);
    return [at.getX(), at.getY(), at.getZ()];
}
function bank(player) {
    if (player.getAttribute(Ironman.MODE_ATTRIBUTE) === 'ultimate') {
        Stats.healthFraction(player, .1);
        return;
    }
    const { Bank, ItemOnGroundManager, Equipment, WeaponInterfaceManager, BonusManager, Flag } = common.core();
    const Cargo = require('../Cargo.Sailing'), hold = require('../CargoHold.Sailing');
    // The tools compartment already owns split diving gear and duplicate handling.
    // Tagged copies cannot be represented by its slot state, so they remain bank/drop items.
    for (const held of [...player.getInventory().getItems()]) {
        if (!held || held.getAmount() !== 1 || held.getMeta())
            continue;
        const tool = Cargo.toolFor(held.getId());
        if (tool && !player.getInventory().getValidItems().some(x => tool.accept.includes(x.getId()) && x.getMeta()) && player.getInventory().getItems().find(x => x && x.getId() === held.getId()) === held)
            hold.storeTool(player, tool, held.getId());
    }
    // Preserve slot identity and metadata, including when a full bank refuses an item.
    for (const container of [player.getInventory(), player.getEquipment()]) {
        Bank.depositItems(player, container, true, undefined, { emptyAll: true });
        for (const held of [...container.getItems()]) {
            if (!held || held.getId() <= 0 || held.getAmount() <= 0)
                continue;
            const slot = container.getItems().indexOf(held);
            if (slot < 0)
                continue;
            ItemOnGroundManager.registers(player, held.clone());
            container.deleteAtSlot(slot, held.getAmount(), false);
        }
        container.refreshItems();
    }
    WeaponInterfaceManager.assign(player);
    BonusManager.update(player);
    player.getUpdateFlag().flag(Flag.APPEARANCE);
}
// Arrival tiles without a packet capture use the existing dock landings rather than guessing
// an exact blackout landing. The Wiki route and known quest/teleport destinations are listed in docs.
function permitted(player, key) {
    if (key === 'bankers_draught')
        return true;
    if (!player.getCombat().getTeleblockTimer().finished())
        return false;
    if (key === 'portal_perry')
        return quest(player, 'enter_the_abyss');
    if (key === 'elven_wine')
        return quest(player, 'regicide');
    return true;
}
function travel(player, key) {
    if (!permitted(player, key))
        return false;
    switch (key) {
        case 'slug_balm': return relocate(player, eligibleDock(player, 'witchaven', 34), [2697, 3283, 0]);
        case 'way_home': return relocate(player, 'port_sarim', outsideHouse(player));
        case 'elven_wine': {
            const owned = common.core().Sailing.activeBoat(player);
            const safe = owned && require('../BoatParts.Sailing').boatStats(owned).crystalFleckedResistance > 0;
            const dock = safe ? eligibleDock(player, 'port_tyras', 66) : 'port_sarim';
            return relocate(player, dock, [2216, 3158, 0]);
        }
        case 'kgp_martini': return relocate(player, quest(player, 'the_fremennik_trials') ? 'rellekka' : 'port_sarim', [2701, 3806, 0]);
        case 'winter_sun': {
            const owned = common.core().Sailing.activeBoat(player);
            const safe = owned && require('../BoatParts.Sailing').boatStats(owned).stormResistance > 0;
            return relocate(player, safe ? 'ruins_of_unkah' : 'port_sarim', [3317, 2982, 0]);
        }
        case 'portal_perry': return relocate(player, 'port_sarim', [3039, 4829, 0]);
        case 'sea_shandy': return relocate(player, 'port_sarim');
        case 'exiles_welcome': {
            const target = Stats.randomOf(common.core().LunarSpells.getTeleportDestinations().filter(s => ['catherby teleport', 'waterbirth teleport', 'khazard teleport', 'barbarian teleport', 'fishing guild teleport'].includes(s.name))).destination;
            const destination = [target.x, target.y, target.z];
            return relocate(player, eligibleDock(player, 'lunar_isle', 76, 'lunar_diplomacy'), destination);
        }
        case 'bankers_draught':
            bank(player);
            return true;
    }
    return false;
}
module.exports = { travel, relocate, bank, outsideHouse, eligibleDock, permitted };
