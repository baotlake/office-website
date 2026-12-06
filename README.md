<p align="center">
  <img src="./public/logo.svg" width="120" height="120" alt="Office App Logo">
</p>

<h1 align="center">ZIZIYI Office</h1>

<p align="center">
  <strong>Open, edit and save Word, Excel and PowerPoint files in your browser. Free, private, nothing to install.</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/version-0.1.0-blue.svg" alt="Version">
  <img src="https://img.shields.io/badge/framework-TanStack%20Start-black.svg" alt="Framework">
  <img src="https://img.shields.io/badge/license-AGPL%20v3-orange.svg" alt="License">
  <a href="https://office.ziziyi.com/">
    <img src="https://img.shields.io/badge/website-office.ziziyi.com-blue.svg" alt="Website">
  </a>
</p>

<p align="center">
  <a href="https://office.ziziyi.com/"><strong>🚀 Live Demo</strong></a> | <a href="README.zh-CN.md">中文版</a> | <span>English</span>
</p>

<p align="center">
  <strong>Quick Create:</strong>
  <a href="https://office.ziziyi.com/editor?new=docx">📄 Word</a> | 
  <a href="https://office.ziziyi.com/editor?new=xlsx">📊 Excel</a> | 
  <a href="https://office.ziziyi.com/editor?new=pptx">📽️ PowerPoint</a>
</p>

---

## 🚀 Overview

**ZIZIYI Office** lets you open, edit and create Word, Excel and PowerPoint documents right in your browser — no installation, no sign-up, no uploads. Your documents never leave your computer: they are opened, edited and saved on your own device.

### 🌍 Where to Use It

- **[office.ziziyi.com](https://office.ziziyi.com/)**: recommended worldwide.
- **[o.ziziyi.com](https://o.ziziyi.com/)**: faster in the Asia-Pacific region (China, Japan, Singapore and nearby).

## ✨ Highlights

- **📂 Works with your Office files**: Word, Excel and PowerPoint (`.docx`, `.xlsx`, `.pptx`), older `.doc`, `.xls`, `.ppt` files, and PDF.
- **🔒 Private by design**: Files are opened and edited in your browser and are never uploaded to a server.
- **💾 Saves like a desktop app**: Press `Ctrl+S` and your changes go straight back into the file you opened. New documents ask where to save once, then keep saving there.
- **📝 Never lose your work**: Every change is kept as you type. Refresh the page, close the tab or restart the browser — your edits are still there, and opening the file again picks up where you left off.
- **🖼️ See your recent work at a glance**: Recent documents show a thumbnail preview, and unsaved ones are clearly marked.
- **🖨️ Print and export**: Print, download in other formats such as PDF, or export pages as images.
- **🔤 Your fonts**: Use the fonts installed on your computer, or add your own font files, so documents look the way they should.
- **📲 Install as an app**: Install it like a desktop app and open Office files with it from your computer.
- **🧩 Templates and plugins**: Start from ready-made templates and use built-in plugins.
- **🤖 Works with AI assistants**: AI agents in the browser can read and edit the open document through WebMCP.
- **🌐 50+ languages**: Available in English, 简体中文, 繁體中文, 日本語, Deutsch, Français, Español and many more.

## 💾 Saving Your Documents

Your edits are always kept in the browser first, so nothing is lost. Saving puts them into a file:

- **Save** (`Ctrl+S`) updates the file you opened. If it was changed by another program in the meantime, you choose whether to overwrite it or save a copy.
- **Download as** gives you a copy in another format, as before.
- Documents with unsaved changes are marked **Unsaved** on the home page. Older copies whose changes are already saved are tidied up automatically.

| Browser | Saving |
| --- | --- |
| Chrome, Edge (desktop) | Saves directly to your file |
| Safari, Firefox, mobile browsers | Changes are kept in the browser; download a copy to get the file |

## 👩‍💻 For Developers

Built with [TanStack Start](https://tanstack.com/start), [ONLYOFFICE](https://github.com/ONLYOFFICE/web-apps) and in-browser document conversion ([x2t WASM](https://github.com/cryptpad/onlyoffice-x2t-wasm)). The site is deployed as static files; all document processing happens in the browser.

### Getting Started

Requires Node.js 22+ and pnpm.

```bash
pnpm install
pnpm dev          # http://localhost:3000
pnpm test         # unit tests
pnpm check        # lint + typecheck
```

To use a custom local OnlyOffice asset directory, copy `.env.example` to `.env` and set `VITE_APP_ROOT`.

### Build and Deploy

- **Production build**: `pnpm build`
- **Static output**: `dist/client` (the TanStack Start server output is not used; keep document processing in the browser)
- **Docker image**: `./build.sh [DocumentServer version] [asset revision]`

## 🤝 Contributing

Contributions are welcome! Please feel free to submit a Pull Request or open an issue.

## 📜 License

This project is licensed under the **GNU Affero General Public License Version 3 (AGPL v3)**.

## 🙏 Acknowledgments

Special thanks to the following projects that made this possible:

- [ONLYOFFICE Web Apps](https://github.com/ONLYOFFICE/web-apps)
- [OnlyOffice x2t WASM](https://github.com/cryptpad/onlyoffice-x2t-wasm) - High-performance document conversion in the browser.
- [ONLYOFFICE SDKJS](https://github.com/ONLYOFFICE/sdkjs)
- [Office Converters](https://github.com/cryptpad/office-converters)

---

<p align="center">
  Built with ❤️ for a better office experience.
</p>
