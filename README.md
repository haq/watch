# Watch

Minimal, self-hosted synced YouTube watch rooms for videos and live streams — with shared play/pause, seeking, and playback speed (`0.25x`–`2x`).

## Stack

- **Runtime & Server:** [Bun](https://bun.sh) native HTTP + WebSockets (`Bun.serve`) — in-memory rooms, no database
- **Frontend:** React 19, Vite, Tailwind CSS v4, TypeScript
- **Toolchain:** Managed via `mise.toml`

## Local Development

```bash
mise install
bun install
mise run dev
```

- Frontend (Vite): `http://localhost:5173`
- Backend API & WebSocket server: `http://localhost:3000`

### Other commands

```bash
mise run typecheck   # TypeScript check
bun test             # Run unit tests
mise run build       # Build frontend into dist/client
mise run start       # Run production server on :3000
```

## Docker Deployment

```bash
docker compose up -d --build
```

Or build/run directly:

```bash
docker build -t watch .
docker run -d --name watch -p 3000:3000 --restart unless-stopped watch
```

### GitHub Packages (GHCR)

Pushing to `main` automatically runs tests and publishes a multi-arch (`linux/amd64`, `linux/arm64`) `latest` Docker image to GitHub Container Registry via `.github/workflows/docker-publish.yml`:

```bash
docker pull ghcr.io/<your-github-username>/<your-repo>:latest
docker run -d --name watch -p 3000:3000 --restart unless-stopped ghcr.io/<your-github-username>/<your-repo>:latest
```

### Reverse Proxy Note (WebSockets)

- **Caddy / Traefik:** WebSockets work automatically.
- **Nginx:** Forward `Upgrade` and `Connection` headers on `/ws`:
  ```nginx
  location /ws {
      proxy_pass http://127.0.0.1:3000;
      proxy_http_version 1.1;
      proxy_set_header Upgrade $http_upgrade;
      proxy_set_header Connection "upgrade";
      proxy_set_header Host $host;
      proxy_read_timeout 3600s;
  }
  ```
