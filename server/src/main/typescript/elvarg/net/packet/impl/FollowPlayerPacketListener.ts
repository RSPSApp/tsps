import { SceneView } from "../../../game/SceneView";
import { World } from "../../../game/World";
import { TaskManager } from "../../../game/task/TaskManager";
import { PluginManager } from "../../../plugins/PluginManager";

export class FollowPlayerPacketListener {
  public static request(player: any, otherPlayersIndex: number): void {
    if (player.busy()) {
      return;
    }

    // Keep parity with Java FollowPlayerPacketListener and clear prior follow tasks.
    TaskManager.cancelTasks(player.getIndex());
    player.setFollowing(null);

    if (
      otherPlayersIndex < 0 ||
      otherPlayersIndex >= World.getPlayers().capacityReturn()
    ) {
      return;
    }

    const leader = World.getPlayers().get(otherPlayersIndex);
    if (!leader || leader === player || !SceneView.canInteract(player, leader)) {
      return;
    }

    FollowPlayerPacketListener.follow(player, leader);
    PluginManager.emitPlayerFollow({ player, leader });
  }

  public static follow(player: any, leader: any) {
    if (!SceneView.canInteract(player, leader)) return;
    const mobility = player.getMovementQueue().getMobility();
    if (!mobility.canMove()) {
      mobility.sendMessage(player);
      player.getMovementQueue().reset();
      return;
    }

    player.getMovementQueue().reset();
    player.getMovementQueue().walkToReset();

    player.setFollowing(leader);
    player.setMobileInteraction(leader);
    player.setPositionToFace(leader.getLocation());
  }
}
