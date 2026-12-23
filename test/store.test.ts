import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.PI_CODING_AGENT_DIR = mkdtempSync(join(tmpdir(), "better-custom-test-"));
const { loadModelsConfig, normalizeStoreIds, saveModelsConfig } = await import("../src/config.ts");
const STORE = join(process.env.PI_CODING_AGENT_DIR!, "custom-providers.json");
const write = (providers: Record<string, unknown>) => writeFileSync(STORE, JSON.stringify({ providers }, null, 2));
const read = () => JSON.parse(readFileSync(STORE, "utf8")).providers;

test("two legacy ids that map to one name do not overwrite each other", () => {
	write({ "custom.foo": { baseUrl: "https://a.example/v1" }, "custom-foo": { baseUrl: "https://b.example/v1" } });
	const result = normalizeStoreIds();
	assert.deepEqual(result.skipped, ["custom-foo"]);
	// The colliding entry keeps its old id instead of being dropped.
	assert.deepEqual(Object.keys(read()).sort(), ["custom-foo", "foo"]);
	assert.equal(read().foo.baseUrl, "https://a.example/v1");
});

test("a plain legacy rename still happens", () => {
	write({ "custom.bar": { baseUrl: "https://b.example/v1" } });
	const result = normalizeStoreIds();
	assert.equal(result.changed, true);
	assert.deepEqual(result.skipped, []);
	assert.deepEqual(Object.keys(read()), ["bar"]);
});

test("saving over a store changed on disk throws", () => {
	write({ p: { baseUrl: "https://p.example/v1", models: [] } });
	const config = loadModelsConfig();
	write({ p: { baseUrl: "https://p.example/v1", models: [] }, other: { baseUrl: "https://o.example/v1" } });
	assert.throws(() => saveModelsConfig(config), /changed on disk/);
	assert.ok(read().other);
});
