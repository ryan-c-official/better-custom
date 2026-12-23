// First on purpose: it sets MODEL_PROBE_TIMEOUT_MS before model-probe (reached
// through the imports below) is evaluated. See src/probe-timeout.ts.
import "./src/probe-timeout.ts";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Key } from "./vendor/pi-tui/index.ts";
import { loadModelsConfig, normalizeStoreIds, readLegacyProviders, STORE_PATH, type StoreMigration } from "./src/config.ts";
import { addProviderFlow } from "./src/flows/add.ts";
import { editSingleProvider, editProviderConnection, providerConnectionDetails, renameProvider } from "./src/flows/edit.ts";
import { migrateLegacyFlow } from "./src/flows/migrate.ts";
import { deleteProviderFlow } from "./src/flows/shared.ts";
import { managedProvider, managedProviderIds, managedSourceLabel, describeSyncResult, syncAllManaged, syncManaged } from "./src/modelsdev-sync.ts";
import { bindRegistrationApi, drainRegistrationErrors, refreshRegistrations } from "./src/registration.ts";
import { showWorkbench, workbenchState } from "./src/ui/workbench.ts";
import { sanitizeErrorMessage } from "./src/security.ts";

export default function customProviderWizard(pi: ExtensionAPI) {
	bindRegistrationApi(pi);
	// A rename that collided with an existing entry is skipped rather than
	// overwriting it; surface it once so the old entry can be cleaned up by hand.
	// The write itself can fail (read-only agent dir, ENOSPC) — that must not
	// take down module load, or the command never registers and nothing is said.
	let migration: StoreMigration = { changed: false, skipped: [] };
	let migrationError: string | undefined;
	try {
		migration = normalizeStoreIds();
	} catch (error) {
		migrationError = error instanceof Error ? error.message : String(error);
	}
	if (migrationError) {
		pi.on("session_start", (_event, ctx) => {
			ctx.ui.notify(`Could not write the provider store: ${migrationError}`, "warning");
		});
	}
	if (migration.skipped.length) {
		pi.on("session_start", (_event, ctx) => {
			ctx.ui.notify(`Could not rename ${migration.skipped.join(", ")}: an entry without the old prefix already exists.`, "warning");
		});
	}
	refreshRegistrations();
	// Failures from the first registration pass, and from any later one (save,
	// sync), reach the user instead of leaving a provider missing from /model.
	pi.on("session_start", (_event, ctx) => {
		for (const message of drainRegistrationErrors()) ctx.ui.notify(message, "warning");
	});

	pi.registerCommand("custom-provider", {
		description: "Browse custom providers, inspect model metadata, and review configuration changes",
		handler: async (_args, ctx) => {
			const state = workbenchState();
			while (true) {
				// A save or edit since the last pass may have failed to register.
				for (const message of drainRegistrationErrors()) ctx.ui.notify(message, "warning");
				let providers: Record<string, any>;
				try { providers = loadModelsConfig().providers ?? {}; }
				catch (error) { ctx.ui.notify(`Could not read ${STORE_PATH}: ${String(error)}`, "error"); return; }
				const legacy = readLegacyProviders();
				const items = Object.keys(providers).sort((a, b) => a.localeCompare(b)).map((id) => {
					const provider = providers[id];
					const count = Array.isArray(provider.models) ? provider.models.length : 0;
					const managed = managedProvider(id);
					return {
						value: id, label: id, description: `${count} models · ${provider.api ?? "API not set"}`, tag: managed ? "sync" : "static",
						searchText: `${id} ${provider.baseUrl ?? ""} ${provider.api ?? ""}`,
						details: [
							...providerConnectionDetails(id, provider),
							...(managed ? [{ title: "Model sync", lines: [`${managedSourceLabel(managed)} · at session start`] }] : []),
						],
					};
				});
				const choice = await showWorkbench(ctx, {
					title: "Custom providers",
					items, state,
					onEdit: (row, field, value) => {
						const error = editProviderConnection(row.value, field.action!, value, providers[row.value]);
						if (error) return error;
						const updated = loadModelsConfig().providers?.[row.value];
						if (!updated) return "Provider no longer exists.";
						const managed = managedProvider(row.value);
						row.details = [
							...providerConnectionDetails(row.value, updated, providers[row.value]),
							...(managed ? [{ title: "Model sync", lines: [`${managedSourceLabel(managed)} · at session start`] }] : []),
						];
						row.searchText = `${row.value} ${updated.baseUrl ?? ""} ${updated.api ?? ""}`;
					},
					empty: `No providers yet. Press "a" or Tab → Add provider to get started.`,
					actions: [
						{ id: "add", label: "+ Add provider", key: "a" },
						{ id: "rename", label: "Rename provider", key: "r", disabled: !items.length },
						{ id: "delete", label: "Remove provider", key: "x", disabled: !items.length },
						...(legacy.length ? [{ id: "migrate", label: `Import legacy (${legacy.length})` }] : []),
					],
				});
				if (!choice || choice.action === "close") return;
				try {
					if (choice.action === "add") {
						const id = await addProviderFlow(ctx);
						if (id) { state.query = ""; state.value = id; await editSingleProvider(ctx, id); }
					} else if (choice.action === "rename" && choice.value) {
						const renamed = await renameProvider(ctx, choice.value);
						if (renamed) { state.query = ""; state.value = renamed; }
					} else if (choice.action === "delete" && choice.value) {
						if (await deleteProviderFlow(ctx, choice.value)) { state.query = ""; state.value = undefined; }
					} else if (choice.action === "migrate") await migrateLegacyFlow(ctx);
					else if (choice.value) await editSingleProvider(ctx, choice.value);
				} catch (error) { ctx.ui.notify(`Could not complete this action: ${sanitizeErrorMessage(error)}`, "error"); }
			}
		},
	});

	pi.registerCommand("model-sync", {
		description: "Re-sync model lists for providers with auto-sync on",
		getArgumentCompletions: (prefix) => {
			const wanted = prefix.trim().toLowerCase();
			const items = ["all", ...managedProviderIds()].filter((id) => id.toLowerCase().startsWith(wanted));
			if (!items.length) return null;
			return items.map((id) => {
				const managed = id === "all" ? undefined : managedProvider(id);
				return {
					value: id,
					label: id,
					description: id === "all" ? "every provider with auto-sync on" : managed ? managedSourceLabel(managed) : "auto-sync",
				};
			});
		},
		handler: async (args, ctx) => {
			const requested = args.trim().split(/\s+/).filter(Boolean);
			const wantsAll = !requested.length || requested.some((id) => id.toLowerCase() === "all");
			const targets = wantsAll ? managedProviderIds() : [...new Set(requested)];
			if (!targets.length) {
				ctx.ui.notify("No providers have auto-sync on. Enable it per provider in Settings → Auto-sync from /v1/models.", "info");
				return;
			}
			ctx.ui.notify(`Model sync — syncing ${targets.join(", ")}`, "info");
			const outcomes = await syncManaged(wantsAll ? undefined : targets);
			refreshRegistrations();
			for (const message of drainRegistrationErrors()) ctx.ui.notify(message, "warning");
			for (const { providerId, result, error } of outcomes) {
				if (error) {
					ctx.ui.notify(`Model sync · ${providerId}: ${sanitizeErrorMessage(error)}`, "warning");
					continue;
				}
				const summary = result ? describeSyncResult(result) : "";
				ctx.ui.notify(summary ? `Model sync · ${providerId}: ${summary}` : `Model sync · ${providerId}: up to date`, "info");
			}
		},
	});

	// Background model synchronization remains independent of the UI. Endpoint
	// entries are refreshed from their own /v1/models here too, so the wording
	// below must stay source-neutral (catalog mirrors are only one case).
	pi.on("session_start", (_event, ctx) => {
		void (async () => {
			try {
				const changed = await syncAllManaged();
				refreshRegistrations();
				for (const message of drainRegistrationErrors()) ctx.ui.notify(message, "warning");
				if (!changed.length) return;
				const summary = changed.map(({ providerId, result }) => `${providerId}: ${describeSyncResult(result)}`).join("; ");
				ctx.ui.notify(`Model sync — ${summary}`, "info");
			} catch { /* Best-effort, never block session startup. */ }
		})();
	});
}
