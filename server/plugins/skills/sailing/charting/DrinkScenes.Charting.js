// Timed crate effects. Tasks belong to an individual drink, never the player globally.
const common = require('./Common.Charting');
const Stats = require('./DrinkStats.Charting');
const Travel = require('./DrinkTravel.Charting');
const Camera = require('../../../interface/CameraShake.plugin');
const { settleAtShutdown } = require('../../../quests/QuestShutdown');
const { stopSong } = require('../../../quests/QuestScenes');
const COOKED_FISH = require('../../data/cooking.json').cookables.filter(row => row.fish).map(row => row.cooked);
const states = new Map();
let nextToken = 1;
const GAMEFRAME_GROUP = 161;
const ATMOSPHERE_COMPONENT = 1;
const FADE_UID = (GAMEFRAME_GROUP << 16) | ATMOSPHERE_COMPONENT;
const SCRIPT_FADE = 948;
const LEVEL_99_GRAPHIC = 1388; // level-up celebration spotanim
const FADE_GROUP = 174;
const UNMORPH_UID = 136 << 16;
const TOXIC_SPEECH_ATTRIBUTE = 'charting:fishtongue-active';
const CINEMATIC_ATTRIBUTE = 'charting:drink-cinematic';
// Barracuda immersion cadence remains uncaptured; other drinks use their recorded intervals.
const BARRACUDA_INTERVAL = 3;
const TRAVEL_KEYS = new Set(['slug_balm', 'way_home', 'elven_wine', 'kgp_martini', 'winter_sun', 'portal_perry', 'sea_shandy', 'exiles_welcome', 'bankers_draught']);
const MORPHS = ['coins_transmog', 'bush_transmog', 'xm21_snowman_ring_traditional', 'tzhaar_morph_rock', '3rd_age_wand_transmog', '3rd_age_bow_transmog', '3rd_age_sword_transmog', '3rd_age_cape_transmog', '3rd_age_range_top_transmog', '3rd_age_range_legs_transmog', '3rd_age_coif_transmog', '3rd_age_vambraces_transmog', '3rd_age_mage_top_transmog', '3rd_age_mage_legs_transmog', '3rd_age_mage_hat_transmog', '3rd_age_amulet_transmog', '3rd_age_melee_top_transmog', '3rd_age_melee_legs_transmog', '3rd_age_melee_skirt_transmog', '3rd_age_melee_helm_transmog', '3rd_age_kiteshield_transmog'];
function entries(player) { return states.get(player) ?? new Map(); }
function alive(s) {
    const { BoatManager } = common.core();
    return entries(s.player).get(s.key) === s && s.player.isRegistered() && s.player.getHitpoints() > 0
        && (s.arrival ? s.player.getLocation().equals(s.arrival) : BoatManager.getBoatAboard(s.player) === s.boat && BoatManager.getBoat(s.boat.entityIndex) === s.boat && s.boat.teleportCount === s.teleportCount);
}
function end(s) {
    if (entries(s.player).get(s.key) !== s)
        return;
    entries(s.player).delete(s.key);
    if (!entries(s.player).size)
        states.delete(s.player);
    common.core().TaskManager.cancelTasks(s);
    for (const finish of s.cleanup)
        finish();
}
function cleanup({ player }) { for (const s of [...entries(player).values()])
    end(s); }
/** At a server stop: what the player's scenes still owe for a drink that is gone (`owed`, which pays once). */
function settle(player) { for (const s of entries(player).values())
    s.owed?.(); }
function later(s, ticks, fn) {
    const { TaskManager, CountdownTask } = common.core();
    TaskManager.submit(new CountdownTask(s, ticks, () => { if (!alive(s))
        return end(s); fn(); }));
}
function begin(player, key) {
    const { BoatManager, Task, TaskManager } = common.core(), boat = BoatManager.getBoatAboard(player);
    if (!boat)
        return null;
    const old = entries(player).get(key);
    if (old)
        end(old);
    const s = { player, key, boat, token: nextToken++, teleportCount: boat.teleportCount, cleanup: [] };
    if (!states.has(player))
        states.set(player, new Map());
    entries(player).set(key, s);
    TaskManager.submit(new (class extends Task {
        constructor() { super(1, s, false); }
        execute() { if (!alive(s))
            end(s); }
    })());
    return s;
}
function lock(s) {
    const q = s.player.getMovementQueue();
    q.reset();
    if (!q.isMovementBlocked()) {
        q.setBlockMovement(true);
        const generation = q.getBlockMovementGeneration();
        s.cleanup.push(() => { if (q.getBlockMovementGeneration() === generation)
            q.setBlockMovement(false); });
    }
    s.player.setAttribute(CINEMATIC_ATTRIBUTE, s.token);
    s.cleanup.push(() => { if (s.player.getAttribute(CINEMATIC_ATTRIBUTE) === s.token)
        s.player.setAttribute(CINEMATIC_ATTRIBUTE, null); });
}
function fade(s, white = false, cycles = 20) {
    const out = s.player.getPacketSender();
    if (white && out.getVarbit(common.core().CacheDefinitions.getVarbitId('settings_colourful_fade_disabled')) === 1)
        white = false;
    s.fadeColour = white ? 0xffffff : 0;
    out.sendSubInterface(FADE_UID, FADE_GROUP, 1, { postScripts: [{ scriptId: SCRIPT_FADE, args: [white ? 0xffffff : 0, 255, white ? 0xffffff : 0, 0, cycles] }] });
    const mount = out.getSubInterfaceAt(FADE_UID);
    s.cleanup.push(() => { if (out.getSubInterfaceAt(FADE_UID) === mount)
        out.closeSubInterface(FADE_UID); });
}
function repeat(s, count, fn, interval) {
    for (let i = 0; i < count; i++)
        later(s, (i + 1) * interval, () => { fn(i); if (i === count - 1)
            end(s); });
}
function camera(s, ticks, kind = 'atmospheric') {
    const out = s.player.getPacketSender();
    Camera.send(out, kind, 1, 0, 4, 2);
    s.cleanup.push(() => Camera.send(out, kind, 1, 0, 0, 0));
    later(s, ticks, () => end(s));
}
function morph(s, name) {
    const { CacheDefinitions: C, Flag } = common.core(), p = s.player;
    const npc = C.getNpcId(name);
    if (npc === null)
        throw Error('Missing drink transform ' + name);
    const origin = p.getLocation().clone();
    p.setNpcTransformationId(npc);
    p.getUpdateFlag().flag(Flag.APPEARANCE);
    p.getPacketSender().withChatboxOwner(s, () => p.getPacketSender().sendChatboxInterface(136));
    s.cleanup.push(() => {
        if (p.getNpcTransformationId() === npc) {
            // Human: the form there before was another drink's or a ring's, over once this one took its place.
            p.setNpcTransformationId(-1);
            p.getUpdateFlag().flag(Flag.APPEARANCE);
        }
        p.getPacketSender().closeChatboxFor(s);
    });
    const { Task, TaskManager } = common.core();
    TaskManager.submit(new (class extends Task {
        constructor() { super(1, s, false); }
        execute() { if (!alive(s) || !p.getLocation().equals(origin))
            end(s); }
    })());
}
function randomWalk(s) {
    repeat(s, 5, () => {
        s.player.sendMessage('Your legs have a mind of their own.');
        s.player.forceChat('Whoa...');
        if (s.boat.helmPlayerId === s.player.getIndex())
            return;
        const { Location, RegionManager } = common.core(), from = s.player.getLocation();
        const all = [[0, 1], [1, 0], [0, -1], [-1, 0]], first = Math.floor(Math.random() * 4);
        const dirs = [...all.slice(first), ...all.slice(0, first)];
        for (const [dx, dy] of dirs) {
            const to = new Location(from.getX() + dx, from.getY() + dy, from.getZ());
            if (!s.boat.containsDeckTile(to.getX(), to.getY()) || !RegionManager.canMovestart(from, to, 1, 1, s.player.getPrivateArea()))
                continue;
            s.player.getMovementQueue().addSteps(to);
            break;
        }
    }, 10);
}
function roberts(s) {
    const cookedFish = new Set(COOKED_FISH.map(name => common.core().CacheDefinitions.getObjId(name)));
    repeat(s, 5, () => {
        const inv = s.player.getInventory(), I = common.core().ItemIdentifiers;
        if (inv.contains(I.KEBAB)) {
            inv.deleteNumber(I.KEBAB, 1);
            s.player.sendMessage('You eat a kebab.');
            s.player.sendMessage('The kebab entirely sates your desperate hunger.');
            end(s);
            return;
        }
        const fish = inv.getItems().find(x => x && x.getAmount() > 0 && cookedFish.has(x.getId()));
        if (fish) {
            inv.deleteAtSlot(inv.getItems().indexOf(fish), 1, true);
            s.player.sendMessage('You eat a fish.');
            s.player.sendMessage('It reduces your desperate hunger a bit.');
            return;
        }
        s.player.sendMessage('Your stomach rebels at the lack of food. A nice fish would be welcome.');
        Stats.healthFraction(s.player, .1);
    }, 20);
}
function arrowtips(s) {
    for (let i = 1; i <= 5; i++) {
        later(s, i * 5, () => {
            s.player.sendMessage('You cough up something sharp!');
            s.player.forceChat('*cough*');
            Stats.reward(s.player, Stats.item(Stats.randomOf(['BRONZE', 'IRON', 'STEEL', 'MITHRIL', 'ADAMANT', 'RUNE', 'DRAGON']) + '_ARROWTIPS'), 5);
        });
        later(s, i * 5 + 1, () => {
            Stats.damage(s.player, 1);
            if (i === 5)
                end(s);
        });
    }
}
function toads(s) { repeat(s, 15, () => { s.player.sendMessage('You feel a toad in your throat.'); s.player.forceChat('Ribbit!'); common.core().ItemOnGroundManager.registers(s.player, new (common.core().Item)(Stats.item('SWAMP_TOAD'), 1)); }, 5); }
function fishtongue(s) {
    s.player.setAttribute(TOXIC_SPEECH_ATTRIBUTE, s.token);
    s.cleanup.push(() => { if (s.player.getAttribute(TOXIC_SPEECH_ATTRIBUTE) === s.token)
        s.player.setAttribute(TOXIC_SPEECH_ATTRIBUTE, null); });
    // Wiki says one minute; recording 948 only shows the first five periodic lines.
    repeat(s, 10, () => {
        s.player.sendMessage('Blub blub glub, gulp!');
        s.player.forceChat(Stats.randomOf(['Glub.', 'Gulp.', 'Blub.']));
    }, 10);
}
function crocodile(s) {
    const { Animation, Item } = common.core(), inv = s.player.getInventory();
    const lines = ['Your eyes begin to water.', 'Your tear ducts burn.', 'All the times you stubbed your toe flash before your eyes.', 'You regret not joining the circus.'];
    for (let i = 0; i < lines.length; i++)
        later(s, (i + 1) * 3, () => {
            // The first line is already scheduled by charting.json.
            if (i > 0) s.player.sendMessage(lines[i]);
            s.player.performAnimation(new Animation(common.core().CacheDefinitions.getSeqId('emote_cry')));
        });
    later(s, 15, () => {
        s.player.sendMessage('You feel a little better, emotionally, after your cry.');
        s.player.sendMessage('You also feel dehydrated.');
        for (let i = 0; i < 3; i++)
            Stats.damage(s.player, 1);
        const waterskin = inv.getItems().find(x => x && x.getAmount() > 0 && x.getId() === Stats.item('WATERSKIN_4_'));
        if (waterskin) {
            const slot = inv.getItems().indexOf(waterskin);
            inv.setItem(slot, new Item(Stats.item('WATERSKIN_0_'), 1));
            inv.refreshItems();
            s.player.sendMessage('You take a drink of water.');
        }
        else {
            s.player.sendMessage('Unfortunately, you have no waterskins, so you are weakened by the dehydration.');
            Stats.damage(s.player, 1 + Math.floor(Math.random() * 10));
        }
        end(s);
    });
}
function barracuda(s) {
    const { Location, RegionManager, CombatFactory, BoatManager, Animation } = common.core(), p = s.player, from = p.getLocation();
    const facing = p.getFacingDirection();
    const dx = facing.getX(), dy = facing.getY();
    const to = new Location(from.getX() - dx, from.getY() - (dy || (!dx ? 1 : 0)), from.getZ());
    const raft = BoatManager.getSpec(s.boat)?.type === 'raft';
    const water = RegionManager.blocked(to, p.getPrivateArea());
    if (s.boat.containsDeckTile(to.getX(), to.getY()) && (!water || raft))
        p.moveTo(to);
    CombatFactory.stunTicks(p, 3, false, { graphic: null, message: false });
    if (raft && water) {
        const { Task, TaskManager } = common.core();
        TaskManager.submit(new (class extends Task {
            constructor() { super(BARRACUDA_INTERVAL, s, false); }
            execute() {
                if (!alive(s) || !RegionManager.blocked(p.getLocation(), p.getPrivateArea())) {
                    end(s);
                    return;
                }
                Stats.healthFraction(p, .05);
            }
        })());
    }
    else
        later(s, 4, () => end(s));
}
function statement(s, text) {
    s.player.getPacketSender().withChatboxOwner(s, () => common.core().StatementDialogue.send(s.player, text, false));
}
function fadeIn(s, cycles) {
    s.player.getPacketSender().sendInterfaceScript(SCRIPT_FADE, [s.fadeColour ?? 0, 0, s.fadeColour ?? 0, 255, cycles]);
}
function alcoSol(s) {
    lock(s);
    fade(s, true, 50);
    s.cleanup.push(() => s.player.getPacketSender().closeChatboxFor(s));
    statement(s, 'Your eyes burn. This is very much the sort of thing you expected from drinking random bottles of expired alcohol.');
    later(s, 21, () => {
        const { DialogueChainBuilder, StatementDialogue } = common.core();
        s.player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, 'Your vision returns to normal, but now everything else burns.')));
        fadeIn(s, 50);
    });
    later(s, 23, () => end(s));
}
// The night is over with the wake-up lines at +3, or when the scene is cut short before them: the bottle is gone either way.
function endlessNight(s) {
    let remembered;
    s.owed = () => (remembered ??= Stats.night(s.player));
    lock(s);
    fade(s, false, 50);
    s.cleanup.push(s.owed);
    later(s, 3, () => fadeIn(s, 50));
    later(s, 5, () => end(s));
}
// Recording 948, tick 2802: fade out at +0, the minimap goes off at +1 and back on at +6 (minimap_state 0->2->0, ticks
// 2803 and 2808), "You black out..." at +2 (charting.json), the heads arrive at +3 while the screen is black, the
// wake-up line and fade-in at +6, the overlay closes at +8. A scene cut short before +3 (logout, death, boat
// teleport) still hands the heads over in cleanup, as they were given on the drink tick before the blackout existed.
function headyBeer(s) {
    const out = s.player.getPacketSender(), minimap = common.core().CacheDefinitions.getVarbitId('minimap_state');
    let gave = false, minimapOff = false;
    const give = () => { if (!gave) {
        gave = true;
        Stats.heads(s.player);
    } };
    lock(s);
    fade(s, false, 50);
    s.cleanup.push(() => { if (minimapOff)
        out.sendVarbit(minimap, 0); });
    s.owed = give;
    s.cleanup.push(give);
    later(s, 1, () => { minimapOff = true; out.sendVarbit(minimap, 2); });
    later(s, 3, give);
    later(s, 6, () => {
        minimapOff = false;
        out.sendVarbit(minimap, 0);
        s.player.sendMessage('And wake up exactly where you were, wondering what happened.');
        fadeIn(s, 50);
    });
    later(s, 8, () => end(s));
}
function lightDark(s) {
    later(s, 4, () => { Stats.damage(s.player, 5); s.player.forceChat('Ow!'); });
    camera(s, 4);
}
function alone(s) {
    lock(s);
    s.cleanup.push(() => s.player.getPacketSender().closeChatboxFor(s));
    statement(s, 'You close your eyes and sip the drink.');
    // The silence lasts past the scene, as recorded in Area mode (rsprox 235/00940 ticks 8602 to 9843).
    later(s, 11, () => { fade(s, false, 50); stopSong(common.api(), s.player, { fadeOutDelay: 0, fadeOutSpeed: 50, fadeInDelay: 0, fadeInSpeed: 0 }); });
    const lines = [[13, 'This moment is just for you.'], [26, 'Enjoy it.'], [41, 'Savour it.'], [58, 'Cast your worries aside.'], [77, 'Take a deep breath.'], [98, 'Take another deep breath.'], [121, 'Just relax, you have nowhere to be.']];
    for (const [at, line] of lines)
        later(s, at, () => statement(s, line));
    later(s, 146, () => {
        const { DialogueChainBuilder, StatementDialogue } = common.core();
        // The final box belongs to the player, not the timed scene's cleanup.
        s.player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, 'You are not sure how much time has passed, but the drink was lovely.')));
        fadeIn(s, 50);
    });
    later(s, 148, () => end(s));
}
function leftBoat({ player }) { for (const s of [...entries(player).values()])
    if (!s.relocating)
        end(s); }
const WAKE_LINES = { winter_sun: 'And wake up somewhere strange, with an extremely dry mouth.', exiles_welcome: 'And wake up somewhere strange.', elven_wine: 'And wake up somewhere strange.', kgp_martini: 'And wake up somewhere strange.', portal_perry: 'And wake up somewhere strange.', way_home: 'You wake up somewhere familiar.' };
function travelScene(s, key, spot) {
    lock(s);
    const kgp = key === 'kgp_martini';
    if (kgp) {
        const { NpcIdentifiers, Animation, CacheDefinitions, BoatManager } = common.core(), at = s.player.getLocation();
        const npc = common.api().spawnNpc({ id: NpcIdentifiers.KGP_AGENT, x: at.getX(), y: at.getY(), z: at.getZ(), owner: s.player, ownerOnly: true, wanderRadius: 0 });
        if (npc) {
            s.actor = npc;
            BoatManager.getDeck(s.boat)?.enter(npc);
            npc.performAnimation(new Animation(CacheDefinitions.getSeqId('penguin_attack')));
            s.cleanup.push(() => require('../SailingContent.Sailing').removeDeckNpc(common.api(), s.boat, npc));
        }
        later(s, 3, () => fade(s, false, 50));
        later(s, 5, () => s.player.sendMessage('... something cold and wet hits you, and you black out...'));
    }
    else
        fade(s, false, 50);
    later(s, kgp ? 6 : 3, () => {
        s.relocating = true;
        try {
            if (!Travel.travel(s.player, key)) {
                s.refused = true;
                return;
            }
            s.arrival = s.player.getLocation().clone();
        }
        finally {
            s.relocating = false;
        }
    });
    later(s, kgp ? 9 : 6, () => {
        let lines = WAKE_LINES[key] ? [WAKE_LINES[key]] : (spot.flavour ?? []).filter(line => !line.startsWith('You drink the bottle'));
        if (s.refused)
            lines = [key === 'slug_balm' ? 'You wake up exactly where you were with your strength and mind sapped.' : 'And wake up exactly where you were.'];
        else if (key === 'bankers_draught' && s.player.getAttribute(require('../../../modes/ironman/Common.Ironman').MODE_ATTRIBUTE) === 'ultimate')
            lines = ['And wake up exactly where you were.', 'You have a vague recollection that you had a fist fight with a banker.'];
        for (const line of lines)
            s.player.sendMessage(line);
        fadeIn(s, 50);
        later(s, 2, () => end(s));
    });
}
function apply(player, spot) {
    const key = spot.key.replace(/^drink_crate_/, '');
    if (!TRAVEL_KEYS.has(key) && !HANDLERS[key])
        return;
    const s = begin(player, key);
    if (!s)
        return;
    s.spot = spot;
    for (const [delay, line] of spot.drink?.later ?? []) {
        // These old recorded loss lines contradict the preserved-cargo safe-docking route.
        if (['slug_balm', 'sea_shandy'].includes(key) && line.startsWith('You abandon your boat')) continue;
        later(s, delay, () => {
            if (key === 'endless_night' && line.startsWith('You remember spending') && !s.owed())
                player.sendMessage("Try as you might, you can't remember what you did. You just know it was bad.");
            else
                player.sendMessage(line);
        });
    }
    if (TRAVEL_KEYS.has(key)) {
        travelScene(s, key, spot);
        return;
    }
    HANDLERS[key](s);
}
const HANDLERS = {
    banana_daiquiri: s => morph(s, 'sailing_charting_drink_crate_banana_daiquiri_transmog'), reddest_rum: s => morph(s, Stats.randomOf(Stats.randomOf([MORPHS.slice(0, 1), MORPHS.slice(1, 2), MORPHS.slice(2, 3), MORPHS.slice(3, 4), MORPHS.slice(4)]))),
    sea_spray: s => camera(s, 34, 'trawler'), light_dark: lightDark, alco_sol: alcoSol,
    alone_at_sea: alone, endless_night: endlessNight, headless_unicornman: headyBeer,
    mango_gin: randomWalk, roberts_port: roberts, point_punch: arrowtips, toad_cider: toads, fishtongue_tonic: fishtongue, crocodile_tears: crocodile, barracuda_brew: barracuda,
    congratulation_wine: s => { s.player.performGraphic(new (common.core().Graphic)(LEVEL_99_GRAPHIC, 0, 92)); end(s); },
};
function canOrder(request) { if (request.player.getAttribute(TOXIC_SPEECH_ATTRIBUTE)) {
    request.allowed = false;
    request.player.sendMessage('Blub! Glub gulp blub!');
    request.player.forceChat('Glub, blub glub!');
} }
function unmorph({ player }) { for (const s of [...entries(player).values()])
    if (s.key === 'banana_daiquiri' || s.key === 'reddest_rum')
        end(s); }
function onLogin({ player }) { player.setAttribute(CINEMATIC_ATTRIBUTE, null); player.setAttribute(TOXIC_SPEECH_ATTRIBUTE, null); }
function holdLogout(event) { if ([...entries(event.player).values()].some(s => s.key === 'alone_at_sea'))
    event.allow = false; }
function holdTeleport(event) { if (event.player.getAttribute(CINEMATIC_ATTRIBUTE))
    event.allow = false; }
function holdInteraction(event) {
    if (!event.player.getAttribute(CINEMATIC_ATTRIBUTE))
        return false;
    event.handled = true;
    return true;
}
function attach(api) {
    common.init(api);
    api.onPlayerLogin(onLogin);
    api.onPlayerHitModify(unmorph);
    api.onCanLogout(holdLogout);
    api.onCanTeleport(holdTeleport);
    api.onBeforeObjectInteraction(holdInteraction);
    api.onItemAction(holdInteraction);
    api.onInterfaceActionClick(holdInteraction);
    api.onPlayerLogout(cleanup);
    api.onPlayerBeforeDeath(cleanup);
    settleAtShutdown(api, settle);
    api.onCustomEvent('sailing:left', leftBoat);
    api.onCustomEvent('sailing:guest-left', leftBoat);
    api.onCustomEvent('sailing:can-order-crew', canOrder);
    api.onInterfaceActionButton(UNMORPH_UID, unmorph);
}
module.exports = { attach, apply, states, cleanup, alive, end, HANDLERS, TRAVEL_KEYS };
