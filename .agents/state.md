# State — better-custom

## Goal
The extension loads and runs on pi, pi-bolt and omp from one build, resolving the
host's agent package dynamically and adjusting what it registers per harness.
Providers are maintained either by hand, by a models.dev catalog mirror, or by an
opt-in mirror of the provider's own `/v1/models`.

## Progress
Shipped as **3.4.0**. Tree is clean.
- **3.4.0 (2026-12-23):** repo audit fixes + polish.
  - Ctrl+S in an inline editor now runs the action bound to plain `s` (was matching Ctrl+S against `s`, always no-op).
  - `normalizeStoreIds` skips two legacy ids that map to one bare id (second kept under old id, reported in `skipped`).
  - `custom-providers-auth.json` written with mode `0600` (+ chmod).
  - `saveModelsConfig` refuses to write over a store changed on disk since the last read (text snapshot compare).
  - `src/security.ts`: error text redacts URL queries/creds/Bearer/sk- tokens; applied to all user-visible error toasts.
  - `resolveApiKeyForProbe` async (`exec` promisified) so `!cmd` keys no longer block the TUI.
  - Map-based model lookups in both sync paths and Discover.
  - Test suite started: `test/` with a host stub loader; `npm run check` runs `node --test` (5 tests: store migration, stale-write guard, secret redaction).
  - Dead code removed (~200 lines): `changeProviderApi*`, `promptApiKey/Reasoning/Image/ContextWindow/MaxTokens/ProviderStyle/Endpoint/ProviderId`, `mutateModel`, `describeProviderInline`, `comparisonDetails`, `registeredProviderIds`, `src/presets.ts`. `API_OPTIONS` kept (still used).
  - Free-only sync: `ManagedProvider.freeOnly`; `isFree(id, info)` checks `:free` in id first, zero input+output cost fallback; settings action "Free models only: On/Off"; sync paths skip non-free adds.
  - Add wizard: separate Display name (`provider.name`) and Provider ID (slug); Model sync choice (Off / all / free-only) for custom endpoints via `markEndpointManaged(id, ids, freeOnly)`.
  - Docs: removed stale `developer`-role paragraphs from README/zh.
  - Verified: `npm run check` green (EXIT 0, 5 tests). Live pi-bolt and omp load 3.4.0 clean.
Remote: `origin` = `https://github.com/ryan-c-official/better-custom`. `dumbzombies/better-custom` archived.

- **Standardized on role:system (3.3.5).** `role:"developer"` is a proprietary OpenAI-only quirk
  for o1/o3 reasoning models, not part of any open standard. The correct standard for all custom
  providers is `role:"system"`, which every endpoint accepts. Removed `supportsDeveloperRole`
  entirely: no probe, no store field, no guard, no UI. `buildProviderConfig` no longer takes
  a `developerRole` param and writes no compat block for openai-style providers. Ollama detection
  now keys solely on `supportsReasoningEffort: false` (the actually meaningful flag). All five
  `custom-providers.json` entries had their `compat` block stripped. Relay side to be fixed
  separately to accept and forward `role:"system"` correctly.
  Deleted: `probeDeveloperRole` probe in `add.ts`, `reprobeAndSaveDeveloperRole` in `edit.ts`,
  `isKnownNativeOpenAIEndpoint` in `url.ts`, registration-layer guard in `registration.ts`.
- **Developer-role 3.3.2–3.3.4.** Superseded by 3.3.5.
- **Developer-role relay guard (3.3.2).** `probeDeveloperRole` returns `true` for any endpoint that
  answers with a `choices` array — including relay/gateway endpoints that fold `developer→system`
  before forwarding. This caused `compat.supportsDeveloperRole: true` to be written for freepi and
  similar relays, making pi-ai send advisor prompts as `role:"developer"`. The relay's pre-1.13.0
  version-gate bug (silently dropped system prompt) exposed the problem. Fix: after the probe
  returns `true`, check `isKnownNativeOpenAIEndpoint(baseUrl)` (new export in `src/url.ts`). For
  any host that is not `api.openai.com` or `*.openai.azure.com`, write `false` instead. Same guard
  applied in both `src/flows/add.ts` (add wizard) and `src/flows/edit.ts` (detect action). The
  detect action also shows a UI notification explaining the coercion and how to enable manually.
  Existing `freepi` provider entry in `custom-providers.json` patched (`true` → `false`).

- **Probe timeout raised (3.3.1).** `src/probe-timeout.ts` sets `MODEL_PROBE_TIMEOUT_MS ??= "15000"`
  as the first import in `index.ts` so slow gateways (adaption: DNS 4+ s cold) don't time out.

- **Endpoint sync now removes delisted models (3.3.0).** `syncFromEndpoint`
  splices models that the mirror owns (`ownedIds`) but `/models` no longer
  lists, so a stored list cannot accumulate stale rows. Hand-added models were
  never owned and stay. Removal is not sticky: if the gateway lists the id
  again, the next sync re-adds it; only `suppressed` (set by an explicit user
  delete) is permanent. `ownedIds` is now the listing minus suppressed, not a
  monotonically growing history.
- **Enabling the toggle seeds ownership.** Settings → **Auto-sync from
  /v1/models** calls `markEndpointManaged(providerId, storedIds)` with the
  provider's current model list, so models that vanish after enabling are
  pruned. `markEndpointManaged` also writes `ownsList: true`.
- **Legacy endpoint entries adopt once.** `ManagedProvider.ownsList` is absent on
  entries written before 3.3.0; the first endpoint sync then takes the whole
  stored list as owned and sets the flag. Consequence: models hand-added before
  the upgrade become mirror-owned and can be pruned — accepted, since the user
  asked for stale removal.
- **Endpoint model sync** (3.1.0, still true otherwise). Each session start
  fetches the gateway's `/models` (model-probe adapts the mount path), refreshes
  metadata for what it lists, and prunes what it stopped listing. Empty or
  failed fetches are still no-ops (empty throws, boot swallows); the probe is
  capped at 45 s.
- **`/model-sync`** re-runs the sync immediately for providers with auto-sync on
  (catalog mirrors and endpoint mirrors); static providers are refused with a
  pointer to Discover. Arguments: none or `all`, or specific ids; argument
  completion offers the ids. Reports one line per provider — what changed
  (now including `removed N`), `up to date`, or the error. Calls
  `refreshRegistrations()` afterwards.
- **Loud vs quiet sync.** `syncManaged(providerIds?)` returns `SyncOutcome[]`
  (`{ providerId; result?; error? }`) and is the loud twin of `syncAllManaged()`
  (the boot hook still swallows everything). Sync sources throw on empty
  catalog / missing baseUrl / failed probe / empty `/models`; they still return
  null for a vanished provider or a mirror whose state changed mid-run.
- **Sync state shape.** `custom-provider-sync.json` entries carry
  `source: "models.dev" | "endpoint"` (absent = models.dev), optional
  `modelsDevProviderId` (catalog-only), `ownedIds`, `suppressed`, and
  `ownsList` (endpoint-only). `syncProvider` dispatches to
  `syncFromEndpoint` / `syncFromCatalog`; `managedSourceLabel` is the only
  renderer of a mirror's origin.
- **`providerStyleOf` lives in `src/model-entry.ts`** (was `flows/shared.ts`), so
  `modelsdev-sync.ts` can read the `ollama` style without closing the import
  cycle through `shared.ts`.
- **UI copy is source-aware.** `settingsSections()` in `src/flows/edit.ts` owns
  the "Model list" line for catalog / endpoint / static (the endpoint line now
  says delisted models are removed and that the list at enable time belongs to
  the mirror); the enable confirmation says the same; the provider list tag is
  `sync` vs `static`, with a `Model sync` detail section and `Model sync — …`
  boot notification.
- **Workbench navigation.** Lists wrap at both ends; the action bar is reached
  with `Tab` or `Ctrl+K` only. The action cursor follows `WorkbenchState.actionId`
  instead of an index. Hints are ranked, width-aware segments (`hintText()`),
  and each context owns its own hint down to a ~10-column drawer.
- **Docs.** README / README.zh-CN cover the auto-sync toggle, the removing
  semantics plus legacy adoption, the `custom-provider-sync.json` fields (incl.
  `ownsList`), the `#### Manual sync` subsection for `/model-sync`, and the
  corrected keyboard table.

Verified (2026-12-18): `npm run check` passes. A throwaway probe (since
removed) run against a local fake gateway proved prune of a delisted id,
survival of a hand-added model, one-time adoption of a legacy `ownedIds`-only
entry, re-add when the gateway lists the id again, and an empty listing still
throwing without touching models. A scratch `PI_CODING_AGENT_DIR` boot of real
`omp` pruned `stale` from a legacy endpoint entry and set `ownsList`; a second
boot with `suppressed: ["b"]` left the list unchanged. `omp plugin list` reports
`better-custom-provider@3.3.0`.

## Blockers
None.

## Next actions
- Pin omp's `ThinkingConfig` shape from live docs, then map `thinkingLevelMap` to it
  under the `HOST_IS_OMP` branch in `src/registration.ts` so omp gets effort ceilings too.
- Not measured: whether `Tab`-only users reach the action bar as easily as
  `Ctrl+K` users on a phone keyboard. Needs a human on a real device; not blocking.
- Reminder for any future bump: re-run `omp plugin install <path>` after editing
  `package.json`, or `omp-plugins.lock.json` keeps reporting the previous version.
- Remotes: `origin` is `ryan-c-official/better-custom`; `git push origin main` works.


## 2026-12-23 — 3.4.0 review fixes, docs, live e2e
- Follow-up commits: `939e1e6` (free-only tests, README for new wizard fields, hoisted key resolution), `a592984` (English-only README; `README.zh-CN.md` deleted).
- `export const isFree(id, info)` is tested in `test/free.test.ts` (4 cases: `:free` beats price, zero price fallback, priced, unknown).
- Live e2e in real omp TUI (tmux): `/custom-provider` list renders `sync` tags; freepi workspace opens; Settings shows "Model sync" line and "Free models only: Off"; toggle On wrote `freeOnly: true` to `custom-provider-sync.json`, toggle Off wrote `false`. Boot sync added 27 real models to freepi.
- Not live-driven: add wizard's Display name / Model sync fields, `/model-sync`.
- `npm run check` EXIT 0 (9 tests). omp + pi-bolt reinstalled from repo path at 3.4.0.
