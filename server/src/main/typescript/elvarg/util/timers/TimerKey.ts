import { Misc } from "../Misc";

export class TimerKey {
	public static readonly FOOD = new TimerKey();
	public static readonly KARAMBWAN = new TimerKey();
	public static readonly POTION = new TimerKey();
	public static readonly FREEZE = new TimerKey();
	public static readonly FREEZE_IMMUNITY = new TimerKey(); 
	public static readonly STUN =  new TimerKey();
	/** Grace period after a stun wears off during which the target can't be re-stunned. */
	public static readonly STUN_IMMUNITY = new TimerKey();
	public static readonly ATTACK_IMMUNITY = new TimerKey();
	/** An NPC a player interrupted in singles-plus combat: it attacks nobody until this ends. */
	public static readonly SINGLES_PLUS_INTERRUPTED = new TimerKey();
	public static readonly CASTLEWARS_TAKE_ITEM = new TimerKey();
	public static readonly STEPPING_OUT = new TimerKey();
	public static readonly BOT_WAIT_FOR_PLAYERS = new TimerKey(Misc.getTicks(180 /* 3 minutes */));

	private ticks: number;


	constructor(ticks?: number) {
		this.ticks = ticks;
	}

	public getTicks(): number {
		return this.ticks;
	}
}



