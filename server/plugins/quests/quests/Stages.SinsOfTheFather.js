/**
 * Sins of the Father: the live stage ladder, varbit 7255 "myq5". Every even value 0..138 is sent by
 * live (RSProx captures 102, 1637, local 100913, 101499 and 1140); each comment is the moment it is
 * set. "Line" stages are written by StageLines.SinsOfTheFather.js.
 */
module.exports = Object.freeze({
  UNSTARTED: 0,
  STARTED: 2, // "Yes." to Veliaf
  SPLIT_UP: 4, // line: Veliaf "We'll split up..."
  HAMELN: 6, // line: "Wait... you mean to say you weren't drinking?"
  CARL_ASKED: 8, // line: "Part of my work requires me to inspect..."
  BARREL: 10, // line: the barrel mesbox
  FOLLOWING: 12, // following Carl
  CARL_DONE: 14, // "The dungeon Carl?..."
  KROY_FIGHT: 16,
  KROY_DEAD: 18,
  LAB_DESTROYED: 20,
  VELIAF_REPORTED: 22, // line: "Fair enough, so what now?"
  PATERDOMUS: 24, // line: Veliaf "Not yet, I thought it best to wait for you."
  WOODS_LEAD: 26, // line: "Perfect. Sounds like that's where we should head next then."
  FIND_IVAN: 28, // line: Drezel "That's right. In the Haunted Woods."
  WOODS_TALK: 30, // line: Ivan "We? Is Veliaf with you?"
  VANESCULA_OFFER: 32, // line: Vanescula "Incidentally, should you fail to attend..."
  MEETING_DONE: 34, // Ivan and Veliaf depart
  ESCORT: 36, // line: "What's our plan?" to Ivan at Paterdomus
  ESCORT_DONE: 38, // the trek's arrival in Burgh de Rott
  BOATHOUSE: 40, // three ticks into "Ivan departs towards the boathouse."
  BOAT_READY: 42, // line: "I guess we'd better get going then."
  GRAVEYARD: 44, // three ticks into the first sail to the Icyene Graveyard
  MEETING_READY: 46, // line: Safalaan "...Are we ready?"
  MEETING_OVER: 48, // line: Vanescula "Very well. Safalaan, [player], if you'll please join me."
  PUZZLE_READY: 50, // line: "I bet I can get it open."
  PUZZLE_DONE: 52, // the mausoleum lock solved
  CONVINCING: 54, // line: "Of course." in the tomb
  CONVINCED: 56, // three ticks after Veliaf's "Come. I guess...", with the move to the meeting group
  LAB_PLAN: 58, // line: "It's in sector six of Meiyerditch..."
  LAB_READY: 60, // line: "I guess you're right." in the laboratory
  BLOODVELD: 62, // the laboratory cutscene over
  BLOODVELD_DEAD: 64, // the mutated bloodveld removed after its death
  RESEARCH_HUNT: 66, // line: Safalaan "Afraid so. My poor back simply can't take it..."
  BOOK_FOUND: 68, // the bookshelf search
  BOOK_GIVEN: 70, // line: "Sure. Here you go."
  DISGUISE_BRIEF: 72, // line: Safalaan "That's right. He and the others have gone back..."
  DISGUISE_ASKED: 74, // line: "I need to look like a vampyre noble..." to Polmafi
  DISGUISE_GIVEN: 76, // the vyrewatch set handed to Polmafi
  DISGUISE_MADE: 78, // Polmafi hands back the noble disguise
  DISGUISE_READY: 80, // line: Safalaan "So we kill Damien and use his blood..."
  DAMIEN_READY: 82, // line: "Do you think we should be able to access the manor easily?"
  DAMIEN_FIGHT: 84,
  DAMIEN_DONE: 86,
  DARKMEYER_PLAN: 88, // line: "Looks like it." after Damien
  DARKMEYER: 90, // line: Vanescula "I expect you to see many things..."
  DARKMEYER_ENTERED: 92, // squeezed through the cracked wall
  DESMODUS_TASK: 94, // line: "No." to Desmodus' "You got a problem?"
  MORDAN_FOUND: 96, // line: Mordan "...He has a prison north of the Arboretum..."
  PRISON_SPOTTED: 98, // line: the guard's "Well clear off!..."
  SLAVES_RETURNED: 100, // line: Sarius "Forgive me for the interruption..."
  ARBORETUM: 102, // line: "I can go in the Arboretum now, then?"
  ARBORETUM_ENTERED: 104, // through the Arboretum door
  SHELVES_SEARCHED: 106,
  NOTE_FOUND: 108, // the same tick as 106
  VALVES_TURNED: 110,
  TREE_WEAKENED: 112, // the Blisterwood tree can be cut
  LOGS_GIVEN: 114, // line: Vanescula "I've given your friend Vertida the required information..."
  VERTIDA_LOGS: 116, // seven logs handed to Vertida
  CRAFTING: 118, // line: "And then I can attach that to my flail?"
  FLAIL: 120,
  SAFALAAN_WALK: 122, // line: "I'll see if I can find him."
  SAFALAAN_BACK: 124, // back at the graveyard with Safalaan
  READY: 126, // line: "I understand."
  CASTLE_ARRIVAL: 128, // the rebuild into Castle Drakan
  CASTLE_FIGHT: 130,
  VANSTROM_DEAD: 132,
  ESCAPED: 134,
  LAST_WORDS: 136, // line: Ivan "Now, please. I'd like to be alone."
  COMPLETE: 138,
});
