import { AvatarCatalogService } from "../../infra/catalog/AvatarCatalogService";

const avatarCatalog = new AvatarCatalogService();

export function getDefaultAvatarId() {
    return avatarCatalog.getDefaultAvatarId();
}

export async function resolveUserAvatar(avatarId: string | null | undefined) {
    return avatarCatalog.resolveAvatarUrl(avatarId);
}

export async function presentUserAvatar<T extends { avatar: string | null | undefined }>(record: T) {
    const avatarId =
        record.avatar && !record.avatar.startsWith("/")
            ? record.avatar.toLowerCase()
            : avatarCatalog.getDefaultAvatarId();

    return {
        ...record,
        avatarId,
        avatar: await avatarCatalog.resolveAvatarUrl(record.avatar),
    };
}

export async function presentUserAvatarList<T extends { avatar: string | null | undefined }>(records: T[]) {
    return Promise.all(records.map((record) => presentUserAvatar(record)));
}
