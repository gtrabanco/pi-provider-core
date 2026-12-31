/**
 * The pi coding-agent namespace: adapters that wire the core onto the
 * `@earendil-works/pi-coding-agent` ExtensionAPI (commands, tools, provider
 * registration). Populated as the first provider package migrates; consumed
 * via `pi-provider-core/pi`.
 */

// Static on purpose: registers Pi's host packages (see core/host-loader-registration.ts).
import "../core/host-loader-registration.ts";

export {
  registerDebugCommand,
  type DebugCommandDeps,
} from "../core/debug-command.ts";
export { registerUsageCommand } from "../core/usage.ts";
export {
  registerSettingsCommand,
  type SettingsCommandOptions,
} from "../core/settings-command.ts";
export { registerGpuCommand } from "../core/command.ts";
export {
  registerMenuCommand,
  type MenuCommandOptions,
} from "./menu-command.ts";
export {
  defineMenu,
  menuCompletions,
  menuFileName,
  menuHelp,
  menuLine,
  menuStatus,
  runMenu,
  setMenuValue,
  resolveMenuFile,
  type MenuCompletionItem,
  type MenuContext,
  type MenuOption,
  type MenuResult,
  type MenuSpec,
  type StepResult,
  type ResolvedMenuFile,
} from "../core/menu-command.ts";
export { registerGpuShellGuard } from "../core/shell-guard.ts";
export {
  gpuToolsEnabled,
  gpuToolsEnvNames,
  GPU_TOOLS_SUFFIX,
  GPU_MCP_SUFFIX,
} from "../core/gate.ts";
export { mediaToolsEnabled } from "../core/media-gate.ts";
export {
  evaluateDeciderToolPolicy,
  registerDeciderHooks,
  type DeciderHooksOptions,
} from "../core/decider.ts";
