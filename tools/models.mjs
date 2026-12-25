// The model policy in plugins/pstack/models.json: its checks. tools/fork.mjs
// renders the text the generator stamps from it.

import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { checkFork } from "./fork.mjs";
import { isObject, PLUGIN, SKILLS } from "./plugin.mjs";
import { RUNTIMES } from "./runtimes.mjs";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..");

// A role's "models" names a tier (default, strongest, worker, panel) or lists slugs.
// A tier resolves to its models and stays on the role as `tier`, so moving a
// tier is one edit and the Codex mapping can follow the same keys.
export function resolveModels(models) {
  return {
    ...models,
    roles: models.roles.map((r) =>
      typeof r.models === "string" ? { ...r, tier: r.models, models: [models.tiers[r.models]].flat() } : r,
    ),
  };
}

const EFFORT_LEVELS = ["low", "medium", "high", "xhigh", "max"];
const TIERS = ["default", "strongest", "worker", "panel"];

// Check models.json's shape and resolve its tiers, throwing with the offending
// role, tier, or slug named. Parse fails naming the document or entry when the
// root or a roles entry is missing or not an object, so a typo cannot throw a
// bare TypeError mid-load.
// `skillExists(skill)` reports whether a role's skill directory carries a
// SKILL.md.
export function parseModels(raw, skillExists) {
  const fail = (message) => {
    throw new Error(`models.json: ${message}`);
  };
  const unique = (list, owner) => {
    const seen = new Set();
    for (const item of list) {
      if (seen.has(item)) fail(`${owner} lists "${item}" twice`);
      seen.add(item);
    }
  };
  // A typo that makes the document null or a non-object must name models.json,
  // not throw a bare TypeError when the first field is read.
  if (!isObject(raw)) fail("must be an object");
  for (const key of ["available", "efforts", "roles"]) if (!Array.isArray(raw[key])) fail(`"${key}" must be a list`);
  for (const key of ["tiers", ...RUNTIMES.filter((runtime) => runtime.key).map((runtime) => runtime.key)]) {
    if (!isObject(raw[key])) fail(`"${key}" must be an object`);
  }
  const available = new Set(raw.available);
  unique(raw.available, "available");
  for (const tier of TIERS) {
    if (!Object.hasOwn(raw.tiers, tier)) fail(`tiers has no "${tier}", which a stamped region renders from`);
  }
  const tierLists = new Map();
  for (const [tier, value] of Object.entries(raw.tiers)) {
    const slugs = [value].flat();
    unique(slugs, `tier "${tier}"`);
    for (const slug of slugs) {
      if (!available.has(slug)) fail(`tier "${tier}" names "${slug}", which is not in available`);
    }
    tierLists.set(slugs.join(), tier);
  }
  const labels = new Set();
  for (const [i, role] of raw.roles.entries()) {
    // A typo that makes a role entry null or a non-object must name the entry,
    // not throw a bare TypeError when the first field is read.
    if (!isObject(role)) fail(`roles[${i}] must be an object`);
    if (labels.has(role.role)) fail(`role "${role.role}" appears twice`);
    labels.add(role.role);
    if (!skillExists(role.skill)) fail(`role "${role.role}" names skill "${role.skill}", which has no SKILL.md`);
    if (typeof role.models === "string") {
      if (!Object.hasOwn(raw.tiers, role.models)) {
        fail(`role "${role.role}" names tier "${role.models}", which tiers does not define`);
      }
      continue;
    }
    if (!Array.isArray(role.models) || role.models.length === 0) {
      fail(`role "${role.role}" needs a tier name or a non-empty list of models`);
    }
    for (const slug of role.models) {
      if (!available.has(slug)) fail(`role "${role.role}" names "${slug}", which is not in available`);
    }
    const tier = tierLists.get(role.models.join());
    if (tier) fail(`role "${role.role}" lists tier "${tier}" literally; name the tier`);
  }
  unique(raw.efforts, "efforts");
  for (const level of raw.efforts) {
    if (!EFFORT_LEVELS.includes(level)) fail(`effort "${level}" is not one of ${EFFORT_LEVELS.join(", ")}`);
  }
  if (!raw.efforts.includes(raw.defaultEffort) && raw.defaultEffort !== "session") {
    fail(`defaultEffort "${raw.defaultEffort}" is not an effort level or "session"`);
  }
  for (const runtime of RUNTIMES) runtime.checkModels?.(raw[runtime.key], { raw, fail, unique, isObject });
  checkFork(raw, fail);
  return resolveModels(raw);
}

export function loadModels(root = repo) {
  const skillsDir = join(root, SKILLS);
  return parseModels(JSON.parse(readFileSync(join(root, PLUGIN, "models.json"), "utf8")), (skill) =>
    existsSync(join(skillsDir, skill, "SKILL.md")),
  );
}
