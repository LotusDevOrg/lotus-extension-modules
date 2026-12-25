// SPDX-License-Identifier: MIT
// How the lint reads the files: the compiler's options, for the types and for
// where an import leads.
import path from 'node:path';
import ts from 'typescript';

const OPTIONS = {
    noEmit: true,
    strict: true,
    allowJs: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    moduleDetection: ts.ModuleDetectionKind.Force,
    lib: ['lib.es2022.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'],
    types: [],
    skipLibCheck: true,
    skipDefaultLibCheck: true,
};

/** For the tree `dir`. `sdk`: the files 'lotus-site-sdk' may be, the first that is there. */
export const optionsFor = (dir, sdk = [path.join(dir, 'sdk/index.ts')]) => ({ ...OPTIONS, baseUrl: dir, paths: { 'lotus-site-sdk': sdk } });
