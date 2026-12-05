import { useAppStore } from "@/store";
import { EditorServer } from "./server";
import { m } from "@/paraglide/messages.js";

let server: EditorServer | undefined;

/**
 * Creates the browser-only editor session on demand. Keeping it outside the
 * app store prevents non-editor routes from loading the converter runtime.
 */
export function getEditorServer() {
  if (!server) {
    server = new EditorServer({
      getState: () => {
        const { name, plugins } = useAppStore.getState();
        return { name: name.trim() || m.default_author_name(), plugins };
      },
    });
  }

  return server;
}
