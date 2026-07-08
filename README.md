# Usage Visualization

macOS menu bar monitor for Codex and shared Claude subscription usage limits.

## Commands

```bash
npm install
npm run dev
npm run build
npm run test
npm run setup:claude
npm run restore:claude
```

If Electron binary downloads are slow, use the mirror that `package:mac` already uses:

```bash
ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ node node_modules/electron/install.js
```

Claude Chat and Claude Code draw from the same subscription quota. This app reads that shared Claude quota from the Claude Code status line data source, so Chat-only usage appears after Claude Code next reports `rate_limits`.

`npm run setup:claude` installs a Claude Code status line tap that writes a whitelisted usage snapshot to:

```text
~/Library/Application Support/usage-visualization/claude-status.json
```

The packaged development build is created at:

```text
release/mac-arm64/Usage Visualization.app
```
