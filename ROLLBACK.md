# Deployment and rollback

Run commands from a checkout with `npm ci` completed. Sign in with `npx wrangler login` if needed. Check the target account with `npx wrangler whoami`.

## Deploy

Run the checks and record the current version ID before deploying.

```sh
npm run check
npx wrangler deployments status
npx wrangler deploy
```

For a brand-new Worker, skip the status command. The default configuration enables buffered storage.

## Switch to durable writes

If pending guesses or timers behave unexpectedly, use the same checkout to redeploy with a durable save on each accepted action and direct rescheduling of changed deadlines.

```sh
npx wrangler deploy --var ROOM_STORAGE:durable
```

This preserves the game rules and interface. A normal deploy restores buffered storage.

## Restore a previous version

Choose the known-good version from the deployment history. Replace the placeholder with its version ID.

```sh
npx wrangler deployments list
npx wrangler rollback <version-id>
```

A rollback changes code and assets. It does not rewind stored room data. Check compatibility with the current Durable Object schema first. Switch between games when possible, since older code may be unable to restore pending guesses from socket attachments or browser receipts.

After switching versions, refresh the room link. Use two separate browser profiles to join a test room, submit a row, reconnect, and start a rematch.

## GitHub Actions

The first push and manual workflow runs test the game in Chromium without deploying. Include `[browser]` in the head commit message to also run the mobile test before a deploy. Later code pushes to `main` run the quick checks and deploy only after they pass. Documentation-only and model-only pushes are ignored. Run the TLA+ checks locally when changing game or recovery semantics.

Set repository secrets `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` under **Settings → Secrets and variables → Actions**. Use a dedicated Workers deployment token scoped to the target account and zone. Removing the token disables automatic deployment. Keep these secrets out of the repository.

## Writes per completed game

The Worker emits a structured `game_completed` log after the result checkpoint succeeds. It includes player count, rounds and storage mode. It omits player names, room codes, guesses and credentials. Invocation logging is disabled.

In Cloudflare Workers Observability, filter logs to the `word-herd` service and `event = game_completed`. Count matching log entries and divide the HerdRoom namespace's SQLite rows written by that count over the same UTC window. Use a full day once available. The ratio includes joins, disconnects, abandoned games and cleanup. Games crossing the window boundary and missing logs affect the estimate. Earlier deployments did not emit this event.
