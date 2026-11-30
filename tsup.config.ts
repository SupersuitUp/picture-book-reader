import { defineConfig } from "tsup";

// Two builds.
//
// 1. The library: `src/index.ts` as ESM with type files. React, react-dom and
//    react-pageflip stay external (they are peer dependencies), so a React app
//    keeps one copy of React.
// 2. The mount bundle: `src/mount.tsx` with EVERYTHING inside (React, react-dom,
//    react-pageflip), for a static page with no build of its own. It ships twice:
//    `mount.js` (ESM, `import { mountReader }`) and `mount.global.js` (a classic
//    script that sets `window.PictureBookReader`). The CSS is never bundled into
//    JavaScript; it is its own export, `reader.css`.
export default defineConfig([
  {
    entry: { index: "src/index.ts" },
    format: ["esm"],
    dts: true,
    sourcemap: true,
    target: "es2020",
    // The reader is a client component. esbuild drops the per-file directive
    // when it bundles, so it goes back on as a banner, or a Next.js server
    // component that renders the reader would try to run it on the server.
    banner: { js: '"use client";' },
    external: ["react", "react-dom", "react-pageflip", "react/jsx-runtime"],
  },
  {
    entry: { mount: "src/mount.tsx" },
    format: ["esm", "iife"],
    globalName: "PictureBookReader",
    dts: true,
    sourcemap: true,
    minify: true,
    target: "es2020",
    platform: "browser",
    noExternal: [/.*/],
    splitting: false,
    define: { "process.env.NODE_ENV": '"production"' },
    outExtension: ({ format }) => ({ js: format === "iife" ? ".global.js" : ".js" }),
  },
]);
