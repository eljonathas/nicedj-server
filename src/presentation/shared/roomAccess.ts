import type { Permission } from "../../domain/entities/RoomRole";
import {
    RoomAccessError,
    RoomAccessService,
    canAccessRoom,
    getRoomPermissionErrorMessage,
} from "../../application/services/RoomAccessService";
import { DrizzleRoomAccessRepository } from "../../infra/repositories/DrizzleRoomAccessRepository";

const roomAccessService = new RoomAccessService(new DrizzleRoomAccessRepository());

export { RoomAccessError, canAccessRoom, getRoomPermissionErrorMessage };

export function getRoomAccessContext(userId: string, roomId: string) {
    return roomAccessService.getContext(userId, roomId);
}

export function assertRoomPermission(userId: string, roomId: string, permission: Permission) {
    return roomAccessService.assertPermission(userId, roomId, permission);
}

export function hasQueueRestriction(userId: string, roomId: string) {
    return roomAccessService.hasQueueRestriction(userId, roomId);
}
