import { fileURLToPath, URL } from "node:url";
import { defineConfig, type DefaultTheme, type UserConfig } from "vitepress";
import Icons from "unplugin-icons/vite";
import llmstxt from "vitepress-plugin-llms";

const base = "/";

const socialLinks: DefaultTheme.SocialLink[] = [
  { icon: "github", link: "https://github.com/CherrySakura0321/Sakura-Player" },
];

const zhTheme: DefaultTheme.Config = {
  nav: [
    { text: "首页", link: "/" },
    { text: "下载", link: "/download" },
    { text: "使用指南", link: "/guide" },
    { text: "AI 功能", link: "/ai" },
    { text: "插件", link: "/plugins/" },
    {
      text: "开发",
      items: [
        { text: "原生模块", link: "/native" },
        { text: "类型参考", link: "/types" },
        { text: "外部 API", link: "/api" },
        { text: "MCP 接口", link: "/mcp" },
        { text: "贡献指南", link: "/contributing" },
      ],
    },
    {
      text: "播放过渡",
      items: [
        { text: "交叉过渡", link: "/crossfade" },
        { text: "AutoMix", link: "/automix" },
      ],
    },
    {
      text: "关于",
      items: [
        { text: "用户协议", link: "/agreement" },
        { text: "隐私策略", link: "/privacy" },
      ],
    },
  ],
  sidebar: [
    {
      text: "指南",
      items: [
        { text: "下载", link: "/download" },
        { text: "使用指南", link: "/guide" },
        { text: "曲库、歌单与统计", link: "/library" },
        { text: "年度听歌报告", link: "/annual-report" },
        { text: "播放控制与音效", link: "/playback" },
        { text: "歌词功能", link: "/lyrics" },
        { text: "音乐下载", link: "/music-downloads" },
        { text: "流媒体服务", link: "/streaming" },
        { text: "在线服务与听歌识曲", link: "/integrations" },
        { text: "数据、缓存与备份", link: "/data-management" },
        { text: "AI 功能", link: "/ai" },
        { text: "本地歌词对齐", link: "/lyric-alignment" },
        { text: "用户协议", link: "/agreement" },
        { text: "隐私策略", link: "/privacy" },
      ],
    },
    {
      text: "插件",
      items: [
        { text: "总览与架构", link: "/plugins/" },
        { text: "插件使用", link: "/plugins-usage" },
        {
          text: "插件开发",
          link: "/plugins/development",
          collapsed: false,
          items: [
            { text: "插件 API 级别", link: "/plugins/changelog" },
            { text: "通用 API", link: "/plugins/api" },
            { text: "音源解析", link: "/plugins/source" },
            { text: "播放控制", link: "/plugins/control" },
            { text: "插件更新", link: "/plugins/update" },
          ],
        },
        { text: "LX 兼容", link: "/plugins/lx" },
      ],
    },
    {
      text: "接口",
      items: [
        { text: "外部 API（HTTP）", link: "/api" },
        { text: "WebSocket API", link: "/socket" },
        { text: "MCP 接口", link: "/mcp" },
      ],
    },
    {
      text: "播放过渡",
      items: [
        { text: "交叉过渡", link: "/crossfade" },
        { text: "AutoMix", link: "/automix" },
      ],
    },
    {
      text: "开发",
      items: [
        { text: "原生模块", link: "/native" },
        { text: "类型参考", link: "/types" },
        { text: "贡献指南", link: "/contributing" },
      ],
    },
    {
      text: "故障排查",
      items: [
        { text: "调试模式与错误排查", link: "/troubleshooting/debug" },
        { text: "macOS 常见问题", link: "/troubleshooting/macos" },
        { text: "Mac 应用显示已损坏", link: "/troubleshooting/macos-damaged" },
        { text: "Windows 7 兼容性问题", link: "/troubleshooting/windows7" },
        { text: "Ubuntu 沙箱启动失败", link: "/troubleshooting/ubuntu-sandbox" },
        { text: "Linux Wayland 兼容性", link: "/troubleshooting/wayland" },
      ],
    },
  ],
  outline: { level: [2, 3], label: "文章目录" },
  footer: {
    message: `基于 AGPL-3.0 许可发布 | <a href="${base}agreement">用户协议</a> | <a href="${base}privacy">隐私策略</a>`,
    copyright:
      "Copyright © 2025-present imsyy & SPlayer-Next contributors · Sakura Player fork by CherrySakura0321",
  },
  editLink: {
    pattern: "https://github.com/CherrySakura0321/Sakura-Player/blob/dev/docs/:path?plain=1",
    text: "查看或编辑此页",
  },
  lastUpdated: {
    text: "最后更新于",
    formatOptions: { dateStyle: "short", timeStyle: "medium" },
  },
};

const enTheme: DefaultTheme.Config = {
  nav: [
    { text: "Home", link: "/en/" },
    { text: "Download", link: "/en/download" },
    { text: "User Guide", link: "/en/guide" },
    { text: "AI Features", link: "/en/ai" },
    { text: "Plugins", link: "/en/plugins/" },
    {
      text: "Development",
      items: [
        { text: "Native Modules", link: "/en/native" },
        { text: "Type Reference", link: "/en/types" },
        { text: "External API", link: "/en/api" },
        { text: "MCP", link: "/en/mcp" },
        { text: "Contributing", link: "/en/contributing" },
      ],
    },
    {
      text: "Playback Transitions",
      items: [
        { text: "Crossfade", link: "/en/crossfade" },
        { text: "AutoMix", link: "/en/automix" },
      ],
    },
    {
      text: "About",
      items: [
        { text: "User Agreement", link: "/en/agreement" },
        { text: "Privacy Policy", link: "/en/privacy" },
      ],
    },
  ],
  sidebar: [
    {
      text: "Guides",
      items: [
        { text: "Download", link: "/en/download" },
        { text: "User Guide", link: "/en/guide" },
        { text: "Library and Statistics", link: "/en/library" },
        { text: "Year in Music", link: "/en/annual-report" },
        { text: "Playback and Effects", link: "/en/playback" },
        { text: "Lyrics", link: "/en/lyrics" },
        { text: "Music Downloads", link: "/en/music-downloads" },
        { text: "Streaming Services", link: "/en/streaming" },
        { text: "Services and Recognition", link: "/en/integrations" },
        { text: "Data and Backups", link: "/en/data-management" },
        { text: "AI Features", link: "/en/ai" },
        { text: "Local Lyric Alignment", link: "/en/lyric-alignment" },
        { text: "User Agreement", link: "/en/agreement" },
        { text: "Privacy Policy", link: "/en/privacy" },
      ],
    },
    {
      text: "Plugins",
      items: [
        { text: "Overview and Architecture", link: "/en/plugins/" },
        { text: "Using Plugins", link: "/en/plugins-usage" },
        {
          text: "Plugin Development",
          link: "/en/plugins/development",
          collapsed: false,
          items: [
            { text: "Plugin API Levels", link: "/en/plugins/changelog" },
            { text: "Common APIs", link: "/en/plugins/api" },
            { text: "Source Resolution", link: "/en/plugins/source" },
            { text: "Playback Control", link: "/en/plugins/control" },
            { text: "Plugin Updates", link: "/en/plugins/update" },
          ],
        },
        { text: "LX Compatibility", link: "/en/plugins/lx" },
      ],
    },
    {
      text: "Interfaces",
      items: [
        { text: "External API (HTTP)", link: "/en/api" },
        { text: "WebSocket API", link: "/en/socket" },
        { text: "MCP", link: "/en/mcp" },
      ],
    },
    {
      text: "Playback Transitions",
      items: [
        { text: "Crossfade", link: "/en/crossfade" },
        { text: "AutoMix", link: "/en/automix" },
      ],
    },
    {
      text: "Development",
      items: [
        { text: "Native Modules", link: "/en/native" },
        { text: "Type Reference", link: "/en/types" },
        { text: "Contributing", link: "/en/contributing" },
      ],
    },
    {
      text: "Troubleshooting",
      items: [
        { text: "Debug Mode and Errors", link: "/en/troubleshooting/debug" },
        { text: "Common macOS Issues", link: "/en/troubleshooting/macos" },
        { text: "macOS Reports a Damaged App", link: "/en/troubleshooting/macos-damaged" },
        { text: "Windows 7 Compatibility", link: "/en/troubleshooting/windows7" },
        { text: "Ubuntu Sandbox Startup Failure", link: "/en/troubleshooting/ubuntu-sandbox" },
        { text: "Linux Wayland Compatibility", link: "/en/troubleshooting/wayland" },
      ],
    },
  ],
  outline: { level: [2, 3], label: "On this page" },
  footer: {
    message: `Released under AGPL-3.0 | <a href="${base}en/agreement">User Agreement</a> | <a href="${base}en/privacy">Privacy Policy</a>`,
    copyright:
      "Copyright © 2025-present imsyy & SPlayer-Next contributors · Sakura Player fork by CherrySakura0321",
  },
  editLink: {
    pattern: "https://github.com/CherrySakura0321/Sakura-Player/blob/dev/docs/:path?plain=1",
    text: "View or edit this page",
  },
  lastUpdated: {
    text: "Last updated",
    formatOptions: { dateStyle: "medium", timeStyle: "short" },
  },
};

export default defineConfig({
  // 自定义域名部署时同步调整上方 base，页脚和 favicon 也使用该路径
  base,
  vite: {
    resolve: {
      alias: { "@shared": fileURLToPath(new URL("../../shared", import.meta.url)) },
    },
    // pnpm 为同版 Vite 建立了不同的 peer 依赖实例，运行时插件接口一致
    plugins: [llmstxt({ workDir: "en" }), Icons({ compiler: "vue3" })] as unknown as NonNullable<
      UserConfig["vite"]
    >["plugins"],
  },
  title: "Sakura Player",
  markdown: { math: true },
  srcExclude: ["superpowers/**"],
  head: [
    ["link", { rel: "icon", href: `${base}favicon.png` }],
    ["meta", { name: "author", content: "CherrySakura0321" }],
    [
      "meta",
      {
        name: "keywords",
        content:
          "Sakura Player,Sakura-Player,SPlayer-Next,music player,desktop lyrics,streaming,Electron,Vue3,Rust",
      },
    ],
  ],
  locales: {
    root: {
      label: "简体中文",
      lang: "zh-CN",
      description: "一款简洁而精致的多平台桌面音乐播放器",
      themeConfig: zhTheme,
    },
    en: {
      label: "English",
      lang: "en-US",
      link: "/en/",
      description: "A clean and refined cross-platform desktop music player",
      themeConfig: enTheme,
    },
  },
  themeConfig: {
    logo: "/favicon.png",
    siteTitle: "Sakura Player",
    socialLinks,
    search: {
      provider: "local",
      options: {
        locales: {
          root: {
            translations: {
              button: {
                buttonText: "搜索文档",
                buttonAriaLabel: "搜索文档",
              },
              modal: {
                displayDetails: "显示详细列表",
                resetButtonTitle: "清除查询条件",
                backButtonTitle: "关闭搜索",
                noResultsText: "没有找到相关结果",
                footer: {
                  selectText: "选择",
                  navigateText: "切换",
                  closeText: "关闭",
                },
              },
            },
          },
        },
      },
    },
  },
});
