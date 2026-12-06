<p align="center">
  <img src="./public/logo.svg" width="120" height="120" alt="Office App Logo">
</p>

<h1 align="center">ZIZIYI Office</h1>

<p align="center">
  <strong>在浏览器里打开、编辑和保存 Word、Excel、PowerPoint 文件。免费、私密、无需安装。</strong>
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

**ZIZIYI Office** 让你直接在浏览器里打开、编辑和新建 Word、Excel、PowerPoint 文档——无需安装，无需注册，也不用上传文件。文档始终留在你自己的电脑上：在本机打开、在本机编辑、在本机保存。

### 🌍 访问地址

- **[o.ziziyi.com](https://o.ziziyi.com/)**：亚太地区（中国、日本、新加坡等）访问更快，域名也更好记。
- **[office.ziziyi.com](https://office.ziziyi.com/)**：推荐亚太以外地区使用。

## ✨ 亮点

- **📂 支持常用 Office 文件**：Word、Excel、PowerPoint（`.docx`、`.xlsx`、`.pptx`），旧版 `.doc`、`.xls`、`.ppt`，以及 PDF。
- **🔒 隐私优先**：文件在浏览器里打开和编辑，不会上传到服务器。
- **💾 像桌面软件一样保存**：按 `Ctrl+S`，修改直接写回你打开的文件。新文档第一次保存时选好位置，之后一直保存到那里。
- **📝 不怕丢失修改**：每一处修改都会随时保留。刷新页面、关掉标签页、重启浏览器，修改都还在；再次打开同一文件，会从上次的地方继续。
- **🖼️ 最近文档一目了然**：最近编辑的文档带缩略图预览，没保存的会明确标出来。
- **🖨️ 打印与导出**：打印、另存为 PDF 等其他格式，或把页面导出为图片。
- **🔤 使用你的字体**：可以使用电脑上已安装的字体，也可以添加字体文件，让文档按原样显示。
- **📲 安装为应用**：像桌面软件一样安装，并直接用它打开电脑上的 Office 文件。
- **🧩 模板与插件**：从现成模板开始，并使用内置插件。
- **🤖 支持 AI 助手**：浏览器里的 AI 智能体可以通过 WebMCP 读取和编辑当前文档。
- **🌐 50 多种语言**：支持简体中文、繁體中文、English、日本語、Deutsch、Français、Español 等多种语言。

## 💾 保存文档

修改总是先保留在浏览器里，不会丢失。保存则是把它们写进文件：

- **保存**（`Ctrl+S`）会更新你打开的文件。如果期间文件被其他程序改过，可以选择覆盖还是另存副本。
- **另存为/下载** 和以前一样，下载一份所选格式的副本。
- 首页会给有未保存修改的文档标上 **未保存**。修改都已保存的旧副本会自动清理。

| 浏览器 | 保存 |
| --- | --- |
| Chrome、Edge（桌面版） | 直接保存到你的文件 |
| Safari、Firefox、移动端浏览器 | 修改保留在浏览器中，需要文件时下载一份副本 |

## 👩‍💻 开发者

基于 [TanStack Start](https://tanstack.com/start)、[ONLYOFFICE](https://github.com/ONLYOFFICE/web-apps) 和浏览器内文档转换（[x2t WASM](https://github.com/cryptpad/onlyoffice-x2t-wasm)）构建。网站以静态文件部署，所有文档处理都在浏览器中完成。

### 快速开始

需要 Node.js 22+ 和 pnpm。

```bash
pnpm install
pnpm dev          # http://localhost:3000
pnpm test         # 单元测试
pnpm check        # lint + 类型检查
```

如需使用自定义的本地 OnlyOffice 资源目录，复制 `.env.example` 为 `.env` 并设置 `VITE_APP_ROOT`。

### 构建与部署

- **生产构建**：`pnpm build`
- **静态产物**：`dist/client`（不使用 TanStack Start 的服务端产物，文档处理保持在浏览器中）
- **Docker 镜像**：`./build.sh [DocumentServer 版本] [资源版本]`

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
