// The reader's stylesheet ships as its own file, `dist/reader.css`, exported as
// `@supersuit/picture-book-reader/reader.css`. It is copied, never bundled into
// JavaScript, so a host decides where and when it loads.
import { copyFileSync, mkdirSync } from "node:fs";
mkdirSync("dist", { recursive: true });
copyFileSync("src/reader.css", "dist/reader.css");
console.log("dist/reader.css");
