# NiceDJ Server

Back-end do NiceDJ — clone funcional do plug.dj.

## Stack

- **Runtime:** Bun
- **Language:** TypeScript
- **Database:** PostgreSQL + Drizzle ORM
- **Session Store:** Redis
- **Background Jobs:** Redis-backed playlist imports
- **HTTP:** Hono
- **WebSocket:** Bun native WebSocket
- **Auth:** sessão server-side + cookies `HttpOnly`/`Secure` + bcrypt (Bun.password)

## Setup Local

```bash
# 1. Copie o .env
cp .env.example .env

# 2. Suba o Postgres e o Redis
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
│   ├── auth/         # Sessão opaca, cookies e segurança de autenticação
│   ├── db/           # Drizzle config, schema, seed
│   ├── redis/        # Cliente Redis para sessão server-side
│   ├── media/        # MediaResolverService (YT/SC)
│   └── repositories/ # Drizzle repos
└── presentation/     # Transport layer
    ├── http/         # Hono server, controllers, middleware
    └── ws/           # WsGateway, Protocol v1
```

## API Endpoints

### Auth
- `POST /api/auth/register` — Registro (público)
- `POST /api/auth/login` — Login cria sessão opaca no Redis (público)
- `POST /api/auth/logout` — Revoga a sessão atual (protegido + CSRF)
- `GET /api/auth/session` — Probe leve de sessão (protegido)
- `GET /api/auth/me` — Dados do usuário (protegido)

### Rooms
- `POST /api/rooms` — Criar sala (protegido)
- `POST /api/rooms/join` — Entrar em sala (protegido)

### Playlist Imports
- `POST /api/playlists/imports/spotify` — Inicia importação assíncrona de playlist pública do Spotify
- `GET /api/playlists/imports` — Lista jobs recentes do usuário
- `GET /api/playlists/imports/:jobId` — Consulta um job específico
- `POST /api/playlists/imports/:jobId/cancel` — Cancela um job em andamento
- Configure `SPOTIFY_MARKETS` com os mercados que o servidor deve tentar ao consultar playlists do Spotify, por exemplo `BR,US`.

### WebSocket
- `GET /ws?csrf=<token>` — Conexão WS autenticada por cookie de sessão + CSRF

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

## Logging

- Logs HTTP agora saem em JSON, uma linha por evento.
- Cada request recebe `X-Request-Id`; use esse valor para correlacionar erro no cliente com o backend.
- O fluxo de importacao do Spotify registra `jobId`, status do job, falhas de upstream e resumo final da importacao.
- Na subida do servidor, o bootstrap executa `PING` no Redis e `select 1` no Postgres; sucesso e falha saem em log estruturado antes do `Bun.serve`.
- `GET /health` agora valida Postgres e Redis em tempo real e retorna `503` quando alguma dependencia externa estiver indisponivel.

## Test Suite

```bash
bun test
# 212 tests, 57 files, 0 failures
```
