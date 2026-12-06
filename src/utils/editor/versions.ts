/**
 * Editor versions: the ONLYOFFICE assets and the x2t converter that go with
 * them.
 *
 * Each version has its own asset folder (its pages on this site, which may
 * load the heavy files from a CDN through their <base href>), and an x2t
 * build that reads and writes the same binary format as its sdkjs.
 *
 * A document is opened with one version and keeps it: a draft's edits are
 * changes recorded by that version's editor, which another version may not
 * replay. The active version is the one of the document being edited.
 */

export interface EditorVersion {
  /** Stored with drafts and settings, e.g. "9.3" */
  id: string;
  /** The site's folder of this version's editor pages, e.g. "/v9.3.0.24-1" */
  root: string;
  /** The folder of the matching x2t build (x2t.js, x2t.wasm), e.g. "/x2t-3/" */
  x2t: string;
}

const VERSIONS: EditorVersion[] = [
  {
    id: "9.3",
    // Docker builds set the folder of the assets they copy in
    root: import.meta.env.VITE_APP_ROOT || "/v9.3.0.24-1",
    // Never changed once deployed: a new x2t build gets a new folder
    x2t: "/x2t-3/",
  },
];

export const DEFAULT_EDITOR_VERSION = VERSIONS[0]!.id;

export function listEditorVersions(): readonly EditorVersion[] {
  return VERSIONS;
}

/**
 * The version with id `id`; the default one for none (drafts from before
 * versions were recorded were made with it) or for one this build no longer
 * has.
 */
export function getEditorVersion(id?: string | null): EditorVersion {
  return VERSIONS.find((version) => version.id === id) ?? VERSIONS[0]!;
}

/**
 * The version new documents open with. Only the default for now; a setting
 * will choose it.
 */
export function getPreferredEditorVersion(): EditorVersion {
  return getEditorVersion(DEFAULT_EDITOR_VERSION);
}

let active = VERSIONS[0]!;

/** The version of the document being edited (set by the editor server). */
export function getActiveEditorVersion(): EditorVersion {
  return active;
}

export function setActiveEditorVersion(version: EditorVersion) {
  active = version;
}
