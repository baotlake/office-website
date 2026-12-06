import { toast } from "sonner";
import { m } from "@/paraglide/messages.js";
import type { SaveAnswer, SaveUi } from "@/utils/editor/save";

/**
 * The save steps' questions and results as toasts. A question waits for an
 * answer (closing it means no): the answer comes from the button's click,
 * which gives the next step (permission prompt, file picker) the user
 * activation it needs.
 */
export function createSaveToasts(): SaveUi {
  const ask = (
    title: string,
    { description, yes, alternative }: {
      description?: string;
      yes: string;
      /** A second answer (the cancel button's place) */
      alternative?: { label: string; answer: SaveAnswer };
    },
  ) =>
    new Promise<SaveAnswer>((resolve) => {
      let answered = false;
      const answer = (value: SaveAnswer) => {
        if (answered) return;
        answered = true;
        resolve(value);
      };
      toast(title, {
        description,
        duration: Infinity,
        closeButton: true,
        action: { label: yes, onClick: () => answer("yes") },
        cancel: alternative
          ? { label: alternative.label, onClick: () => answer(alternative.answer) }
          : undefined,
        onDismiss: () => answer("no"),
        onAutoClose: () => answer("no"),
      });
    });

  return {
    ask(question, name) {
      if (question === "permission") {
        return ask(m.save_permission_title({ name }), {
          description: m.save_permission_body(),
          yes: m.save_file(),
        });
      }
      if (question === "pick") {
        return ask(m.save_pick_title({ name }), { yes: m.choose_location() });
      }
      return ask(m.save_conflict_title({ name }), {
        description: m.save_conflict_body(),
        yes: m.overwrite(),
        alternative: { label: m.save_as_copy(), answer: "save-as" },
      });
    },
    saved(name) {
      toast.success(m.saved_to_file({ name }));
    },
    kept(_name, download) {
      toast(m.save_kept_title(), {
        description: m.save_kept_body(),
        duration: 8000,
        action: { label: m.download_copy(), onClick: download },
      });
    },
    failed(name, error) {
      toast.error(m.save_failed({ name }), {
        description: `${m.save_failed_body()} ${error instanceof Error ? error.message : ""}`.trim(),
        duration: 10000,
      });
    },
  };
}

/** Opening a file continued its draft (open-file.ts): say so. */
export function showOpenNotice(notice: { kind: "continued" | "file-changed"; name: string }) {
  if (notice.kind === "continued") {
    toast(m.continued_draft({ name: notice.name }), {
      description: m.continued_draft_hint(),
      duration: 8000,
    });
  } else {
    toast.warning(m.continued_draft_file_changed({ name: notice.name }), {
      description: m.continued_draft_file_changed_hint(),
      duration: 12000,
    });
  }
}

/** Downloads a file (the browser's own download). */
export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
