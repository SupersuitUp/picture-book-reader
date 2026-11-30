/**
 * Where the reader fetches each file from.
 *
 * Every art and audio file the reader requests goes through ONE function,
 * `resolveAsset(kind, name)`:
 *
 *   kind "art"    name "spread-00-cover.webp", "spread-01.webp", ...
 *   kind "audio"  name "cover.mp3", "front-note.mp3", "spread-01.mp3",
 *                 "end.mp3", and each clip's ".timings.json"
 *
 * The default, `assetsAt(assetBase)`, is the old layout: art under
 * `${assetBase}/spreads/`, narration under `${assetBase}/audio/`. A host whose
 * files are not plain paths (a key on every request, a signed URL per file)
 * passes its own resolver instead, and no address can skip it.
 */

export type AssetKind = "art" | "audio";
export type AssetResolver = (kind: AssetKind, name: string) => string;

/** A base path (the old `assetBase`) or a resolver. */
export type AssetSource = string | AssetResolver;

const FOLDER: Record<AssetKind, string> = { art: "spreads", audio: "audio" };

/** The default resolver: `${assetBase}/spreads/<name>` and `${assetBase}/audio/<name>`. */
export function assetsAt(assetBase: string): AssetResolver {
  return (kind, name) => `${assetBase}/${FOLDER[kind]}/${name}`;
}

/** A base path or a resolver, as a resolver. */
export function toResolver(source: AssetSource): AssetResolver {
  return typeof source === "function" ? source : assetsAt(source);
}
