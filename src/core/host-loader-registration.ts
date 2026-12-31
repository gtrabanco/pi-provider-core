/**
 * Registers the host packages for the `./pi` entry.
 *
 * Pi's loader maps static host imports; a dynamic import in a natively loaded
 * chunk does not reach that mapping (jiti detail Pi does not document:
 * https://github.com/earendil-works/pi/issues/10228). Keeping the host
 * packages in the `./pi` static graph gives the core the namespaces Pi
 * resolved, without host packages at the root/core/pi-roam evaluation sites.
 */

import * as piCodingAgent from "@earendil-works/pi-coding-agent";
import * as piAi from "@earendil-works/pi-ai";
import { registerHostPackages } from "./host-lazy.ts";

registerHostPackages({ codingAgent: piCodingAgent, piAi });
