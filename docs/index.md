---
# https://vitepress.dev/reference/default-theme-home-page
layout: home

hero:
  name: "Sakura Player"
  text: "桌面音乐播放器"
  tagline: 播放电脑和媒体服务器里的音乐，跟着逐字歌词唱歌。支持 Windows、macOS 和 Linux。基于 SPlayer-Next 的非官方分支。
  actions:
    - theme: brand
      text: 立即下载
      link: /download
    - theme: alt
      text: 使用指南
      link: /guide
    - theme: alt
      text: GitHub
      link: https://github.com/CherrySakura0321/Sakura-Player

features:
  - icon: 📅
    title: 年度听歌报告（开发版）
    details: 在统计页选择年份，看看每个季节最常听的歌，把曲库里的歌存成年度歌单。
    link: /annual-report
    linkText: 查看报告用法
  - icon: 🎵
    title: 本地播放与音质诊断
    details: 支持 FLAC、ALAC、WAV、APE 等格式和 CUE 分轨，可查看源文件、解码和输出参数。Windows 支持 WASAPI 独占直通。
    link: /playback#音质诊断
    linkText: 查看音质与输出
  - icon: 📝
    title: 丰富的歌词展现
    details: 支持 TTML / LYS / QRC / KRC / YRC / LRC / ASS / SRT，提供手动匹配、逐字高亮、翻译与音译、歌词导出及外部歌词窗口。
    link: /lyrics
    linkText: 歌词使用与保存
  - icon: 🤖
    title: AI 歌词辅助与听歌陪伴
    details: 自选模型生成歌词翻译、音译与逐字对齐，也支持桌面宠物陪伴聊歌、主动回应和全屏弹幕。
    link: /ai
    linkText: 配置与使用 AI
  - icon: 🌐
    title: 流媒体服务
    details: 接入 Subsonic / Navidrome / Jellyfin / Emby 等自建流媒体服务器，多服务器管理、自动连接，随时随地访问你的曲库。
    link: /streaming
    linkText: 配置媒体源
  - icon: 🎧
    title: 系统级集成
    details: 对接系统媒体控制（Windows SMTC / Linux MPRIS / macOS Now Playing）与 Discord 状态，锁屏、通知栏、耳机线控皆可掌控。
    link: /integrations
    linkText: 服务与听歌识曲
  - icon: 🎨
    title: Classic 与 Liquid
    details: 可在经典布局与实时折射玻璃主题之间切换。各主题独立保存外观配置，Liquid 提供专用全屏布局。
    link: /playback#sakura-liquid-主题
    linkText: 切换主题与调整材质
  - icon: 🧩
    title: 可扩展能力
    details: 内置插件系统与外部 API（HTTP + WebSocket），可编写脚本扩展音源，或通过接口远程控制播放。
  - icon: 🔤
    title: 本地歌词对齐
    details: 用本地或已缓存的音频为普通话、日语和英语主歌词生成逐字时间，也可将已有翻译和音译对齐到主歌词。支持逐行预览与选择应用。
    link: /lyric-alignment
    linkText: 了解本地对齐
  - icon: 🔌
    title: AI 客户端控制
    details: 内置独立的本机 MCP 服务，让支持 MCP 的 AI 客户端查询播放状态与队列、搜索歌曲并控制播放。
    link: /mcp
    linkText: 连接 MCP
---
