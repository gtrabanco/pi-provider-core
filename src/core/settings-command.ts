/**
 * `<provider>-settings` — slash command: view and toggle the gateway-side
 * platform features (web search, vector-database retrieval, paranoid mode)
 * and the admission mode, persisted in the profile's config file
 * (`configFileName()` → `pi-<id>-config.json`, searched in the workspace
 * root, then pi's agent dir).
 *
 * Why the config file and not pi's settings.json: pi's `SettingsManager`
 * exposes setters only for its own known fields, and the command context
 * hands extensions a read-only merged view (`getSettings()`), so an extension
 * cannot persist custom keys through the API. The core already owns a
 * durable, workspace-scoped config surface (the same file the router reads),
 * so the toggles live in its `platform` section and the resolvers in
 * `platform-features.ts` read it per request. A SET env var still wins over
 * the file for its own field, so documented env behaviour is unchanged.
 *
 * The surface is a `MenuSpec` of the parametric menu framework
 * (`menu-command.ts`): the option table, the usage line, the completions, the
 * status render with the env-override note and the read-modify-write dispatch
 * all come from there. This module owns only what the framework cannot know —
 * the settings vocabulary and the config-file store that maps the flat
 * option words onto the profile's `platform` / `admission` sections.
 *
 * Identity derives from `activeProfile()`: the command name, the config file
 * name and the env-override notes are all per profile — no vendor mark in any
 * generic text.
 *
 * Writing: read-modify-write with parse-failure protection — an unparsable
 * existing file is reported, never silently overwritten; the target file is
 * refused when it is a symlink or resolves outside its root.
 */

import type {
  ExtensionAPI,
  ExtensionCommandContext,
} from "@earendil-works/pi-coding-agent";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { getAgentDir } from "./host-lazy.ts";
import { activeProfile } from "./profile.ts";
import {
  PARANOID_MODE_VALUES,
  configFileName,
  configSearchPaths,
  parseProfileConfig,
  type AdmissionFileConfig,
  type PlatformFileConfig,
} from "./profile-config.ts";
import { DEFAULT_ADMISSION_MODE, type AdmissionMode } from "./admission.ts";
import {
  menuCompletions,
  menuLine,
  menuStatus,
  runMenu,
  type MenuSpec,
  type MenuState,
  type MenuStore,
} from "./menu-command.ts";

/** The command name for the active profile: `<id>-settings`. */
export function settingsCommandName(): string {
  return `${activeProfile().id.toLowerCase()}-settings`;
}

interface SettingsState {
  platform: PlatformFileConfig;
  admission: AdmissionFileConfig;
}

/** The env suffix that overrides each key's file field. */
const ENV_SUFFIX: Readonly<Record<string, string>> = {
  web_search: "WEB_SEARCH",
  vector_db: "VECTOR_DB",
  paranoid: "PARANOID",
  vector_top_k: "VECTOR_TOP_K",
  vector_allow_write: "VECTOR_ALLOW_WRITE",
  admission: "ADMISSION_MODE",
};

const OFF = "off";
const ADMISSION_MODES: readonly AdmissionMode[] = ["off", "shadow", "enforce"];

/** The option table the framework dispatches: key, accepted words, apply, render. */
function settingsMenu(): MenuSpec<SettingsState> {
  return {
    name: settingsCommandName(),
    description:
      "View and toggle the gateway platform features (web search, vector DB, paranoid mode) and admission mode in the profile config file",
    empty: () => ({ platform: {}, admission: {} }),
    env: ENV_SUFFIX,
    title: `Settings — ${activeProfile().name}`,
    store: settingsStore(),
    options: [
      {
        value: "web_search",
        label: "web_search",
        description: "gateway web search (on | off)",
        accepts: ["on", "off"],
        apply: (state, value) => {
          state.platform.webSearch = value === "on";
        },
        show: (state) => (state.platform.webSearch === true ? "on" : "off"),
      },
      {
        value: "vector_db",
        label: "vector_db",
        description: "vector-database retrieval (off | slug)",
        accepts: [],
        apply: (state, value) => {
          if (value === OFF) delete state.platform.vectorDb;
          else state.platform.vectorDb = value;
        },
        show: (state) => state.platform.vectorDb ?? OFF,
      },
      {
        value: "paranoid",
        label: "paranoid",
        description: "paranoid masking mode",
        accepts: PARANOID_MODE_VALUES,
        apply: (state, value) => {
          if (value === OFF) delete state.platform.paranoid;
          else
            state.platform.paranoid = value as PlatformFileConfig["paranoid"];
        },
        show: (state) => state.platform.paranoid ?? OFF,
      },
      {
        value: "vector_top_k",
        label: "vector_top_k",
        description: "vector retrieval top-k (positive integer)",
        accepts: [],
        apply: (state, value) => {
          const n = Number(value);
          if (Number.isInteger(n) && n > 0) state.platform.vectorTopK = n;
        },
        show: (state) =>
          state.platform.vectorTopK !== undefined
            ? String(state.platform.vectorTopK)
            : "(unset)",
      },
      {
        value: "vector_allow_write",
        label: "vector_allow_write",
        description: "allow vector writes (on | off)",
        accepts: ["on", "off"],
        apply: (state, value) => {
          state.platform.vectorAllowWrite = value === "on";
        },
        show: (state) =>
          state.platform.vectorAllowWrite === true ? "on" : "off",
      },
      {
        value: "admission",
        label: "admission",
        description: "admission mode",
        accepts: ADMISSION_MODES,
        apply: (state, value) => {
          state.admission.mode = value as AdmissionMode;
        },
        show: (state) => state.admission.mode ?? DEFAULT_ADMISSION_MODE,
      },
    ],
  };
}

export interface ResolvedSettingsFile {
  path: string;
  exists: boolean;
  raw: string | undefined;
  /** The resolution refused a candidate (symlink or outside the roots). */
  refused?: string;
}

/** A symlinked target is never read or written. */
function isSymlink(path: string): boolean {
  try {
    return lstatSync(path).isSymbolicLink();
  } catch {
    return false;
  }
}

/** True when `candidate`'s real path stays inside one of the allowed roots. */
function isContained(candidate: string, roots: readonly string[]): boolean {
  let real: string;
  try {
    real = realpathSync(resolve(candidate));
  } catch {
    return false;
  }
  for (const root of roots) {
    let realRoot: string;
    try {
      realRoot = realpathSync(resolve(root));
    } catch {
      continue;
    }
    if (real === realRoot || real.startsWith(`${realRoot}/`)) return true;
  }
  return false;
}

/** Resolve the config file the command operates on: the first found, else the workspace root path. */
export function resolveSettingsFile(
  workspaceRoot: string,
  agentDir: string | undefined,
): ResolvedSettingsFile {
  const candidates = configSearchPaths(workspaceRoot, agentDir);
  const roots = [workspaceRoot, ...(agentDir !== undefined ? [agentDir] : [])];
  for (const candidate of candidates) {
    if (!existsSync(candidate)) continue;
    if (isSymlink(candidate)) {
      return {
        path: candidate,
        exists: true,
        raw: undefined,
        refused: candidate,
      };
    }
    if (!isContained(candidate, roots)) {
      return {
        path: candidate,
        exists: true,
        raw: undefined,
        refused: candidate,
      };
    }
    try {
      return {
        path: candidate,
        exists: true,
        raw: readFileSync(candidate, "utf8"),
      };
    } catch {
      // A read error falls through as if missing; the write path reports it.
      return { path: candidate, exists: true, raw: undefined };
    }
  }
  return {
    path: candidates[0] ?? join(resolve(workspaceRoot), configFileName()),
    exists: false,
    raw: undefined,
  };
}

/** The config file the write operates on: workspace-root file, never the agent dir. */
function resolveSettingsWrite(workspaceRoot: string): ResolvedSettingsFile {
  const candidate = join(resolve(workspaceRoot), configFileName());
  if (!existsSync(candidate))
    return { path: candidate, exists: false, raw: undefined };
  if (isSymlink(candidate)) {
    return {
      path: candidate,
      exists: true,
      raw: undefined,
      refused: candidate,
    };
  }
  if (!isContained(candidate, [workspaceRoot])) {
    return {
      path: candidate,
      exists: true,
      raw: undefined,
      refused: candidate,
    };
  }
  try {
    return {
      path: candidate,
      exists: true,
      raw: readFileSync(candidate, "utf8"),
    };
  } catch {
    return { path: candidate, exists: true, raw: undefined };
  }
}

/**
 * The config-file store of the settings menu: reads the profile's config into
 * the flat option words and writes one validated word back read-modify-write.
 */
function settingsStore(): MenuStore {
  return {
    read(workspaceRoot, agentDir) {
      const resolved = resolveSettingsFile(workspaceRoot, agentDir);
      if (resolved.refused !== undefined) {
        return {
          path: resolved.path,
          exists: true,
          values: undefined,
          message: `The config file at ${resolved.path} is not a writable file inside the workspace; nothing was written.`,
        };
      }
      const loaded =
        resolved.raw !== undefined
          ? parseProfileConfig(resolved.raw)
          : undefined;
      const state = settingsMenu().empty();
      if (loaded?.platform !== undefined)
        Object.assign(state.platform, loaded.platform);
      if (loaded?.admission !== undefined)
        Object.assign(state.admission, loaded.admission);
      const values: MenuState = {};
      for (const option of settingsMenu().options) {
        values[option.value] = option.show(state);
      }
      return { path: resolved.path, exists: resolved.exists, values };
    },
    write(workspaceRoot, _agentDir, key, value) {
      return writeSetting(workspaceRoot, key, value, _agentDir);
    },
  };
}

export interface SettingsWriteResult {
  ok: boolean;
  /** The user-facing line describing what happened. */
  message: string;
}

/**
 * Validate `key value` and persist it in the resolved config file. Never
 * throws: failures come back as `{ ok: false, message }`.
 */
export function writeSetting(
  workspaceRoot: string,
  key: string,
  value: string,
  agentDir: string | undefined,
): SettingsWriteResult {
  const menu = settingsMenu();
  const option = menu.options.find((candidate) => candidate.value === key);
  if (option === undefined) {
    return {
      ok: false,
      message: `Unknown key "${key}". Known keys: ${menu.options.map((o) => o.value).join(", ")}. ${menuLine(menu)}`,
    };
  }
  const accepts = option.accepts ?? [];
  if (accepts.length > 0 && !accepts.includes(value)) {
    return {
      ok: false,
      message: `Invalid value "${value}" for ${key}. Expected: ${accepts.join(" | ")}.`,
    };
  }
  // Open shapes (`<slug>`, `<n>`) are validated by probing the option's own
  // apply: a value it would ignore is refused before anything is written.
  const probe = menu.empty();
  option.apply(probe, value);
  if (
    accepts.length === 0 &&
    option.show(probe) === option.show(menu.empty())
  ) {
    return {
      ok: false,
      message: `Invalid value "${value}" for ${key}.`,
    };
  }

  const resolved = resolveSettingsFile(workspaceRoot, agentDir);
  if (resolved.refused !== undefined) {
    return {
      ok: false,
      message: `The config file at ${resolved.path} is not a writable file inside the workspace; nothing was written.`,
    };
  }
  let parsed: Record<string, unknown> = {};
  const loaded = resolved.exists
    ? resolved.raw !== undefined
      ? parseProfileConfig(resolved.raw)
      : undefined
    : undefined;

  if (resolved.exists) {
    if (resolved.raw === undefined) {
      return {
        ok: false,
        message: `The config file at ${resolved.path} could not be read; nothing was written.`,
      };
    }
    if (loaded === undefined && resolved.raw.trim().length > 0) {
      return {
        ok: false,
        message: `The config file at ${resolved.path} is not valid JSON; fix it by hand before using /${settingsCommandName()}.`,
      };
    }
    parsed = { ...(loaded as Record<string, unknown> | undefined) };
  }

  const state: SettingsState = {
    platform: { ...(loaded?.platform ?? {}) },
    admission: { ...(loaded?.admission ?? {}) },
  };
  option.apply(state, value);

  parsed.platform = state.platform;
  if (Object.keys(state.admission).length > 0)
    parsed.admission = state.admission;
  else delete parsed.admission;

  const body = JSON.stringify(parsed, null, "\t") + "\n";
  const target = resolveSettingsWrite(workspaceRoot);
  if (target.refused !== undefined) {
    return {
      ok: false,
      message: `The config file at ${target.path} is not a writable file inside the workspace; nothing was written.`,
    };
  }
  try {
    mkdirSync(dirname(target.path), { recursive: true });
    writeFileSync(target.path, body, "utf8");
  } catch (error) {
    return {
      ok: false,
      message: `Could not write ${target.path} (${error instanceof Error ? error.message : String(error)}).`,
    };
  }
  return {
    ok: true,
    message: `${key} = ${option.show(state)} — written to ${target.path}`,
  };
}

/** The `show` render: effective file values plus the env-override notes. */
export function buildSettingsMessage(resolved: ResolvedSettingsFile): string {
  const loaded =
    resolved.raw !== undefined ? parseProfileConfig(resolved.raw) : undefined;
  const state = settingsMenu().empty();
  if (loaded?.platform !== undefined)
    Object.assign(state.platform, loaded.platform);
  if (loaded?.admission !== undefined)
    Object.assign(state.admission, loaded.admission);
  const values: MenuState = {};
  for (const option of settingsMenu().options) {
    values[option.value] = option.show(state);
  }
  return menuStatus(settingsMenu(), values, resolved.path, resolved.exists);
}

/** The usage line `<command> help` prints. */
export function settingsLine(): string {
  return menuLine(settingsMenu());
}

export interface SettingsCommandOptions {
  /** Workspace the config search starts from; defaults to the process cwd. */
  workspaceRoot?: string;
  /** Injectable pi agent dir (tests); defaults to the host's agent dir. */
  agentDir?: string;
}

/**
 * Register `<id>-settings` over the parametric menu framework: the framework's
 * dispatch (`runMenu`) answers the handler and its completions come from the
 * same option table. No-ops on hosts without `registerCommand`.
 */
export function registerSettingsCommand(
  pi: ExtensionAPI,
  options: SettingsCommandOptions = {},
): void {
  if (typeof pi.registerCommand !== "function") return;

  const menu = settingsMenu();
  const workspaceRoot = options.workspaceRoot ?? process.cwd();

  pi.registerCommand(menu.name, {
    description: menu.description,
    getArgumentCompletions: (argumentPrefix: string) =>
      menuCompletions(menu, argumentPrefix),
    handler: async (args: string, ctx: ExtensionCommandContext) => {
      const agentDir = options.agentDir ?? (await getAgentDir());
      const result = await runMenu(menu, args, { workspaceRoot, agentDir });
      ctx.ui.notify(result.message, result.level);
    },
  });
}
