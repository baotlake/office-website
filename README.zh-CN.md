<p align="center">
  <img src="./public/logo.svg" width="120" height="120" alt="Office App Logo">
</p>

<h1 align="center">ZIZIYI Office</h1>

<p align="center">
  <strong>一款现代化、本地优先的 Office 文档预览与编辑解决方案。</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/%E7%89%88%E6%9C%AC-0.1.0-blue.svg" alt="Version">
  <img src="https://img.shields.io/badge/%E6%A1%86%E6%9E%B6-TanStack%20Start-black.svg" alt="Framework">
  <img src="https://img.shields.io/badge/%E8%AE%B8%E5%8F%AF%E8%AF%81-AGPL%20v3-orange.svg" alt="License">
  <a href="https://o.ziziyi.com/">
    <img src="https://img.shields.io/badge/%E7%BD%91%E7%AB%99-o.ziziyi.com-blue.svg" alt="Website">
  </a>
</p>

<p align="center">
  <a href="https://o.ziziyi.com/"><strong>🚀 在线演示</strong></a> | <span>中文版</span> | <a href="README.md">English</a>
</p>

<p align="center">
  <strong>快速创建:</strong>
  <a href="https://o.ziziyi.com/editor?new=docx">📄 Word 文档</a> | 
  <a href="https://o.ziziyi.com/editor?new=xlsx">📊 Excel 表格</a> | 
  <a href="https://o.ziziyi.com/editor?new=pptx">📽️ PowerPoint 幻灯片</a>
</p>

---

## 🚀 概览

**ZIZIYI Office** 是一款强大的 Web 应用程序，旨在为您提供在浏览器中直接查看和编辑 Office 文档（Word、Excel、PowerPoint）的无缝体验。它基于“本地优先”的设计理念，在提供桌面级编辑体验的同时，确保您的文档隐私和安全。

### 🌍 访问选项

- **亚太地区优化访问 ([o.ziziyi.com](https://o.ziziyi.com/))**：部署于 EdgeOne 平台。域名更简短易记，且在亚太地区（如中国、日本、新加坡等）网络连接速度更快。
- **全球通用访问 ([office.ziziyi.com](https://office.ziziyi.com/))**：部署于 Cloudflare Pages 平台。建议亚太地区以外的用户使用。

## ✨ 核心特性

- **📂 多格式支持**: 支持打开和编辑 `.docx`、`.xlsx` 和 `.pptx` 文件。
- **🔒 本地优先**: 所有文件均在浏览器本地处理，确保数据隐私。
- **⚡ 快速且响应迅速**: 基于 TanStack Start 构建，并针对性能进行了优化。
- **🛠️ 丰富工具**: 集成了先进的编辑功能。
- **📦 持久化存储**: 使用 IndexedDB 进行本地文件管理。
- **🌐 云端集成**: 通过 Uppy 轻松选择文件（支持 Google Drive、Dropbox、OneDrive）。

## 🛠️ 技术栈

- **框架**: [TanStack Start](https://tanstack.com/start)
- **状态管理**: [Zustand](https://github.com/pmndrs/zustand)
- **UI 组件**: [Radix UI](https://www.radix-ui.com/) & [Lucide Icons](https://lucide.dev/)
- **数据库**: [IndexedDB](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API) (通过 `idb`)
- **部署**: [Cloudflare Pages](https://pages.cloudflare.com/)

## 🛠️ 快速开始

### 前提条件

- Node.js 22+
- pnpm (推荐)

### 安装步骤

1. 克隆仓库:

   ```bash
   git clone <repository-url>
   cd website
   ```

2. 安装依赖:

   ```bash
   pnpm install
   ```

   如需使用自定义的本地 OnlyOffice 静态资源目录，将 `.env.example` 复制为
   `.env`，并设置 `VITE_APP_ROOT`。

3. 启动开发服务器:

   ```bash
   pnpm dev
   ```

4. 在浏览器中访问 [http://localhost:3000](http://localhost:3000)。

## 🚢 部署

### 安装为应用

通过 HTTPS（或 localhost）访问时，支持的浏览器可将网站安装为独立应用。
浏览器提供安装能力时，页面会显示“安装应用”按钮；应用菜单还包含新建文档快捷方式。

桌面版 Chrome、Edge 等 Chromium 浏览器安装应用并批准文件处理后，可在系统的
“打开方式”中使用本应用打开 DOCX、DOC、XLSX、XLS、PPTX、PPT 和 PDF。
每个文件通过 `/open` 入口在新应用窗口中打开。不支持文件关联的浏览器仍可使用
文件选择器和拖放。此安装功能不提供离线编辑，也不会新增 Service Worker；
编辑器现有的 Service Worker 继续管理自身资源。

项目使用 TanStack Start 路由和静态预渲染。生产部署仅托管
`dist/client` 静态文件，不运行 TanStack Start 的服务端产物。因此应保持文档
处理在浏览器内完成；若需要 server function，需先将部署方式调整为运行
`dist/server`。

- **生产环境构建**: `pnpm build`
- **静态产物目录**: `dist/client`
- **Docker 镜像**: `./build.sh [DocumentServer 版本] [资源修订号]`

## 🤝 贡献

欢迎贡献！请随时提交 Pull Request 或开启 Issue。

## 📜 许可证

本项目采用 **GNU Affero General Public License Version 3 (AGPL v3)** 开源协议。

## 🙏 鸣谢

特别感谢以下开源项目，是它们让本项目成为可能：

- [ONLYOFFICE Web Apps](https://github.com/ONLYOFFICE/web-apps)
- [OnlyOffice x2t WASM](https://github.com/cryptpad/onlyoffice-x2t-wasm) - 浏览器内高性能文档转换。
- [ONLYOFFICE SDKJS](https://github.com/ONLYOFFICE/sdkjs)
- [Office Converters](https://github.com/cryptpad/office-converters)

---

<p align="center">
  用心打造更好的办公体验。❤️
</p>
