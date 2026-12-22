// Injection layer: the extension owns its store, pi owns the model registry.
// Every provider in custom-providers.json is registered through
// pi.registerProvider() at load time (and again after any write), so pi lists
// it in /model like a native provider while the files stay separate.
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { getModelLimits } from "model-probe";
import { loadModelsConfig, onStoreSaved, storedApiKey } from "./config.ts";
import { HOST_IS_OMP } from "./host.ts";
import { isKnownNativeOpenAIEndpoint } from "./url.ts";

let api: ExtensionAPI | undefined;
const registered = new Set<string>();

// Registration failures happen outside the command flow (at load, after a save,
// after the catalog sync), so they queue here and the command surface drains
// them into notify(). A provider that never reached /model is otherwise silent.
const pendingErrors: string[] = [];
export function drainRegistrationErrors(): string[] {
	return pendingErrors.splice(0);
}

export function bindRegistrationApi(extensionApi: ExtensionAPI): void {
	api = extensionApi;
	// Every store/auth write re-pushes the registry, so add/edit/delete/rename and
	// the models.dev sync all take effect without a reload.
	onStoreSaved(() => refreshRegistrations());
}

function toModelConfig(provider: any, raw: any) {
	const model = typeof raw === "string" ? { id: raw } : raw ?? {};
	const id = typeof model.id === "string" ? model.id.trim() : "";
	if (!id) return null;
	const providerApi = typeof model.api === "string" ? model.api : typeof provider?.api === "string" ? provider.api : undefined;
	const limits = getModelLimits(model, providerApi);
	const config: any = {
		id,
		name: typeof model.name === "string" && model.name ? model.name : id,
		input: Array.isArray(model.input) && model.input.length > 0 ? model.input : ["text"],
		cost:
			model.cost && typeof model.cost === "object"
				? model.cost
				: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		reasoning: model.reasoning === true,
		contextWindow: limits.contextWindow,
		maxTokens: limits.maxTokens,
	};
	// omp's ProviderConfig has no thinkingLevelMap field; passing it there either
	// drops the field silently or makes registerProvider reject the model.
	if (!HOST_IS_OMP && model.thinkingLevelMap && typeof model.thinkingLevelMap === "object") config.thinkingLevelMap = model.thinkingLevelMap;
	// compat is per model in the registration API; our store keeps it at
	// provider scope, like models.json does.
	// Enforce the relay guard: a stored supportsDeveloperRole:true is only
	// honoured when the provider's baseUrl is a known native OpenAI endpoint.
	// Everything else gets false regardless of what was written to disk, so
	// a mis-detected relay never reaches the host as a developer-role sender.
	const rawCompat = model.compat ?? provider?.compat;
	let compat = rawCompat && typeof rawCompat === "object" ? { ...rawCompat } : rawCompat;
	if (compat && typeof compat === "object" && compat.supportsDeveloperRole === true) {
		const baseUrl = typeof model.baseUrl === "string" ? model.baseUrl
			: typeof provider?.baseUrl === "string" ? provider.baseUrl : "";
		if (!isKnownNativeOpenAIEndpoint(baseUrl)) {
			compat = { ...compat, supportsDeveloperRole: false };
		}
	}
	if (compat && typeof compat === "object") config.compat = compat;
	if (typeof model.baseUrl === "string") config.baseUrl = model.baseUrl;
	if (model.headers && typeof model.headers === "object") config.headers = model.headers;
	if (typeof model.api === "string") config.api = model.api;
	return config;
}

function toProviderConfig(providerId: string, provider: any) {
	const models = (Array.isArray(provider?.models) ? provider.models : [])
		.map((model: any) => toModelConfig(provider, model))
		.filter(Boolean);
	if (models.length === 0) return null;

	const apiKey = storedApiKey(providerId, provider);
	// Nothing sets provider.name, so the id is what pi lists — the same string
	// the user typed and the same one a model reference uses.
	const displayName = typeof provider?.name === "string" && provider.name ? provider.name : providerId;
	const config: any = {
		name: displayName,
		baseUrl: typeof provider?.baseUrl === "string" ? provider.baseUrl : "",
		models,
	};
	if (!config.baseUrl) return null;
	// omp's native /login list reads this def and accepts the pasted key as a
	// string; on pi and pi-bolt login() must return a full OAuthCredentials
	// object, and a string there corrupts auth.json. Only omp gets the block.
	if (HOST_IS_OMP) {
		config.oauth = {
			name: displayName,
			login: async (ctrl: any) => {
				const key = await ctrl.onPrompt({ message: `Paste API key for ${displayName}` });
				const trimmed = (key ?? "").trim();
				return trimmed || undefined;
			},
		};
	}
	if (typeof provider?.api === "string") config.api = provider.api;
	if (apiKey) config.apiKey = apiKey;
	if (provider?.headers && typeof provider.headers === "object") config.headers = provider.headers;
	if (provider?.authHeader === true) config.authHeader = true;
	return config;
}

// Push the current store into pi: providers that disappeared are unregistered,
// everything else is (re)registered — registerProvider replaces a provider's
// models, so edits and syncs land without a reload.
export function refreshRegistrations(): void {
	if (!api) return;
	let config;
	try {
		config = loadModelsConfig();
	} catch (error) {
		pendingErrors.push(`Could not read the provider store: ${error instanceof Error ? error.message : String(error)}`);
		return;
	}
	const providers = config.providers ?? {};

	for (const id of [...registered]) {
		if (providers[id]) continue;
		try {
			api.unregisterProvider(id);
		} catch {
			// Already gone — nothing to undo.
		}
		registered.delete(id);
	}

	for (const [id, provider] of Object.entries(providers)) {
		const providerConfig = toProviderConfig(id, provider);
		if (!providerConfig) {
			// toProviderConfig returns null for a provider with no base URL or no
			// valid model; one that has models was expected to register.
			const models = provider?.models;
			if (Array.isArray(models) && models.length > 0) {
				pendingErrors.push(`"${id}" skipped: ${provider?.baseUrl ? "no valid models after filtering" : "no base URL"}.`);
			}
			continue;
		}
		try {
			api.registerProvider(id, providerConfig);
			registered.add(id);
		} catch (error) {
			// A provider pi rejects stays in the store; the user can fix it and
			// the next write re-registers everything.
			pendingErrors.push(`"${id}" not registered: ${error instanceof Error ? error.message : String(error)}`);
		}
	}
}

export function registeredProviderIds(): string[] {
	return [...registered];
}
