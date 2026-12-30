/**
 * The Wise Old Man's diplomacy test (docs/quests/garden-of-tranquillity): interface 133
 * `garden_quiz` in the chatbox, seven questions in a fixed order, the three answers of each
 * shuffled again for every attempt (the capture's three attempts all differ), answered with
 * the a/b/c buttons. The words are the capture's; the right answers are the Wiki's
 * (Garden of Tranquillity, "Enchanting the Ring of Charos").
 *
 * Passing takes six right answers of seven. The Wiki's trivia says six may be enough and
 * that the seventh can be anything; the recorded pass had the sixth wrong and the seventh
 * right (capture ticks 494-503), so six of seven by the Wiki's key is the rule both fit.
 */
const GROUP = 133; // garden_quiz
const BUTTONS = [0, 1, 2]; // garden_quiz_a, _b, _c
const TITLE_1 = 6;
const TITLE_2 = 7;
const NUMBER = 8;
const PASS_MARK = 6;

/** Each question: the title as live splits it over its two lines, then the answers, the right one first. */
const QUESTIONS = Object.freeze([
  {
    title: ["Two goblins are fighting over the colour of their armour.", "What do you do?"],
    answers: [
      "Show them a range of colours so that they can come to a compromise.",
      "Kill them both and steal their bronze spears.",
      "Leave them to it. Armour's not going to help - any noob could take them.",
    ],
  },
  {
    title: ["A Drunken dwarf offers you a kebab. What do you do?", ""],
    answers: [
      "Take his generous gift even though you have no need for it.",
      "Run away leaving the lonely dwarf on his own.",
      "Stand there until he gets annoyed and attacks you.",
    ],
  },
  {
    title: ["Are you enjoying your experience of Farming?", ""],
    answers: [
      "It's absolutely, unquestionably the most interesting thing I've ever done!",
      "Definitely.",
      "Yes.",
    ],
  },
  {
    title: ["A dwarf asks you to put on a silly golden helmet so that you can be fired", "from a cannon into a wall. What do you do?"],
    answers: [
      "Put on the silly helmet and jump into the cannon.",
      "Put the helmet on the dwarf and fire him into the wall.",
      "Refuse this crazy request blankly.",
    ],
  },
  {
    title: ["You meet Pkmaster0036 in the wilderness who asks you who is the greatest", "player killer in the world. How do you answer?"],
    answers: [
      "You of course Pkmaster0036, no one could ever challenge your greatness!",
      "I am, prepare to meet your doom Pkmaster0036!",
      "Cower in fear and quickly cast teleport to Varrock.",
    ],
  },
  {
    title: ["Queen Ellamaria orders you to go on a foolish quest without any offer of", "reward. What do you say?"],
    answers: [
      "Ask me nicely and I might consider it.",
      "Stop ordering me about and get back behind the bar where you belong!",
      "I'll do whatever you ask - I just love the monarchy!",
    ],
  },
  {
    title: ["A Draynor bank guard asks you if you've seen any suspicious characters", "lately, because the bank has been robbed. What do you say?"],
    answers: [
      "No, especially not that wise old man, who doesn't look at all suspicious.",
      "If I do I'll let you know.",
      "Yes, that wise old man over there looks incredibly dodgy.",
    ],
  },
]);

function shuffled(count, random) {
  const order = Array.from({ length: count }, (_, index) => index);
  for (let index = order.length - 1; index > 0; index--) {
    const swap = Math.floor(random() * (index + 1));
    [order[index], order[swap]] = [order[swap], order[index]];
  }
  return order;
}

module.exports = function createQuiz(api, { talks, eligible, onFinish, random = Math.random } = {}) {
  /** player -> { question, order, right, resume } while the test is open. */
  const attempts = new WeakMap();

  function show(player, attempt) {
    const question = QUESTIONS[attempt.question];
    const sender = player.getPacketSender();
    const uid = (child) => (GROUP << 16) | child;
    sender.sendString(`${attempt.question + 1}/${QUESTIONS.length}:`, uid(NUMBER));
    sender.sendString(question.title[0], uid(TITLE_1));
    sender.sendString(question.title[1], uid(TITLE_2));
    attempt.order.forEach((answer, button) => sender.sendString(question.answers[answer], uid(BUTTONS[button])));
    attempt.hold.show(GROUP);
  }

  function next(player, attempt) {
    attempt.order = shuffled(QUESTIONS[attempt.question].answers.length, random);
    show(player, attempt);
  }

  /** Opens the test; `resume` carries the conversation on to the verdict once it is answered. */
  function start(player, resume) {
    const attempt = { question: 0, order: [], right: 0, resume };
    attempt.hold = talks.hold(player, () => {
      if (attempts.get(player) === attempt) attempts.delete(player);
    });
    if (!attempt.hold) {
      player.getDialogueManager().reset();
      return;
    }
    attempts.set(player, attempt);
    next(player, attempt);
  }

  function answer(event) {
    const { player } = event;
    const attempt = attempts.get(player);
    if (!attempt || !attempt.hold.valid()) return false;
    if (attempt.hold.stale(event.clickedMount)) return true;
    const button = BUTTONS.indexOf(Number(event.childId ?? (event.buttonId & 0xffff)));
    if (button < 0 || attempt.answeredAt === api.core.World.processCycle) return false;
    attempt.answeredAt = api.core.World.processCycle;
    if (!eligible(player) || !attempt.hold.closeQuestion()) {
      talks.stop(player);
      return false;
    }
    if (attempt.order[button] === 0) attempt.right++;
    attempt.question++;
    if (attempt.question < QUESTIONS.length) {
      next(player, attempt);
      return true;
    }
    attempts.delete(player);
    const passed = attempt.right >= PASS_MARK;
    onFinish(player, passed, attempt.right);
    attempt.resume();
    if (passed) attempt.hold.pinVerdict();
    return true;
  }

  api.onInterfaceActionButton(BUTTONS.map((child) => (GROUP << 16) | child), answer);

  return { start, QUESTIONS, GROUP, PASS_MARK };
};
