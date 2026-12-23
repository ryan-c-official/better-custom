import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.PI_CODING_AGENT_DIR = mkdtempSync(join(tmpdir(), "better-custom-test-"));
const { isFree } = await import("../src/modelsdev-sync.ts");

const priced = (input: number, output: number) => ({ cost: { input, output, cacheRead: 0, cacheWrite: 0 } });

test(":free in the id wins over a reported price", () => {
	assert.equal(isFree("deepseek/deepseek-r1:free", priced(1, 1) as any), true);
});

test("zero price is the fallback when the id says nothing", () => {
	assert.equal(isFree("openai/gpt-oss-120b", priced(0, 0) as any), true);
});

test("a priced model without :free is not free", () => {
	assert.equal(isFree("openai/gpt-oss-120b", priced(1, 0) as any), false);
});

test("unknown price is not free", () => {
	assert.equal(isFree("openai/gpt-oss-120b", undefined), false);
});
