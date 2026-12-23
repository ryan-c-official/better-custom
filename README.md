# better-custom

[中文文档](README.zh-CN.md)

Add, edit and delete custom LLM providers in omp (oh-my-pi) without
hand-editing config files. One command — `/custom-provider` — gives you the
provider list, the model list, and everything omp needs to know about each
model (context window, output cap, image input, reasoning, prices).

## Install

```bash
omp plugin install npm:better-custom-provider                       # from npm
omp plugin install https://github.com/real-wudaoshi/better-custom   # from GitHub
omp plugin link /path/to/better-custom                              # local checkout
```

Use `omp plugin install` rather than copying the folder into
`~/.omp/agent/extensions/`: it runs `npm install` for the runtime dependencies.
`omp plugin link` registers a local checkout in place.

The same package loads under **pi**, **pi-bolt** and **omp**. Each host exposes
its agent API under a different scope (`@earendil-works/pi-coding-agent`,
`@oh-my-pi/pi-coding-agent`, `@mariozechner/pi-coding-agent`), so `src/host.ts`
tries those scopes in order and keeps the first one that loads. The store then
lands in that host's own agent directory (`~/.pi/agent/` for pi and pi-bolt,
`~/.omp/agent/` for omp); set `PI_CODING_AGENT_DIR` to share one store.

> **Since 2.0 the storage is separate.** Custom providers no longer live in
> `models.json`; they are kept in the extension's own files and injected into
> omp with `pi.registerProvider()` at load time. Entries an older pi version
> wrote into `models.json` can be moved over in one step from the
> `/custom-provider` menu.

## Quick start

Run `/custom-provider` in omp. The provider browser opens a model **workspace**,
not an action menu. Wide terminals show a searchable list on the left and a
structured inspector on the right; narrow terminals switch between those panes.
All pages open as a full-width bottom drawer in omp's input area, not centered
or floating windows. Lists, settings, text inputs and confirmations share the
same height at a given terminal size: at least 20 lines when space permits,
shrinking on small terminals. Switching pages keeps the lower edge fixed.

### Add a provider

Choose **+ Add provider** (or press `a`), then:

- **From models.dev catalog** — pick a provider, then use the two-step wizard.
  Its model list comes from the catalog and re-syncs at every omp start.
- **Custom endpoint** — step **1/2 Connection** edits endpoint, protocol,
  display name, provider ID, model sync choice (off / all / free-only) and key
  inline. **Next: add models** opens step **2/2 Models**, with **Discover**,
  **Add by ID**, and **Back**. Space checks models, Right customizes metadata,
  and Enter creates the provider. **Back** returns to connection settings while
  preserving the key, checked models and custom metadata. Nothing is saved until
  the model step is confirmed. Discovery failures stay on that page, so you can
  retry, add IDs or go Back without restarting.

A custom-endpoint provider can also track its own endpoint instead of a catalog:
pick **Model sync** in step 1, or enable/disable it later in Settings. Settings
also has **Free models only**: sync then keeps only ids with `:free` in the name,
or a known zero price.

Keys may be pasted, referenced as `$ENV_VAR`, supplied by `!command`, or left
empty for keyless endpoints. A saved provider opens directly into its workspace.
Manual add is one form: model ID(s), context, output limit, images and reasoning
are visible and editable together. Auto values are filled from rules/defaults;
manual edits survive ID changes. Press **Add / Ctrl+S** once to create the model.
Comma- or space-separated IDs still work: Auto stays per-model, while explicit
metadata overrides apply to the whole batch. There is no second selection page.

### Browse, edit, select

The initial provider browser's right-hand connection fields are editable too:
endpoint, API and key save directly on confirmation.
Keys stay masked; leaving the key input blank keeps the saved key.

The normal model workspace is a single-selection browser, **without checkboxes**.
The list shows model names; the inspector holds the metadata, avoiding duplicate
summaries and repeated help text. **Add**, **Discover**, **Refresh**, **Overrides**,
**Settings** and **Remove** are directly visible. **Save / Discard** appear when
there are unsaved edits; buttons wrap instead of being hidden on narrow terminals.

| Key | Action |
| --- | --- |
| Type in the list | Filter models |
| `↑↓`, `PgUp/PgDn`, `Home/End` | Browse the list (wraps at either end) or navigate inspector fields |
| `→` on a model | Inspect/edit without changing selection |
| `Enter` in a selection list | Confirm checked models; never toggle a row |
| `Enter` on an editable field | Edit directly in the inspector, without another popup |
| `Tab` / `Shift+Tab` | Move the focus list → inspector → action bar, or jump straight there with `Ctrl+K` |
| `Esc` | Cancel the current field edit; otherwise return to the list, clear its filter, then go back |

The hint line under the action bar is width-aware: on a narrow terminal it keeps
the keys you need to get unstuck (`Esc`, `Enter`, `Tab actions`, `/ filter`) and
drops the rest rather than truncating them mid-word.

Context/output limits accept `128000`, `128K` and `1M`. Empty input restores the
displayed source default. Choices mark their default value with its source;
other values are labelled `custom`. Use Space or arrows to change a choice and
Enter to accept it; Esc cancels. **Save / Ctrl+S** writes model-workspace drafts.
Leaving with unsaved edits offers save, discard or keep editing.

Catalog/discovery selections and model removal use checkboxes:
**Space** toggles the current row, **Ctrl+A** toggles all selectable filtered rows,
and **Enter confirms**. The add/discover model step also lists the actions
**Select all** (`a`, toggles) and **Select free (cost 0)** (`f`), which add
every selectable model, or every selectable model with input and output price
`0`, to the selection. **Right** opens details/customization; Ctrl+S remains an
optional confirmation shortcut. Nothing is submitted with an empty selection.
A hidden-selection count appears when checked models are outside the filter.

Direct shortcuts are bare letters, and only while the list has focus and is not
filtering: `a` add, `r` rename (provider list) or discover (models), `c` check
models, `f` refresh metadata, `o` model overrides, `e` provider settings and
`x` remove models (`d` discovers on the provider workspace).
Provider connection changes save immediately. In Remove, nothing is prechecked:
Space chooses models and Enter commits the removals. Deleting an entire provider
is the action bar's **Remove provider** (`x` on the provider list, before
entering a provider), or **Delete provider** in Settings; both ask for a
confirmation that shows the endpoint and model count.

**Rename provider** (`r` on the provider list, or Settings → Rename) changes
only the id. The name you type is slugified, so the provider keeps its endpoint,
API flavor, models, stored key and models.dev mirror. A model pinned to the old
id must be reselected via `/model`.

**Refresh (`f`)** is fully automatic: catalog mirrors use the same configured
models.dev table as background sync; custom endpoints use gateway metadata and
automatic catalog matching by endpoint/model ID. Reliable changes are saved
without source/site pickers or an extra confirmation. Missing fields keep their
stored values; guesses never overwrite them. Only the selected model is touched,
and unsaved draft edits are preserved.

Refresh updates each field in this order: gateway or exact catalog data, saved
value, inferred value, then unknown. It preserves explicit custom edits.

Metadata is grouped into limits, capabilities and prices. Fresh fields retain
individual source labels (`gateway`, `models.dev`, `rule / ID hint`, `default`).
Defaults are guesses, not measured capabilities. Unknown prices are not free.
Price editors in Add, Discover and the saved-model inspector expose input,
output, cache-read and cache-write rates in **USD per 1M tokens**. Explicit `0`
means free; blank restores that rate's default. For custom pricing, input and
output must both be configured; optional cache rates default to `0`. Invalid or
negative rates stay inline and cannot be saved. The inspector only shows source
labels that were actually recorded in the store. Header values and full API keys are
never shown in inspectors.

### Review discovery

Discovery uses the same checkbox rules, on one screen: check a **new** model to
add it, or a **changed** model to update the displayed metadata differences.
Enter commits the checked changes in one write, without another review wizard.
Right opens inline context/output/image/reasoning editing. Empty numeric input
restores the default; default choices carry their source and overrides show
`custom`. Editing a model checks it automatically. Even unchanged models can be
customized; **not returned** models remain read-only and retained.
Discovery never deletes models; use **Remove** for explicit removal.

**Check models (`c`)** sends one real chat request per listed model with a
tiny token cap (`max_tokens: 1`, retried as `max_completion_tokens: 16` when the
gateway refuses `max_tokens`). Each row keeps its verdict: a model that answers
is selected, one that answers 401/403 (`no access`), 402 (`insufficient
credits`), 429 (`rate limited`), an error envelope inside a 200, or is
unreachable is deselected and tagged with the reason. Connect, Apply/Create
then saves only the checked models. Available on the provider wizard's model
step and on Discover, so a long catalog can be filtered to what actually works
before anything is written.

## What gets filled in for you

Each model field is resolved from the best source available, highest first:

1. **The gateway itself** — LiteLLM `/model/info`, New API public catalogs,
   OpenAI `GET /models/{id}`, inline `/models` metadata, Gemini, Ollama.
2. **models.dev** — exact per-model catalog entries (tagged `[models.dev]`).
3. **Local rules** — a built-in known-model table (OpenAI, Anthropic, DeepSeek,
   Qwen, Kimi, GLM, Gemini, ...), tagged `[local rules]`. Relay-decorated ids
   like `bailian/deepseek-v4-pro` still match. Extend it with
   `~/.model-probe-rules.json` (see [model-probe](https://github.com/real-wudaoshi/model-probe#custom-rules)).
4. **Protocol defaults** — fallback limits when nothing else knows them,
   explicitly labeled `default` (a guess) in discovery inspectors.

Prices come from the gateway, models.dev, or explicit user settings. A
normalized model ID can supply reference rates and reasoning effort levels.
The inspector labels each borrowed field with `infer`, the matched model and
the catalog provider. omp uses the rates for session cost estimates. Catalog
prices may differ from gateway billing and can be edited.

## Keys and /login

The first key saved in the wizard stays in the extension's own store
(`custom-providers-auth.json`). To pool several keys for the same provider,
run `/login` in omp, pick the provider by its display name, and paste a key —
repeat per key. omp keeps those keys in its own credential store (agent.db) and
rotates/load-balances them natively.

## Where providers are stored

The extension keeps its own files in omp's agent directory (`~/.omp/agent/`) and
never writes `models.json` / `auth.json`. At load time every stored provider is
injected into omp with `pi.registerProvider()`, so it shows up in `/model` and
`/login` exactly like a native one while the storage stays separate.

| File | Contents |
| --- | --- |
| `custom-providers.json` | This extension's providers: `baseUrl`, `api`, `compat`, and the model list with each model's metadata. |
| `custom-providers-auth.json` | Their API keys, keyed by provider id. Deleting a provider removes its entry; renaming moves it. |
| `custom-provider-sync.json` | Which providers mirror models.dev or their own `/v1/models` endpoint (the `source` field says which), which model ids each mirror owns, and which the user suppressed. Only bookkeeping. |

A provider id is exactly the name you type, and `/model`, `/login` and model
references all use that same string (`foo/model`, not `custom.foo/model`). A
slash can never be part of it: omp parses `provider/model` at the first slash,
so a slash inside a provider id would make the provider unreferenceable. Ids
saved by older versions with a `custom.` or `custom-` marker are renamed once at
load; if the bare name already exists the old entry is left in place and a
warning names it.

Providers added from the models.dev catalog keep mirroring it: at every omp
start (in the background, never blocking startup) new catalog models are added,
metadata and prices are refreshed, and models the catalog dropped are removed.
Models you deselected or deleted are never re-added, and hand-added models are
left alone. Delete a provider's entry from `custom-provider-sync.json` (or the
whole file) to freeze it into a plain static provider.

A custom endpoint can be mirrored the same way, from its own model list instead
of a catalog. Turn it on with Settings → **Auto-sync from /v1/models**; at every
omp start the extension fetches `GET /models` (adapting between the server root
and `/v1`), adds ids that are missing, refreshes metadata for the models it
lists, and removes models the endpoint no longer lists. That keeps the stored
list matching the gateway instead of accumulating stale entries. Enabling the
toggle hands the provider's current model list to the mirror, so models that
disappear from `/models` from then on are removed; models you add by hand
*after* enabling are not mirror-owned and stay. Models you delete explicitly
while auto-sync is on are remembered and never re-added, an empty or failed
fetch changes nothing, and **Stop auto-sync** turns the mirror off and freezes
the list as it stands. A model removed because the endpoint delisted it is not
sticky: if the gateway lists it again, the next sync adds it back. An endpoint
mirror enabled by an older version adopts the stored list on its first sync with
this one, so rows that predate the toggle can be pruned too.

#### Manual sync

Run `/model-sync` to re-run the sync now instead of waiting for the next session
start. It covers only providers with auto-sync on (catalog mirrors and
endpoints with **Auto-sync from /v1/models**); static providers are left
untouched and keep using the reviewed **Discover** action. No argument syncs
every auto-synced provider, or pass provider ids — `all` is accepted explicitly
— and completion offers those ids. Each provider gets its own line: the change
(`added 2, updated 1`), `up to date`, or the reason it failed (unreachable
endpoint, empty listing, catalog unavailable); unlike the silent background
sync at session start, failures are reported loudly. Every changed provider is
re-registered, so `/model` sees the new list immediately.

### Coming from an older version

Versions before 2.0 wrote into pi's `models.json` and `auth.json`. If entries
are still there, `/custom-provider` shows an **Import legacy (N)**
action: pick what to move, and those providers (plus their keys)
are copied into the extension's own store under their `custom-` names and
removed from pi's files. Anything you didn't pick stays untouched.

`models-store.json` is omp's own cache for built-in providers — custom models do
not belong there and this extension never writes to it.

## Things to know

- **Offline is fine.** Probing, catalog lookups and the background sync all
  fail soft — you can add models by hand with no network at all.
- **Slow gateways.** model-probe aborts a request after 4 s of silence, which a
  cold DNS lookup or a queued upstream can exceed even though the endpoint
  answers. The extension raises that budget to 15 s at load; set
  `MODEL_PROBE_TIMEOUT_MS` before starting omp to pick another value (it must be
  50–120000 and is read only at startup).
- **Keys are write-only.** Stored keys are never read back into a prompt.
- **Changing files by hand is safe.** Edit `custom-providers.json` and run
  `/reload`: the extension re-registers everything from the store.

## Development

Plain TypeScript loaded directly by omp — no build step. Probing lives in the
separate [model-probe](https://github.com/real-wudaoshi/model-probe) package.

```bash
npm run check   # syntax-check every source file
```

See [model-probe](https://github.com/real-wudaoshi/model-probe) for the probing
layer itself (usable as a CLI: `model-probe https://your-gateway/v1`).

## License

MIT
