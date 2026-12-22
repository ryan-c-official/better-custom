import { normalizeBaseUrl } from "model-probe";
import type { ProviderApi } from "./types.ts";

export function normalizeEndpoint(input: string, _api: ProviderApi): string {
	return normalizeBaseUrl(input);
}

export function slugify(value: string): string {
	return value
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.replace(/--+/g, "-");
}

export function suggestProviderId(endpoint: string): string {
	const url = new URL(normalizeBaseUrl(endpoint));
	const host = url.hostname.replace(/^www\./, "").replace(/^api\./, "");
	// Bare slug; the provider id is stored exactly as this, no marker is added.
	return slugify(`${host}${url.port ? `-${url.port}` : ""}`) || "provider";
}

export function dedupe(values: string[]): string[] {
	return Array.from(new Set(values));
}

/** Returns true only for endpoints that natively support OpenAI's developer role.
 *  Relays and gateways that fold developer→system would also pass the probe,
 *  so we only trust the probe result for known native OpenAI endpoints. */
export function isKnownNativeOpenAIEndpoint(baseUrl: string): boolean {
	try {
		const host = new URL(baseUrl).hostname.toLowerCase();
		return host === 'api.openai.com' || host.endsWith('.openai.azure.com');
	} catch { return false; }
}
