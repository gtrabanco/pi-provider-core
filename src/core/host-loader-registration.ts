/**
 * Registers Pi-mapped host package loaders for the root and `./core` entries.
 *
 * The static `typebox` peer keeps this module's chunk out of Node's native
 * loader in a clean Pi plugin install, so Pi's jiti extension loader
 * transpiles it and rewrites the dynamic host imports below through Pi's
 * extension module mapping (issue #51). Those entries already resolve typebox
 * statically; `./pi` and `./pi-roam` do not import this module.
 */

import "typebox";
import { registerHostPackageLoaders } from "./host-lazy.ts";

registerHostPackageLoaders({
  codingAgent: () => import("@earendil-works/pi-coding-agent"),
  piAi: () => import("@earendil-works/pi-ai"),
});
