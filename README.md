<p align="center">
  <img src="./public/logo.svg" width="120" height="120" alt="Office App Logo">
</p>

<h1 align="center">ZIZIYI Office</h1>

<p align="center">
  <strong>A modern, local-first Office document preview and editing solution.</strong>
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

**ZIZIYI Office** is a powerful web application designed to provide a seamless experience for viewing and editing Office documents (Word, Excel, PowerPoint) directly in your browser. Built with a "local-first" philosophy, it ensures your documents remain private and secure while providing a desktop-class editing experience.

### 🌍 Access Options

- **Global ([office.ziziyi.com](https://office.ziziyi.com/))**: Hosted on Cloudflare Pages. Recommended for users outside the Asia-Pacific region.
- **Asia-Pacific Optimized ([o.ziziyi.com](https://o.ziziyi.com/))**: Hosted on EdgeOne. Features a shorter, easier-to-remember domain and offers faster access for users in the Asia-Pacific region (e.g., China, Japan, Singapore).

## ✨ Key Features

- **📂 Multi-Format Support**: Open and edit `.docx`, `.xlsx`, and `.pptx` files.
- **🔒 Local-First**: Files are processed locally in your browser, ensuring data privacy.
- **⚡ Fast & Responsive**: Built with TanStack Start and optimized for performance.
- **🛠️ Rich Tools**: Integrated with advanced editing capabilities.
- **📦 Persistent Storage**: Uses IndexedDB for local file management.
- **🌐 Cloud Integration**: Easy file selection via Uppy (Google Drive, Dropbox, OneDrive).

## 🛠️ Technology Stack

- **Framework**: [TanStack Start](https://tanstack.com/start)
- **State Management**: [Zustand](https://github.com/pmndrs/zustand)
- **UI Components**: [Radix UI](https://www.radix-ui.com/) & [Lucide Icons](https://lucide.dev/)
- **Database**: [IndexedDB](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API) (via `idb`)
- **Deployment**: [Cloudflare Pages](https://pages.cloudflare.com/)

## 🛠️ Getting Started

### Prerequisites

- Node.js 22+
- pnpm (recommended)

### Installation

1. Clone the repository:

   ```bash
   git clone <repository-url>
   cd website
   ```

2. Install dependencies:

   ```bash
   pnpm install
   ```

   To use a custom local OnlyOffice asset directory, copy `.env.example` to
   `.env` and set `VITE_APP_ROOT`.

3. Run the development server:

   ```bash
   pnpm dev
   ```

4. Open [http://localhost:3000](http://localhost:3000) in your browser.

## 🚢 Deployment

### Install as an app

On HTTPS (or localhost), supporting browsers can install the website as a
standalone app. An **Install app** button appears when the browser offers
installation. The app manifest also provides shortcuts for new documents.

Installed desktop Chromium browsers, including Chrome and Edge, can register
the app as an **Open with** handler for DOCX, DOC, XLSX, XLS, PPTX, PPT, and PDF.
After browser approval, each file opens in a new app window through `/open`.
Browsers without file handling support retain the regular file picker and
drag-and-drop workflow. Installation does not add offline editing or a new
service worker; the existing editor service worker remains responsible for
its own resources.

The application uses TanStack Start for routing and static prerendering. The
production deployment serves `dist/client` as static files; it does not run the
TanStack Start server output. Keep document processing in the browser and do
not add server functions unless the deployment is changed to run `dist/server`.

- **Production Build**: `pnpm build`
- **Static output**: `dist/client`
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
