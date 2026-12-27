/**
 * Sins of the Father, the Meiyerditch laboratory: the cutscene in which Safalaan is attacked, the
 * mutated bloodveld fought in the same copy, the return once it dies, and Haemalchemy volume 2.
 * Tick offsets and tiles are those of RSProx captures local 101499 (ticks 7274-7410) and 1140;
 * tiles are source tiles.
 *
 * Ours (no capture leaves the fight): teleports are allowed once it starts, walking south out of the
 * room or dying ends the copy, and from then until the bloodveld is dead an owner-only Safalaan
 * waits by the stairs (the cache's own is shown at 58-60 only) to take the player back in.
 */
const STAGE = require("./Stages.SinsOfTheFather");

const SCENE_NAME = "lab";
const COPY = { instance: { sourceChunk: [445, 1210], size: 13 }, bounds: [[3560, 3663, 9712, 9783, 0]] };
const PLAYER_START = [3610, 9732, 0];
/** Where a lab talk happens, by the stairs. */
const EXIT = [3635, 9689, 0];
const STAIRS_SAFALAAN_TILE = { x: 3633, y: 9690, z: 0 };
const AFTER_FIGHT = [3610, 9737, 0];

const SAFALAAN_TALK_ID = 9537;
const SAFALAAN_SCENE_ID = 9539;
const SAFALAAN_HURT_ID = 9540;
const BLOODVELD_SCENE_ID = 9610; // no ops
const BLOODVELD_ID = 9611;
const BOOK_ITEM_ID = 24672; // Haemalchemy volume 2
const BOOKSHELF_OBJECT_ID = 38017; // myq5_lab_shelf, the one with the book
const DECOY_BOOKSHELF_IDS = [38018, 38019]; // myq5_lab_shelf_fake, myq5_lab_shelf_fake_2
const BOOKSHELF_EMPTY = "You search the bookshelf but find nothing of interest.";

const SONG_CAVERNS = 667; // The Terrible Caverns
const SONG_TUNNELS = 675; // The Terrible Tunnels
const SOUND_BITE = 312;
const SOUND_BLOODVELD_HURT = 314;
const SOUND_BLOODVELD_DEATH = 313;
const SOUND_BLOCK = 24;
const SOUND_POWER = 1948;
const SOUND_POWER_RING = 1943;
const SOUND_POWER_HIT = 1945;
const SEQ_BITE = 1552;
const SEQ_BLOODVELD_HURT = 1550;
const SEQ_BLOODVELD_DEATH = 1553;
const SEQ_BLOCK = 425;
const SEQ_POWER = 8044;
const GFX_POWER = 1537;
const GFX_POWER_RELEASE = 1538;
const SPLAT_BLOCK = { mine: 13, others: 13 };
const SPLAT_BIG = { mine: 17, others: 17 };
const POWER_DAMAGE = 170;
const SCRIPT_CAMERA_ANGLE = 143;
const VARBIT_MULTIWAY = 4605;

const AFTER_FIGHT_VARIANT = "a-nice-and-simple-plan-after-defeating-the-mutated-bloodveld";
const FIND_BOOK_VARIANT = "a-nice-and-simple-plan-finding-haemalchemy-volume-2";

module.exports = function createSinsLab(api, { cutscenes, stageOf, advance, play, held, give, spawnKey, despawnKey }) {
  const { Animation, Graphic } = api.core;
  const Scenes = cutscenes.Scenes;

  const sceneOf = (player) => cutscenes.get(player, SCENE_NAME);
  const sound = (player, id) => player.getPacketSender().sendSound(id, 255, 0);
  const animate = (mobile, id) => mobile?.performAnimation(new Animation(id));
  const graphic = (mobile, id) => mobile?.performGraphic(new Graphic(id));
  const walk = (cut, npc, tiles) => { if (npc) cut.walk(npc, ...tiles.map((tile) => [...tile, 0])); };

  /** The Safalaan who stands by the stairs while the bloodveld is alive and no copy is open. */
  function syncSafalaan(player) {
    if (stageOf(player) === STAGE.BLOODVELD && !sceneOf(player)) {
      spawnKey(player, "lab_safalaan", SAFALAAN_TALK_ID, STAIRS_SAFALAAN_TILE);
    } else {
      despawnKey(player, "lab_safalaan");
    }
  }

  function copyEnded(player, logout) {
    if (logout) return;
    player.getPacketSender().sendVarbit(VARBIT_MULTIWAY, 0);
    syncSafalaan(player);
  }

  /** "The player and Safalaan enter the laboratory." */
  function enter(event) {
    const { player } = event;
    event.handled = true;
    const cut = cutscenes.start(player, {
      name: SCENE_NAME, exit: EXIT, speakers: { "Safalaan Hallow": SAFALAAN_SCENE_ID },
    });
    despawnKey(player, "lab_safalaan"); // after the start, which ends (and syncs for) any earlier copy
    cut.onEnd = (logout) => copyEnded(player, logout);
    cut.beat(event, 11, () => {
      player.getMovementQueue().reset().setBlockMovement(true);
      cut.blackout({ box: false });
      cut.later(2, () => cut.state(true, { song: SONG_CAVERNS }));
      cut.later(3, () => {
        cut.open({
          instance: COPY.instance, bounds: COPY.bounds, at: PLAYER_START,
          rules: { multi: true, canTeleport: () => (cut.released ? null : false) },
        });
        cut.face(player, [3610, 9743]);
        cut.data.safalaan = cut.actor(SAFALAAN_SCENE_ID, [3610, 9733, 0], [3610, 9743]);
        cut.data.first = cut.actor(BLOODVELD_SCENE_ID, [3615, 9740, 0], [3615, 9730]);
        player.getPacketSender().sendClientScript(SCRIPT_CAMERA_ANGLE, 180, 0);
      });
      cut.later(4, () => cut.camera([3610, 9730, 900], [3610, 9738, 100]));
      cut.later(5, () => {
        cut.fadeIn();
        cut.walkPlayer([3610, 9736, 0], 4);
        walk(cut, cut.data.safalaan, [[3610, 9734], [3610, 9735], [3610, 9736], [3611, 9737]]);
        walk(cut, cut.data.first, [[3614, 9739], [3614, 9738], [3613, 9738], [3612, 9738], [3611, 9738]]);
      });
      cut.later(9, () => cut.face(player, [3611, 9738]));
      // A talk shut early gives the player back by the stairs; Safalaan takes them in again.
      cut.watch(() => cut.leave({ to: EXIT }));
    });
  }

  /** "Safalaan is attacked by a mutated bloodveld...": his powers kill it, and a second one comes. */
  function attacked(event) {
    const { player } = event;
    const cut = sceneOf(player);
    if (!cut) return;
    event.handled = true;
    cut.beat(event, 18, () => {
      const { safalaan, first } = cut.data;
      const bite = () => {
        animate(first, SEQ_BITE);
        sound(player, SOUND_BITE);
      };
      const blocked = () => {
        safalaan?.showHitsplat(0, SPLAT_BLOCK);
        sound(player, SOUND_BLOCK);
      };
      bite();
      cut.later(1, () => {
        animate(safalaan, SEQ_BLOCK);
        blocked();
      });
      cut.later(3, () => {
        graphic(safalaan, GFX_POWER);
        animate(safalaan, SEQ_POWER);
        sound(player, SOUND_POWER);
      });
      cut.later(4, () => sound(player, SOUND_POWER_RING));
      cut.later(5, bite);
      cut.later(6, blocked);
      cut.later(7, () => {
        cut.data.second = cut.actor(BLOODVELD_SCENE_ID, [3602, 9738, 0], [3603, 9738]);
        walk(cut, cut.data.second,
          [[3603, 9738], [3604, 9738], [3605, 9738], [3606, 9738], [3607, 9738], [3608, 9738], [3609, 9737]]);
      });
      cut.later(8, () => {
        graphic(safalaan, GFX_POWER_RELEASE);
        animate(first, SEQ_BLOODVELD_HURT);
        first?.showHitsplat(POWER_DAMAGE, SPLAT_BIG);
        sound(player, SOUND_POWER_HIT);
        sound(player, SOUND_BLOODVELD_HURT);
      });
      cut.later(9, () => {
        animate(first, SEQ_BLOODVELD_DEATH);
        sound(player, SOUND_BLOODVELD_DEATH);
      });
      cut.later(10, () => {
        safalaan?.setNpcTransformationId(SAFALAAN_HURT_ID);
        if (first) cut.removeActor(first);
      });
      cut.later(15, () => { if (cut.data.second) cut.face(cut.data.second, [3610, 9736]); });
      // Live transforms it in place; the fighter is a new actor on the tile it walked to.
      cut.later(16, () => {
        if (cut.data.second) cut.removeActor(cut.data.second);
        cut.data.second = cut.actor(BLOODVELD_ID, [3609, 9737, 0], [3610, 9736]);
      });
      cut.later(18, () => startFight(cut));
    });
  }

  function startFight(cut) {
    const { player } = cut;
    if (stageOf(player) < STAGE.BLOODVELD) advance(player, STAGE.BLOODVELD);
    cut.release();
    const sender = player.getPacketSender();
    sender.sendVarbit(VARBIT_MULTIWAY, 1);
    sender.sendClientScript(SCRIPT_CAMERA_ANGLE, 180, 0);
    cut.data.second?.getCombat().attack(player);
  }

  /**
   * The mutated bloodveld's death (its death animation just over): 64 at once, fade, back on the
   * real map beside the hurt Safalaan three ticks later, and his talk opens by itself.
   */
  function bloodveldDied(player) {
    advance(player, STAGE.BLOODVELD_DEAD);
    const cut = sceneOf(player);
    if (!cut) return;
    Scenes.controls(player, true);
    cut.leave({
      to: AFTER_FIGHT, face: [3611, 9737], backAt: 3, fadeInAfter: 1,
      onBack: () => {
        Scenes.later(player, 1, () => player.getPacketSender().sendSong(SONG_TUNNELS));
        Scenes.later(player, 3, () => {
          // Not if the player has teleported off meanwhile: Safalaan has the talk too.
          const here = player.getLocation();
          const moved = Math.max(Math.abs(here.getX() - AFTER_FIGHT[0]), Math.abs(here.getY() - AFTER_FIGHT[1])) > 8;
          if (stageOf(player) === STAGE.BLOODVELD_DEAD && !moved && !Scenes.chatOpen(player)) {
            play(player, SAFALAAN_TALK_ID, AFTER_FIGHT_VARIANT);
          }
        });
      },
    });
  }

  /**
   * The laboratory's bookshelves: only one ever has the book, and only while Safalaan wants it. The
   * empty answer is recorded on all three after the quest (395 t23498, t23687, t23727).
   * Ours: the same answer at every other stage, and with the book already carried.
   */
  function searchBookshelf(event) {
    const { player, objectId } = event;
    const decoy = DECOY_BOOKSHELF_IDS.includes(objectId);
    if (!decoy && objectId !== BOOKSHELF_OBJECT_ID) return false;
    event.handled = true;
    const stage = stageOf(player);
    const wanted = stage >= STAGE.RESEARCH_HUNT && stage < STAGE.BOOK_GIVEN;
    if (decoy || !wanted || held(player, BOOK_ITEM_ID)) {
      player.sendMessage(BOOKSHELF_EMPTY);
      return true;
    }
    if (!give(player, BOOK_ITEM_ID, 1)) return true;
    if (stage < STAGE.BOOK_FOUND) advance(player, STAGE.BOOK_FOUND);
    play(player, SAFALAAN_TALK_ID, FIND_BOOK_VARIANT);
    return true;
  }

  /** The two item boxes of the book: found, and handed over (101499 t7383, t7410). */
  function showBook(event) {
    event.box = { items: [BOOK_ITEM_ID] };
  }

  function handOverBook(event) {
    event.player.getInventory().deleteNumber(BOOK_ITEM_ID, 1);
    showBook(event);
  }

  const ACTIONS = {
    "2Ond7l": enter,
    _TdnV6: enter,
    "WV-HwC": attacked,
    Gdz7wW: attacked,
    "8FjgA8": showBook,
    A5NXtS: handOverBook,
  };

  function handleAction(event) {
    if (event.player) ACTIONS[event.stepId]?.(event);
  }

  api.onCustomEvent("npc-dialogue:action", handleAction);

  return { syncSafalaan, bloodveldDied, searchBookshelf };
};
