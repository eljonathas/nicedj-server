import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { AuthController } from './controllers/AuthController';
import { RoomController } from './controllers/RoomController';
import { PlaylistController } from './controllers/PlaylistController';
import { MediaController } from './controllers/MediaController';
import { EconomyController } from './controllers/EconomyController';
import { SocialController } from './controllers/SocialController';
import { UserController } from './controllers/UserController';
import { ChatController } from './controllers/ChatController';
import { authMiddleware } from './middleware/authMiddleware';
import { WsGateway } from '../ws/WsGateway';
import { SendChatMessageUseCase } from '../../application/use-cases/chat/SendChatMessageUseCase';
import { DrizzleRoomRepository } from '../../infra/repositories/DrizzleRoomRepository';
import { DrizzleUserRepository } from '../../infra/repositories/DrizzleUserRepository';
import type { WSData } from '../ws/WsGateway';

const app = new Hono();

app.use('*', cors());

const authController = new AuthController();
const playlistController = new PlaylistController();
const mediaController = new MediaController();
const economyController = new EconomyController();
const socialController = new SocialController();
const userController = new UserController();
const chatController = new ChatController();

const roomRepository = new DrizzleRoomRepository();
const userRepository = new DrizzleUserRepository();
const sendChatUseCase = new SendChatMessageUseCase(roomRepository, userRepository);
const wsGateway = new WsGateway(sendChatUseCase);
const roomController = new RoomController(wsGateway);

// Public routes
app.post('/api/auth/register', (c) => authController.register(c));
app.post('/api/auth/login', (c) => authController.login(c));
app.get('/api/rooms', (c) => roomController.list(c));
app.get('/api/rooms/:slug', (c) => roomController.getBySlug(c));
app.get('/api/badges', (c) => userController.listAllBadges(c));
app.get('/api/users/:id', (c) => userController.getProfile(c));
app.get('/api/users/:id/badges', (c) => userController.getUserBadges(c));
app.get('/api/store', (c) => economyController.listStore(c));

// Protected routes — Auth
app.get('/api/auth/me', authMiddleware, (c) => authController.me(c));
app.post('/api/rooms', authMiddleware, (c) => roomController.create(c));
app.post('/api/rooms/join', authMiddleware, (c) => roomController.join(c));

// Protected routes — Playlists
app.get('/api/playlists', authMiddleware, (c) => playlistController.list(c));
app.get('/api/media/search', authMiddleware, (c) => mediaController.search(c));
app.post('/api/playlists', authMiddleware, (c) => playlistController.create(c));
app.put('/api/playlists/:id', authMiddleware, (c) => playlistController.update(c));
app.delete('/api/playlists/:id', authMiddleware, (c) => playlistController.remove(c));
app.get('/api/playlists/:id/tracks', authMiddleware, (c) => playlistController.getTracks(c));
app.post('/api/playlists/:id/tracks', authMiddleware, (c) => playlistController.addTrack(c));
app.put('/api/playlists/:id/tracks/reorder', authMiddleware, (c) => playlistController.reorderTracks(c));
app.delete('/api/playlists/:id/tracks/:trackId', authMiddleware, (c) => playlistController.removeTrack(c));

// Protected routes — Economy
app.get('/api/wallet', authMiddleware, (c) => economyController.getBalance(c));
app.post('/api/store/purchase', authMiddleware, (c) => economyController.purchase(c));
app.post('/api/store/equip', authMiddleware, (c) => economyController.equip(c));
app.get('/api/inventory', authMiddleware, (c) => economyController.getInventory(c));

// Protected routes — Social
app.post('/api/fans/:userId', authMiddleware, (c) => socialController.follow(c));
app.delete('/api/fans/:userId', authMiddleware, (c) => socialController.unfollow(c));
app.get('/api/fans/followers', authMiddleware, (c) => socialController.getFollowers(c));
app.get('/api/fans/following', authMiddleware, (c) => socialController.getFollowing(c));
app.post('/api/friends/request/:userId', authMiddleware, (c) => socialController.sendFriendRequest(c));
app.post('/api/friends/accept/:requestId', authMiddleware, (c) => socialController.acceptFriendRequest(c));
app.post('/api/friends/reject/:requestId', authMiddleware, (c) => socialController.rejectFriendRequest(c));
app.delete('/api/friends/:friendshipId', authMiddleware, (c) => socialController.removeFriend(c));
app.get('/api/friends', authMiddleware, (c) => socialController.listFriends(c));
app.get('/api/friends/pending', authMiddleware, (c) => socialController.listPendingRequests(c));

// Protected routes — Chat
app.get('/api/rooms/:roomId/messages', authMiddleware, (c) => chatController.getMessages(c));
app.delete('/api/rooms/:roomId/messages/:messageId', authMiddleware, (c) => chatController.deleteMessage(c));
app.post('/api/rooms/:roomId/clear-chat', authMiddleware, (c) => chatController.clearChat(c));

// Health check
app.get('/health', (c) => c.json({ status: 'ok', version: 'v1', timestamp: new Date().toISOString() }));

// WS Gateway setup
const port = Number(process.env.PORT) || 3000;

type UpgradeServer = {
    upgrade: (req: Request, options: { data: WSData }) => boolean;
};

export async function handleRequest(req: Request, server: UpgradeServer) {
    const url = new URL(req.url);

    if (url.pathname === '/ws') {
        const upgraded = await wsGateway.authenticateAndUpgrade(req, server);

        if (upgraded) {
            return new Response(null, { status: 200 });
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
