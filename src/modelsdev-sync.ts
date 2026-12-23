// Auto-update for providers whose model list is mirrored from elsewhere.
//
//   models.dev catalog — the "Add provider → From models.dev catalog" path.
//   The catalog is the source of truth: a sync adds models published since the
//   last run, refreshes the metadata fields the catalog carries (context /
//   max-out / image / reasoning / cost), and drops models the catalog no
//   longer lists.
//
//   endpoint — the provider's own GET /v1/models (model-probe adapts the path
//   to wherever /models is actually mounted), probed at session start. The
//   listing is authoritative for the ids the mirror owns: it adds what the
//   gateway now lists, refreshes metadata, and removes owned ids the gateway
//   stopped listing, so a delisted model cannot linger forever. Hand-added
//   models are never touched. A removal here is not sticky: if the gateway
//   lists the id again, the next sync adds it back (only `suppressed` is
//   permanent, and that is set by an explicit user deletion). Entries written
//   before removal existed adopt the stored list on their first sync
//   (`ownsList`), otherwise rows that predate the toggle could never be pruned.
//
// Two sets of ids keep both sources safe:
//
//   ownedIds   — model ids the mirror added for this provider. A sync removes
//                these when the source stops listing them; hand-added models
//                were never owned, so they survive.
//   suppressed — ids the user deselected when adding the provider, or deleted
//                afterwards. Never re-added, so a sync can't resurrect a model
//                the user got rid of.
//
// State lives in custom-provider-sync.json next to custom-providers.json; the
// models themselves stay in custom-providers.json, so nothing here is needed
// to make a provider work.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fetchModelMetadata } from "model-probe";
import type { MetadataBatchResult, ModelProbeInfo } from "model-probe";
import { apiKeyFromProvider, resolveApiKeyForProbe } from "./api-key.ts";
import { AGENT_DIR, loadModelsConfig, saveModelsConfig } from "./config.ts";
import { applyModelMetadata, buildModelEntry, modelIdOf, modelOptionsFromProbe, providerStyleOf } from "./model-entry.ts";
import { sanitizeErrorMessage } from "./security.ts";

export const SYNC_STATE_PATH = join(AGENT_DIR, "custom-provider-sync.json");

export type ManagedProvider = {
	/** Which list this provider mirrors. Absent on legacy entries, which were all catalog mirrors. */
	source?: "models.dev" | "endpoint";
	/** models.dev catalog provider id this provider mirrors (source "models.dev" only). */
	modelsDevProviderId?: string;
	/** Ids a sync added for this provider. Either path removes these when its source stops listing them. */
	ownedIds: string[];
	/** Ids the user removed on purpose; never re-added. */
	suppressed: string[];
	/**
	 * Endpoint mirrors only. Absent on entries written before endpoint sync
	 * removed anything; those owned just the ids they had added, so stale rows
	 * from before the toggle could never be pruned. Read as "not yet adopted":
	 * the next endpoint sync takes the stored list as owned and writes this.
	 */
	ownsList?: boolean;
	/** Sync only adds models whose price is known and zero in both directions. */
	freeOnly?: boolean;
};

// `:free` in the id wins first: many gateways report a price for free models.
// Zero price is only the fallback when the id says nothing.
export const isFree = (id: string, info: ModelProbeInfo | undefined) =>
	id.toLowerCase().includes(":free") || (info?.cost !== undefined && info.cost.input === 0 && info.cost.output === 0);

type SyncState = { autoUpdate?: Record<string, ManagedProvider> };

export function loadSyncState(): SyncState {
	try {
		if (!existsSync(SYNC_STATE_PATH)) return {};
		const raw = readFileSync(SYNC_STATE_PATH, "utf8").trim();
		if (!raw) return {};
		const parsed = JSON.parse(raw);
		return parsed && typeof parsed === "object" ? (parsed as SyncState) : {};
	} catch {
		return {};
	}
}

function saveSyncState(state: SyncState): void {
	// The agent dir may not exist yet when PI_CODING_AGENT_DIR points somewhere
	// fresh; without this the first markManaged fails after the provider saved.
	mkdirSync(dirname(SYNC_STATE_PATH), { recursive: true });
	writeFileSync(SYNC_STATE_PATH, `${JSON.stringify(state, null, "\t")}\n`, "utf8");
}

export function managedProvider(providerId: string): ManagedProvider | undefined {
	return loadSyncState().autoUpdate?.[providerId];
}

export function managedProviderIds(): string[] {
	return Object.keys(loadSyncState().autoUpdate ?? {}).sort();
}

// Start mirroring a catalog provider. `selectedIds` is what the user kept in
// the picker (those become the mirror's own models); every other catalog id is
// recorded as suppressed so a later sync won't add what they deselected.
export function markManaged(
	providerId: string,
	modelsDevProviderId: string,
	selectedIds: string[],
	catalogIds: string[],
): void {
	const state = loadSyncState();
	state.autoUpdate ||= {};
	const selected = new Set(selectedIds);
	const catalog = new Set(catalogIds);
	state.autoUpdate[providerId] = {
		source: "models.dev",
		modelsDevProviderId,
		ownedIds: [...selected].filter((id) => catalog.has(id)),
		suppressed: [...catalog].filter((id) => !selected.has(id)),
	};
	saveSyncState(state);
}

// Start mirroring a provider's own /models endpoint. Replaces any previous
// entry: a provider is mirrored from one source at a time, and carrying a
// stale modelsDevProviderId into an endpoint entry would let the catalog path
// act on it.
//
// `ownedIds` is the model list the provider has right now. Enabling the mirror
// means the endpoint becomes the source of truth, so the stored list is handed
// to it: ids the endpoint stops listing get removed instead of lingering as
// stale rows. Callers that enable without a stored list pass nothing.
export function markEndpointManaged(providerId: string, ownedIds: string[] = [], freeOnly = false): void {
	const state = loadSyncState();
	state.autoUpdate ||= {};
	state.autoUpdate[providerId] = { source: "endpoint", ownedIds: [...new Set(ownedIds)], suppressed: [], ownsList: true, ...(freeOnly ? { freeOnly: true } : {}) };
	saveSyncState(state);
}

export function managedSourceLabel(managed: ManagedProvider): string {
	if (managed.source === "endpoint") return "/v1/models";
	const id = managed.modelsDevProviderId?.trim();
	return id ? `models.dev/${id}` : "models.dev";
}

export function setFreeOnly(providerId: string, freeOnly: boolean): void {
	const state = loadSyncState();
	const managed = state.autoUpdate?.[providerId];
	if (!managed) return;
	managed.freeOnly = freeOnly;
	saveSyncState(state);
}

export function unmarkManaged(providerId: string): void {
	const state = loadSyncState();
	if (!state.autoUpdate?.[providerId]) return;
	delete state.autoUpdate[providerId];
	saveSyncState(state);
}

export function renameManaged(oldId: string, newId: string): void {
	const state = loadSyncState();
	const managed = state.autoUpdate?.[oldId];
	if (!managed) return;
	delete state.autoUpdate![oldId];
	state.autoUpdate![newId] = managed;
	saveSyncState(state);
}

// Remember models the user deleted from a mirrored provider so the next sync
// doesn't bring them back. No-op for providers without auto-update.
export function suppressModels(providerId: string, modelIds: string[]): void {
	const state = loadSyncState();
	const managed = state.autoUpdate?.[providerId];
	if (!managed) return;
	const drop = new Set(modelIds);
	managed.ownedIds = managed.ownedIds.filter((id) => !drop.has(id));
	managed.suppressed = [...new Set([...managed.suppressed, ...modelIds])];
	saveSyncState(state);
}

export type SyncResult = { added: number; updated: number; removed: number };

// One provider's sync. Returns null when the provider isn't mirrored (or has
// disappeared). Both source paths throw when they cannot read a usable listing
// (catalog unreachable/empty, gateway unreachable/no baseUrl/empty): the boot
// hook swallows every failure, so only a manual run needs them to surface.
export async function syncProvider(providerId: string): Promise<SyncResult | null> {
	const managed = managedProvider(providerId);
	if (!managed) return null;
	// Entries written before `source` existed were all catalog mirrors.
	if (managed.source === "endpoint") return syncFromEndpoint(providerId);
	// A catalog mirror with no provider id has nothing to fetch; bailing beats
	// asking for an empty catalog, which the removal pass would read as truth.
	if (!managed.modelsDevProviderId) return null;
	return syncFromCatalog(providerId, managed, managed.modelsDevProviderId);
}

// Catalog mirror: authoritative for membership, so it adds, refreshes AND
// removes.
async function syncFromCatalog(providerId: string, managed: ManagedProvider, catalogProviderId: string): Promise<SyncResult | null> {
	// Only sync against the live catalog (or this machine's own recent copy of
	// it). Offline, the catalog falls back to a published snapshot that can be
	// months older than the store — syncing against that would delete models
	// released since, and resurrect ones the user never chose. Throws instead,
	// which callers treat as "try again next session".
	const { infoById: catalog } = await fetchModelMetadata([], { catalogProviderId, requireLiveCatalog: true });
	// An empty catalog is a broken lookup, not a provider with no models.
	// Without this guard the removal pass would wipe every mirrored model.
	// Throwing (rather than returning null) lets a manual run explain itself;
	// the boot hook swallows it.
	if (!catalog.size) throw new Error("models.dev returned an empty catalog");
	// Re-read after the network round-trip: the user may have suppressed models
	// or deleted the provider while the catalog was in flight, and writing the
	// pre-fetch copy back would resurrect every suppression made meanwhile.
	const freshManaged = managedProvider(providerId);
	if (!freshManaged || freshManaged.modelsDevProviderId !== managed.modelsDevProviderId) return null;
	const config = loadModelsConfig();
	const provider = config.providers?.[providerId];
	if (!provider) {
		unmarkManaged(providerId);
		return null;
	}

	const suppressed = new Set(freshManaged.suppressed);
	const owned = new Set(freshManaged.ownedIds);
	const models: unknown[] = Array.isArray(provider.models) ? provider.models : [];
	const result: SyncResult = { added: 0, updated: 0, removed: 0 };

	// Remove mirrored models the catalog dropped; hand-added ones are untouched
	// because they were never in ownedIds.
	for (let i = models.length - 1; i >= 0; i--) {
		const id = modelIdOf(models[i]);
		if (!id) continue;
		if (owned.has(id) && !catalog.has(id)) {
			models.splice(i, 1);
			result.removed++;
		}
	}

	const indexById = new Map<string, number>();
	models.forEach((m, i) => { const id = modelIdOf(m); if (id) indexById.set(id, i); });
	for (const [id, info] of catalog) {
		if (suppressed.has(id)) continue;
		if (freshManaged.freeOnly && !isFree(id, info)) continue;
		const index = indexById.get(id);
		if (index === undefined) {
			// Same defaults as the add-from-catalog flow: thinking models get the
			// top reasoning ceiling, image input follows the catalog.
			indexById.set(id, models.length);
			models.push(buildModelEntry(id, modelOptionsFromProbe(info, { reasoning: "xhigh", image: true })));
			result.added++;
			continue;
		}
		const entry = typeof models[index] === "string" ? { id } : models[index];
		if (applyModelMetadata(entry, info)) {
			models[index] = entry;
			result.updated++;
		}
	}

	provider.models = models;
	// The mirror now owns exactly the catalog ids the user hasn't suppressed.
	freshManaged.ownedIds = [...catalog.keys()].filter((id) => !suppressed.has(id));
	// Config first, then state: a failed config write must not leave the state
	// claiming ids the store never received.
	if (result.added > 0 || result.updated > 0 || result.removed > 0) saveModelsConfig(config);
	const freshState = loadSyncState();
	freshState.autoUpdate ||= {};
	freshState.autoUpdate[providerId] = freshManaged;
	saveSyncState(freshState);
	return result;
}

// Endpoint mirror: the gateway's own /models listing. Authoritative for the
// ids this mirror owns — it adds, refreshes and removes. See the header.
async function syncFromEndpoint(providerId: string): Promise<SyncResult | null> {
	const config = loadModelsConfig();
	const provider = config.providers?.[providerId];
	if (!provider) {
		unmarkManaged(providerId);
		return null;
	}
	// model-probe normalizes the base URL and adapts the listing path, but it
	// still needs one to probe.
	const baseUrl = typeof provider.baseUrl === "string" ? provider.baseUrl.trim() : "";
	// Throws instead of returning null: the boot hook swallows it, but a manual
	// run must be able to say why nothing synced.
	if (!baseUrl) throw new Error("no baseUrl to read /models from");

	const key = apiKeyFromProvider(providerId, provider);
	const apiKey = await resolveApiKeyForProbe(key.mode, key.value);
	const ollama = providerStyleOf(provider) === "ollama";

	// A many-model gateway can take a while to enumerate; cap the whole probe so
	// a startup sync can't hang the session. model-probe already bounds each
	// individual request.
	let probedIds: string[];
	let probedInfo: MetadataBatchResult["infoById"];
	try {
		const probed = await fetchModelMetadata([], {
			baseUrl,
			api: typeof provider.api === "string" ? provider.api : undefined,
			apiKey,
			ollama,
			signal: AbortSignal.timeout(45_000),
		});
		probedIds = probed.ids;
		probedInfo = probed.infoById;
	} catch (error) {
		// Aborted or unreachable — same contract as the catalog path: throw so a
		// manual run can report it, while the boot hook swallows it and tries
		// again next session.
		throw new Error(`could not read /models: ${sanitizeErrorMessage(error)}`);
	}

	// Re-read after the network round-trip for the same reason the catalog path
	// does: the user may have turned auto-update off, switched source, or
	// suppressed models while the probe was in flight.
	const freshManaged = managedProvider(providerId);
	if (!freshManaged || freshManaged.source !== "endpoint") return null;
	// An empty listing is a probe that returned nothing useful (wrong path, key
	// without access), not a gateway with zero models. Throw so a manual run
	// can report it; boot swallows it.
	if (probedIds.length === 0) throw new Error("/models returned no models");
	// The provider itself may have been deleted or edited meanwhile, so write
	// into the current store rather than the snapshot we probed with.
	const freshConfig = loadModelsConfig();
	const freshProvider = freshConfig.providers?.[providerId];
	if (!freshProvider) {
		unmarkManaged(providerId);
		return null;
	}

	const suppressed = new Set(freshManaged.suppressed);
	const models: unknown[] = Array.isArray(freshProvider.models) ? freshProvider.models : [];
	// Entries written before endpoint sync removed anything owned only the ids
	// they had added, so a model that was already stored when the toggle was
	// turned on could never be pruned. Adopt the stored list once: from here on
	// the endpoint is the source of truth and its delistings are honoured.
	if (!freshManaged.ownsList) {
		freshManaged.ownedIds = [...new Set([...freshManaged.ownedIds, ...models.map(modelIdOf).filter(Boolean)])];
		freshManaged.ownsList = true;
	}
	const owned = new Set(freshManaged.ownedIds);
	const listed = new Set(probedIds);
	const result: SyncResult = { added: 0, updated: 0, removed: 0 };

	// Remove owned models the gateway stopped listing. Hand-added models were
	// never owned, so they stay. A model the user deleted explicitly is already
	// in `suppressed` and out of `owned`, so this can't touch it.
	for (let i = models.length - 1; i >= 0; i--) {
		const id = modelIdOf(models[i]);
		if (!id || !owned.has(id) || listed.has(id) || suppressed.has(id)) continue;
		models.splice(i, 1);
		result.removed++;
	}

	const indexById = new Map<string, number>();
	models.forEach((m, i) => { const id = modelIdOf(m); if (id) indexById.set(id, i); });
	for (const id of probedIds) {
		if (suppressed.has(id)) continue;
		const info = probedInfo.get(id);
		if (freshManaged.freeOnly && !isFree(id, info)) continue;
		const index = indexById.get(id);
		if (index === undefined) {
			// Image input is off by default here: a gateway's /models rarely says,
			// and claiming image support for a text model makes pi send parts the
			// provider rejects.
			indexById.set(id, models.length);
			models.push(buildModelEntry(id, modelOptionsFromProbe(info, { reasoning: "xhigh", image: false })));
			result.added++;
			continue;
		}
		if (!info) continue;
		const entry = typeof models[index] === "string" ? { id } : models[index];
		if (applyModelMetadata(entry, info)) {
			models[index] = entry;
			result.updated++;
		}
	}

	freshProvider.models = models;
	// The endpoint is now the source of truth for what this mirror owns: exactly
	// the ids it lists minus what the user suppressed. Ids that vanish keep
	// nothing behind, so a later listing of the same id adds it back.
	freshManaged.ownedIds = [...new Set(probedIds)].filter((id) => !suppressed.has(id));
	// Config first, then state: a failed config write must not leave the state
	// claiming ids the store never received.
	if (result.added > 0 || result.updated > 0 || result.removed > 0) saveModelsConfig(freshConfig);
	const freshState = loadSyncState();
	freshState.autoUpdate ||= {};
	freshState.autoUpdate[providerId] = freshManaged;
	saveSyncState(freshState);
	return result;
}

// Sync every mirrored provider. Failures are swallowed: startup must never be
// blocked (or noisy) because models.dev or a gateway endpoint is unreachable.
export async function syncAllManaged(): Promise<Array<{ providerId: string; result: SyncResult }>> {
	const state = loadSyncState();
	const ids = Object.keys(state.autoUpdate ?? {});
	const changed: Array<{ providerId: string; result: SyncResult }> = [];
	for (const providerId of ids) {
		try {
			const result = await syncProvider(providerId);
			if (result && (result.added > 0 || result.updated > 0 || result.removed > 0)) changed.push({ providerId, result });
		} catch {
			// Offline / catalog down — try again next session.
		}
	}
	return changed;
}

export function describeSyncResult(result: SyncResult): string {
	const parts: string[] = [];
	if (result.added > 0) parts.push(`added ${result.added}`);
	if (result.updated > 0) parts.push(`updated ${result.updated}`);
	if (result.removed > 0) parts.push(`removed ${result.removed}`);
	return parts.join(", ");
}

export type SyncOutcome = { providerId: string; result?: SyncResult; error?: string };

// The loud twin of syncAllManaged: boot swallows per-provider failures (startup
// must never be noisy), but a typed command has a user waiting on the answer and
// has to report what failed and why.
export async function syncManaged(providerIds?: string[]): Promise<SyncOutcome[]> {
	const ids = providerIds?.length ? [...new Set(providerIds)] : managedProviderIds();
	const outcomes: SyncOutcome[] = [];
	for (const providerId of ids) {
		if (!managedProvider(providerId)) {
			outcomes.push({ providerId, error: "auto-sync is off for this provider — enable it in Settings, or use Discover" });
			continue;
		}
		try {
			const result = await syncProvider(providerId);
			// null here means the mirror or provider disappeared mid-run; say so instead of
			// reporting "up to date", which would be a lie.
			outcomes.push(result ? { providerId, result } : { providerId, error: "nothing synced — the provider or its mirror state changed while running" });
		} catch (error) {
			outcomes.push({ providerId, error: sanitizeErrorMessage(error) });
		}
	}
	return outcomes;
}
