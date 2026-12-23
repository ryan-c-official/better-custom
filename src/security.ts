// Error text reaches dialogs and toasts. Keys and tokens must not: a URL with
// "?key=" (Gemini), a header dump, or a gateway echoing the Authorization
// header would otherwise print the credential on screen.

export function sanitizeUrl(raw: string): string {
	try {
		const url = new URL(raw);
		url.username = "";
		url.password = "";
		url.search = "";
		url.hash = "";
		return url.toString();
	} catch {
		return raw.split(/[?#]/)[0];
	}
}

export function sanitizeErrorMessage(error: unknown): string {
	let message = error instanceof Error ? error.message : String(error);
	message = message.replace(/https?:\/\/[^\s"'`<>]+/gi, (match) => sanitizeUrl(match));
	const redacted = message
		.replace(/("(?:api[_-]?key|token|password|authorization)"\s*:\s*)"[^"]*"/gi, '$1"[REDACTED]"')
		.replace(/Bearer\s+[^\s]+/gi, "Bearer [REDACTED]")
		.replace(/api[_-]?key[=:]\s*[^\s&]+/gi, "api_key=[REDACTED]")
		.replace(/sk-[a-zA-Z0-9_-]+/g, "sk-[REDACTED]")
		.replace(/\b(key|token|access_token|password)=[^\s&]+/gi, "$1=[REDACTED]")
		.replace(/[\u0000-\u001f\u007f]/g, "");
	return redacted.length > 400 ? `${redacted.slice(0, 400)}…` : redacted;
}
