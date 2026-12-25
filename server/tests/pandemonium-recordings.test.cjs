// Run after `yarn build`: node --test tests/pandemonium-recordings.test.cjs
//
// Pandemonium as the public rsprox.com recordings on docs/quests/pandemonium/README.md show it. The ticks beside the
// tests are those of ef724086e59c45818cc3bb4adb258ec6 (revision 243, a normal world).
// Real packets, every plugin, the real transcripts; heads, songs and cameras are read from the packets that send them.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");

const NPC_HEAD = (231 << 16) | 2;
const PLAYER_HEAD = (217 << 16) | 2;
let core, N, I;

before(async () => {
  h.key = "pandemonium";
  require("../plugins/skills/shootingstars/Noticeboard.ShootingStars").resetForTests();
  await h.setup([[3025, 3208], [3054, 3193], [3032, 3040], [3050, 2968], [3069, 2987], [2084, 2730]], { definitions: true });
  core = h.core;
  N = core.NpcIdentifiers;
  I = core.ItemIdentifiers;
});
after(h.teardown);

/** A player of this quest, logged in at `stage`: a login brings back the tutorial ship (6 to 14) and Steve. */
function actor(t, { stage = 0, at = [3025, 3209, 0], items = [], name } = {}) {
  const f = h.actor(t, { stage, at, items, done: [], attributes: { "pandemonium:stage-version": 3 } });
  if (name) f.player.setUsername(name);
  const sender = f.player.getPacketSender();
  f.heads = {}; f.cameras = []; f.songs = [];
  const spy = (name, note) => {
    const real = sender[name];
    sender[name] = function (...args) { note(...args); return real.apply(this, args); };
  };
  spy("sendInterfaceAnimation", (uid, animation) => { f.heads[uid] = animation; });
  spy("sendCameraMoveTo", (x, y, height) => f.cameras.push(["from", x, y, height]));
  spy("sendCameraLookAt", (x, y, height) => f.cameras.push(["at", x, y, height]));
  spy("sendSong", (track) => f.songs.push([f.tick, track]));
  if (stage > 0) h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
  h.ticks(f, 3);
  return f;
}
const own = (f, id) => [...core.World.getNpcs()].find((npc) => npc?.getId?.() === id && npc.getOwner?.() === f.player);
const cups = (f) => f.player.getInventory().getAmount(I.OLD_CUP);
const tile = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];

/** Reads on, a tick at a time, until `done()`, `quiet` ticks without a line, or a menu without a pick. */
async function read(f, { picks = [], quiet = 8, done = () => false } = {}) {
  const lines = [];
  const queue = [...picks];
  for (let idle = 0, i = 0; i < 700 && idle < quiet && !done(); i++) {
    const line = h.shown(f);
    if (!line?.text) { idle++; h.tick(f); continue; }
    idle = 0;
    if (line.who === "menu") {
      const pick = queue.findIndex((option) => line.text.split("|").includes(option));
      if (pick < 0) break;
      await h.choose(f, queue.splice(pick, 1)[0]);
      continue;
    }
    if (line.who === "PLAYER" || line.npcId !== undefined) {
      const text = `${line.who}: ${line.text}`.replaceAll(f.player.getDisplayName(), "NAME");
      lines.push([f.heads[line.who === "PLAYER" ? PLAYER_HEAD : NPC_HEAD], text]);
    }
    await h.continueLine(f);
  }
  return lines;
}

const ship = (f) => require("../plugins/skills/sailing/StaticShips.Sailing").all().find((s) => s.boat.ownerPlayerId === f.player.getIndex());
async function deploy(f) {
  const { boat } = ship(f);
  await h.dispatch(f, { type: "object_option", id: core.CacheDefinitions.getLocId("sailing_intro_salvaging_hook"),
    x: boat.deckBaseX + 3, y: boat.deckBaseY + 2, clickType: 1 });
}
/** The intro HUD's steps, as [tick, step]. */
function introSteps(f) {
  const INTRO_HUD = 627;
  const steps = [], sender = f.player.getPacketSender(), script = sender.sendClientScript;
  sender.sendClientScript = function (id, ...args) { if (id === INTRO_HUD) steps.push([f.tick, args[0]]); return script.call(this, id, ...args); };
  return steps;
}
/** Stands the player at `at` and talks to `npc`. */
async function talk(f, npc, at) {
  if (at) f.player.moveTo(new core.Location(...at));
  h.ticks(f, 2);
  await h.talk(f, npc);
}
const steve = (f) => own(f, STEVE);
// The quest's own NPCs, under their ids before the client's multi.
const ABOARD_WILL = 14958, STEVE = 14967, SHIPYARD_JIM = 14973, OLD_GROG = 14976;
const PUB = [3050, 2968, 0], DOCK = [3059, 2978, 0];
const dockJim = (f) => h.spawn(f, N.JUNIOR_JIM, [3059, 2979, 0]);

/** [head, "who: words"], with NAME for the player's name, in the order the recording has them. */
const RECORDED = {
  START: [
    [568, "Anne: Ah, look what we have here, Will! This looks like someone who needs a good job!"], // t438
    [575, "PLAYER: What?"], // t442
    [569, "Will: Goodness, Anne, I think you're right! This one's clearly never worked an honest day in their life, and it's about time someone changed that!"], // t445
    [575, "PLAYER: But I don't need a..."], // t450
    [568, "Anne: Well, let's not waste any more time! Stranger, are you ready for your interview?"], // t453
    [575, "PLAYER: I guess so...?"], // t460
    [568, "Will: Let's get you started with a nice easy question: What is your name?"], // t463
    [588, "PLAYER: NAME."], // t467
    [568, "Anne: Pleased to meet you, NAME. I'm Anne, and this is Will."], // t470
    [568, "Will: Next question: Do you have any experience captaining a ship?"], // t473
    [588, "PLAYER: Not really..."], // t476
    [610, "Will: Oh..."], // t480
    [568, "Anne: Will, it's important we not be too picky! It's a competitive market, after all."], // t483
    [569, "Will: Okay, final question: Do you agree to waive all rights to pursue legal action against your new employer in the event of injury or horrific death?"], // t488
    [575, "PLAYER: Is that likely to happen?"], // t493
    [567, "Anne: Not at all!"], // t496
    [575, "PLAYER: I'm not sure if I..."], // t499
    [570, "Will: Excellent! Well then, NAME, I'm pleased to say that we have the results of your interview. You bring some impressive stuff to the table. We'd love to offer you the role!"], // t502
    [567, "Anne: Congratulations!"], // t507
    [576, "PLAYER: Thanks... only, you didn't actually mention what the role was..."], // t510
    [568, "Will: Ah, how forgetful of us! Given that you've already accepted, how about we discuss the details on our ship."], // t514
    [575, "PLAYER: But I didn't accept anything..."], // t518
    [568, "Anne: Just let us know when you're ready, and we'll hop aboard!"], // t521
    [575, "PLAYER: I guess I'm ready..."], // t529
    [567, "Will: Then let us away!"], // t532
  ],
  ABOARD: [
    [567, "Will: Lovely! The open sea!"], // t537
    [576, "PLAYER: It's not really that open... We haven't even left port yet."], // t541
    [568, "Anne: Well, good news, NAME, because that's where you come in! You're our new helm!"], // t544
    [575, "PLAYER: Helm?"], // t548
    [568, "Will: It means you're in charge of the ship's helm! In other words, you're responsible for steering the ship!"], // t551
    [575, "PLAYER: It's more of a boat really..."], // t555
    [567, "Anne: Well, we all have to start somewhere!"], // t558
    [576, "PLAYER: Right... So if I'm manning the helm, what will you two be doing?"], // t562
    [567, "Will: Well, it's simple, isn't it? We're in charge!"], // t566
    [575, "PLAYER: Have you ever actually done this before?"], // t570
    [567, "Anne: Many times!"], // t573
    [570, "Will: Just never on our own ship before! This is an exciting first day for... well, we haven't actually named our business yet, but I'm sure we'll come up with a good name soon."], // t576
    [575, "PLAYER: And what does this business do?"], // t581
    [567, "Anne: We salvage shipwrecks of course!"], // t584
    [577, "PLAYER: Of course. Alright then, I don't remember doing it, but apparently I committed to this. Where is our first wreck?"], // t588
    [569, "Will: We've got a good one to get us started! Last time we were on the Pandemonium, we purchased a map that should lead us to an old pirate wreck."], // t593
    [575, "PLAYER: The Pandemonium?"], // t598
    [568, "Anne: Have you never been? It's a great place for a drink! We'll have to take you there!"], // t601
    [569, "Will: But first, let's collect some salvage! According to the map, the wreck is just east of the Karamja Shipyard, so south of here."], // t604
    [567, "Anne: Over to you, NAME! Take the helm when ready."], // t609
  ],
  ARRIVAL: [
    [568, "Will: Right, now that we're here, I think it's time to do some salvaging!"], // t729
    [568, "Anne: When you're ready, NAME, just lower the salvaging hook and let's see what we can find!"], // t733
    [576, "PLAYER: Hang on... why am I lowering the hook? I thought the helm was my responsibility?"], // t736
    [567, "Will: Yes! The helm... and the hook!"], // t740
    [576, "PLAYER: Of course. I'll just do everything while you two reap the rewards. Sounds about right."], // t743
    [568, "Will: Don't go getting grumpy on us now, NAME. This isn't about the rewards. It's all about the experience!"], // a145a237f5f14560ae864201f0964f71 t746
    [567, "Anne: That's right! Think of what you'll learn today!"], // t752
    [610, "PLAYER: *sigh*"], // t756
  ],
  SCENE: [
    [588, "PLAYER: Right then, let's give this a go."], // t769
    [554, "Will: Well?"], // t781
    [554, "PLAYER: What do you make of these?"], // t784
    [567, "Will: The medallion! Anne, we've found it!"], // t790
    [575, "PLAYER: You were looking for this?"], // t794
    [568, "Anne: That's right! And now that we've found it, I'm afraid we don't really need you anymore."], // t797
    [575, "PLAYER: What?"], // t801
    [568, "Anne: Sorry, NAME. If it's any consolation, you did a great job! Unfortunately, we just have to let you go."], // t804
    [600, "PLAYER: Eugh..."], // t822
    [575, "PLAYER: Where am I?"], // t824
  ],
  STEVE: [
    [570, "'Squawking' Steve Beanie: Yo ho ho and a Jolly Roger to you, me hearty! I can see from the fact that you're totally drenched from head to toe that you are a fellow scallywag sailor! The name's Steve Beanie! Pleased to meet you."], // t835
    [576, "PLAYER: I think I must be having some sort of fever dream... or maybe I'm dead?"], // t841
    [570, "'Squawking' Steve Beanie: Ha! Far from it, matey! Though the fever dream I can't comment on. They're rather common around here... but I assure you that it's well-nigh certainly like enough most likely not the rum doing it!"], // t845
    [576, "PLAYER: Okay... You said words there, but I don't think they actually formed a sentence."], // t851
    [570, "'Squawking' Steve Beanie: Ah, me wee hearty! You seem to be having quite the crisis! Thankfully, you've rigged the starboard and docked yourself at the right port! Welcome to the Pandemonium!"], // t855
    [575, "PLAYER: Pandemonium?"], // t860
    [569, "'Squawking' Steve Beanie: Aye! To be sure! This here is the finest establishment in all the seas. Sit back! Have a drink! Let the good times, and the rum, flow!"], // t863
    [576, "PLAYER: If this is the Pandemonium, do you know of a pair of salvagers called Will and Anne?"], // t868
    [615, "'Squawking' Steve Beanie: Avast ye! You name a pair of pinching looting plundering seadogs!"], // t872
    [590, "PLAYER: I see. So you do know them. They claimed to have purchased a map here, but I'm guessing they weren't being totally honest about that..."], // t876
    [617, "'Squawking' Steve Beanie: Purchased?! Purchased?! You're pulling my leg, you scallywag! Those scurvy dogs came here and broke the one rule of the Pandemonium! That map was pilfered! Stolen!"], // t881
    [577, "PLAYER: Well, I had quite the fun run in with them myself. They had me help them salvage an old shipwreck before throwing me overboard."], // t886
    [610, "'Squawking' Steve Beanie: Arrr, you poor scallywag."], // t891
    [589, "PLAYER: Thank you. It was the map they stole that led them to the wreck. What do you know about it?"], // t894
    [569, "'Squawking' Steve Beanie: Not a lot, I'm afraid. You should hoist your sails and go speak to Ribs instead. It was his map they looted. He's the old dog over in the corner. Avast!"], // t898
  ],
  RIBS: [
    [589, "Ribs: Ahoy, young whippersnapper. Have you come to hear a tale from old Ribs?"], // t910
    [576, "PLAYER: Kind of, I guess. I was hoping you could tell me about Will and Anne, along with the map they stole."], // t914
    [611, "Ribs: A dark day. A very dark day. Those young fools know not what they have wrought upon themselves."], // t919
    [554, "PLAYER: That being?"], // t923
    [574, "Ribs: A curse! A curse most foul! That map marked the resting place of the Crimson Kraken! She was a deadly vessel, captained by none other than Barnacle Barnaby himself!"], // t925
    [554, "PLAYER: Barnacle Barnaby? Who's that then?"], // t930
    [572, "Ribs: You have not heard the tale of Barnacle Barnaby? You have not heard of the scourge of the Unquiet Ocean?"], // t933
    [588, "PLAYER: Now's not really the time for tales."], // t941
    [617, "Ribs: You are a fool for thinking that way, but on your head be it. The short of it is that Barnaby and the Kraken were cursed, condemning him and his crew to a watery grave."], // t945
    [589, "PLAYER: I see. Well, I'm afraid Will and Anne found and looted the Kraken."], // t951
    [612, "Ribs: I feared as much, though part of me still hoped it would not come to be. Tell me, did they find Barnaby's medallion?"], // t955
    [589, "PLAYER: They did. It was actually the only thing they were interested in."], // t960
    [572, "Ribs: Then the foul curse is now free once more. They must be stopped!"], // t964
    [590, "PLAYER: Well, I do have my own personal reasons for wanting Will and Anne dealt with. Maybe I could try and find them."], // t968
    [568, "Ribs: You are a brave soul indeed, but that is just what is needed at a time like this."], // t973
    [569, "Ribs: You should talk to Steve. He already put out a bounty for Will and Anne after the theft. He might have heard something about where they could have gone."], // t977
  ],
  // Ribs' other answer: a175222901e649a08d121105f208a899.
  TALE: [
    [588, "PLAYER: No, tell me about him."], // t4457
    [591, "Ribs: He was a cruel and vicious pirate. Orchestrator of the Driftwood Massacre and unleasher of the Plague of Black Mists. He believed himself untouchable, but his arrogance was his undoing."], // t4460
    [591, "Ribs: Despite the warnings of many, Barnacle Barnaby attempted to plunder the Skullhorde, but his only reward was a deadly curse. It destroyed the Crimson Kraken, condemning all on board to a watery grave."], // t4472
    [555, "PLAYER: And you had a map leading to the wreck of the Kraken?"], // t4480
    [613, "Ribs: Aye! I purchased the map from Ulrich the Unfortunate, the sole survivor of the Kraken, but I had no intention of using it. I knew that no good would ever come from seeking the Kraken."], // t4484
    [554, "PLAYER: Then why not destroy the map?"], // t4493
    [573, "Ribs: And risk the wrath of Barnaby's ghost? No. Better the map be locked away, so that neither it nor the curse could harm anyone else."], // t4496
    [577, "PLAYER: I'm not sure I quite follow your reasoning for keeping it, but I guess it doesn't matter now. I'm afraid Will and Anne found and looted the Kraken."], // t4503
  ],
  BOUNTY: [
    [567, "'Squawking' Steve Beanie: Yarr! What will it be?"], // t993
    [554, "PLAYER: About Will and Anne..."], // t1000
    [615, "'Squawking' Steve Beanie: Those plundering seadogs! Did you speak to Ribs about them?"], // t1004
    [555, "PLAYER: I did. He seems to think they might have unleashed some sort of curse."], // t1008
    [569, "'Squawking' Steve Beanie: Ah, the curse of Barnacle Barnaby! It's one of Ribs' favourite tales. Just a myth of course, but the old dog does love his stories."], // t1012
    [556, "PLAYER: Well, myths aside, Ribs mentioned you'd put a bounty out for Will and Anne. I'd be quite keen to track them down myself."], // t1016
    [569, "'Squawking' Steve Beanie: Yo ho ho! A mighty good decision! It's a generous bounty indeed. You don't go breaking the one rule of the Pandemonium and expect to get away with it!"], // t1020
    [555, "PLAYER: Do you have any idea where Will and Anne might have gone?"], // t1029
    [569, "'Squawking' Steve Beanie: Shiver me timbers! I'm afraid not. Old Grog said he might try and track them down. Perhaps he has an idea of where to find them."], // t1033
    [554, "PLAYER: And where would I find Old Grog?"], // t1038
    [570, "'Squawking' Steve Beanie: Ah, the old scallywag left not that long ago, but he'll be back here before long. He enjoys a drink far too much! In the meantime, you should hoist the sails and ready your vessel!"], // t1041
    [575, "PLAYER: But I don't have a vessel..."], // t1046
    [575, "'Squawking' Steve Beanie: What? But then how did you get here?"], // t1050
    [576, "PLAYER: Will and Anne threw me overboard and I washed up here. I did mention this earlier..."], // t1054
    [570, "'Squawking' Steve Beanie: Blistering barnacles! Well, you won't be getting far without a boat of your own. You should head to the docks and speak with Junior Jim, our local shipwright. He'll get you sorted out."], // t1057
    [567, "PLAYER: Alright, I'll go and see him."], // t1062
    [567, "'Squawking' Steve Beanie: Jolly Roger!"], // t1066
  ],
  JIM: [
    [554, "Junior Jim: Can I help you, mate?"], // t1085
    [554, "PLAYER: Are you Junior Jim?"], // t1088
    [554, "Junior Jim: That's me. What do you need then?"], // t1091
    [588, "PLAYER: Steve said you might be able to sort me out with a boat."], // t1093
    [554, "Junior Jim: You don't have a boat?"], // t1097
    [588, "PLAYER: No."], // t1100
    [568, "Junior Jim: Ha! We've got ourselves a Billy-no-boats! Classic! Yeah, I can sort you out with a boat, but it's gonna cost you."], // t1103
    [554, "PLAYER: How much?"], // t1107
    [567, "Junior Jim: Well, what do you have?"], // t1110
    [576, "PLAYER: Er... I do have this cup I found. Perhaps I could trade it for a boat."], // t1112
    [567, "Junior Jim: Alright, let's have a gander at it."], // t1116
    [568, "Junior Jim: Hmm... Yeah, yeah, I can work with this. This old rusty cup will get you the finest raft I have!"], // t1122
    [576, "PLAYER: Sorry, I think I must have misheard you. Did you say raft?"], // t1125
    [567, "Junior Jim: That's right! The best one I have!"], // t1128
    [577, "PLAYER: I was kind of hoping for a bit more than a raft. It's not just the cup I have. I'm sure I can make up the funds to buy something bigger."], // t1131
    [570, "Junior Jim: Sorry, mate, but even if you could, the raft is all I've got to hand right now. Besides, you're gonna want to build up some experience before you captain anything too big. A raft will be perfect for you."], // t1136
    [610, "PLAYER: Okay..."], // t1142
    [569, "Junior Jim: Lighten up, mate. I'll have plenty more vessels in stock soon. Come back once you've got a bit more know-how and I'll be able to sort you right out."], // t1145
    [569, "Junior Jim: Now, about your raft... With that cup I'll be able to sort you out with the finest helm, but it won't be enough to cover the sails."], // t1150
    [575, "PLAYER: But I won't get anywhere without sails!"], // t1154
    [569, "Junior Jim: Don't panic, you silly plonker. I ain't about to send you off on a raft with no sails. I'll sort them out for you, but I'll just need a little favour in return."], // t1158
    [554, "PLAYER: What favour?"], // t1163
    [570, "Junior Jim: I've got some cargo I need picking up from Port Sarim and bringing back here. In return for sorting you out with some sails, I'll need you to go and collect it for me."], // t1166
    [569, "Junior Jim: Oh, and I tell you what, I'll even set you up with the materials to whack together a cargo hold. You won't be shifting that cargo far without one."], // t1171
    [567, "PLAYER: Thanks!"], // t1176
    [567, "Junior Jim: Now, hand over that cup and we can get cracking."], // t1178
    [568, "Junior Jim: Right, time to sort you out with a cargo hold. Let's head on over to the shipyard..."], // t1186
    [591, "Junior Jim: Just use the gangplank over there to hop onto your raft. Once you're on board, you can use your tools to build a cargo hold. Don't worry about the materials, mate. I'm supplying those this time."], // t1192
  ],
  BACK: [
    [589, "Junior Jim: Smashing job on that cargo hold, mate. Let's get back to the Pandemonium, shall we?"], // t1217
    [568, "Junior Jim: Okay, looks like that's you all sorted, mate. I'd say you're now ready to set sail!"], // t1223
    [567, "PLAYER: How exciting!"], // t1230
    [570, "Junior Jim: Why don't you take your new raft out for a spin? You can head over to Port Sarim and collect that cargo for me. Oh, which reminds me, now that you're officially a captain, you'll need one of these."], // t1233
    [569, "Junior Jim: Your very own captain's log! You can use that to keep track of your adventures out at sea, including any work you might end up taking on."], // t1242
    [554, "PLAYER: Like collecting your cargo?"], // t1246
    [568, "Junior Jim: Right on, mate! In fact, I'll make a note of that in your log now."], // t1249
    [570, "Junior Jim: And that's you all ready to go, mate! Just hop on your new raft when ready. If you need help finding my cargo, just check in with the port master when you get to Port Sarim."], // t1257
    [569, "Junior Jim: Now, unless you fancy a cheeky dip, the gangplank down the docks will be your best bet for getting on board."], // t1262
  ],
  DELIVERED: [
    [567, "Junior Jim: Alright, mate."], // t1711
    [588, "PLAYER: I collected your cargo and left it with the port master."], // t1714
    [570, "Junior Jim: Very nice! That's us all squared up then. You ought to pop back once you've got a bit more experience with that raft. By then I should have some new vessels for sale."], // t1718
    [555, "PLAYER: I might just do that. Any tips on the best ways to get that experience?"], // t1727
    [570, "Junior Jim: To be honest, mate, I'd say one of the best things would be to take on more work like what you just did for me. A lot of ports will have a notice board where folks advertise jobs they want sorting."], // t1731
    [554, "PLAYER: Sounds good. Anything else?"], // t1742
    [570, "Junior Jim: Well, now that you're officially a big cheese captain, you might want to start charting the sea for your own records. That log book I gave you has all sorts of cracking tips on how to do so."], // t1745
    [568, "Junior Jim: Oh, and while we're on about charting, I've also chucked some useful bits and bobs in your cargo hold."], // t1751
    [570, "Junior Jim: First up, I've left you a couple of repair kits in there. Perfect for if you go being a numpty and end up sailing straight into a proper big storm or a big group of sharks."], // t1755
    [569, "Junior Jim: The other thing in there is a spyglass. It's a proper handy charting tool that's great for getting a good look at things while out at sea."], // t1760
    [570, "Junior Jim: There's a chap called Charles who used to be pretty good at the whole charting thing who might be able to help you more. You can find him down in the cave on the island."], // t1765
    [568, "PLAYER: Great! Thanks, Jim. I'd better go check in with Steve now and see if Old Grog is back."], // t1776
    [567, "Junior Jim: Don't mention it, mate."], // t1780
  ],
  FINALE: [
    [554, "Old Grog: Is this the one?"], // t1797
    [568, "'Squawking' Steve Beanie: Aye! This Jolly Roger here is pretty keen to see some justice dealt! Old Grog, meet... er..."], // t1800
    [588, "PLAYER: NAME."], // t1804
    [567, "'Squawking' Steve Beanie: NAME! And NAME, meet Old Grog."], // t1807
    [567, "PLAYER: Pleased to meet you."], // t1810
    [590, "Old Grog: Steve tells me you're keen to see Will and Anne dealt with. I'm open to sharing the bounty, but only if you have what it takes. I have no time for layabouts."], // t1813
    [567, "PLAYER: I won't let you down!"], // t1818
    [589, "Old Grog: We'll see. I saw that raft you rocked up in. If that's all you bring to the table, then you have some work to do."], // t1821
    [591, "Old Grog: It will take me some time to track Will and Anne down, but make no mistake, I will find them. I expect you to be ready by the time that happens. Don't be a disappointment."], // t1825
    [567, "PLAYER: You have my word."], // t1831
    [591, "Old Grog: Good. Now, that's me done drinking. Time to get to work. I'll keep Steve updated on my progress, so make sure you're checking in with him. He'll let you know once I have something."], // t1833
    [569, "'Squawking' Steve Beanie: Yo ho ho, NAME! Best you not waste time! Belay your helm and abaft your rigging! Get out there and make sure you're ready for Old Grog!"], // t1845
    [567, "PLAYER: Will do!"], // t1849
    [569, "'Squawking' Steve Beanie: To help you on your way, I've got some pirate looty here for you! Sawmill coupons! Useful if you want a top vessel like mine."], // t1852
    [568, "'Squawking' Steve Beanie: Oh, and don't forget to pop back for a drink from time to time. My rum is to die for! Now, avast!"], // t1857
  ],
};

test("the interview, and the crew's welcome aboard", async (t) => {
  const f = actor(t);
  await talk(f, h.spawn(f, N.WILL, [3025, 3208, 0]));
  assert.deepEqual(await read(f, { picks: ["Yes.", "I guess I'm ready..."], done: () => ship(f) }), RECORDED.START);
  assert.deepEqual(await read(f), RECORDED.ABOARD);
});

test("the explanation at the wreck, the salvage and the shore", async (t) => {
  const f = actor(t, { stage: 12 });
  await talk(f, own(f, ABOARD_WILL));
  assert.deepEqual(await read(f), RECORDED.ARRIVAL);
  await deploy(f);
  assert.deepEqual(await read(f, { quiet: 30, done: () => h.stage(f) === 16 }), RECORDED.SCENE);
  assert.deepEqual(await read(f), RECORDED.STEVE);
});

// t1192, with a hammer and saw in the inventory; without them he points at the crates.
test("Jim sends only a player without the tools to the crates", async (t) => {
  for (const [items, words] of [[[], "You'll want to grab yourself some tools"], [[I.SAW], "You'll want to grab yourself some tools"], [[I.SAW, I.HAMMER], "Just use the gangplank over there"]]) {
    const f = actor(t, { stage: 26, at: DOCK, items: [I.OLD_CUP, ...items] });
    await talk(f, dockJim(f), DOCK);
    const [, last] = (await read(f, { quiet: 12 })).at(-1);
    assert.ok(last.startsWith(`Junior Jim: ${words}`), last);
  }
});

test("a full pack takes no tool from the shipyard crates, and gets no box for one", async (t) => {
  const f = actor(t, { stage: 26, at: DOCK, items: [I.OLD_CUP] });
  await talk(f, dockJim(f), DOCK);
  await read(f, { quiet: 12 });
  const pack = f.player.getInventory();
  pack.adds(I.TINDERBOX, pack.getFreeSlots());
  for (const [crate, tool, x, y] of [["CRATE_OF_HAMMERS", I.HAMMER, 2082, 2721], ["CRATE_OF_SAWS", I.SAW, 2082, 2720]]) {
    const click = async () => {
      const from = f.calls.length, told = f.messages.length;
      f.player.moveTo(new core.Location(2083, y, 0));
      h.ticks(f, 2);
      await h.clickObject(f, core.ObjectIdentifiers[crate], [x, y]);
      return { boxes: f.calls.slice(from).filter(({ name, args }) => /^sendItemOnInterface/.test(name) && args.includes(tool)).length,
        told: f.messages.slice(told).map(({ text }) => text) };
    };
    const refused = await click();
    assert.deepEqual([pack.getAmount(tool), refused.boxes, h.stage(f)], [0, 0, 28], crate);
    assert.equal(h.shown(f), null, crate);
    assert.equal(refused.told.length, 1, refused.told.join("|"));
    pack.deleteNumber(I.TINDERBOX, 1);
    assert.equal((await click()).boxes, 1, crate);
    assert.equal(pack.getAmount(tool), 1);
    await h.continueLine(f);
  }
});

test("Ribs' tale, Steve's bounty and Junior Jim's trade", async (t) => {
  const f = actor(t, { stage: 20, at: PUB, items: [I.OLD_CUP, I.SAW, I.HAMMER] });
  await talk(f, h.spawn(f, N.RIBS, [3051, 2974, 0]), [3051, 2973, 0]);
  assert.deepEqual(await read(f, { picks: ["Now's not really the time for tales."] }), RECORDED.RIBS);
  await talk(f, steve(f), PUB);
  assert.deepEqual(await read(f, { picks: ["About Will and Anne...", "Do you have any idea where Will and Anne might have gone?"] }), RECORDED.BOUNTY);
  await talk(f, dockJim(f), DOCK);
  assert.deepEqual(await read(f, { quiet: 12 }), RECORDED.JIM);
});

test("Ribs' whole tale", async (t) => {
  const f = actor(t, { stage: 20, at: PUB });
  await talk(f, h.spawn(f, N.RIBS, [3051, 2974, 0]), [3051, 2973, 0]);
  const lines = await read(f, { picks: ["No, tell me about him."] });
  assert.deepEqual(lines.slice(7, 7 + RECORDED.TALE.length), RECORDED.TALE);
  assert.deepEqual(lines.slice(7 + RECORDED.TALE.length), RECORDED.RIBS.slice(10));
});

/** At the shipyard with Jim, the cargo hold built. */
async function inShipyard(t) {
  const f = actor(t, { stage: 26, at: DOCK, items: [I.OLD_CUP, I.SAW, I.HAMMER] });
  await talk(f, dockJim(f), DOCK);
  await read(f, { quiet: 12 });
  h.quest().setStage(f.player, 30);
  return f;
}

// t1217-1223: Jim offers to go back, the player continues at 1220, is back on the dock beside where the visit started at
// 1222, and only there Jim says "Okay, looks like that's you all sorted".
test("Jim takes the player back to the docks before he goes on", async (t) => {
  const f = await inShipyard(t);
  await talk(f, own(f, SHIPYARD_JIM));
  assert.match(h.shown(f).text, /^Smashing job on that cargo hold/);
  await h.continueLine(f);
  const away = () => tile(f)[0] < 2200;
  let ticks = 0;
  for (; away() && ticks < 10; ticks++) { assert.equal(h.shown(f)?.text || undefined, undefined, "no line in the shipyard"); h.tick(f); }
  assert.ok(ticks <= 2, `on the dock ${ticks} ticks later`);
  assert.ok(Math.abs(tile(f)[0] - DOCK[0]) <= 1 && Math.abs(tile(f)[1] - DOCK[1]) <= 1, `the dock he left from: ${tile(f)}`);
  for (let i = 0; i < 3 && !h.shown(f)?.text; i++) h.tick(f);
  const back = tile(f);
  assert.deepEqual(await read(f), RECORDED.BACK.slice(1));
  assert.deepEqual(tile(f), back, "he is moved once, not again after the talk");
  assert.equal(h.stage(f), 34);
});

const LUMBRIDGE = [3222, 3218, 0];
const walk = (f, [x, y]) => f.connection.dispatch([{ type: "move", worldX: x, worldY: y, modifierFlags: 0, run: false }]);
const teleport = (f, [x, y, z] = LUMBRIDGE) => core.TeleportHandler.teleport(f.player, new core.Location(x, y, z), core.TeleportType.NORMAL, false);
const die = (f) => { f.player.setHitpoints(0); f.player.appendDeath(); };
const minimap = (f) => f.player.getPacketSender().getVarbit(6719);

// Ours: no public recording leaves in the dark.
for (const quest of [true, false]) {
  const who = quest ? "Jim's way back" : "the portal without the quest";
  /** In the shipyard with a boat; stage 50 is a player done with the quest, who has only the portal. */
  const yard = async (t) => {
    const f = await inShipyard(t);
    if (!quest) h.quest().setStage(f.player, 50);
    return f;
  };
  /** Jim's line continued, or the portal clicked, up to the tick the screen goes dark. */
  const leaveBy = async (f) => {
    if (quest) {
      await talk(f, own(f, SHIPYARD_JIM));
      const group = f.player.getPacketSender().getChatboxGroupId();
      await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (group << 16) | 5, childIndex: -1 }]);
    } else await f.connection.dispatch([{ type: "object_option", id: core.ObjectIdentifiers.SHIPYARD_PORTAL, x: 2083, y: 2731, clickType: 1 }]);
    for (let i = 0; i < 20 && minimap(f) !== 2; i++) h.tick(f);
    assert.deepEqual([minimap(f), tile(f)[0] < 2200], [2, true], "dark, in the shipyard");
  };
  const Shipyard = () => require("../plugins/skills/sailing/Shipyard.Sailing.js");
  for (const [name, away] of Object.entries({
    "moved by the server": (f) => f.player.moveTo(new core.Location(...LUMBRIDGE)),
    "teleporting by a spell": (f) => teleport(f),
    "teleporting by a tab": (f) => core.TeleportHandler.teleport(f.player, new core.Location(...LUMBRIDGE), core.TeleportType.TELE_TAB, false),
  })) {
    test(`${who}: a player ${name} in the dark goes there, and not to the docks`, async (t) => {
      const f = await yard(t);
      let exited = 0;
      h.PM.createApi("PandemoniumAway").onCustomEvent("sailing:shipyard-exited", ({ player }) => { if (player === f.player) exited++; });
      await leaveBy(f);
      away(f);
      const been = [];
      for (let i = 0; i < 12; i++) { h.tick(f); been.push(tile(f)); }
      assert.ok(been.every(([x]) => x < 2200 || Math.abs(x - LUMBRIDGE[0]) < 12), JSON.stringify(been));
      assert.ok(Math.abs(tile(f)[0] - LUMBRIDGE[0]) < 12 && Math.abs(tile(f)[1] - LUMBRIDGE[1]) < 12);
      assert.equal(exited, 0);
      assert.equal(h.shown(f)?.text || undefined, undefined, "and no talk");
      assert.equal(minimap(f), 0, "and the screen is back");
    });
  }
  test(`${who}: a dying player stays, and respawns with no talk`, async (t) => {
    const f = await yard(t);
    await leaveBy(f);
    die(f);
    h.tick(f);
    assert.ok(tile(f)[0] < 2200, "still in the shipyard");
    for (let i = 0; i < 15; i++) { h.tick(f); assert.equal(h.shown(f)?.text || undefined, undefined); }
    assert.equal(minimap(f), 0);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
    assert.equal(Shipyard().visitedBoat(f.player), undefined, "the respawn ends the visit");
  });
  test(`${who}: twice in one tick is one way out`, async (t) => {
    const f = await yard(t);
    let left = 0;
    h.PM.createApi("PandemoniumExit").onCustomEvent("sailing:shipyard-exited", ({ player }) => { if (player === f.player) left++; });
    await leaveBy(f);
    Shipyard().exitShipyard({ player: f.player });
    h.ticks(f, 3);
    assert.equal(left, 1);
    assert.ok(Math.abs(tile(f)[0] - DOCK[0]) <= 1);
  });
}
for (const [name, leave] of [["a teleport", (f) => f.player.moveTo(new core.Location(...LUMBRIDGE))], ["a death", die],
  ["a step", (f) => walk(f, [tile(f)[0], tile(f)[1] - 1])]]) {
  test(`${name} on the landing tick: Jim says nothing until he is asked`, async (t) => {
    const f = await inShipyard(t);
    await talk(f, own(f, SHIPYARD_JIM));
    await h.continueLine(f);
    for (let i = 0; i < 4 && tile(f)[0] < 2200; i++) h.tick(f);
    const at = tile(f);
    await leave(f);
    h.ticks(f, 15);
    assert.notDeepEqual(tile(f), at);
    assert.deepEqual(f.said.filter(({ text }) => text.startsWith("Okay, looks like that's you all sorted")), []);
    assert.equal(h.stage(f), 30);
    await talk(f, dockJim(f), DOCK);
    await read(f);
    assert.equal(h.stage(f), 34);
  });
}

// t1267-1272.
test("the docking-point box has its camera and arrow", async (t) => {
  const f = await inShipyard(t);
  await talk(f, own(f, SHIPYARD_JIM));
  const arrows = [], sender = f.player.getPacketSender(), point = sender.sendPositionalHint;
  assert.equal(typeof point, "function");
  sender.sendPositionalHint = function (...args) { arrows.push(args); return point.apply(this, args); };
  assert.deepEqual(await read(f), RECORDED.BACK);
  assert.deepEqual(f.cameras, [["from", 3065, 2985, 360], ["at", 3070, 2987, 60]]);
  assert.equal(arrows.length, 1);
});

// Ours: no public recording moves a player out of one.
test("a player moved away from the docking-point box has the camera, the view, the menus and the arrow back", async (t) => {
  const f = actor(t, { stage: 30, at: DOCK });
  const hidden = [], sender = f.player.getPacketSender(), reset = sender.sendCameraReset;
  let resets = 0;
  sender.sendCameraReset = function (...args) { resets++; return reset.apply(this, args); };
  for (const name of ["sendHideNpcOps", "sendHideObjOps"]) {
    const real = sender[name];
    sender[name] = function (on) { hidden.push(on); return real.call(this, on); };
  }
  await talk(f, dockJim(f), DOCK);
  await read(f, { done: () => f.cameras.length > 0 });
  const view = () => [4606, 14192].map((id) => Number(sender.getVarbit(id)) || 0);
  assert.ok(view().every((value) => value > 0), `${view()}`);
  assert.deepEqual([hidden, resets], [[true, true], 0]);
  f.player.moveTo(new core.Location(...LUMBRIDGE));
  h.ticks(f, 2);
  assert.deepEqual([view(), hidden, resets], [[0, 0], [true, true, false, false], 1]);
  assert.equal(h.shown(f)?.text || undefined, undefined);
});

test("Jim's thanks, Old Grog and Steve's reward", async (t) => {
  const f = actor(t, { stage: 44, at: DOCK });
  await talk(f, dockJim(f), DOCK);
  assert.deepEqual(await read(f), RECORDED.DELIVERED);
  await talk(f, steve(f), PUB);
  assert.deepEqual(await read(f), RECORDED.FINALE);
  assert.equal(h.stage(f), 50);
});

// ef724086 t747 (a wide name, three rows) and a145a237f5f14560ae864201f0964f71 t746 (a narrower one, two).
test("a line's head follows the rows the player's name gives it", async (t) => {
  const grumpy = async (name) => {
    const f = actor(t, { stage: 12, name });
    await talk(f, own(f, ABOARD_WILL));
    return (await read(f)).find(([, line]) => line.startsWith("Will: Don't go getting grumpy"))[0];
  };
  assert.deepEqual([await grumpy("wwwwwwwwwwww"), await grumpy("iiii")], [569, 568]);
});

test("the quest puts the name in itself: no other quest's hook has to", (t) => {
  const { player } = actor(t, { name: "iiii" });
  const hooks = [], line = (event) => { for (const hook of hooks) hook(event); };
  const nothing = () => {};
  const api = new Proxy({ core, onCustomEvent: (name, hook) => { if (name === "npc-dialogue:line") hooks.push(hook); } }, { get: (target, key) => target[key] ?? nothing });
  const quests = h.QuestRuntime.getRegisteredQuests(), mine = h.quest();
  require("../plugins/quests/quests/Pandemonium.Quest.js")(api);
  for (let i = quests.length; i--;) if (quests[i].key === h.key && quests[i] !== mine) quests.splice(i, 1);
  const text = "Don't go getting grumpy on us now, [player name]. This isn't about the rewards. It's all about the experience!";
  const event = { player, npcId: N.WILL, step: { speaker: "Will", text }, text, playing: { page: "Pandemonium" }, pages: [], startedOn: player.getLocation().clone() };
  line(event);
  assert.equal(event.expression, 568);
  const bare = { player, npcId: N.WILL, text: "How much?", playing: { page: "Pandemonium" }, pages: [], startedOn: player.getLocation().clone() };
  line(bare);
  assert.equal(bare.expression, undefined, "a line event without its step has no head, and throws nothing");
});

test("every recorded head is checked here, the still one (589) too", (t) => {
  const seen = new Set(Object.values(RECORDED).flat().map(([, line]) => line));
  seen.add("Junior Jim: Very nice! Now, use the gangplank to hop back up here and we can get going.");
  const data = Object.entries(require("../plugins/quests/data/pandemonium-chatheads.json"));
  const lines = data.flatMap(([who, heads]) => Object.entries(heads).map(([words, head]) => [`${who === "player" ? "PLAYER" : who}: ${words.replaceAll("[player name]", "NAME")}`, head]));
  const missing = [...seen].filter((line) => !lines.some(([words]) => words === line));
  assert.deepEqual(missing, []);
  assert.deepEqual(lines.filter(([words]) => !seen.has(words)).map(([words]) => words), []);
});

test("the quest's heads stay on its own page, and an unrecorded line has the default", (t) => {
  const { player } = actor(t);
  const head = (page, words, speaker) => {
    const step = speaker ? { speaker, text: words } : { player: words };
    const request = { player, npcId: N.WILL, definition: core.NpcDefinition.forId(N.WILL), step, text: words, playing: { page }, startedOn: player.getLocation().clone() };
    h.PM.emitCustomEvent("npc-dialogue:line", request);
    return request.expression;
  };
  assert.equal(head("Pandemonium", "How much?"), 554);
  assert.notEqual(head("Cook's Assistant", "How much?"), 554);
  assert.equal(head("Pandemonium", "I'd rather not..."), undefined);
  // a145a237f5f14560ae864201f0964f71 t1198, as the hold is built.
  assert.equal(head("Pandemonium", "Very nice! Now, use the gangplank to hop back up here and we can get going.", "Junior Jim"), 589);
});

// t778 shows the cup beside the medallion; it reaches the inventory at t829, with stage 16.
test("the old cup comes with the landing, not with the box that shows it", async (t) => {
  const f = actor(t, { stage: 14 });
  await deploy(f);
  const box = () => f.player.getDialogueManager().getCurrent()?.getItemIds?.();
  await read(f, { quiet: 30, done: box });
  assert.deepEqual(box(), [31337, I.OLD_CUP]);
  assert.equal(cups(f), 0);
  await read(f, { quiet: 30, done: () => cups(f) > 0 });
  assert.equal(h.stage(f), 16);
  assert.deepEqual(tile(f), [3049, 2970]);
  await read(f);
  assert.equal(cups(f), 1);
});
test("a full pack salvages nothing, and gets the cup once it has room", async (t) => {
  const f = actor(t, { stage: 14 });
  const pack = f.player.getInventory();
  pack.adds(I.TINDERBOX, pack.getFreeSlots());
  await deploy(f);
  await read(f, { quiet: 30, done: () => h.stage(f) === 16 });
  assert.deepEqual([h.stage(f), cups(f), pack.getAmount(I.TINDERBOX)], [14, 0, 28]);
  pack.deleteNumber(I.TINDERBOX, 1);
  await deploy(f);
  await read(f, { quiet: 30, done: () => h.stage(f) === 16 });
  assert.deepEqual([h.stage(f), cups(f)], [16, 1]);
});
for (const [name, leave] of [
  ["a teleport", (f) => { f.player.moveTo(new core.Location(3222, 3218, 0)); }],
  ["a death", (f) => { f.player.setHitpoints(0); f.player.appendDeath(); }],
  ["other content's window", (f) => { f.player.closeInterruptibleInterfaces(); }],
]) {
  test(`${name} after the box leaves no cup, and the hook still gives one`, async (t) => {
    const f = actor(t, { stage: 14 });
    await deploy(f);
    await read(f, { quiet: 30, done: () => f.player.getDialogueManager().getCurrent()?.getItemIds });
    await leave(f);
    h.ticks(f, 20);
    assert.deepEqual([h.stage(f), cups(f)], [14, 0]);
    if (!ship(f)) h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
    h.ticks(f, 3);
    if (!ship(f)) return; // ashore: Will and Anne take the player aboard again (their own test)
    await deploy(f);
    await read(f, { quiet: 30, done: () => h.stage(f) === 16 });
    assert.deepEqual([h.stage(f), cups(f)], [16, 1]);
  });
}

// Ours: no public recording asks Steve for the cup.
test("Steve has a lost cup only for a player who has none anywhere, and only until Jim has it", async (t) => {
  const ASK = "I think I might have lost a cup here.";
  const f = actor(t, { stage: 24, at: PUB });
  const offered = async () => {
    f.player.closeInterruptibleInterfaces();
    h.tick(f);
    await talk(f, steve(f), PUB);
    for (let i = 0; i < 20 && h.shown(f)?.who !== "menu"; i++) await h.continueLine(f);
    return h.shown(f).text.split("|").includes(ASK);
  };
  const pack = f.player.getInventory(), bank = f.player.getBank(0);
  for (const stage of [20, 22, 24]) {
    h.quest().setStage(f.player, stage);
    assert.equal(await offered(), true, `stage ${stage}`);
    pack.adds(I.OLD_CUP, 1);
    assert.equal(await offered(), false, `stage ${stage}, with the cup`);
    pack.deleteNumber(I.OLD_CUP, 1);
  }
  assert.equal(await offered(), true);
  await h.choose(f, ASK);
  await read(f);
  assert.equal(cups(f), 1);
  assert.equal(await offered(), false, "in the pack");
  pack.deleteNumber(I.OLD_CUP, 1);
  bank.adds(I.OLD_CUP, 1);
  assert.equal(await offered(), false, "in the bank");
  bank.deleteNumber(I.OLD_CUP, 1);
  core.ItemOnGroundManager.registers(f.player, new core.Item(I.OLD_CUP, 1));
  assert.equal(await offered(), false, "on the ground");
  for (const item of core.ItemOnGroundManager.ownedBy(f.player.getUsername())) core.ItemOnGroundManager.deregister(item);
  assert.equal(await offered(), true, "gone");
  pack.adds(I.TINDERBOX, pack.getFreeSlots());
  await h.choose(f, ASK);
  await read(f);
  assert.equal(cups(f), 0, "a full pack gets none");
  h.quest().setStage(f.player, 28);
  assert.equal(await offered(), false, "traded");
});

test("a banked cup buys no raft from Jim", async (t) => {
  const f = actor(t, { stage: 26, at: DOCK });
  f.player.getBank(0).adds(I.OLD_CUP, 1);
  await talk(f, dockJim(f), DOCK);
  await read(f);
  assert.equal(h.stage(f), 26);
  assert.ok(f.said.some(({ text }) => text === "I seem to have lost it."));
});

// t535: boarding unlocks them and starts Crest of a Wave, whatever played on the dock, in every recording. t765: the song
// goes on in the salvage set. t809: silence. t833: the island's own songs.
const CREW_SONGS = ["Crest of a Wave", "High Seas", "Jolly R", "Sea Shanty 2"];
test("the crew's ship plays its own songs, on into the salvage", async (t) => {
  const { Music } = core;
  const ids = CREW_SONGS.map((name) => Music.tracks().find((track) => track.name === name).id);
  const heard = [];
  const plugin = h.PM.createApi("PandemoniumSongs");
  plugin.onCustomEvent("music:unlock-track", (event) => heard.push([event.player, event.trackId]));
  const f = actor(t);
  await talk(f, h.spawn(f, N.WILL, [3025, 3208, 0]));
  assert.deepEqual(f.songs.map(([, id]) => id), [ids[3]], "Port Sarim's song on the dock");
  await read(f, { picks: ["Yes.", "I guess I'm ready..."], done: () => ship(f) });
  h.ticks(f, 3);
  assert.deepEqual(f.songs.map(([, id]) => id), [ids[3], ids[0]]);
  assert.deepEqual(heard.filter(([player]) => player === f.player).map(([, id]) => id).slice(-4).sort(), [...ids].sort(), "and no song of the sea");

  const g = actor(t, { stage: 14 });
  await deploy(g);
  await read(g, { quiet: 30, done: () => h.shown(g)?.text === "Eugh..." });
  assert.deepEqual(g.songs.map(([, id]) => id), [ids[0], Music.SILENCE_TRACK], "the song goes on until the push");
  await read(g, { quiet: 30, done: () => h.stage(g) === 16 });
  h.ticks(g, 2);
  assert.ok(["Honkytonky Sea Shanty 2", "Yo Ho Ho!"].includes(Music.tracks().find((track) => track.id === g.songs[2][1]).name));
});

// t609-612: stage 8 with Anne's last line, the helm step (627, 1) a tick later, before the player continues at 612.
test("the helm step comes a tick after the briefing's last line shows", async (t) => {
  const f = actor(t, { stage: 6 });
  const steps = introSteps(f);
  await talk(f, own(f, ABOARD_WILL));
  await read(f, { done: () => h.stage(f) === 8 });
  const shown = f.tick;
  assert.deepEqual(steps, []);
  h.tick(f);
  assert.deepEqual(steps, [[shown + 1, 1]]);
  assert.match(h.shown(f).text, /Take the helm when ready\.$/);
});

// t615-616: the stage at once, Will's or Anne's line and the HUD's next step (script 627, 2) a tick later.
// t729-730: the stage at once, the HUD's step 0 a tick later.
test("the crew's heading and the HUD come a tick after the helm is taken, and the HUD goes a tick after the stop", async (t) => {
  const f = actor(t, { stage: 8 });
  const steps = introSteps(f);
  const { boat, spec } = ship(f);
  const operate = async (part, option) => {
    const loc = spec.locs.find((entry) => entry.part === part);
    const clickType = core.ObjectDefinition.forPlayer(loc.id, f.player).getActions().indexOf(option) + 1;
    await h.dispatch(f, { type: "object_option", id: loc.id, x: boat.deckBaseX + loc.x, y: boat.deckBaseY + loc.y, clickType });
  };
  await operate("helm", "Navigate");
  for (let i = 0; i < 10 && h.stage(f) !== 10; i++) h.tick(f);
  const taken = f.tick;
  const crew = () => f.messages.filter(({ text }) => /going|head|wreck should/.test(text));
  assert.deepEqual([h.stage(f), crew().length], [10, 0]);
  h.tick(f);
  assert.deepEqual(crew().map(({ tick }) => tick), [taken + 1]);
  assert.deepEqual(steps.at(-1), [taken + 1, 2]);

  const sail = () => { h.tick(f); core.BoatManager.tick(); };
  await operate("sails", "Set");
  for (let i = 0; i < 8; i++) sail();
  assert.equal(boat.moveMode, 2);
  boat.fineX = 3032 * 128; boat.fineY = 3039 * 128 + 96; // one of the recordings' stops
  boat.moveMode = 0;
  for (let i = 0; i < 5 && h.stage(f) !== 12; i++) sail();
  const stopped = f.tick;
  assert.equal(h.stage(f), 12);
  assert.notEqual(steps.at(-1)[1], 0);
  sail();
  assert.deepEqual(steps.at(-1), [stopped + 1, 0]);
});

/** Operates a part of the tutorial ship as the client does, up to the tick it is accepted. */
async function operate(f, part, option) {
  const { boat, spec } = ship(f), loc = spec.locs.find((entry) => entry.part === part);
  const clickType = core.ObjectDefinition.forPlayer(loc.id, f.player).getActions().indexOf(option) + 1;
  await f.connection.dispatch([{ type: "object_option", id: loc.id, x: boat.deckBaseX + loc.x, y: boat.deckBaseY + loc.y, clickType }]);
}
const crewCalls = (f) => f.messages.filter(({ text }) => /We need to be going|You need to head|The wreck should be/.test(text)).length;

// Ours: no public recording leaves the ship or the helm on these ticks.
for (const [name, leave, calls, step] of [
  ["sails set in the same tick", (f) => h.PM.emitCustomEvent("sailing:set-supplied-sails", { player: f.player, boat: ship(f).boat, mode: "full" }), 1, 3],
  ["the helm let go", (f) => h.PM.emitCustomEvent("sailing:leave-helm", { player: f.player, boat: ship(f).boat }), 0, null],
  ["a death", (f) => die(f), 0, null],
  ["a teleport", (f) => f.player.moveTo(new core.Location(...LUMBRIDGE)), 0, null],
]) {
  test(`${name} on the tick the helm is taken: no stale step and no call`, async (t) => {
    const f = actor(t, { stage: 8 });
    const steps = introSteps(f);
    await operate(f, "helm", "Navigate");
    for (let i = 0; i < 10 && h.stage(f) !== 10; i++) h.tick(f);
    const before = crewCalls(f), from = steps.length;
    leave(f);
    h.tick(f);
    assert.equal(crewCalls(f) - before, calls);
    assert.deepEqual(steps.slice(from).map(([, shown]) => shown), step === null ? [] : [step]);
  });
}
for (const [name, leave] of [["a death", (f) => die(f)], ["a teleport", (f) => f.player.moveTo(new core.Location(...LUMBRIDGE))]]) {
  test(`${name} on the tick of the briefing's last line, or of the stop: no step after it`, async (t) => {
    const f = actor(t, { stage: 6 });
    const steps = introSteps(f);
    await talk(f, own(f, ABOARD_WILL));
    await read(f, { done: () => h.stage(f) === 8 });
    leave(f);
    h.tick(f);
    assert.deepEqual(steps, []);

    const g = actor(t, { stage: 10 });
    await operate(g, "helm", "Navigate");
    for (let i = 0; i < 5; i++) h.tick(g);
    h.PM.emitCustomEvent("sailing:set-supplied-sails", { player: g.player, boat: ship(g).boat, mode: "full" });
    const { boat } = ship(g), shown = introSteps(g);
    boat.fineX = 3032 * 128; boat.fineY = 3039 * 128 + 96;
    boat.moveMode = 0;
    for (let i = 0; i < 5 && h.stage(g) !== 12; i++) { h.tick(g); core.BoatManager.tick(); }
    assert.equal(h.stage(g), 12);
    shown.length = 0;
    leave(g);
    h.tick(g);
    assert.deepEqual(shown, []);
  });
}

/** The client's own ways to close a chat or act beside it, none of which a held scene lets through. */
const HELD_CLICKS = {
  Escape: () => ({ type: "interface_close" }),
  "the run orb": () => ({ type: "varp_transmit", varpId: 173, value: 1 }),
  "an emote": () => ({ type: "widget_action", widgetId: (216 << 16) | 2, groupId: 216, childId: 2, buttonNum: 1, slot: 0, itemId: -1 }),
  "a side tab": () => ({ type: "widget_action", widgetId: 149 << 16, groupId: 149, childId: 0, buttonNum: 2, slot: 0, itemId: I.TINDERBOX }),
  "a move": (f) => ({ type: "move", worldX: tile(f)[0], worldY: tile(f)[1] - 1, modifierFlags: 0, run: false }),
};

test("nothing the client can close or click breaks the salvage scene or the way into the pub", async (t) => {
  for (const [name, packet] of Object.entries(HELD_CLICKS)) {
    const f = actor(t, { stage: 14, items: [I.TINDERBOX] });
    await deploy(f);
    const press = async () => {
      const current = f.player.getDialogueManager().getCurrent();
      await f.connection.dispatch([packet(f)]);
      assert.equal(f.player.getDialogueManager().getCurrent(), current, name);
    };
    await press();
    for (let i = 0; i < 260 && h.stage(f) !== 16; i++) {
      await press();
      if (h.shown(f)?.text) await h.continueLine(f); else h.tick(f);
    }
    assert.equal(h.stage(f), 16, name);
    for (let i = 0; i < 3; i++) { await press(); h.tick(f); }
    h.tick(f);
    assert.match(h.shown(f)?.text ?? "", /./, `${name}: Steve's greeting`);
    assert.deepEqual([cups(f), tile(f)], [1, [3050, 2968]], name);
    f.player.getPacketSender().sendInterfaceRemoval();
  }
});

/** Every way out of a scene that no click makes. */
const WAYS_OUT = {
  "a spell": (f) => teleport(f),
  "a teleport tab": (f) => core.TeleportHandler.teleport(f.player, new core.Location(...LUMBRIDGE), core.TeleportType.TELE_TAB, false),
  "a move by the server": (f) => f.player.moveTo(new core.Location(...LUMBRIDGE)),
  "a death": die,
};
const letGo = (f, name, { fading = false } = {}) => {
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, `${name}: free to walk`);
  assert.equal(f.player.isUntargetable(), false, name);
  assert.equal(minimap(f), 0, `${name}: the minimap`);
  if (!fading) assert.equal(f.player.getPacketSender().getSubInterfaceAt((161 << 16) | 1), undefined, `${name}: the dark`);
};

test("a player who leaves on the way into the pub is let go, and Steve waits to be asked", async (t) => {
  for (const [name, leave] of Object.entries(WAYS_OUT)) for (const wait of [0, 1, 2, 3]) {
    const f = actor(t, { stage: 14 });
    await deploy(f);
    await read(f, { quiet: 30, done: () => h.stage(f) === 16 });
    h.ticks(f, wait);
    leave(f);
    const from = f.said.length;
    let dying = 0;
    for (let i = 0; i < 15; i++) {
      h.tick(f);
      if (f.player.isDying && ++dying > 1) assert.equal(f.player.getMovementQueue().isMovementBlocked(), true, "a dying player stays put");
    }
    letGo(f, `${name} after ${wait}`);
    assert.deepEqual(f.said.slice(from).filter(({ text }) => text), [], `${name} after ${wait}`);
    assert.deepEqual([h.stage(f), cups(f)], [16, 1]);
    assert.ok(Math.abs(tile(f)[0] - PUB[0]) > 20, "not brought back");
  }
});

test("a player gone before the ship, the shipyard or the shop is not brought to it", async (t) => {
  for (const [name, leave] of [["moved", WAYS_OUT["a move by the server"]], ["dead", die], ["teleporting", WAYS_OUT["a spell"]]]) {
    const f = actor(t);
    await talk(f, h.spawn(f, N.WILL, [3025, 3208, 0]));
    await read(f, { picks: ["Yes.", "I guess I'm ready..."], done: () => minimap(f) === 2 || ship(f) });
    if (!ship(f)) {
      leave(f);
      h.ticks(f, 15);
      assert.equal(ship(f), undefined, `${name}: no ship`);
      assert.ok(h.stage(f) < 6, name);
      letGo(f, name);
    } else assert.fail("boarded at once");

    const g = actor(t, { stage: 26, at: DOCK, items: [I.OLD_CUP] });
    await talk(g, dockJim(g), DOCK);
    await read(g, { quiet: 12, done: () => minimap(g) === 2 });
    leave(g);
    h.ticks(g, 15);
    assert.ok(tile(g)[1] > 2800, `${name}: not at the shipyard`);
    assert.equal(g.player.getDialogueManager().isActive(), false, name);
    letGo(g, name);
  }
  const { ShopManager } = core, open = ShopManager.open, opened = [];
  ShopManager.open = (...args) => { opened.push(args[1]); };
  try {
    for (const [leave, count] of [[() => {}, 1], [WAYS_OUT["a move by the server"], 1], [die, 1]]) {
      const f = actor(t, { stage: 24, at: PUB });
      h.PM.emitCustomEvent("npc-dialogue:action", {
        player: f.player, npcId: N.SQUAWKING_STEVE_BEANIE, stepId: "n-AhO0", step: { type: "action", id: "n-AhO0" },
        playing: { page: "Pandemonium" }, startedOn: f.player.getLocation().clone() });
      leave(f);
      h.ticks(f, 2);
      assert.equal(opened.length, count);
    }
  } finally { ShopManager.open = open; }
});

test("a player moved off the deck in the dark is not brought to the salvage, to Port Sarim or into the crew's talk", async (t) => {
  const starts = {
    "the hook": async () => { const f = actor(t, { stage: 14 }); await deploy(f); h.tick(f); return f; },
    "going ashore": async () => {
      const f = actor(t, { stage: 8 });
      h.PM.emitCustomEvent("sailing:disembark-supplied", { player: f.player, boat: ship(f).boat, dock: { id: "port_sarim", theName: "Port Sarim" } });
      return f;
    },
    "the welcome aboard": async () => {
      const f = actor(t);
      await talk(f, h.spawn(f, N.WILL, [3025, 3208, 0]));
      await read(f, { picks: ["Yes.", "I guess I'm ready..."], done: () => ship(f) });
      h.tick(f);
      return f;
    },
  };
  for (const [name, start] of Object.entries(starts)) {
    const f = await start();
    assert.ok(ship(f), name);
    f.player.moveTo(new core.Location(...LUMBRIDGE));
    h.ticks(f, 15);
    assert.deepEqual(tile(f), LUMBRIDGE.slice(0, 2), name);
    assert.equal(h.shown(f)?.text || undefined, undefined, name);
    letGo(f, name);
  }
});

// t1838 the box, t1841 stage 48, t1842 the light and the box's continue.
test("Old Grog's stage changes as he goes, three ticks into the dark", async (t) => {
  const f = actor(t, { stage: 46, at: PUB });
  const grog = own(f, OLD_GROG);
  await talk(f, grog);
  await read(f, { done: () => h.shown(f)?.text.startsWith("Good. Now, that's me done drinking.") });
  const seen = [];
  const note = () => seen.push([h.stage(f), Boolean(own(f, OLD_GROG))]);
  await h.continueLine(f); // the box
  note();
  for (let i = 0; i < 4; i++) { h.tick(f); note(); }
  assert.deepEqual(seen, [[46, true], [46, true], [46, true], [48, false], [48, false]]);
  assert.deepEqual(await read(f), RECORDED.FINALE.slice(-4));
  assert.equal(h.stage(f), 50);
});

/** Old Grog's dark, on the tick its box opens. */
async function grogsDark(t) {
  const f = actor(t, { stage: 46, at: PUB, items: [I.TINDERBOX] });
  await talk(f, own(f, OLD_GROG));
  await read(f, { done: () => h.shown(f)?.text.startsWith("Good. Now, that's me done drinking.") });
  const group = f.player.getPacketSender().getChatboxGroupId();
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (group << 16) | 5, childIndex: -1 }]);
  for (let i = 0; i < 3 && !f.player.getMovementQueue().isMovementBlocked(); i++) h.tick(f);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), true);
  return f;
}

// Ours: no public recording leaves in the dark. Before he goes (three ticks) he stays at stage 46, still drinking; after it 48 stays.
for (const [name, leave] of Object.entries({ ...WAYS_OUT, "a logout": (f) => { h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() }); f.player.setRegistered(false); } })) {
  test(`${name} in the dark of Old Grog's leaving lets go of the player, and the talk is still there`, async (t) => {
    for (const wait of [0, 1, 2, 3]) {
      const f = await grogsDark(t), stage = wait === 3 ? 48 : 46, when = `after ${wait}`;
      h.ticks(f, wait);
      assert.equal(h.stage(f), stage, when);
      leave(f);
      let dying = 0;
      for (let i = 0; i < 15; i++) {
        h.tick(f);
        assert.equal(h.stage(f), stage, when);
        if (f.player.isDying && ++dying > 1) {
          assert.equal(f.player.getMovementQueue().isMovementBlocked(), true, "a dying player stays put");
          assert.equal(f.player.isUntargetable(), true);
        }
      }
      assert.ok(name !== "a death" || dying > 1, "a real death");
      if (name === "a logout") {
        f.player.setRegistered(true);
        h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
        h.ticks(f, 5);
      }
      letGo(f, when);
      assert.equal(f.player.getDialogueManager().isActive(), false, when);
      assert.equal(Boolean(own(f, OLD_GROG)), stage === 46, when);
      await talk(f, steve(f), PUB);
      await read(f);
      assert.equal(h.stage(f), 50, when);
    }
  });
}

test("nothing the client can close or click breaks Old Grog's dark", async (t) => {
  const stale = () => ({ type: "dialogue_continue", widgetId: (229 << 16) | 4, childIndex: -1 });
  for (const [name, packet] of Object.entries({ ...HELD_CLICKS, "a stale continue": stale })) {
    const f = await grogsDark(t), at = tile(f);
    for (const stage of [46, 46, 48]) {
      await f.connection.dispatch([packet(f)]);
      h.tick(f);
      assert.equal(h.shown(f)?.text ?? "Old Grog departs.", "Old Grog departs.", name);
      assert.deepEqual([h.stage(f), tile(f)], [stage, at], name);
    }
    h.tick(f);
    letGo(f, name, { fading: true });
    assert.deepEqual(await read(f), RECORDED.FINALE.slice(-4), name);
    assert.equal(h.stage(f), 50, name);
  }
});

test("a player moved away from Steve's last lines completes nothing with them", async (t) => {
  const f = await grogsDark(t);
  h.ticks(f, 4);
  await h.continueLine(f);
  f.player.moveTo(new core.Location(...LUMBRIDGE));
  await read(f);
  assert.equal(h.stage(f), 48);
  await talk(f, steve(f), PUB);
  await read(f);
  assert.equal(h.stage(f), 50);
});

// t1860, and the same in a145a237f5f14560ae864201f0964f71 t1834, a175222901e649a08d121105f208a899 t5608 and
// 969d56336a174496917a0bb9b8be8295 t2673.
test("the completion scroll has live's medallion and lines", async (t) => {
  const f = actor(t, { stage: 48, at: PUB });
  const placed = [], sender = f.player.getPacketSender(), place = sender.sendInterfacePosition;
  sender.sendInterfacePosition = function (...args) { placed.push(args); return place.apply(this, args); };
  const jingles = [], jingle = sender.sendJingle;
  sender.sendJingle = function (...args) { jingles.push(args); return jingle.apply(this, args); };
  await talk(f, steve(f), PUB);
  await read(f);
  assert.deepEqual(jingles, [[152, 0]], "\"quest complete 1\", as in all nine recordings");
  const at = (child) => (153 << 16) | child;
  assert.deepEqual(f.calls.filter(({ name, args }) => name === "sendItemOnInterfaces" && args[0] === at(5)).map(({ args }) => args.slice(1)), [[31337, 400]]);
  assert.deepEqual(placed, [[at(5), 77, 127]]);
  const line = (child) => f.calls.findLast(({ name, args }) => name === "sendString" && args[1] === at(child))?.args[0];
  assert.deepEqual([9, 10, 11, 12, 13, 14, 15].map(line),
    ["1 Quest Point", "Access to the Sailing skill", "Access to the Pandemonium", "A raft", "300 Sailing XP", "25 Sawmill coupons", ""]);
});

// rsprox 3448 ticks 1438-1440: the port master's ledger-table box.
test("the ledger table box has its camera, arrow and clamped view, and releases them on continue", async (t) => {
  const f = actor(t, { stage: 36, at: [3031, 3193, 0] });
  await talk(f, h.spawn(f, N.PORT_MASTER, [3030, 3193, 0]), [3031, 3193, 0]);
  await read(f);
  assert.deepEqual(f.cameras, [["from", 3033, 3192, 380], ["at", 3028, 3194, 80]]);
  const sender = f.player.getPacketSender();
  assert.deepEqual([4606, 14192].map((id) => Number(sender.getVarbit(id)) || 0), [0, 0]);
});

// Ours: no capture leaves mid-box.
test("a player moved away from the ledger table box has the camera, the view, the menus and the arrow back", async (t) => {
  const f = actor(t, { stage: 36, at: [3031, 3193, 0] });
  const hidden = [], sender = f.player.getPacketSender(), reset = sender.sendCameraReset;
  let resets = 0;
  sender.sendCameraReset = function (...args) { resets++; return reset.apply(this, args); };
  for (const name of ["sendHideNpcOps", "sendHideObjOps", "sendHideLocOps"]) {
    const real = sender[name];
    sender[name] = function (on) { hidden.push(on); return real?.call(this, on); };
  }
  await talk(f, h.spawn(f, N.PORT_MASTER, [3030, 3193, 0]), [3031, 3193, 0]);
  await read(f, { done: () => f.cameras.length > 0 });
  assert.equal(Number(sender.getVarbit(4606)) || 0, 3);
  assert.ok(hidden.includes(true));
  f.player.moveTo(new core.Location(...LUMBRIDGE));
  h.ticks(f, 2);
  assert.deepEqual([4606, 14192].map((id) => Number(sender.getVarbit(id)) || 0), [0, 0]);
  assert.ok(resets >= 1);
  assert.equal(hidden.at(-1), false);
  assert.equal(h.shown(f)?.text || undefined, undefined);
});
