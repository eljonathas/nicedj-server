import { Hono } from "hono";
import { cors } from "hono/cors";
import { EconomyService } from "../../application/services/EconomyService";
import { MediaSearchService } from "../../application/services/MediaSearchService";
import { PlaylistService } from "../../application/services/PlaylistService";
import { ProgressionService } from "../../application/services/ProgressionService";
import { RoomAccessService } from "../../application/services/RoomAccessService";
import { RoomManagementService } from "../../application/services/RoomManagementService";
import { RoomService } from "../../application/services/RoomService";
import { SocialService } from "../../application/services/SocialService";
import { UserProfileService } from "../../application/services/UserProfileService";
import { GetCurrentUserUseCase } from "../../application/use-cases/auth/GetCurrentUserUseCase";
import { LoginUseCase } from "../../application/use-cases/auth/LoginUseCase";
import { RegisterUserUseCase } from "../../application/use-cases/auth/RegisterUserUseCase";
import { SendChatMessageUseCase } from "../../application/use-cases/chat/SendChatMessageUseCase";
import { CreateRoomUseCase } from "../../application/use-cases/rooms/CreateRoomUseCase";
import { JwtService } from "../../infra/auth/JwtService";
import { AvatarCatalogService } from "../../infra/catalog/AvatarCatalogService";
import { MediaResolverService } from "../../infra/media/MediaResolverService";
import { DrizzleChatRepository } from "../../infra/repositories/DrizzleChatRepository";
import { DrizzleEconomyRepository } from "../../infra/repositories/DrizzleEconomyRepository";
import { DrizzlePlaylistRepository } from "../../infra/repositories/DrizzlePlaylistRepository";
import { DrizzleRoomAccessRepository } from "../../infra/repositories/DrizzleRoomAccessRepository";
import { DrizzleRoomManagementRepository } from "../../infra/repositories/DrizzleRoomManagementRepository";
import { DrizzleRoomQueryRepository } from "../../infra/repositories/DrizzleRoomQueryRepository";
import { AuthController } from "./controllers/AuthController";
import { RoomManagementController } from "./controllers/RoomManagementController";
import { RoomController } from "./controllers/RoomController";
import { PlaylistController } from "./controllers/PlaylistController";
import { MediaController } from "./controllers/MediaController";
import { EconomyController } from "./controllers/EconomyController";
import { SocialController } from "./controllers/SocialController";
import { UserController } from "./controllers/UserController";
import { ChatController } from "./controllers/ChatController";
import { authMiddleware } from "./middleware/authMiddleware";
import {
    createRateLimitMiddleware,
    getClientIp,
    InMemoryRateLimiter,
} from "./middleware/rateLimitMiddleware";
import { WsGateway } from "../ws/WsGateway";
import { DrizzleRoomRepository } from "../../infra/repositories/DrizzleRoomRepository";
import { DrizzleSocialRepository } from "../../infra/repositories/DrizzleSocialRepository";
import { DrizzleUserRepository } from "../../infra/repositories/DrizzleUserRepository";
import { DrizzleUserProfileRepository } from "../../infra/repositories/DrizzleUserProfileRepository";
import { ChatService } from "../../application/services/ChatService";
import type { WSData } from "../ws/WsGateway";

const app = new Hono();

app.use(
    "*",
    cors({
        origin: [
            "https://nicedj.jonathas.link",
            "https://www.nicedj.jonathas.link",
        ],
        allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allowHeaders: ["Content-Type", "Authorization"],
        credentials: true,
    }),
);

const publicRateLimiter = new InMemoryRateLimiter();
const authenticatedRateLimiter = new InMemoryRateLimiter();
const authRateLimit = createRateLimitMiddleware({
    limiter: publicRateLimiter,
    limit: 5,
    windowMs: 60_000,
    key: (c) => `${c.req.path}:${getClientIp(c)}`,
});
const mediaRateLimit = createRateLimitMiddleware({
    limiter: authenticatedRateLimiter,
    limit: 12,
    windowMs: 60_000,
    key: (c) => `${c.req.path}:${c.get("userId") as string}`,
});

const roomRepository = new DrizzleRoomRepository();
const userRepository = new DrizzleUserRepository();
const roomQueryRepository = new DrizzleRoomQueryRepository();
const roomAccessRepository = new DrizzleRoomAccessRepository();
const roomManagementRepository = new DrizzleRoomManagementRepository();
const chatRepository = new DrizzleChatRepository();
const socialRepository = new DrizzleSocialRepository();
const userProfileRepository = new DrizzleUserProfileRepository();
const playlistRepository = new DrizzlePlaylistRepository();
const economyRepository = new DrizzleEconomyRepository();
const jwtService = new JwtService();
const mediaResolver = new MediaResolverService();
const avatarCatalog = new AvatarCatalogService();
const progressionService = new ProgressionService(userRepository);
const registerUserUseCase = new RegisterUserUseCase(userRepository);
const loginUseCase = new LoginUseCase(userRepository, jwtService);
const getCurrentUserUseCase = new GetCurrentUserUseCase(userRepository);
const createRoomUseCase = new CreateRoomUseCase(roomRepository, userRepository);
const roomAccessService = new RoomAccessService(roomAccessRepository);
const roomService = new RoomService(
    roomQueryRepository,
    roomAccessService,
    roomAccessRepository,
    createRoomUseCase,
);
const roomManagementService = new RoomManagementService(
    roomAccessService,
    roomManagementRepository,
);
const sendChatUseCase = new SendChatMessageUseCase(
    roomRepository,
    userRepository,
);
const wsGateway = new WsGateway(sendChatUseCase);
const authController = new AuthController(
    registerUserUseCase,
    loginUseCase,
    getCurrentUserUseCase,
);
const playlistController = new PlaylistController(
    new PlaylistService(playlistRepository, mediaResolver, progressionService),
);
const mediaController = new MediaController(
    new MediaSearchService(mediaResolver),
);
const economyController = new EconomyController(
    new EconomyService(economyRepository, avatarCatalog),
);
const socialController = new SocialController(
    new SocialService(socialRepository),
);
const userController = new UserController(
    new UserProfileService(userProfileRepository),
);
const chatController = new ChatController(
    new ChatService(chatRepository, roomAccessService),
);
const roomController = new RoomController(roomService, wsGateway);
const roomManagementController = new RoomManagementController(
    roomManagementService,
    wsGateway,
);

// Public routes
app.post("/api/auth/register", authRateLimit, (c) =>
    authController.register(c),
);
app.post("/api/auth/login", authRateLimit, (c) => authController.login(c));
app.get("/api/rooms", (c) => roomController.list(c));
app.get("/api/rooms/:slug", (c) => roomController.getBySlug(c));
app.get("/api/badges", (c) => userController.listAllBadges(c));
app.get("/api/users/:id", (c) => userController.getProfile(c));
app.get("/api/users/:id/badges", (c) => userController.getUserBadges(c));
app.get("/api/store", (c) => economyController.listStore(c));

// Protected routes — Auth
app.get("/api/auth/me", authMiddleware, (c) => authController.me(c));
app.post("/api/rooms", authMiddleware, (c) => roomController.create(c));
app.post("/api/rooms/join", authMiddleware, (c) => roomController.join(c));
app.get("/api/rooms/:roomId/management", authMiddleware, (c) =>
    roomManagementController.getOverview(c),
);
app.get("/api/rooms/:roomId/audit-logs", authMiddleware, (c) =>
    roomManagementController.getAuditLogs(c),
);
app.patch("/api/rooms/:roomId/settings", authMiddleware, (c) =>
    roomManagementController.updateSettings(c),
);
app.put("/api/rooms/:roomId/roles/:userId", authMiddleware, (c) =>
    roomManagementController.setRole(c),
);
app.put("/api/rooms/:roomId/queue-access/:userId", authMiddleware, (c) =>
    roomManagementController.setQueueAccess(c),
);
app.post("/api/rooms/:roomId/emojis", authMiddleware, (c) =>
    roomManagementController.createEmoji(c),
);
app.delete("/api/rooms/:roomId/emojis/:emojiId", authMiddleware, (c) =>
    roomManagementController.deleteEmoji(c),
);

// Protected routes — Playlists
app.get("/api/playlists", authMiddleware, (c) => playlistController.list(c));
app.get("/api/media/search", authMiddleware, mediaRateLimit, (c) =>
    mediaController.search(c),
);
app.post("/api/playlists", authMiddleware, (c) => playlistController.create(c));
app.put("/api/playlists/:id", authMiddleware, (c) =>
    playlistController.update(c),
);
app.delete("/api/playlists/:id", authMiddleware, (c) =>
    playlistController.remove(c),
);
app.get("/api/playlists/:id/tracks", authMiddleware, (c) =>
    playlistController.getTracks(c),
);
app.post("/api/playlists/:id/tracks", authMiddleware, mediaRateLimit, (c) =>
    playlistController.addTrack(c),
);
app.put("/api/playlists/:id/tracks/reorder", authMiddleware, (c) =>
    playlistController.reorderTracks(c),
);
app.delete("/api/playlists/:id/tracks/:trackId", authMiddleware, (c) =>
    playlistController.removeTrack(c),
);

// Protected routes — Economy
app.get("/api/wallet", authMiddleware, (c) => economyController.getBalance(c));
app.post("/api/store/purchase", authMiddleware, (c) =>
    economyController.purchase(c),
);
app.post("/api/store/equip", authMiddleware, (c) => economyController.equip(c));
app.get("/api/inventory", authMiddleware, (c) =>
    economyController.getInventory(c),
);

// Protected routes — Social
app.post("/api/fans/:userId", authMiddleware, (c) =>
    socialController.follow(c),
);
app.delete("/api/fans/:userId", authMiddleware, (c) =>
    socialController.unfollow(c),
);
app.get("/api/fans/followers", authMiddleware, (c) =>
    socialController.getFollowers(c),
);
app.get("/api/fans/following", authMiddleware, (c) =>
    socialController.getFollowing(c),
);
app.post("/api/friends/request/:userId", authMiddleware, (c) =>
    socialController.sendFriendRequest(c),
);
app.post("/api/friends/accept/:requestId", authMiddleware, (c) =>
    socialController.acceptFriendRequest(c),
);
app.post("/api/friends/reject/:requestId", authMiddleware, (c) =>
    socialController.rejectFriendRequest(c),
);
app.delete("/api/friends/:friendshipId", authMiddleware, (c) =>
    socialController.removeFriend(c),
);
app.get("/api/friends", authMiddleware, (c) => socialController.listFriends(c));
app.get("/api/friends/pending", authMiddleware, (c) =>
    socialController.listPendingRequests(c),
);

// Protected routes — Chat
app.get("/api/rooms/:roomId/messages", authMiddleware, (c) =>
    chatController.getMessages(c),
);
app.delete("/api/rooms/:roomId/messages/:messageId", authMiddleware, (c) =>
    chatController.deleteMessage(c),
);
app.post("/api/rooms/:roomId/clear-chat", authMiddleware, (c) =>
    chatController.clearChat(c),
);

// Health check
app.get("/health", (c) =>
    c.json({
        status: "ok",
        version: "v1",
        timestamp: new Date().toISOString(),
    }),
);

// WS Gateway setup
const port = Number(process.env.PORT) || 3000;

type UpgradeServer = {
    upgrade: (
        req: Request,
        options: { headers?: Record<string, string>; data: WSData },
    ) => boolean;
};

export async function handleRequest(req: Request, server: UpgradeServer) {
    const url = new URL(req.url);

    if (url.pathname === "/ws") {
        const upgraded = await wsGateway.authenticateAndUpgrade(req, server);

        if (upgraded) {
            return;
        }

        return new Response("Unauthorized", { status: 401 });
    }

    return app.fetch(req);
}

export const serverOptions = {
    port,
    idleTimeout: 120,
    fetch: handleRequest,
    websocket: {
        open: (ws: any) => wsGateway.onOpen(ws),
        message: (ws: any, msg: any) => wsGateway.onMessage(ws, msg),
        close: (ws: any) => wsGateway.onClose(ws),
    },
};

if (import.meta.main) {
    const server = Bun.serve(serverOptions);
    console.log(`Started development server: ${server.url}`);
}
