import { randomBytes, timingSafeEqual } from "node:crypto";
import type { Player } from "../../game/entity/impl/player/Player";

const LIFETIME_MS = 120_000;
const MAX_TICKETS = 8;

interface Ticket {
  username: string;
  password: Buffer;
  timer?: ReturnType<typeof setTimeout>;
  consumed: boolean;
  player?: Player;
  entered: (player: Player) => void;
  closed: () => void;
}

const tickets = new Map<string, Ticket>();

function release(ticket: Ticket): void {
  if (tickets.get(ticket.username) !== ticket) return;
  tickets.delete(ticket.username);
  clearTimeout(ticket.timer);
  ticket.closed();
}

/** One-use credentials for a local player session without a saved account. */
export const TransientClients = {
  reserved(username: string): boolean {
    return /^tmp[a-f0-9]{9}$/i.test(username);
  },

  issue(entered: Ticket["entered"], closed: Ticket["closed"]) {
    if (tickets.size >= MAX_TICKETS) throw new Error("Close an existing temporary game session first.");
    let username: string;
    do {
      username = `tmp${randomBytes(5).toString("hex").slice(0, 9)}`;
    } while (tickets.has(username));

    const password = randomBytes(15).toString("base64url");
    const ticket: Ticket = { username, password: Buffer.from(password), consumed: false, entered, closed };
    ticket.timer = setTimeout(() => release(ticket), LIFETIME_MS);
    ticket.timer.unref();
    tickets.set(username, ticket);

    return {
      username,
      password,
      close() {
        try {
          release(ticket);
        } finally {
          ticket.player?.requestLogout();
        }
      },
    };
  },

  authenticate(username: string, password: string): Ticket | undefined {
    const ticket = tickets.get(username.toLowerCase());
    if (!ticket || ticket.consumed) return;
    const supplied = Buffer.from(password);
    if (supplied.length !== ticket.password.length || !timingSafeEqual(supplied, ticket.password)) return;
    ticket.consumed = true;
    return ticket;
  },

  available(ticket: Ticket): boolean {
    return tickets.get(ticket.username) === ticket;
  },

  enter(ticket: Ticket, player: Player): void {
    clearTimeout(ticket.timer);
    ticket.player = player;
    ticket.entered(player);
  },

  release,
};
