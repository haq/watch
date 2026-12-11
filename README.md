# Watch

Minimal, self-hosted synced YouTube watch rooms for videos and live streams — with shared play/pause, seeking, and playback speed (`0.25x`–`2x`).

## Stack

- **Runtime, Server & Bundler:** [Bun](https://bun.com) full-stack `Bun.serve` (native routing, HTML imports, HMR, WebSockets, `Bun.build`, `bun check`, `bun:test`) — in-memory rooms, no database
- **Frontend:** React 19, Tailwind CSS v4 (`bun-plugin-tailwind`), TypeScript
- **Toolchain:** Managed via `mise.toml`

## Local Development

```bash
mise install
bun install
bun dev
```

- Full-stack app, API & WebSocket server: `http://localhost:3000`

### Other commands

```bash
bun check            # TypeScript check (native Bun typechecker)
bun test             # Run unit tests
bun run build        # Bundle server + frontend into dist/
bun start            # Run production server on :3000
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
