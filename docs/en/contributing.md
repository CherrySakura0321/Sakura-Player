# Contributing

Thank you for contributing to Sakura Player. This page covers the local environment and core conventions.

## Requirements

- **Node.js** >= 24.0.0
- **pnpm** >= 12
- **Rust toolchain** for [native modules](/en/native)

Prefer the pnpm version declared by `packageManager` in `package.json`; CI currently uses Node.js 24. On Windows, use Git Bash and MSVC C/C++ build tools. Linux dependencies match CI:

```bash
sudo apt-get update
sudo apt-get install --no-install-recommends -y \
  libasound2-dev libdbus-1-dev libpipewire-0.3-dev libpulse-dev pkg-config clang \
  rpm libarchive-tools
```

`ffmpeg_audio` statically builds FFmpeg without a system FFmpeg installation. The first build still downloads Rust dependencies and build resources.

## Getting started

```bash
git clone https://github.com/CherrySakura0321/Sakura-Player.git
cd Sakura-Player
pnpm install
pnpm dev

# Pass arguments to the application
pnpm dev -- [arguments]...
```

Set `SKIP_NATIVE_BUILD=true` to skip Rust compilation during renderer-only development.

## Building

```bash
pnpm build
pnpm build:win        # Windows installer and portable ZIP
pnpm build:win:setup  # Windows installer and update files only
pnpm build:mac
pnpm build:linux

# Build selected electron-builder targets
pnpm build:win nsis  # Clears dist. Use build:win:setup to keep other packages.
pnpm build:mac dmg
pnpm build:linux tar.gz

# Build unpacked output for local testing
pnpm build:unpack
```

### Windows packages {#windows-build}

| Command                | Directory cleared and used for output                       | Files                                          |
| ---------------------- | ----------------------------------------------------------- | ---------------------------------------------- |
| `pnpm build:win`       | All of `dist/`, including any previous `dist/setup/`        | NSIS installer, update files, and portable ZIP |
| `pnpm build:win:setup` | Only `dist/setup/`. Other files under `dist/` stay in place | NSIS installer and update files                |

Unset `SKIP_NATIVE_BUILD` before packaging. Both commands build native modules and check types. Build on the target architecture. Passing `--arm64` alone cannot change the native files compiled earlier. Packaging stops if any required file is missing or has the wrong architecture.

Use `pnpm build:win` for the portable version. The packaging script adds `.portable` and an empty `SakuraPlayerData/` directory while writing the ZIP. Running `electron-builder` directly skips this step.

See [electron-builder targets](https://www.electron.build/docs/targets) for all package targets.

## Common scripts

```bash
pnpm typecheck
pnpm lint
pnpm format
pnpm build:native
pnpm build:native --dev
pnpm test
pnpm test:native
pnpm test:alignment
```

`pnpm build:native` builds both NAPI addons and the independent lyric alignment worker without a Python environment. Real-model regression and performance checks require a prepared model directory. See [Alignment validation](/en/native#alignment-validation) for commands and verified scope.

## Documentation site

Sources live in `docs/`, English counterparts in `docs/en/`, and navigation in `docs/.vitepress/config.ts`. Documentation-only builds need neither Rust compilation nor Electron native dependency rebuilding:

```bash
pnpm install --ignore-scripts
pnpm docs:dev
pnpm docs:build
pnpm docs:preview
```

Update both languages, navigation, and internal links. Format the changed files and inspect `git diff` before committing. Documentation changes on `dev` trigger `.github/workflows/docs.yml`; verify live page content after deployment succeeds.

## Project structure

```text
electron/main/      Main process: windows, IPC, native modules, services
electron/preload/   contextBridge APIs exposed as window.api
src/                Vue 3 renderer application
windows/            Desktop lyric, Dynamic Island, and taskbar lyric windows
native/             Rust NAPI addons and independent lyric alignment worker
shared/             Cross-process types and defaults
```

## Conventions

- Write code comments in Chinese. Use standard JSDoc for methods and comment only when the reason is not obvious.
- Follow Prettier: double quotes, semicolons, 100 columns, and trailing commas.
- Run `pnpm typecheck` and `pnpm lint` before submitting.
- Import native types from `@splayer/*`; do not edit generated `native/*/index.d.ts` files.
- Use Conventional Commits in the form `<type>: <Chinese summary>` and keep the title on one line.

## Application localization

The application uses [vue-i18n](https://vue-i18n.intlify.dev/). Locale files are stored in `src/i18n/locales/`.

### Visual Studio Code

Install [i18n Ally](https://marketplace.visualstudio.com/items?itemName=Lokalise.i18n-ally) and configure:

```json
{
  "i18n-ally.localesPaths": "./src/i18n/locales/"
}
```

### JetBrains IDEs

Install [Easy i18n](https://plugins.jetbrains.com/plugin/16316-easy-i18n), select the `VUE_I18N` preset, and use this path template:

```text
$PROJECT_DIR$/src/i18n/locales/{locale}.json
```

## Pull requests

1. Create a feature branch from `dev`.
2. Run formatting, type checking, and linting.
3. Open the PR against `dev` and clearly describe the motivation and changes.
