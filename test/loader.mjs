// Tests run without the host packages installed. Redirect the host scope that
// src/host.ts resolves to a stub, and fail the other two so HOST_IS_OMP is false.
const stubs = new Map([
	["@earendil-works/pi-coding-agent", new URL("./stub-host.mjs", import.meta.url).href],
]);

export async function resolve(specifier, context, next) {
	if (stubs.has(specifier)) return { url: stubs.get(specifier), shortCircuit: true };
	if (specifier.startsWith("@oh-my-pi/") || specifier.startsWith("@mariozechner/")) {
		throw new Error(`no host package in tests: ${specifier}`);
	}
	return next(specifier, context);
}
