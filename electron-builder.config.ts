import type { Configuration } from "electron-builder";
import { readFileSync } from "node:fs";
import path from "node:path";
import { SUPPORTED_AUDIO_EXTENSIONS } from "./shared/utils/audioFile";

/** 音频后缀注册为文件关联 */
const fileAssociations = [...SUPPORTED_AUDIO_EXTENSIONS].map((extension) => {
  const ext = extension.slice(1);
  return {
    ext,
    name: `SakuraPlayer.${ext}`,
    description: `${ext.toUpperCase()} Audio File`,
    role: "Viewer" as const,
    rank: "Alternate",
  };
});

const packageVersion = JSON.parse(readFileSync("package.json", "utf8")).version as string;
const prereleaseChannel = /-(beta|nightly|dev)(?:\.|$)/.exec(packageVersion)?.[1];
// dev 构建只作为 Actions 产物，走 Nightly 通道更新
const inferredUpdateChannel =
  prereleaseChannel === "dev" ? "nightly" : (prereleaseChannel ?? "latest");
const updateChannel = process.env.UPDATE_CHANNEL ?? inferredUpdateChannel;

if (updateChannel !== "latest" && updateChannel !== "beta" && updateChannel !== "nightly") {
  throw new Error(`不支持的更新通道: ${updateChannel}`);
}
if (packageVersion.includes("-") && !prereleaseChannel) {
  throw new Error(`不支持的预发布版本格式: ${packageVersion}`);
}
if (updateChannel !== inferredUpdateChannel) {
  throw new Error(`版本 ${packageVersion} 与更新通道 ${updateChannel} 不匹配`);
}

const config: Configuration = {
  appId: "io.github.sakura520222.sakuraplayer",
  productName: "Sakura Player",
  // 原始版权属于上游作者 imsyy 及 SPlayer-Next 贡献者，AGPL-3.0 要求保留原署名
  copyright:
    "Copyright © imsyy 2025; SPlayer-Next contributors; Sakura Player maintained by CherrySakura0321",
  directories: { buildResources: "public" },
  fileAssociations,
  afterPack: "./scripts/after-pack.ts",
  afterAllArtifactBuild: "./scripts/after-all-artifact-build.ts",
  compression: "maximum",
  generateUpdatesFilesForAllChannels: true,
  files: [
    "public/**",
    "out/main/**",
    "out/preload/**",
    "out/renderer/**",
    "!**/.vscode/*",
    "!src/**",
    "!native/**",
    "!scripts/**",
    "!electron/**",
    "!shared/**",
    "!electron.vite.config.{js,ts,mjs,cjs}",
    "!electron-builder.config.{js,ts,mjs,cjs}",
    "!uno.config.{js,ts,mjs,cjs}",
    "!{.eslintcache,eslint.config.mjs,auto-eslint.mjs,.prettierignore,.prettierrc.yaml,dev-app-update.yml,CHANGELOG.md,README.md}",
    "!{components.d.ts,auto-imports.d.ts}",
    "!{.env,.env.*,.npmrc,pnpm-lock.yaml}",
    "!{tsconfig.json,tsconfig.node.json,tsconfig.web.json}",
    "!**/*.{d.ts,ts,map,md}",
    "!**/{CHANGELOG,README,readme}*",
    "!**/node_modules/better-sqlite3/{deps,src}/**",
  ],
  // 保留的语言
  electronLanguages: ["zh-CN", "en-US"],
  asarUnpack: ["public/**"],
  extraResources: [
    {
      from: "native/lyric-alignment/licenses",
      to: "licenses/lyric-alignment",
    },
    {
      from: "native/lyric-alignment/bin",
      to: "native",
      filter: ["lyric-alignment", "lyric-alignment.exe"],
    },
    {
      from: path.resolve(process.env.CARGO_TARGET_DIR ?? "target", "release"),
      to: "native",
      filter: [process.platform === "win32" ? "vocal-worker.exe" : "vocal-worker"],
    },
    {
      from: "native/audio-engine",
      to: "native",
      filter: ["audio-engine.node"],
    },
    {
      from: "native/audio-capture",
      to: "native",
      filter: ["*.node"],
    },
    {
      from: "resources/afp",
      to: "afp",
      filter: ["afp.mjs", "afp.wasm.mjs"],
    },
    {
      from: "native/media-ctrl",
      to: "native",
      filter: ["*.node"],
    },
    {
      from: "native/taskbar-lyric",
      to: "native",
      filter: ["*.node"],
    },
    {
      from: "native/taskbar-thumbnail",
      to: "native",
      filter: ["*.node"],
    },
    {
      from: "native/opencc",
      to: "native",
      filter: ["*.node"],
    },
  ],
  extraFiles: [
    {
      from: "LICENSE",
      to: "LICENSE",
    },
    {
      from: "NOTICE",
      to: "NOTICE",
    },
  ],
  win: {
    executableName: "Sakura-Player",
    icon: "public/icons/logo.ico",
    artifactName: "${name}-${version}-${arch}-portable.${ext}",
    forceCodeSigning: false,
    target: ["nsis", "zip"],
    // Windows 协议由应用设置按需注册，安装器不抢占共享的 orpheus 默认处理器。
  },
  nsis: {
    oneClick: false,
    guid: "io.github.sakura520222.sakuraplayer",
    installerIcon: "public/icons/logo.ico",
    uninstallerIcon: "public/icons/logo.ico",
    installerHeader: "build/installer/header.bmp",
    installerSidebar: "build/installer/sidebar.bmp",
    uninstallerSidebar: "build/installer/sidebar.bmp",
    include: "build/installer/installer.nsh",
    installerLanguages: ["en_US", "zh_CN"],
    artifactName: "${name}-${version}-${arch}-setup.${ext}",
    shortcutName: "Sakura Player",
    uninstallDisplayName: "Sakura Player",
    createDesktopShortcut: "always",
    allowElevation: true,
    allowToChangeInstallationDirectory: true,
    license: "build/license.txt",
  },
  mac: {
    executableName: "Sakura-Player",
    icon: "public/icons/icon.icns",
    artifactName: "${name}-${version}-${arch}.${ext}",
    identity: null,
    hardenedRuntime: false,
    notarize: false,
    darkModeSupport: true,
    category: "public.app-category.music",
    entitlementsInherit: "public/entitlements.mac.plist",
    extraResources: [{ from: "resources/mac", to: ".", filter: ["*.lproj/InfoPlist.strings"] }],
    extendInfo: {
      NSCameraUsageDescription: "Application requests access to the device's camera.",
      NSMicrophoneUsageDescription: "Use the microphone to identify music playing nearby.",
      NSAudioCaptureUsageDescription: "Capture system audio to identify music playing on this Mac.",
      NSDocumentsFolderUsageDescription:
        "Application requests access to the user's Documents folder.",
      NSDownloadsFolderUsageDescription:
        "Application requests access to the user's Downloads folder.",
      CFBundleURLTypes: [
        {
          CFBundleURLName: "io.github.sakura520222.sakuraplayer.orpheus",
          CFBundleURLSchemes: ["orpheus"],
        },
      ],
    },
    target: ["dmg", "zip"],
  },
  dmg: {
    artifactName: "${name}-${version}-${arch}.${ext}",
  },
  linux: {
    executableName: "Sakura-Player",
    icon: "public/icons/favicon-512x512.png",
    artifactName: "${name}-${version}-${arch}.${ext}",
    maintainer: "CherrySakura0321 <sakura520222@outlook.com>",
    category: "Audio;Music;AudioVideo;",
    target: ["AppImage", "deb", "rpm", "tar.gz", "pacman"],
    syncDesktopName: true,
    desktop: { entry: { MimeType: "x-scheme-handler/orpheus;" } },
  },
  appImage: {
    artifactName: "${name}-${version}-${arch}.${ext}",
  },
  deb: {
    depends: [
      "libgtk-3-0",
      "libnotify4",
      "libnss3",
      "libxss1",
      "libxtst6",
      "xdg-utils",
      "libatspi2.0-0",
      "libuuid1",
      "libsecret-1-0",
      "libpipewire-0.3-0t64 | libpipewire-0.3-0",
    ],
  },
  rpm: {
    fpm: ["--depends", "libpipewire-0.3.so.0()(64bit)"],
  },
  pacman: {
    artifactName: "${name}-${version}-${arch}.${ext}",
    depends: [
      "gtk3",
      "libnotify",
      "nss",
      "libxss",
      "libxtst",
      "xdg-utils",
      "at-spi2-core",
      "libsecret",
      "libpipewire",
    ],
  },
  npmRebuild: false,
  electronDownload: {
    mirror: "https://npmmirror.com/mirrors/electron/",
  },
  publish: {
    provider: "github",
    owner: "CherrySakura0321",
    repo: "Sakura-Player",
    channel: updateChannel,
  },
};

export default config;
