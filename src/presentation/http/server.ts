import { Hono } from "hono";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";
import { EconomyService } from "../../application/services/EconomyService";
import { MediaSearchService } from "../../application/services/MediaSearchService";
import { PlaylistService } from "../../application/services/PlaylistService";
import { ProgressionService } from "../../application/services/ProgressionService";
import { RoomAccessService } from "../../application/services/RoomAccessService";
import { RoomManagementService } from "../../application/services/RoomManagementService";
import { RoomService } from "../../application/services/RoomService";
import { SpotifyPlaylistImportService } from "../../application/services/SpotifyPlaylistImportService";
import { SocialService } from "../../application/services/SocialService";
import { UserProfileService } from "../../application/services/UserProfileService";
import { AuthSessionService } from "../../application/services/AuthSessionService";
import { GetCurrentUserUseCase } from "../../application/use-cases/auth/GetCurrentUserUseCase";
import { LoginUseCase } from "../../application/use-cases/auth/LoginUseCase";
import { RegisterUserUseCase } from "../../application/use-cases/auth/RegisterUserUseCase";
import { SendChatMessageUseCase } from "../../application/use-cases/chat/SendChatMessageUseCase";
import { CreateRoomUseCase } from "../../application/use-cases/rooms/CreateRoomUseCase";
import { getAuthSessionService } from "../../infra/auth/authSessionRuntime";
import { AvatarCatalogService } from "../../infra/catalog/AvatarCatalogService";
import { MediaResolverService } from "../../infra/media/MediaResolverService";
import { SpotifyPlaylistGatewayService } from "../../infra/media/SpotifyPlaylistGatewayService";
import {
    checkExternalDependencies,
    ensureExternalDependenciesReady,
} from "../../infra/observability/externalDependencyChecks";
import { logger } from "../../infra/observability/logger";
import { DrizzleChatRepository } from "../../infra/repositories/DrizzleChatRepository";
import { DrizzleEconomyRepository } from "../../infra/repositories/DrizzleEconomyRepository";
import { DrizzlePlaylistRepository } from "../../infra/repositories/DrizzlePlaylistRepository";
import { RedisSpotifyImportJobStore } from "../../infra/repositories/RedisSpotifyImportJobStore";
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
import { createAuthMiddleware } from "./middleware/authMiddleware";
import { createCsrfMiddleware } from "./middleware/csrfMiddleware";
import {
    createRateLimitMiddleware,
    getClientIp,
    InMemoryRateLimiter,
} from "./middleware/rateLimitMiddleware";
import { requestLoggerMiddleware } from "./middleware/requestLoggerMiddleware";
import { WsGateway } from "../ws/WsGateway";
import { DrizzleRoomRepository } from "../../infra/repositories/DrizzleRoomRepository";
import { DrizzleSocialRepository } from "../../infra/repositories/DrizzleSocialRepository";
import { DrizzleUserRepository } from "../../infra/repositories/DrizzleUserRepository";
import { DrizzleUserProfileRepository } from "../../infra/repositories/DrizzleUserProfileRepository";
import { ChatService } from "../../application/services/ChatService";
import type { WSData } from "../ws/WsGateway";
import { ALLOWED_ORIGINS } from "./security/allowedOrigins";

const app = new Hono();

app.use("*", requestLoggerMiddleware);

app.use(
    "*",
    cors({
        origin: ALLOWED_ORIGINS,
        allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allowHeaders: ["Content-Type", "X-CSRF-Token"],
        credentials: true,
    }),
);

app.onError((error, c) => {
    const requestId =
        ((c as any).get("requestId") as string | undefined) ||
        crypto.randomUUID();

    if (error instanceof HTTPException) {
        const response = error.getResponse();
        response.headers.set("X-Request-Id", requestId);
        return response;
    }

    const response = c.json({ error: "Internal server error" }, 500);
    response.headers.set("X-Request-Id", requestId);
    return response;
});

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
const authSessionService = getAuthSessionService();
const mediaResolver = new MediaResolverService();
const spotifyGateway = new SpotifyPlaylistGatewayService();
const spotifyImportJobStore = new RedisSpotifyImportJobStore();
const avatarCatalog = new AvatarCatalogService();
const progressionService = new ProgressionService(userRepository);
const registerUserUseCase = new RegisterUserUseCase(userRepository);
const loginUseCase = new LoginUseCase(userRepository);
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
const wsGateway = new WsGateway(sendChatUseCase, authSessionService);
const authMiddleware = createAuthMiddleware(authSessionService);
const csrfMiddleware = createCsrfMiddleware(authSessionService);
const authController = new AuthController(
    registerUserUseCase,
    loginUseCase,
    getCurrentUserUseCase,
    authSessionService,
    (sessionId) => wsGateway.disconnectSession(sessionId),
);
const playlistService = new PlaylistService(
    playlistRepository,
    mediaResolver,
    progressionService,
);
const spotifyPlaylistImportService = new SpotifyPlaylistImportService(
    playlistService,
    spotifyGateway,
    mediaResolver,
    spotifyImportJobStore,
);
const playlistController = new PlaylistController(
    playlistService,
    spotifyPlaylistImportService,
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
app.post("/api/auth/logout", authMiddleware, csrfMiddleware, (c) =>
    authController.logout(c),
);
app.get("/api/rooms", (c) => roomController.list(c));
app.get("/api/rooms/:slug", (c) => roomController.getBySlug(c));
app.get("/api/badges", (c) => userController.listAllBadges(c));
app.get("/api/users/:id", (c) => userController.getProfile(c));
app.get("/api/users/:id/badges", (c) => userController.getUserBadges(c));
app.get("/api/store", (c) => economyController.listStore(c));

// Protected routes — Auth
app.get("/api/auth/me", authMiddleware, (c) => authController.me(c));
app.get("/api/auth/session", authMiddleware, (c) => authController.session(c));
app.post("/api/rooms", authMiddleware, csrfMiddleware, (c) => roomController.create(c));
app.post("/api/rooms/join", authMiddleware, csrfMiddleware, (c) => roomController.join(c));
app.get("/api/rooms/:roomId/management", authMiddleware, (c) =>
    roomManagementController.getOverview(c),
);
app.get("/api/rooms/:roomId/audit-logs", authMiddleware, (c) =>
    roomManagementController.getAuditLogs(c),
);
app.patch("/api/rooms/:roomId/settings", authMiddleware, csrfMiddleware, (c) =>
    roomManagementController.updateSettings(c),
);
app.put("/api/rooms/:roomId/roles/:userId", authMiddleware, csrfMiddleware, (c) =>
    roomManagementController.setRole(c),
);
app.put("/api/rooms/:roomId/queue-access/:userId", authMiddleware, csrfMiddleware, (c) =>
    roomManagementController.setQueueAccess(c),
);
app.post("/api/rooms/:roomId/emojis", authMiddleware, csrfMiddleware, (c) =>
    roomManagementController.createEmoji(c),
);
app.delete("/api/rooms/:roomId/emojis/:emojiId", authMiddleware, csrfMiddleware, (c) =>
    roomManagementController.deleteEmoji(c),
);

// Protected routes — Playlists
app.get("/api/playlists", authMiddleware, (c) => playlistController.list(c));
app.get("/api/media/search", authMiddleware, mediaRateLimit, (c) =>
    mediaController.search(c),
);
app.post("/api/playlists", authMiddleware, csrfMiddleware, (c) => playlistController.create(c));
app.get("/api/playlists/imports", authMiddleware, (c) =>
    playlistController.listSpotifyImports(c),
);
app.get("/api/playlists/imports/:jobId", authMiddleware, (c) =>
    playlistController.getSpotifyImport(c),
);
app.post("/api/playlists/imports/spotify", authMiddleware, csrfMiddleware, (c) =>
    playlistController.startSpotifyImport(c),
);
app.post("/api/playlists/imports/:jobId/cancel", authMiddleware, csrfMiddleware, (c) =>
    playlistController.cancelSpotifyImport(c),
);
app.put("/api/playlists/:id", authMiddleware, csrfMiddleware, (c) =>
    playlistController.update(c),
);
app.delete("/api/playlists/:id", authMiddleware, csrfMiddleware, (c) =>
    playlistController.remove(c),
);
app.get("/api/playlists/:id/tracks", authMiddleware, (c) =>
    playlistController.getTracks(c),
);
app.post("/api/playlists/:id/tracks", authMiddleware, csrfMiddleware, mediaRateLimit, (c) =>
    playlistController.addTrack(c),
);
app.put("/api/playlists/:id/tracks/reorder", authMiddleware, csrfMiddleware, (c) =>
    playlistController.reorderTracks(c),
);
app.delete("/api/playlists/:id/tracks/:trackId", authMiddleware, csrfMiddleware, (c) =>
    playlistController.removeTrack(c),
);

// Protected routes — Economy
app.get("/api/wallet", authMiddleware, (c) => economyController.getBalance(c));
app.post("/api/store/purchase", authMiddleware, csrfMiddleware, (c) =>
    economyController.purchase(c),
);
app.post("/api/store/equip", authMiddleware, csrfMiddleware, (c) => economyController.equip(c));
app.get("/api/inventory", authMiddleware, (c) =>
    economyController.getInventory(c),
);

// Protected routes — Social
app.post("/api/fans/:userId", authMiddleware, csrfMiddleware, (c) =>
    socialController.follow(c),
);
app.delete("/api/fans/:userId", authMiddleware, csrfMiddleware, (c) =>
    socialController.unfollow(c),
);
app.get("/api/fans/followers", authMiddleware, (c) =>
    socialController.getFollowers(c),
);
app.get("/api/fans/following", authMiddleware, (c) =>
    socialController.getFollowing(c),
);
app.post("/api/friends/request/:userId", authMiddleware, csrfMiddleware, (c) =>
    socialController.sendFriendRequest(c),
);
app.post("/api/friends/accept/:requestId", authMiddleware, csrfMiddleware, (c) =>
    socialController.acceptFriendRequest(c),
);
app.post("/api/friends/reject/:requestId", authMiddleware, csrfMiddleware, (c) =>
    socialController.rejectFriendRequest(c),
);
app.delete("/api/friends/:friendshipId", authMiddleware, csrfMiddleware, (c) =>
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
app.delete("/api/rooms/:roomId/messages/:messageId", authMiddleware, csrfMiddleware, (c) =>
    chatController.deleteMessage(c),
);
app.post("/api/rooms/:roomId/clear-chat", authMiddleware, csrfMiddleware, (c) =>
    chatController.clearChat(c),
);

// Health check
app.get("/health", async (c) => {
    const health = await checkExternalDependencies({
        source: "health",
        logFailures: true,
        logSuccesses: false,
        logSummary: false,
    });

    return c.json(
        {
            status: health.ok ? "ok" : "degraded",
            version: "v1",
            timestamp: new Date().toISOString(),
            dependencies: Object.fromEntries(
                health.results.map((dependency) => [
                    dependency.name,
                    {
                        status: dependency.status,
                        durationMs: dependency.durationMs,
                    },
                ]),
            ),
        },
        health.ok ? 200 : 503,
    );
});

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
    await ensureExternalDependenciesReady();
    const server = Bun.serve(serverOptions);
    logger.info("http.server.started", {
        port,
        url: server.url,
    });
}
