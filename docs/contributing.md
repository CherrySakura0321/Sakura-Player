# 贡献指南

欢迎为 Sakura Player 贡献代码！本页介绍本地开发环境与基本约定。

## 环境要求

- **Node.js** >= 24.0.0
- **pnpm** >= 12
- **Rust 工具链**（构建原生模块所需，见 [原生模块](/native)）

优先使用 `package.json` 的 `packageManager` 指定的 pnpm 版本；当前 CI 使用 Node.js 24。Windows 使用 Git Bash，并准备 MSVC C/C++ 构建工具。Linux 的构建依赖与 CI 保持一致：

```bash
sudo apt-get update
sudo apt-get install --no-install-recommends -y \
  libasound2-dev libdbus-1-dev libpipewire-0.3-dev libpulse-dev pkg-config clang \
  rpm libarchive-tools
```

FFmpeg 随 `ffmpeg_audio` 静态编译，无需安装系统 FFmpeg。首次构建仍需下载 Rust 依赖与构建资源。

## 快速开始

```bash
# 克隆仓库
git clone https://github.com/CherrySakura0321/Sakura-Player.git
cd Sakura-Player

# 安装依赖
pnpm install

# 启动开发（先以 debug 构建原生模块，再启动 Electron）
pnpm dev

# 启动开发时向程序传递参数
pnpm dev -- [参数]...
```

只做界面开发、想跳过 Rust 编译时，可设置 `SKIP_NATIVE_BUILD=true`。

## 构建

基础命令

```bash
pnpm build            # 完整构建：清理 → 原生模块 → 类型检查 → electron-vite
pnpm build:win        # Windows 安装包和便携 ZIP
pnpm build:win:setup  # 仅打包 Windows 安装包和更新文件
pnpm build:mac        # 打包 macOS
pnpm build:linux      # 打包 Linux
```

### Windows 打包 {#windows-build}

| 命令                   | 清理和输出目录                                  | 生成的文件                      |
| ---------------------- | ----------------------------------------------- | ------------------------------- |
| `pnpm build:win`       | `dist/`，包括已有的 `dist/setup/`               | NSIS 安装包、更新文件和便携 ZIP |
| `pnpm build:win:setup` | 只清理 `dist/setup/`，保留 `dist/` 下的其他文件 | NSIS 安装包和更新文件           |

打包前取消 `SKIP_NATIVE_BUILD`。两条命令都会构建原生模块并检查类型。请在目标架构上构建，单独传入 `--arm64` 不会改变此前编译的原生文件。文件缺失或架构不符时，打包会停止。

便携版使用 `pnpm build:win`。打包脚本在压缩时把 `.portable` 和空的 `SakuraPlayerData/` 写入 ZIP。直接运行 `electron-builder` 会跳过这一步。

### 指定打包格式和生成解包目录

```bash
# 按平台指定打包格式
pnpm build:win nsis       # 清空 dist 后只打包 NSIS，需保留其他产物时用 build:win:setup
pnpm build:mac dmg        # 打包 macOS 的 dmg 格式
pnpm build:linux tar.gz   # 打包 Linux 的 tar.gz 格式
# 全部 target 的列表详见 https://www.electron.build/docs/targets

# 仅构建未打包的程序目录，常用于本地测试（在 dist/xxx-unpacked 目录）
pnpm build:unpack
```

## 常用脚本

```bash
pnpm typecheck        # tsc + vue-tsc（node + web 双目标）
pnpm lint             # ESLint
pnpm format           # Prettier
pnpm build:native     # 仅构建 Rust 原生模块（加 `--dev` 为 debug 构建）
pnpm test            # Node、Web 与发行脚本测试
pnpm test:native     # Rust 工作区测试
pnpm test:alignment  # 原生歌词对齐及主进程、歌词应用回归
```

`pnpm build:native` 同时构建 NAPI 模块和独立的歌词对齐工作进程，不需要 Python 环境。真实模型回归和性能验证需准备模型目录，命令及验证范围见[原生对齐验证](/native#对齐验证)。

## 维护文档站

文档在 `docs/`，英文镜像位于 `docs/en/`，导航在 `docs/.vitepress/config.ts`。只构建文档时无需编译 Rust 或重建 Electron 原生依赖：

```bash
pnpm install --ignore-scripts
pnpm docs:dev
pnpm docs:build
pnpm docs:preview
```

同时更新对应中英文页面、导航和内部链接。提交前只格式化本次修改的文件，并检查 `git diff`。`dev` 上的文档变更会触发 `.github/workflows/docs.yml`；部署成功后还应核对线上页面内容。

## 项目结构

```
electron/main/      主进程：窗口、IPC、原生模块、服务
electron/preload/   预加载：通过 contextBridge 暴露 window.api
src/                渲染层：Vue 3 单页应用
windows/            桌面歌词 / 灵动岛 / 任务栏歌词等独立窗口
native/             Rust NAPI 模块与独立歌词对齐工作进程
shared/             跨进程共享的类型与默认配置
```

## 代码约定

- **注释**：一律中文，方法使用 JSDoc（`@param 名 - 说明` / `@returns`）；只在「为什么」不显然处写注释。
- **格式**：遵循 Prettier 配置（双引号、分号、100 列、尾随逗号）；提交前请运行 `pnpm format`。
- **类型检查**：提交前确保 `pnpm typecheck` 与 `pnpm lint` 通过。
- **原生类型**：从 `@splayer/*` 导入，切勿手写 `native/*/index.d.ts`。
- **提交信息**：使用 Conventional Commits，格式为 `<类型>: <中文摘要>`；标题保持单行，
  无特殊说明不附正文。类型按改动选择，如
  `feat`、`fix`、`refactor`、`perf`、`docs`、`test`、`build`、`ci`、`style`、`chore`。

## 国际化

本项目使用 [vue-i18n](https://vue-i18n.intlify.dev/) 进行国际化

### Visual Studio Code 系列

推荐使用 [i18n Ally](https://marketplace.visualstudio.com/items?itemName=Lokalise.i18n-ally) 插件

1. 安装插件
2. 打开本项目，打开 `.vscode` 文件夹（若找不到，需要打开显示隐藏文件）
3. 编辑或新建 `settings.json` 文件，编辑或新增 `i18n-ally.localesPaths`，值为 `./src/i18n/locales/`，就像这样
   ```json
   {
     "i18n-ally.localesPaths": "./src/i18n/locales/"
   }
   ```

### JetBrains 系列

推荐使用 [Easy i18n](https://plugins.jetbrains.com/plugin/16316-easy-i18n) 插件

1. 安装插件
2. 打开本项目，在 **设置 → 工具 → Easy i18n** 中配置此插件
3. 在 **Modules Configuration → Add new module**，输入 Sakura Player（或任意名称），点击右侧的加号，新建模块
4. 在下方的配置中，找到 **Preset** 选择 **VUE_I18N**。在 **Resource Configuration** 的 **Path template** 中填写 `$PROJECT_DIR$/src/i18n/locales/{locale}.json`
5. (可选) 在上方的 **Common Configuration** 的 **Preview locale** 中填写 `zh-CN`

## 提交 Pull Request

1. 从 `dev` 分支切出特性分支进行开发；
2. 确保 `pnpm typecheck`、`pnpm lint` 通过，并已 `pnpm format`；
3. 向 `dev` 分支提交 PR，清晰描述改动动机与内容。

感谢你的贡献 💖
