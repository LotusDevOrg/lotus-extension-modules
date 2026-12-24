// SPDX-License-Identifier: MIT
// The module being developed: scripts/dev-extension.mjs points this name at
// the file given with --module.
declare module 'lotus-dev-module' {
    const mod: import('lotus-site-sdk').SiteModule;
    export default mod;
}
