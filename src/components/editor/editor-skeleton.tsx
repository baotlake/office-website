/**
 * Shown under the editor frame while the editor's first page loads, so the
 * screen isn't blank. It sits below the frame: once the frame draws anything
 * (ONLYOFFICE's own skeleton, then the editor, both opaque) it covers this,
 * with nothing to watch or remove. The frame is transparent until then.
 *
 * Shapes and colors follow ONLYOFFICE's skeleton (#loading-mask in the
 * editors' index.html, v9), the same for every kind of editor.
 */
const LIGHT = {
  canvas: "#f3f3f3",
  controls: "#ffffff",
  tab: "#eaeaea",
  button: "#f9f9f9",
  page: "#ffffff",
  pageBorder: "#dde0e5",
  line: "rgba(0,0,0,.05)",
};

const DARK = {
  canvas: "#222222",
  controls: "#404040",
  tab: "#585858",
  button: "#585858",
  // The document stays light unless its own dark mode is on
  page: "#ffffff",
  pageBorder: "#555555",
  line: "rgba(0,0,0,.05)",
};

// Widths of the toolbar's button groups (two rows each), as in ONLYOFFICE's
// skeleton; a wide block fills the rest
const TOOLBAR_GROUPS = [63, 234, 189];
const PAGE_LINES = 22;

export function EditorSkeleton({ dark }: { dark: boolean }) {
  const c = dark ? DARK : LIGHT;
  return (
    <div
      aria-hidden="true"
      className="absolute inset-0 flex flex-col overflow-hidden"
      style={{ background: c.canvas }}
    >
      {/* Title bar: the tabs */}
      <div className="flex h-14 shrink-0 items-end gap-5 px-5 pb-2">
        {Array.from({ length: 6 }, (_, i) => (
          <span key={i} className="h-3 w-[50px]" style={{ background: c.tab }} />
        ))}
      </div>
      {/* Toolbar: two rows of button groups */}
      <div className="shrink-0 px-2.5">
        <div
          className="flex h-[84px] items-center gap-3 rounded-lg px-2 shadow-[0_1px_3px_0_rgba(0,0,0,0.1),0_1px_2px_0_rgba(0,0,0,0.06)]"
          style={{ background: c.controls }}
        >
          {TOOLBAR_GROUPS.map((width) => (
            <div key={width} className="flex shrink-0 flex-col gap-[5px]" style={{ width }}>
              <span className="h-5" style={{ background: c.button }} />
              <span className="h-5" style={{ background: c.button }} />
            </div>
          ))}
          <span className="h-11 min-w-0 flex-1" style={{ background: c.button }} />
        </div>
      </div>
      {/* A page with lines of text */}
      <div className="min-h-0 flex-1 overflow-hidden px-4">
        <div
          className="mx-auto mt-[53px] flex w-full max-w-[794px] flex-col gap-[30px] px-[80px] pt-[80px] pb-10"
          style={{ background: c.page, border: `1px solid ${c.pageBorder}` }}
        >
          {Array.from({ length: PAGE_LINES }, (_, i) => (
            <span key={i} className="h-[15px]" style={{ background: c.line }} />
          ))}
        </div>
      </div>
    </div>
  );
}
