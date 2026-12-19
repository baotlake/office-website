# v9.3.0.24-1

ONLYOFFICE 9.3 editor pages, as deployed before the per-CDN folders. Legacy.

- Their `<base href>` points to `https://office-editor.ziziyi.com/v9.3.0.24-1/`
  (Cloudflare).
- They register ONLYOFFICE's own service worker
  (`document_editor_service_worker.js`, in this folder). The site's /sw.js
  unregisters it and reads what it cached.
- Replaced by `v9.3.0.24-2-cf` and `v9.3.0.24-2-eo`. Kept for tabs and cached
  site versions still using it; delete it once those are gone.
- Never changed once deployed (this README is the only file added since).

See docs/editor-versions.md.
