# NiceDJ Server

Back-end do NiceDJ — clone funcional do plug.dj.

## Stack

- **Runtime:** Bun
- **Language:** TypeScript
- **Database:** PostgreSQL + Drizzle ORM
- **HTTP:** Hono
- **WebSocket:** Bun native WebSocket
- **Auth:** JWT (jose) + bcrypt (Bun.password)

## Setup Local

```bash
# 1. Copie o .env
cp .env.example .env

# 2. Suba o Postgres
docker-compose up -d

# 3. Instale deps
bun install

# 4. Rode migrations
bun run migrate

# 5. Seed inicial (admin, sala demo, badges, loja)
bun run seed

# 6. Inicie o servidor
bun run dev
```

## Scripts

| Comando | Descrição |
|---|---|
| `bun run dev` | Servidor com hot reload |
| `bun run start` | Servidor em produção |
| `bun test` | Roda toda a test suite |
| `bun run migrate` | Gera e aplica migrations |
| `bun run seed` | Popula DB com dados iniciais |

## Arquitetura

```
src/
├── domain/           # Entidades, erros, interfaces (DDD)
│   ├── entities/     # User, Room, Track, Playlist, Vote, etc.
│   ├── errors/       # InvalidDomainError
│   ├── repositories/ # Interfaces (IUserRepository, IRoomRepository)
│   └── services/     # RoomPlaybackManager
├── application/      # Use Cases (Clean Architecture)
│   ├── errors/       # ApplicationError, NotFoundError, ConflictError
│   └── use-cases/    # auth/, rooms/, chat/
├── infra/            # Implementações concretas
│   ├── auth/         # JwtService
│   ├── db/           # Drizzle config, schema, seed
│   ├── media/        # MediaResolverService (YT/SC)
│   └── repositories/ # Drizzle repos
└── presentation/     # Transport layer
    ├── http/         # Hono server, controllers, middleware
    └── ws/           # WsGateway, Protocol v1
```

## API Endpoints

### Auth
- `POST /api/auth/register` — Registro (público)
- `POST /api/auth/login` — Login retorna JWT (público)
- `GET /api/auth/me` — Dados do usuário (protegido)

### Rooms
- `POST /api/rooms` — Criar sala (protegido)
- `POST /api/rooms/join` — Entrar em sala (protegido)

### WebSocket
- `GET /ws?token=<JWT>` — Conexão WS autenticada

## WS Protocol v1

Todas as mensagens seguem o formato:
```json
{
  "type": "command",
  "event": "send_chat",
  "requestId": "uuid",
  "version": "v1",
  "timestamp": "2026-03-04T...",
  "payload": { "content": "Hello!" }
}
```

## Test Suite

```bash
bun test
# 90 tests, 19 files, 0 failures
```
