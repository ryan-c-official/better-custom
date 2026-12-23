import { test } from "node:test";
import assert from "node:assert/strict";
import { sanitizeErrorMessage, sanitizeUrl } from "../src/security.ts";

test("URL query keys are stripped from errors", () => {
	const message = sanitizeErrorMessage(new Error("POST https://gemini.example/v1beta/models/x:generateContent?key=SECRET failed"));
	assert.ok(!message.includes("SECRET"));
	assert.ok(message.includes("https://gemini.example/"));
});

test("bearer and api_key forms are redacted", () => {
	const message = sanitizeErrorMessage("upstream said: Authorization: Bearer abc123 api_key=xyz");
	assert.ok(!message.includes("abc123"));
	assert.ok(!message.includes("xyz"));
});
