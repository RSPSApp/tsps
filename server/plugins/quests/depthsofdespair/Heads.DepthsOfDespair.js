/**
 * The chat heads of the quest's recorded lines, by whose talk they are in and who speaks, as rsprox.com
 * d174517363d44f45a4cc72e23763a6b9 (ticks 1568-2547) and 8d60194028b5415c94bb8c95f77d07ad (ticks 273-1276) have them, alike in
 * both. They hold for the quest's page only. The words are the transcript's, blanks and all.
 */
module.exports = {
  "Lord Kandur Hosidius": {
    npc: {
      "Hello there.": 588,
      "Our family is in dire need of assistance. My eldest son, Artur, has gone missing and we could desperately use some help in finding him.": 612,
      "Would you be willing to assist us? You will be rewarded if you bring him home safe.": 611,
      "Thank you friend. I suggest you begin your search by talking to my family and servants. One of them might know where Artur has gone.": 590,
      "Hello there. Artur is safely back home again. I hear we have you to thank for that.": 568,
      "He also said that you managed to recover the original copy of the Royal Accord of Twill.": 589,
      "Yes. I'll make sure it's well looked after. Now as for that reward I promised.": 589,
      "Is there anything else I can do for you?": 554,
    },
    player: {
      "Hello.": 567,
      "Anything I can help you with?": 554,
      "I can help. What do you need me to do?": 588,
      "All in a days work.": 588,
      "I did. I assume you'll be wanting it.": 588,
    },
  },
  "Chef Olivia": {
    npc: {
      "I'm sorry, but I don't know anything.": 610,
      "Well... I err...": 610,
      "Oh this is awful. Please don't tell Lord Hosidius. He'll fire me if he finds out.": 611,
      "Artur and I, we're...": 610,
      "Yes...": 610,
      "Thank you. Before he went missing, Artur told me he was going to find the original copy of the Royal Accord of Twill. That's where he will have gone.": 612,
      "He's been spending a lot of time in the Arceuus Library recently, researching the Accord. He mentioned a librarian called Galana. Maybe she can help you.": 612,
      "Please bring Artur back.": 610,
    },
    player: {
      "Hello, I'm helping Lord Hosidius find his missing son. I was wondering if you had any idea where he might have gone?": 556,
      "Are you sure?": 554,
      "Err?": 554,
      "Calm down, you have nothing to fear from me. I just want to help find Artur. Do you know where he is?": 589,
      "You're in love aren't you?": 554,
      "Well don't worry, your secret is safe with me.": 588,
      "Thank you.": 588,
    },
  },
  "Galana": {
    npc: {
      "Do you need something?": 554,
      "The Royal Accord of Twill was signed by the heads of Kourend's five houses, known then as the Royal Lords. This was over a thousand years ago.": 590,
      "The Accord declared that they would take over rulership of Great Kourend from the Council of Elders.": 589,
      "For many years after the Accord was signed, the Royal Lords took it in turns to rule the kingdom. Each of them ruled for ten years in turn.": 590,
      "Those practices have long since been abolished though and Kourend is now ruled by the Kourend Council. The original Accord has since been lost, but copies still exist in this library.": 591,
      "Many have tried and failed. You would likely have no better luck. However, if it interests you, you might wish to read The Envoy to Varlamore, by Deryk Paulson.": 590,
      "It details how the original Accord was lost.": 588,
      "Try the [top/middle/bottom] floor, [north/south] [eastern/western] bay.": 562,
    },
    player: {
      "I'm looking for information on the Royal Accord of Twill.": 555,
      "What if I wanted to find the original?": 554,
      "Do you know where I can find the book?": 554,
      "Thank you.": 567,
    },
  },
  "Artur Hosidius": {
    npc: {
      "Hello. I wasn't expecting to see anyone else down here.": 588,
      "That's me. Who are you?": 554,
      "He really shouldn't worry, I'm fine. I'll head home as soon as I've finished here.": 589,
      "Now that you mention it, I could use some help. There's a chest in the next cave with something important in it. It's got a big snake guarding it though.": 590,
      "How did you know that?": 554,
      "Oh. Well as you already seem to know, yes I'm here looking for the Royal Accord of Twill. I think it's in that chest, but the snake is in the way. Could you kill it for me?": 557,
      "I tried, but I'm not very good at fighting.": 588,
    },
    player: {
      "Are you Artur Hosidius?": 554,
      "I'm [player name]. Your father sent me to find you. He's worried about you.": 589,
      "Well could I help speed things along in some way? I promised him I'd get you home.": 589,
      "By something important do you mean the Royal Accord of Twill?": 555,
      "How do you think I found you?": 554,
      "Can't you do it yourself?": 554,
      "Typical. Fine, I'll kill the snake. Just wait here.": 588,
    },
  },
};
