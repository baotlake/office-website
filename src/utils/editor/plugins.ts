export const pluginsBase = "https://office-plugins.ziziyi.com/v9/sdkjs-plugins";

export const allPlugins = [
  "ai",
  "apertium",
  "autocomplete",
  "bergamot",
  "chess",
  "cvbuilder",
  "datepicker",
  "deepl",
  "doc2md",
  "drawio",
  "easybib",
  "glavred",
  "grammalecte",
  "highlightcode",
  "html",
  "icons",
  "idphoto",
  "insertQR",
  "jitsi",
  "languagetool",
  "marketplace",
  "mathpix",
  "mendeley",
  "news",
  "ocr",
  "onlydraw",
  "photoeditor",
  "pixabay",
  "pomodoro",
  "rainbow",
  "speech",
  "speechrecognition",
  "telegram",
  "termef",
  "textcleaner",
  "texthighlighter",
  "thesaurus",
  "translator",
  "typograf",
  "videoembedder",
  "wordpress",
  "wordscounter",
  "youtube",
  "zhipu",
  "zoom",
  "zotero",
];

export const featuredPlugins = [
  "marketplace",
  "ai",
  "youtube",
  "jitsi",
  "photoeditor",
  "typograf",
  "languagetool",
  "thesaurus",
  "deepl",
  "zhipu",
];

export function getPluginConfigUrl(name: string) {
  return `${pluginsBase}/${name}/config.json`;
}

/** Built-in OLE plugin that plays videos inserted by users or WebMCP tools. */
export const VIDEO_PLAYER_GUID = "asc.{7E2C4A9B-3F51-4D8E-A6B0-9C1D2E3F4A5B}";

export function getBuiltinPluginUrls() {
  return [`${location.origin}/plugins/video-player/config.json`];
}

export function getPluginsData(list: string[]) {
  return {
    url: "",
    pluginsData: [...getBuiltinPluginUrls(), ...list.map(getPluginConfigUrl)],
    autostart: [],
  };
}
