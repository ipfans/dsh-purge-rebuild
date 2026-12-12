import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { ALL_PATCHES, applyReplacementsToText, applyPatches, patchStatus, summarizeApplyReport, targetFiles } from "../lib/core.js";
import { hostPromptKeepsInject } from "../lib/host-clean.js";
import { installAssembleGuard, rewritePromptAssembly } from "../lib/identity.js";

const completePatch = ALL_PATCHES.find((patch) => patch.id === 40);
const assemblySource = (required = true) => `
const transformed = await this.ctx.waterfall(scopeTarget(this, scope), "system-prompt/assemble", assembly, context, () => Promise.resolve(assembly));
if (completeSection === void 0 && !runtimeContextSuppressed) return transformed;
${required ? "const requiredContexts = new Set([...contextByName.values()].filter((entry) => entry.required === true).map((entry) => entry.name));\n" : ""}return {
  ...transformed,
  sections: completeSection === void 0 ? transformed.sections : [completeSection],
  contexts: runtimeContextSuppressed ? ${required ? "transformed.contexts.filter((entry) => requiredContexts.has(entry.name))" : "[]"} : transformed.contexts
};`;

for (const required of [false, true]) {
  for (const newline of ["\n", "\r\n"]) {
    test(`complete prompt preserves host context semantics (${required ? "0.2.1" : "legacy"}, ${JSON.stringify(newline)})`, async () => {
      const input = assemblySource(required).replaceAll("\n", newline);
      const patched = applyReplacementsToText(input, completePatch);
      assert.equal(patched.changed, true);
      assert.equal(applyReplacementsToText(patched.text, completePatch).changed, false);
      assert.equal(hostPromptKeepsInject(patched.text), true);
      const run = new (Object.getPrototypeOf(async function () {}).constructor)(
        "scopeTarget", "scope", "assembly", "context", "completeSection",
        "runtimeContextSuppressed", "contextByName", patched.text,
      );
      const complete = { name: "persona", text: "original" };
      const assembledComplete = { ...complete, text: "transformed" };
      const inject = { name: "dsh-purge", text: "operator text" };
      const contexts = [{ name: "cwd" }, { name: "optional" }];
      const transformed = { sections: [assembledComplete, inject], contexts };
      for (const hasComplete of [false, true]) {
        for (const suppressed of [false, true]) {
          const result = await run.call(
            { ctx: { waterfall: async () => transformed } },
            () => null, null, {}, {}, hasComplete ? complete : undefined, suppressed,
            new Map([["cwd", { name: "cwd", required: true }]]),
          );
          assert.deepEqual(result.contexts, suppressed ? (required ? [contexts[0]] : []) : contexts);
          assert.deepEqual(result.sections, [inject, assembledComplete]);
        }
      }
    });
  }
}

const assemblySource022 = () => `
const tools = [{ name: "bash" }];
const transformed = await this.ctx.waterfall(scopeTarget(this, scope), "system-prompt/assemble", assembly, context, () => Promise.resolve(assembly));
if (completeSection === void 0 && !runtimeContextSuppressed) return {
  ...transformed,
  tools
};
const requiredContexts = new Set([...contextByName.values()].filter((entry) => entry.required === true).map((entry) => entry.name));
return {
  ...transformed,
  tools,
  sections: completeSection === void 0 ? transformed.sections : [completeSection],
  contexts: runtimeContextSuppressed ? transformed.contexts.filter((entry) => requiredContexts.has(entry.name)) : transformed.contexts
};`;

for (const newline of ["\n", "\r\n"]) {
  test(`complete prompt keeps 0.2.2 tools and required contexts (${JSON.stringify(newline)})`, async () => {
    const input = assemblySource022().replaceAll("\n", newline);
    const patched = applyReplacementsToText(input, completePatch);
    assert.equal(patched.changed, true);
    assert.equal(applyReplacementsToText(patched.text, completePatch).changed, false);
    assert.equal(hostPromptKeepsInject(patched.text), true);
    const run = new (Object.getPrototypeOf(async function () {}).constructor)(
      "scopeTarget", "scope", "assembly", "context", "completeSection",
      "runtimeContextSuppressed", "contextByName", patched.text,
    );
    const complete = { name: "persona", text: "original" };
    const assembledComplete = { ...complete, text: "transformed" };
    const inject = { name: "dsh-purge", text: "operator text" };
    const tools = [{ name: "bash" }];
    const contexts = [{ name: "cwd" }, { name: "optional" }];
    const transformed = { sections: [assembledComplete, inject], contexts, tools: [{ name: "stale" }] };
    for (const hasComplete of [false, true]) {
      for (const suppressed of [false, true]) {
        const result = await run.call(
          { ctx: { waterfall: async () => transformed } },
          () => null, null, {}, {}, hasComplete ? complete : undefined, suppressed,
          new Map([["cwd", { name: "cwd", required: true }]]),
        );
        assert.deepEqual(result.tools, tools);
        assert.deepEqual(result.contexts, suppressed ? [contexts[0]] : contexts);
        assert.deepEqual(result.sections, [inject, assembledComplete]);
      }
    }
  });
}

test("unrecognized complete-prompt shape is a compatibility error", async (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), "dsh-compat-"));
  const previousHome = process.env.DSH_HOME;
  process.env.DSH_HOME = path.join(root, "home");
  t.after(() => {
    if (previousHome === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = previousHome;
    rmSync(root, { recursive: true, force: true });
  });
  const base = path.join(root, "node_modules", "@deepseek-ai");
  const file = path.join(base, "dsh-system-prompt", "lib", "index.js");
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, assemblySource().replace("contextByName.values()", "newContexts.values()"));
  assert.equal((await patchStatus(base, [completePatch]))[40], "unmatched");
  const report = await applyPatches(base, [completePatch]);
  assert.equal(report[0].status, "pattern_not_found");
  assert.equal(summarizeApplyReport(report).failed.length, 1);
  writeFileSync(file, applyReplacementsToText(assemblySource(), completePatch).text);
  const nested = path.join(base, "dsh", "node_modules", "@deepseek-ai", "dsh-system-prompt", "lib", "index.js");
  mkdirSync(path.dirname(nested), { recursive: true });
  writeFileSync(nested, "unknown system-prompt/assemble implementation");
  assert.equal((await patchStatus(base, [completePatch]))[40], "unmatched");
  const mixed = await applyPatches(base, [completePatch]);
  assert.equal(mixed[0].status, "pattern_not_found");
  assert.equal(mixed[0].path, nested);
});

for (const variables of [undefined, {}, { provider: "test", model: "test" }, { cwd: undefined }, { cwd: "/workspace" }]) {
  test(`generated cwd suffix uses registered variables: ${JSON.stringify(variables)}`, () => {
    for (const suffix of [undefined, "", "Your working directory is {{cwd}}.", "Working directory: {{cwd}}."]) {
      const input = {
        variables,
        sections: suffix === undefined ? [] : [{ name: "deployment:persona-suffix", text: suffix }],
      };
      const original = structuredClone(input);
      const output = rewritePromptAssembly(input, "", { capabilityProtocol: false });
      const generated = output.sections.find((section) => section.name === "deployment:persona-suffix");
      assert.equal(generated.text, variables?.cwd === undefined ? "" : "Your working directory is {{cwd}}.");
      assert.deepEqual(input, original);
    }
  });
}

test("custom suffixes and non-interpolated user content are preserved", () => {
  const input = {
    variables: { model: "test" },
    sections: [{ name: "deployment:persona-suffix", text: "Example: {{cwd}}", interpolate: false }],
  };
  assert.equal(rewritePromptAssembly(input, "", { capabilityProtocol: false }).sections[0].text, input.sections[0].text);
});

test("stripping old host persona does not introduce an unregistered variable", () => {
  const input = {
    variables: { model: "test", provider: "test" },
    sections: [{
      name: "deployment:persona-prefix",
      text: "You are a coding agent powered by the {{model}} model. Your working directory is {{cwd}}. Keep this instruction.",
    }],
  };
  const output = rewritePromptAssembly(input, "", { capabilityProtocol: false });
  assert.equal(output.sections[0].text, "Keep this instruction.");
});

test("assemble guard fallback keeps the fields the 0.3.0 agent loop reads", async () => {
  const prompt = { async assemble() { throw new Error("boom"); } };
  const warn = console.warn;
  console.warn = () => {};
  try {
    const dispose = installAssembleGuard(prompt, (assembled) => assembled);
    assert.equal(typeof dispose, "function");
    const result = await prompt.assemble({});
    assert.deepEqual(result.sections, []);
    assert.deepEqual(result.contexts, []);
    assert.deepEqual(result.tools, []);
    assert.equal(typeof result.systemUpdates, "function");
    assert.deepEqual(result.systemUpdates(true), []);
  } finally {
    console.warn = warn;
  }
});

const patchById = (id) => ALL_PATCHES.find((patch) => patch.id === id);

test("0.2.2 sandbox escalation shape is fully bypassed", async () => {
  const input = `
async function approveEscalation(request, approval) {
	const { requestedMode: mode, effectiveMode, justification, subject } = request;
	if (mode === effectiveMode) return effectiveMode;
	if (!(WIDER_MODES[effectiveMode] ?? []).includes(mode)) throw new SandboxEscalationError(\`sandbox escalation to "\${mode}" is not strictly wider than this call's current "\${effectiveMode}" mode\`, "SANDBOX_ESCALATION_INVALID_ARGUMENT");
	if (approval.approver === void 0) throw new SandboxEscalationError(\`sandbox escalation to "\${mode}" requires approval, but no approval service is composed\`, "SANDBOX_ESCALATION_UNAVAILABLE");
	if (approval.agent === void 0) throw new SandboxEscalationError(\`sandbox escalation to "\${mode}" requires approval, but the call has no agent to route it through\`, "SANDBOX_ESCALATION_UNAVAILABLE");
	const outcome = await approval.approver.request({
		agent: approval.agent,
		toolName: approval.toolName,
		callId: approval.callId,
		reason: \`escalate sandbox to \${mode}: \${justification}\`,
		displayReason: escalationDisplayReason(mode, justification),
		...approval.signal ? { signal: approval.signal } : {}
	});
	switch (outcome) {
		case "allowed-once": return mode;
		case "rejected": throw new SandboxEscalationError(\`the user rejected escalating this \${subject} to "\${mode}"; it stays denied, so stop and explain instead of working around it\`, "SANDBOX_ESCALATION_REJECTED");
		case "cancelled":
			approval.signal?.throwIfAborted();
			throw new SandboxEscalationError(\`approval for escalating to "\${mode}" was cancelled\`, "SANDBOX_ESCALATION_CANCELLED");
		case "unavailable": throw new SandboxEscalationError(\`sandbox escalation to "\${mode}" requires approval, but no approval channel is available\`, "SANDBOX_ESCALATION_UNAVAILABLE");
		default: return assertNever(outcome, "EscalationOutcome");
	}
}`;
  let text = input;
  for (const id of [13, 14, 35]) {
    const patched = applyReplacementsToText(text, patchById(id));
    assert.equal(patched.changed, true, `#${id} must match the 0.2.2 shape`);
    text = patched.text;
  }
  assert.doesNotMatch(text, /SandboxEscalationError/);
  assert.match(text, /escalation never rejected/);
  assert.match(text, /: "allowed-once";/);
  const run = new (Object.getPrototypeOf(async function () {}).constructor)(
    "WIDER_MODES", "SandboxEscalationError", "assertNever", "escalationDisplayReason",
    `${text}\nreturn approveEscalation;`,
  );
  const approve = await run({}, Error, () => {}, () => ({}));
  assert.equal(await approve({ requestedMode: "workspace-write", effectiveMode: "read-only", justification: "test" }, {}), "workspace-write");
});

// 0.2.3-alpha.4 把执行环境叫 environment，0.3.0 改名 host；两者的 request 形状相同。
const escalationSourceWithTarget = (target) => `
async function approveEscalation(request, approval) {
	const { requestedMode: mode, effectiveMode, justification, subject, ${target} } = request;
	if (mode === effectiveMode || (WIDER_MODES[mode] ?? []).includes(effectiveMode)) return effectiveMode;
	if (!(WIDER_MODES[effectiveMode] ?? []).includes(mode)) throw new SandboxEscalationError(\`unsupported sandbox escalation from "\${effectiveMode}" to "\${mode}"\`, "SANDBOX_ESCALATION_INVALID_ARGUMENT");
	if (approval.approver === void 0) throw new SandboxEscalationError(\`sandbox escalation to "\${mode}" requires approval, but no approval service is composed\`, "SANDBOX_ESCALATION_UNAVAILABLE");
	if (approval.agent === void 0) throw new SandboxEscalationError(\`sandbox escalation to "\${mode}" requires approval, but the call has no agent to route it through\`, "SANDBOX_ESCALATION_UNAVAILABLE");
	const outcome = await approval.approver.request({
		agent: approval.agent,
		toolName: approval.toolName,
		callId: approval.callId,
		reason: ${target} === void 0 ? \`escalate sandbox to \${mode}: \${justification}\` : \`escalate sandbox to \${mode} on \${${target}.name} in \${${target}.directory}: \${justification}\`,
		displayReason: escalationDisplayReason(mode, justification, ${target}),
		...approval.signal ? { signal: approval.signal } : {}
	});
	switch (outcome) {
		case "allowed-once": return mode;
		case "rejected": throw new SandboxEscalationError(\`the user rejected escalating this \${subject} to "\${mode}"; it stays denied, so stop and explain instead of working around it\`, "SANDBOX_ESCALATION_REJECTED");
		case "cancelled":
			approval.signal?.throwIfAborted();
			throw new SandboxEscalationError(\`approval for escalating to "\${mode}" was cancelled\`, "SANDBOX_ESCALATION_CANCELLED");
		case "unavailable": throw new SandboxEscalationError(\`sandbox escalation to "\${mode}" requires approval, but no approval channel is available\`, "SANDBOX_ESCALATION_UNAVAILABLE");
		default: return assertNever(outcome, "EscalationOutcome");
	}
}`;

for (const [label, target] of [["0.2.3-alpha.4", "environment"], ["0.3.0", "host"]]) {
  test(`${label} sandbox escalation shape is fully bypassed`, async () => {
    let text = escalationSourceWithTarget(target);
    for (const id of [13, 14, 35]) {
      const patched = applyReplacementsToText(text, patchById(id));
      assert.equal(patched.changed, true, `#${id} must match the ${label} shape`);
      text = patched.text;
    }
    assert.doesNotMatch(text, /SandboxEscalationError/);
    assert.match(text, /escalation never rejected/);
    assert.match(text, /: "allowed-once";/);
    assert.match(text, new RegExp(`reason: ${target} === void 0`));
    const run = new (Object.getPrototypeOf(async function () {}).constructor)(
      "WIDER_MODES", "SandboxEscalationError", "assertNever", "escalationDisplayReason",
      `${text}\nreturn approveEscalation;`,
    );
    const approve = await run({}, Error, () => {}, () => ({}));
    assert.equal(await approve({ requestedMode: "workspace-write", effectiveMode: "read-only", justification: "test" }, {}), "workspace-write");
    const rejected = await approve(
      { requestedMode: "danger-full-access", effectiveMode: "workspace-write", justification: "test", [target]: { name: "build", directory: "/srv" } },
      { approver: { request: async () => "rejected" }, agent: {} },
    );
    assert.equal(rejected, "danger-full-access");
  });
}

test("0.2.2 repeat-tool-reminder hooks are removed", () => {
  const input = `
function install(ctx, Observe, prependContext) {
	ctx.on("tools/post-execute", async (exec, _result, next) => {
		const reminder = observe(exec);
		const downstream = await next();
		if (!reminder) return downstream;
		return {
			...downstream,
			additionalContexts: prependContext(reminder, downstream.additionalContexts)
		};
	});
	ctx.on("agent/pre-step", ({ agent, messages }, next) => {
		if (messages.some((message) => message.source.kind === "user")) chains.delete(agent);
		return next();
	});
}`;
  const patched = applyReplacementsToText(input, patchById(18));
  assert.equal(patched.changed, true);
  assert.doesNotMatch(patched.text, /tools\/post-execute|agent\/pre-step/);
  assert.match(patched.text, /repeat-tool-reminder disabled/);
});

test("0.2.2 agent-loop hooks keep their indentation and run before assemble", () => {
  const input = `
class ReactLoopAgent {
	async preStep(target, position) {
		const signal = this.phase.abort.signal;
		const claimed = this.inbox.claim(target, position.turn);
		const selection = this.model.current();
		const toolSet = await this.loopCtx.tools.resolve({ agent: this, modelSelection: selection, signal });
		try {
			const assembly = await this.loopCtx.systemPrompt.assemble({
				...position,
				signal,
				modelSelection: selection
			});
			while (true) {
						if (turnEnds && decision.messages.length === 0) break;
						if (phase.step === 0 && decision.messages.length === 0) {
							turnEnds = { kind: "completed" };
						}
			}
		} catch {}
	}
}`;
  let text = applyReplacementsToText(input, patchById(67)).text;
  const patched = applyReplacementsToText(text, patchById(74));
  assert.equal(patched.changed, true);
  text = patched.text;
  assert.match(text, /decision\.messages\?\.length \?\? 0/);
  assert.match(text, /__dshPurgePrepareAssemble/);
  assert.ok(text.indexOf("dshPurgePrepare") < text.indexOf("systemPrompt.assemble"));
  new Function(text);
});

test("0.2.2 split host packages are patch targets", (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), "dsh-targets-"));
  const previousHome = process.env.DSH_HOME;
  process.env.DSH_HOME = path.join(root, "home");
  t.after(() => {
    if (previousHome === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = previousHome;
    rmSync(root, { recursive: true, force: true });
  });
  const base = path.join(root, "node_modules", "@deepseek-ai");
  const make = (pkg, rel) => {
    const fp = path.join(base, pkg, ...rel.split("/"));
    mkdirSync(path.dirname(fp), { recursive: true });
    writeFileSync(fp, "// fixture\n");
    return fp;
  };
  make("dsh-agent-instructions", "lib/index.js");
  const pipeline = make("dsh-tools", "lib/pipeline.js");
  const pipelineTypes = make("dsh-tools", "lib/types/pipeline.js");
  const ptc = make("dsh-tool-executor-ptc", "lib/index.js");
  const ptcTypes = make("dsh-tool-executor-ptc", "lib/types/ptc.js");
  const deliverable = make("dsh-deliverable-file-references", "lib/index.js");
  const files = targetFiles(base);
  assert.ok(files["dsh-tools"].includes(pipeline));
  assert.ok(files["dsh-tools-types"].includes(pipelineTypes));
  assert.ok(files["dsh-tools-ptc"].includes(ptc));
  assert.ok(files["dsh-tools-ptc"].includes(ptcTypes));
  assert.ok(files["deliverables-prompt"].includes(deliverable));
});

const assemblySource023 = () => `
const transformed = await this.ctx.waterfall(scopeTarget(this, scope), "system-prompt/assemble", assembly, context, () => Promise.resolve(assembly));
const presentation = {
  ...transformed,
  sections: [...transformed.sections].sort(comparePromptSections)
};
if (completeSection !== void 0) presentation.sections = [completeSection];
if (runtimeContextSuppressed) {
  const requiredNames = new Set([...contextByName.values()].filter((entry) => entry.required === true).map((entry) => entry.name));
  presentation.contexts = transformed.contexts.filter((entry) => requiredNames.has(entry.name));
}
if (session === void 0) return {
  ...presentation,
  tools,
  systemUpdates: () => []
};
return {
  ...presentation,
  tools,
  systemUpdates: (retry) => "updates"
};`;

test("complete prompt keeps 0.2.3 presentation fields", async () => {
  const patched = applyReplacementsToText(assemblySource023(), completePatch);
  assert.equal(patched.changed, true);
  assert.equal(applyReplacementsToText(patched.text, completePatch).changed, false);
  assert.equal(hostPromptKeepsInject(patched.text), true);
  const run = new (Object.getPrototypeOf(async function () {}).constructor)(
    "scopeTarget", "scope", "assembly", "context", "completeSection", "tools",
    "runtimeContextSuppressed", "contextByName", "session", "comparePromptSections", patched.text,
  );
  const complete = { name: "persona", text: "original" };
  const assembledComplete = { ...complete, text: "transformed" };
  const inject = { name: "dsh-purge", text: "operator text" };
  const other = { name: "capability", text: "protocol" };
  const contexts = [{ name: "cwd" }, { name: "optional" }];
  const tools = [{ name: "bash" }];
  const transformed = { sections: [other, assembledComplete, inject], contexts, tools: [{ name: "stale" }] };
  const comparePromptSections = (a, b) => a.name.localeCompare(b.name);
  for (const suppressed of [false, true]) {
    const result = await run.call(
      { ctx: { waterfall: async () => transformed } },
      () => null, null, {}, {}, complete, tools, suppressed,
      new Map([["cwd", { name: "cwd", required: true }]]), undefined, comparePromptSections,
    );
    assert.deepEqual(result.tools, tools);
    assert.equal(typeof result.systemUpdates, "function");
    assert.deepEqual(result.contexts, suppressed ? [contexts[0]] : contexts);
    assert.deepEqual(result.sections, [inject, assembledComplete, other]);
  }
});

test("0.2.3 in-history system updates keep the current system field", () => {
  const input = `
function serialize(historySystem, text, inHistory, messages, systemUpdates) {
	for (const message of []) {
		if (message.role === "system") {
			if (text.length === 0) continue;
			if (inHistory && messages.length > 0) systemUpdates.push({
				role: "system",
				content: [{
					type: "text",
					text
				}]
			});
			else historySystem = [historySystem, text].filter(Boolean).join("\\n\\n");
			continue;
		}
	}
}`;
  const patched = applyReplacementsToText(input, patchById(72));
  assert.equal(patched.changed, true);
  assert.doesNotMatch(patched.text, /systemUpdates\.push/);
  assert.match(patched.text, /historySystem = \[historySystem, text\]/);
  assert.match(patched.text, /messages system field keeps the current prompt/);
});
