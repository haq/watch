# Watch

Minimal, self-hosted synced YouTube watch rooms for videos and live streams — with shared play/pause, seeking, and playback speed (`0.25x`–`2x`).

## Stack

- **Runtime, Server & Bundler:** [Bun](https://bun.com) full-stack `Bun.serve` (native routing, HTML imports, HMR, WebSockets, `Bun.build`, `bun check`, `bun:test`) — in-memory rooms, no database
- **Frontend:** React 19, Tailwind CSS v4 (`bun-plugin-tailwind`), TypeScript
- **Toolchain:** Managed via `mise.toml`

