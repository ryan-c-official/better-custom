# Memory — better-custom

## 2026-12-11 — Tech stack
- TypeScript pi extension (`pi install npm:better-custom-provider`), package `better-custom-provider` v2.2.0.
- Deps: `@mariozechner/pi-coding-agent`, `@mariozechner/pi-tui`, `model-probe ^0.8.2`.
- Entry: `index.ts` (~83 lines); `src/` split into config/model-entry/modelsdev-sync/presets/registration/api-key/format/types/url + `ui/` (workbench, panel, prompts, review, select, metadata) + `flows/` (add, edit, migrate, shared).

## 2026-12-11 — Architecture
- Custom providers stored in extension's own files since 2.0, NOT pi's `models.json`; injected via `pi.registerProvider()` at load time. Migration from old models.json available in `/custom-provider` menu (`src/flows/migrate.ts`).
- Command `/custom-provider` opens provider workbench: model list + inspector, full-width bottom drawer in pi's input area. Two-step wizard for add (connection, then models). Keys support `$ENV_VAR` and `!command`.
- `src/flows/edit.ts` largest file (768 lines); `src/ui/workbench.ts` (367) and `src/model-entry.ts` (330) next.
- Model list from models.dev catalog, synced at session start (`src/modelsdev-sync.ts`); probed ids passed to models.dev tier via `model-probe`.
- Provider id prefix is `custom.` (dot, not dash) — commit ddc77a6.
- UI conventions: shared height ≥20 lines shrinking on small terminals, lower edge fixed across page switches, nothing saved until model step confirmed.

## 2026-12-11 — Gotchas
- 2.x storage separate from pi's `models.json`; entries an older version wrote there need one-step migration from the menu.

## 2026-12-11 — Provider display name
- `custom.` stays in the store, auth file and `registerProvider()` id; it is what prevents collisions with built-ins and what makes `custom.ustc/model` referenceable.
- Never print a raw provider id in UI text. Call `displayId()` from `src/config.ts` for labels, titles, notices and the registration `name`/`oauth.name`. Search text deliberately holds both spellings.
- `provider.name` in the store is unset by every flow, so the registered display name is always `displayId(providerId)` — changing rename/adjust logic must keep that fallback.

## 2026-12-11 — Deleting a provider
- Always delete through `deleteProviderFlow()` (`src/flows/shared.ts`): it confirms with `describeProvider` (endpoint + model count) and then calls `removeProvider`, which drops the store entry, the key in `custom-providers-auth.json`, and the models.dev mirror.
- Two entry points exist on purpose: the `Remove provider` action on the top-level provider list (`Ctrl+D`, works without entering a provider), and Settings → Delete provider. `Ctrl+D` inside a provider is Remove *models*, not the provider.
- `describeProvider`/`describeProviderInline` still take `any` providers — the store is `Record<string, any>` by contract. New code should prefer `Record<string, unknown>` at its own boundary.
- Install is a symlink: `omp plugin install ~/projects/better-custom` relinks `~/.omp/plugins/node_modules/better-custom-provider`; edits are live, no reinstall needed for code changes alone.

## 2026-12-11 — Provider ids are unprefixed (supersedes the displayId entry)
- The id is exactly what the user typed. It is stored, registered and referenced unchanged, so there is no display-vs-storage split any more; `displayId`, `ensureCustomId`, `isCustomId` and `CUSTOM_PREFIX` are removed. `normalizeProviderId()` strips the old `custom.` / `custom-` markers.
- Collision safety now comes from uniqueness checks in the prompt/rename paths, not from a namespace. Two consequences: a user can shadow a built-in provider id (pi's `registerProvider` overrides it), and `normalizeStoreIds()` must skip a rename that would clobber an existing bare entry — it returns `{ changed, skipped }` and `index.ts` warns at session start.
- A slash in an id still breaks model references (pi splits `provider/model` at the first slash), so ids stay slugified.

## 2026-12-11 — Check models
- `src/model-check.ts` is the only place that issues chat requests for checking; `checkModels(target, ids)` never throws and returns one `ModelCheck` per id, `status: 0` meaning a network/timeout failure.
- `src/flows/check.ts` owns the *policy* (which rows get selected, how failures are summarized). Keep the policy there so the wizard and Discover cannot drift.
- `reviewChanges` runs caller actions through `onAction` and keeps the list open. Apply, select-all and select-free are the review's own verbs and must never be routed to `onAction` — routing Apply there made the model step unable to submit.
- Check results live in a caller-held `Map<string, ModelCheck>` because the wizard rebuilds its `ReviewItem[]` every pass; the tag is re-applied from that cache.

## 2026-12-11 — Renaming a provider
- `renameProvider` (`src/flows/edit.ts`, exported) is the only rename path. It rebuilds the providers object key-by-key so the entry keeps its file position, moves the auth entry via `renameProviderApiKey`, and calls `renameManaged` so the models.dev mirror follows.
- `Ctrl+R` means rename on the provider list and discover inside a provider's model workspace; that asymmetry is intentional (the list has no discover).
- Rename rejects an existing target id and a no-op (same slug). Slugs come from `slugify` + `normalizeProviderId`, so pasting `custom.foo` renames to `foo`.
- Debugging gotcha for UI smoke tests: `src/config.ts` resolves the store from `PI_CODING_AGENT_DIR`, so a script that forgets it sees an empty provider list and every list action is disabled.

## 2026-12-11 — Vendored pi-tui primitives
- Why: omp 19's canonical `@oh-my-pi/pi-tui` root dropped the legacy component/keys helpers (`Input`, `Key`, `matchesKey`, width/wrap text utils) that `@mariozechner/pi-tui` and `@earendil-works/pi-tui` used to provide; those old scope names are remapped onto the canonical package, so importing them fails with `Export named 'Input' not found in module 'omp-legacy-pi-bundled:@oh-my-pi/pi-tui'`.
- What: `vendor/pi-tui/` holds byte-identical sources from `@earendil-works/pi-tui` 0.82.1 (MIT, see `LICENSE.txt`), including `get-east-asian-width` inlined under `width/`. `vendor/pi-tui/index.ts` is the only import surface and exports `Input`, `Key`, `matchesKey`, `KeyId`, `truncateToWidth`, `visibleWidth`, `wrapTextWithAnsi`. Every vendored module is relative-import only.
- Constraint: never re-import pi-tui from `src/`; all consumers import `../../vendor/pi-tui/index.ts` (root `index.ts` uses `./vendor/...`). Touch `vendor/` only to fix a vendored bug, never as a convenience. The `Input` options object is ignored — the prompt stays `'> '`; that is pre-existing behavior, not a regression.
- Only `@oh-my-pi/pi-coding-agent` stays external (`ExtensionAPI`, `getAgentDir`), as an optional peer dependency; `package.json` `files[]` includes `vendor`.
- Tests: `npm run check` (syntax check over src + vendor) plus plugin load verification (installed plugin loads and a one-shot prompt answers).

## 2026-12-14 — Host resolution across pi, pi-bolt and omp
- The extension must load in three harnesses that expose the agent package under three scopes. pi 1.5.2 and pi-bolt 1.9.0 resolve `@earendil-works/pi-coding-agent` and `@mariozechner/pi-coding-agent` (loader aliases) but not `@oh-my-pi/*`; omp 18.12.6 resolves `@oh-my-pi/*` and `@earendil-works/*`. `@earendil-works` is the only scope all three accept.
- `src/host.ts` imports `./host/earendil.ts`, `./host/ohmy.ts`, `./host/mariozechner.ts` in that order and keeps the first module that does not throw. Each shim is a one-line re-export so a missing scope only fails its own module. `CodingAgent` is that resolved namespace; `src/config.ts` uses it for `getAgentDir()`.
- Static imports are mandatory here: in omp's Bun runtime a bare-specifier `import()` rejects even when a static import of the same scope works, and `import.meta.resolve()` fails in every host. Do not "simplify" the shims into one dynamic import.
- Type-only imports are erased before load in all three hosts, so `import type { ExtensionAPI } from "@earendil-works/pi-coding-agent"` is safe everywhere; do not put a runtime import of a host scope outside `src/host/`.
- `getAgentDir()` differs by host: pi and pi-bolt report `~/.pi/agent`, omp reports `~/.omp/agent`. All three honour `PI_CODING_AGENT_DIR` (the env name is derived from the package's `piConfig.name`, which is unset in every build, so it is always `PI_`); `OMP_CODING_AGENT_DIR` does nothing. One store path therefore cannot be shared across harnesses unless that variable is set; the store defaults to whichever host loaded the extension.
- `package.json` declares all three scopes as optional peer dependencies. `npm run check` now also covers `src/host.ts` and `src/host/*.ts`.
- `node --check` parses a file as ESM only when it sees a static import/export; a file whose only module marker is a top-level `await` is parsed as CJS and its `type` declaration is a syntax error. This is why `src/host.ts` exports its `HostPackage` type.

## 2026-12-14 — Per-harness registration: omp vs pi/pi-bolt (UX/compat pass)
- `src/host.ts` now also exports `HOST_IS_OMP`. Every host resolves `@earendil-works` (pi, pi-bolt and omp all alias it), so resolution order alone cannot identify the harness; only omp aliases `@oh-my-pi/*`. The detection is a second top-level `await import("./host/ohmy.ts")` after the resolver loop: it loads on omp and throws on pi/pi-bolt. Verified both ways (`bun` → true, `node` with only `@earendil-works`/`@mariozechner` present → false).
- `oauth` block in `toProviderConfig` is omp-only. Symptom it fixes: pi 1.5.2 / pi-bolt 1.9.0 require `login()` to return a full `OAuthCredentials` object; returning the pasted-key string there is spread into a char-keyed object that corrupts `auth.json`. omp accepts `OAuthCredentials | string`, so the string stays.
- `thinkingLevelMap` is omp-only-gated *out*. omp's `ProviderConfig` model type has `thinking?: ThinkingConfig` and no `thinkingLevelMap`; the omp type is not shipped as `.d.ts`, so the mapping shape is still unknown. Trade-off accepted: reasoning-effort ceilings work on pi/pi-bolt and are dropped on omp until `ThinkingConfig` is pinned. Do not "restore" the field on omp without that shape.
- `refreshRegistrations` used to swallow failures. It now pushes into a module queue drained by `drainRegistrationErrors()`; `index.ts` drains it on `session_start` and again at the top of every provider-list pass. Typed shape of `normalizeStoreIds`'s result is `StoreMigration` in `src/config.ts` (was an inline literal type).

## 2026-12-14 — Review actions: `exitActions` (supersedes the 2026-12-11 reviewChanges entry)
- `reviewChanges` gained `exitActions?: string[]`. An action listed there closes the list and comes back as `result.action`, with `decisions` built from the current selection. Before this, unknown actions were routed to `onAction` and the wizard's `Back` / `Discover` / `Add by ID` were unreachable — pressing them re-rendered the same list.
- `onAction` is now strictly for actions that keep the list open (Check models). Apply, select-all and select-free remain the review's own and never reach a caller.
- Select-all now toggles: all selectable filtered rows selected → deselect, otherwise select. This matches Space (`onToggle`) and `Ctrl+A` (`onAll`); previously the toolbar verb only ever added.
- The toggle-mode hint line in `workbench.ts` now advertises `/ filter`; the key was always handled there, it just was undocumented in the hint.

## 2026-12-14 — Startup and write-path robustness
- `syncProvider` re-reads `managedProvider(providerId)` after the `fetchModelMetadata` await and returns null when the mirror changed or vanished. Symptom it fixes: a model suppressed mid-fetch was written back from the pre-fetch copy and resurrected in the next sync. Sync state is now written *after* the config (`saveModelsConfig` first), so a failed config write cannot leave state claiming ids the store never got.
- `saveSyncState` now `mkdirSync(dirname(SYNC_STATE_PATH), { recursive: true })`. Symptom: with `PI_CODING_AGENT_DIR` pointing at a fresh directory, the first `markManaged` threw after the provider was already saved, surfacing as a generic "Could not complete".
- `normalizeStoreIds()` at module load is wrapped in try/catch in `index.ts`; a read-only agent dir or `ENOSPC` used to abort module load, so the command never registered and nothing was reported.
- `providerSettings` (`src/flows/edit.ts`) guards both store reads; a corrupt `custom-providers.json` now notifies and returns instead of throwing out of the editor.

## 2026-12-14 — Model checks and API-key commands
- `src/model-check.ts` sends the check request with `redirect: "manual"`. The request carries `Authorization` / `x-api-key`, and the default `follow` would hand the key to the redirect target. A 3xx (or `opaqueredirect`, status 0) reports as `302 redirected (check the base URL)` rather than a fake success. Verified against a local 302 server.
- `resolveApiKeyForProbe` runs a `!cmd` key with `timeout: 5000`. Symptom: a hanging command (a password prompt, a stuck network call) froze the TUI indefinitely. A timeout returns `undefined`, which reads as the same 401 a wrong key gets.

## 2026-12-14 — Shortcut keys are bare letters
- README/README.zh-CN and the provider-list empty state claimed `Ctrl+N`, `Ctrl+R`, `Ctrl+T`, `Ctrl+U`, `Ctrl+O`, `Ctrl+E`, `Ctrl+D`, `Ctrl+F`. The real bindings are bare letters on a focused list while not filtering: `a` add, `r` rename/discover, `c` check models, `f` refresh metadata, `o` overrides, `e` settings, `x` remove (and `d` discover, `b` back, `n` add-by-ID in the add wizard).
- `Ctrl+A` (toggle all selectable filtered rows) and `Ctrl+K` (jump to the action bar) are genuinely Ctrl keys and stay documented; `Ctrl+S` is the in-field confirm, so `Save / Ctrl+S` wording is still correct.

## 2026-12-17 — Endpoint model sync (second mirror source)
- `custom-provider-sync.json` entries gained `source: "models.dev" | "endpoint"`; the field is absent on entries written before this and absent means models.dev, so an old state file needs no migration. `modelsDevProviderId` is now optional and only meaningful for catalog entries.
- Entry points: `markManaged(...)` (catalog, from the add wizard) and `markEndpointManaged(providerId, addedIds?)` (Settings toggle). Both replace the whole entry for that id, so a provider is mirrored from exactly one source at a time; that is what keeps a stale `modelsDevProviderId` from being acted on by the catalog path.
- `syncProvider` is a dispatcher: `source === "endpoint"` → `syncFromEndpoint`, everything else → `syncFromCatalog`. `managedSourceLabel(managed)` is the only place that renders a mirror's origin (`models.dev/<id>`, bare `models.dev` when the id is missing, `/v1/models`) — do not interpolate `modelsDevProviderId` in UI text, it prints `undefined` for endpoint entries.
- Endpoint sync removes delisted models as of 3.3.0 — see the 2026-12-18 entry for the current contract. (Superseded: 3.1.0 originally made it additive only, because a gateway's `/models` can be key-scoped or partial; removal stayed with the reviewed Discover action, which is also where `suppressModels` learns what to remember.)
- Guards, each with a symptom it prevents: empty probe list → no-op (never "the gateway has no models"); unreachable/aborted → return null, no throw (offline is routine, and `syncAllManaged` must stay silent at startup); `AbortSignal.timeout(45_000)` on the probe (a many-model gateway must not hang the session); re-read of `managedProvider` after the await (a mid-flight toggle-off/source switch must not be written back); re-read of the config after the await (writing the probed snapshot would resurrect a provider deleted mid-flight).
- Catalog path additionally bails on an empty catalog (`if (!catalog.size) return null`) before its removal pass — the one place a sync can still delete models.
- `providerStyleOf` moved from `src/flows/shared.ts` to `src/model-entry.ts`. Reason: `modelsdev-sync.ts` needs it for the `ollama` probe flag, and `shared.ts` imports `unmarkManaged` from `modelsdev-sync.ts`, so importing `shared.ts` back would close a cycle. `model-entry.ts` is the neutral home (imports only `model-probe` + `./types.ts`).
- UI: Settings → `Auto-sync from /v1/models` / `Stop auto-sync`, no new shortcut (bare letters are taken). Enabling seeds the entry and syncs immediately so the user sees a result; the boot hook in `index.ts` then maintains it. `settingsSections()` in `edit.ts` renders the three source-accurate "Model list" lines for both the initial render and the post-edit refresh.
- Verification (2026-12-17): `npm run check` passes. Throwaway script against a local fake gateway proved add / metadata refresh from inline `context_length` / suppression survival / empty-list no-op / unreachable → null / `syncAllManaged` picking up the cycle / legacy entry still routed to the catalog path. A scripted fake `CommandContext` driving the real `showWorkbench` + `panelConfirm` proved the toggle round-trips (action label and detail line both flip, store gains the new model, disable leaves models in place). A scratch `PI_CODING_AGENT_DIR` boot of real `omp` synced the new model on session start and a second boot changed nothing.
- Gotcha for UI smoke tests (adds to the existing `PI_CODING_AGENT_DIR` note): `showWorkbench` keeps its action cursor in the shared `WorkbenchState`, so the same page re-entered after an action resumes on the previous slot — a second `Ctrl+K` + arrowing to "sync" overshoots onto "Delete provider". Re-entering Settings and pressing Enter is enough.

## 2026-12-17 — Workbench navigation ergonomics
- **List navigation wraps.** `↑` on the first row and `↓` on the last row used to fall through into the action bar. A list is a loop: pressing Down past the end now returns to the top, and `PgUp/PgDn` wrap by a page. Entering the action bar is `Tab` (cycles list → details → actions) or `Ctrl+K`, never a side effect of holding an arrow. Symptom it fixes: scrolling a long model list by holding Down dropped you into a different mode without warning.
- **The action cursor is remembered by id, not index.** `WorkbenchState` gained `actionId`; `actionIndexOf(actions)` resolves it each render and falls back to the old index when that id is not on the current page. Symptom: one state object renders several pages (Settings, the model list), so an index pointing at `sync` on one page could point at `Delete provider` on the next — re-entering Settings and pressing Enter deleted the provider. Set the cursor only through `setAction(index)`, which records the id.
- **Hints are ranked, not fixed.** `hintText(segments, width)` appends segments until the next no longer fits, so a narrow terminal drops whole segments instead of truncating mid-word. Order is deliberate: `Esc` → primary `Enter` verb → `Tab actions` → `/ filter` → `Space`/`Ctrl+A` → arrows last. Symptom it fixed: at 40–58 columns the old single string rendered as `↑↓ move · Enter open · / filter · E…`, losing `Esc` and every mention of the action bar — the two keys that get a user unstuck.
- `Options.enterHint` was removed; no caller ever passed it and the ranked hint covers it.
- Verification (2026-12-17): `npm run check` passes. Throwaway traces rendered the real workbench at 40/58/70/100 columns and confirmed whole-segment hint truncation, one-line action bar from 58 columns up, and Down wrapping list → top. A cursor probe with two different action lists proved the remembered id wins and a vanished id falls back without running a destructive action; driving the real Settings page (enable → re-enter → Enter) produced `sync` twice instead of `delete`. A picker probe proved Space/Enter and wrap still work with `enterAction`, and a live `omp` one-shot answered `OK`.
- Testing gotcha: pass `actions` as a **function** when a row's enabled state depends on selection (`() => [...]`), or the array is frozen at creation and `Enter` silently does nothing on a stale `disabled: true`.
- Narrow-width follow-up: `hintText()` returning nothing (a drawer under ~14 columns) used to fall through to the *action-bar* hint while focus was still in the list. The branches are now exclusive — editing / filtering / actions / list-or-details each own their hint — with `|| "Esc"` as the list-side floor. Verified at 24, 14 and 10 columns: list shows `Esc · Enter open` → `Esc`, actions shows `Esc back · Enter edit` → `Esc back`. Never let the fallback describe a panel the user is not in.

## 2026-12-17 — 3.1.0 shipped, and how install actually registers
- **Release.** 3.1.0 = endpoint model sync + workbench navigation, committed as `56d578c`. Version lives only in `package.json`; there is no CHANGELOG, and the commit subject follows the existing `... (3.x.y)` style.
- **`omp plugin install <path>` is a *link*, not a copy** — `omp plugin install ~/projects/better-custom` prints "Linked better-custom-provider from …" and points `~/.omp/plugins/node_modules/better-custom-provider` at the repo, so source edits stay live. That part was already known; the new part is the registry.
- **A pre-existing symlink is not an install.** `~/.omp/plugins/omp-plugins.lock.json` still recorded `3.0.1` while the link pointed at 3.1.0 code. After a version bump, run `omp plugin install <path>` again so the lock and `omp plugin list` agree; `--dry-run` prints `Would link <path>` and changes nothing. Nothing breaks in between (the link resolves), but the recorded version lies.
- **`omp models` merges built-in and custom models under one id.** A custom provider whose id collides with a built-in (here `kilo`) is listed as one provider holding built-in ∪ custom ids — 766 for kilo while `custom-providers.json` holds 12. The custom models are present and callable (`omp -p --model kilo/kilo-auto/free` answered OK). Never read that count as a sync result, and do not "fix" the difference: the merge is how `registerProvider` overriding a built-in id has always presented.
- **Verification of the shipped build (2026-12-17):** `npm run check` passes; `omp plugin list` shows `better-custom-provider@3.1.0`; one-shots through `vibe/deepseek-v4.1-flash-1017` and the custom `kilo/kilo-auto/free` both answered `OK`; `omp models` lists all six providers.

## 2026-12-17 — `/model-sync` manual sync command (3.2.0)
- Scope decision: the command re-syncs **only providers with auto-sync on** (the ids in `custom-provider-sync.json` → `autoUpdate`). Static providers are refused with a pointer to Discover. Reason: sync can delete models on a catalog mirror and writes unreviewed metadata, and the opt-in state is what boot already respects; a command that synced everything would bypass the reviewed path.
- Name is `/model-sync`, not `/…-refresh`: `Refresh` (`f`) already means per-model metadata refresh in the workspace. Not `/sync` (too generic in the command palette).
- Loud twin: `syncManaged(providerIds?): Promise<SyncOutcome[]>` (`SyncOutcome = { providerId; result?; error? }`) reports per-provider failures, while `syncAllManaged()` (session start) still swallows them. `managedProviderIds()` returns the sorted opted-in ids; `getArgumentCompletions` offers `all` plus those ids.
- For a manual run to explain itself the sync sources now **throw** where they used to return null: catalog empty, endpoint missing `baseUrl`, probe failed/aborted, `/models` returned no models. They still return null for a vanished provider or a mirror whose state changed mid-flight (not errors). The boot hook is unaffected because it catches everything.
- Notify lines: start `Model sync — syncing <ids>`, per provider `Model sync · <id>: <added 2, updated 1 | up to date | error>` (failures at `warning`); empty opt-in set gets `No providers have auto-sync on. Enable it per provider in Settings → Auto-sync from /v1/models.`
- Verification (2026-12-17): `npm run check` passes; a throwaway script loaded `index.ts` with a fake ExtensionAPI, ran the real `model-sync` handler against a fake gateway (added 2 reported, unreachable provider reported as warning, static provider refused with the auto-sync-off message, second run `up to date`, `all` picked up a new model), and checked the completions (`""`, `"sy"`, `"zz"` → null). The empty opt-in set message was proved with a separate run.
- Remotes: `origin` is upstream `real-wudaoshi/better-custom` and rejects pushes from these credentials (403); the pushable remote is `fork` = `dumbzombies/better-custom`. Local `main` tracks `origin/main`, so a push needs `git push fork main` explicitly.

## 2026-12-18 — Endpoint sync removes delisted models (supersedes additive-only)
- Reversal on purpose. 3.1.0 made endpoint sync additive because a gateway's `/models` can be key-scoped or partial. The user wanted the list to track the gateway, and additive-only meant entries never left. Endpoint sync now prunes.
- `syncFromEndpoint` removal pass mirrors the catalog one: iterate `models` backwards, splice when `owned.has(id) && !listed.has(id) && !suppressed.has(id)`. Hand-added models were never in `ownedIds`, so they survive — same mechanism as the catalog path, no new concept.
- `ownedIds` semantics changed for endpoint mirrors: it is now `[...probing ids, ...added]` minus `suppressed`, i.e. the mirror's current claim, not an append-only history. Consequence: a removed-then-relisted id is owned again and comes back. Only `suppressed` is sticky, and only an explicit delete writes it (`suppressModels`, called from Remove and Discover).
- Enabling the toggle must seed ownership or nothing predating it can ever be pruned: `markEndpointManaged(providerId, ownedIds)` takes the provider's current model list, and `src/flows/edit.ts` passes `(provider.models).map(modelIdOf)`. The parameter was renamed from `addedIds` because the meaning changed; do not reintroduce a call that omits it.
- `ManagedProvider.ownsList?: boolean` (endpoint-only, absent on 3.3.0-and-earlier entries) drives a one-time adoption in `syncFromEndpoint`: when absent, the stored model list is merged into `ownedIds` and the flag is set. Accepted trade-off, stated to the user: models hand-added *before* the upgrade become mirror-owned and can be pruned; models added afterwards do not.
- Guards that must stay: the empty-listing throw runs before the removal pass, so a broken probe can never wipe the list; the post-await re-read of `managedProvider`/config still precedes any write. Removal now counts in `SyncResult.removed`, so `describeSyncResult` prints `removed N` in both `/model-sync` lines and the boot notice.
- Copy that changed with it: enable confirmation, `settingsSections()` endpoint line, README/README.zh-CN endpoint sections (they previously said "never removes" / "从不删"). Grep for `ever removes`, `additive`, `Removal stays` before editing sync text again.
- Verification (2026-12-18): `npm run check` passes. Throwaway probe against a fake gateway: `ownedIds: [a,b,c]`, listing `[a,b]` → `removed 1`, store `[a,b]`, owned `[a,b]`; hand-added `hand` survived; legacy entry with `ownedIds: [a]` and stored `[a,b,stale]` adopted and pruned `stale` with `ownsList: true`; relisting `stale` re-added it; empty listing threw `/models returned no models` with the store untouched. Real `omp` boot from a scratch `PI_CODING_AGENT_DIR` pruned `stale` and wrote `ownsList`; a follow-up boot with `suppressed: ["b"]` left `[a,b]` alone.

## 2026-12-18 — Probe timeout was the real "endpoint unreachable" (3.3.1)
- Symptom: `Auto-sync on, but the first sync failed: Error: could not read /models: Probe timed out after 4s: https://adaption.nullroute.lol/v1/models (also tried …/models)`, plus `Discovery applied: 0 added, 7 updated, 0 removed` right next to a 4 s timeout for the same host. Both endpoints answered 200 with the stored keys.
- Cause: `model-probe`'s `PROBE_TIMEOUT_MS` defaults to **4000 ms of silence per request** (`node_modules/model-probe/dist/src/types.js`, `timeoutFromEnv() ?? 4000`). adaption measured DNS 4.2 s / TTFB 4.8 s cold and 0.6–10 s warm, so the probe aborted before the listing arrived. Nothing in this repo was at fault.
- Fix: `src/probe-timeout.ts` sets `process.env.MODEL_PROBE_TIMEOUT_MS ??= "15000"` and is the FIRST import in `index.ts`. Order is load-bearing: model-probe reads the variable once at module evaluation, so any import that reaches it earlier (config, flows, ui, registration all do) freezes the default 4 s. A user-set value wins because of `??=`.
- Do not "simplify" that import away or move it below others; a normal import is not hoisted past a side-effecting module, and the failure is silent (`Probe timed out after 4s`) with a working endpoint.
- `model-probe`'s options do not expose a timeout: `MetadataContext`/`ModelMetadataOptions`/`ProbeResult` have no `timeoutMs` (only the internal `http.request` does), so the env var is the only lever. Re-check `metadata.d.ts` before trying to pass one.
- Env accepts 50–120000 only, read at startup; `src/modelsdev-sync.ts` still caps the whole endpoint probe at `AbortSignal.timeout(45_000)`.
- Verification (2026-12-18): `npm run check` passes. A local fake gateway delaying `/models` by 6 s reproduced the exact failure without the fix (`Probe timed out after 4s`) and synced 2 models with it. `index.ts` load left `PROBE_TIMEOUT_MS = 15000`; `MODEL_PROBE_TIMEOUT_MS=3000` overrode it to 3000. A scratch `PI_CODING_AGENT_DIR` boot of real `omp` against `https://adaption.nullroute.lol/v1` synced all 9 models, which the same path could not do before.

## 2026-12-23 — Audit fixes, free-only sync, wizard polish (3.4.0)
- Ctrl+S inside an inline editor commits the field then runs the action whose `key === "s"`; matching the raw key data against a plain-letter key never worked (`matchesKey` needs modifier 0).
- `normalizeStoreIds` tracks rename targets: `custom.foo` + `custom-foo` no longer overwrite; the loser keeps its old id and appears in `skipped`.
- Key store is 0600; `saveModelsConfig` compares the on-disk text with the text last loaded and throws when another session wrote first (callers already catch and notify).
- `src/security.ts` (`sanitizeErrorMessage`, `sanitizeUrl`) is the one place error text is scrubbed before it reaches a toast.
- `resolveApiKeyForProbe` is async now (`promisify(exec)`); every caller awaits it.
- `ManagedProvider.freeOnly` + `setFreeOnly`; `isFree(id, info)` = id has `:free` OR cost known and 0/0. Endpoint `/models` rarely reports cost, so free-only there drops unknown-priced ids — intended.
- `markEndpointManaged(providerId, ownedIds, freeOnly)` — third arg set by the add wizard's Model sync field; settings toggle action `freeonly` toggles it without re-running sync.
- Add wizard: Display name (`provider.name`, shown in inspector) separate from Provider ID (slug). `promptProviderConnection` returns `sync` ("off" | "all" | "free").
- Tests: `test/register.mjs` + `test/loader.mjs` stub `@earendil-works/pi-coding-agent` and fail `@oh-my-pi/*` so config loads outside a host; `PI_CODING_AGENT_DIR` must be set before dynamic import. `npm run check` ends with `node --import ./test/register.mjs --test test/`.
- Gotcha: `npm run check ... | tail` hides the exit code; capture `EXIT=$?` from the full run when verifying.
- `src/presets.ts` was dead (never imported) and is deleted; `AUTO_PROBE_PROFILE`/`GatewayProbeProfile` went with it.

## 2026-12-23 — Review follow-ups + live e2e (3.4.0)
- `isFree` exported for testability; test covers `:free` id vs reported price.
- README is English-only now; `README.zh-CN.md` deleted and removed from `package.json` files.
- omp TUI e2e via tmux: command + settings + free-only toggle verified against live state file.
- Reminder: boot sync of real omp agent dir added 27 models to freepi (real data change).
