import { type AfterPackContext, Arch } from "electron-builder";
import { join } from "path";
import { open, rm } from "node:fs/promises";

let hasWarnedCleanupOnce = false;
const printCleanupWarningOnce = () => {
  if (!hasWarnedCleanupOnce) {
    hasWarnedCleanupOnce = true;
    console.warn(
      `[AfterPack] 部分文件清理失败。这不会影响 App 构建和运行，但可能导致包体积略大于预期。`,
    );
  }
};

const tryRm = async (path: string, options?: object): Promise<void> => {
  try {
    await rm(path, options);
  } catch (error: any) {
    printCleanupWarningOnce();
    console.warn(`[AfterPack] 清理失败 "${path}": ${error.message}`);
  }
};

/**
 * 在生成安装包和便携包之前检查解包目录并裁剪其他平台的依赖
 * @param context - 当前平台、架构和解包目录
 */
const afterPack = async (context: AfterPackContext): Promise<void> => {
  const resourceDir = join(
    context.appOutDir,
    context.packager.platform.name === "mac"
      ? `${context.packager.appInfo.productFilename}.app/Contents/Resources`
      : "resources",
  );

  if (context.electronPlatformName === "win32") {
    // 打包器的 --arm64 等参数不会传给已先行完成的 Cargo 构建
    const machine = context.arch === Arch.arm64 ? 0xaa64 : context.arch === Arch.x64 ? 0x8664 : 0;
    if (!machine) throw new Error(`不支持的 Windows 架构：${Arch[context.arch]}`);
    for (const name of [
      "audio-engine.node",
      "audio-capture.node",
      "media-ctrl.node",
      "taskbar-lyric.node",
      "taskbar-thumbnail.node",
      "opencc.node",
      "lyric-alignment.exe",
      "vocal-worker.exe",
    ]) {
      const file = await open(join(resourceDir, "native", name), "r");
      try {
        const dos = Buffer.alloc(64);
        const pe = Buffer.alloc(6);
        await file.read(dos, 0, dos.length, 0);
        await file.read(pe, 0, pe.length, dos.readUInt32LE(60));
        if (
          dos.toString("ascii", 0, 2) !== "MZ" ||
          pe.readUInt32LE(0) !== 0x4550 ||
          pe.readUInt16LE(4) !== machine
        )
          throw new Error(
            `${name} 不是有效的 Windows ${Arch[context.arch]} 文件，请在目标架构上重新构建`,
          );
      } finally {
        await file.close();
      }
    }
  }
  await Promise.all([
    trimBetterSqlite3(resourceDir, context),
    trimFontListLibs(resourceDir, context),
  ]);
};

const trimBetterSqlite3 = async (resourceDir: string, context: AfterPackContext) => {
  const dir = join(resourceDir, "app.asar.unpacked/node_modules/better-sqlite3/");
  const allPlatform = ["win32", "darwin", "linux", "linuxmusl"];
  const allArch = ["x64", "arm64"];
  const keepPlatform = new Set<string>([context.electronPlatformName]); // 暂时不考虑 linuxmusl
  const keepArch = new Set<string>();

  switch (context.arch) {
    case Arch.x64:
      keepArch.add("x64");
      break;
    case Arch.arm64:
      keepArch.add("arm64");
      break;
    case Arch.universal:
      keepArch.add("x64");
      keepArch.add("arm64");
      break;
    default:
      printCleanupWarningOnce();
      console.error("[AfterPack] 未知架构: " + context.arch);
      return;
  }

  const deletePromises: Promise<void>[] = [];
  for (const platform of allPlatform) {
    for (const arch of allArch) {
      if (keepPlatform.has(platform) && keepArch.has(arch)) continue;
      const fileName = `${platform}-${arch}`;
      deletePromises.push(
        tryRm(join(dir, "prebuilds", `${fileName}.node`), { force: true }),
        tryRm(join(dir, "lib", `${fileName}.js`), { force: true }),
      );
    }
  }

  await Promise.all(deletePromises);
};

const trimFontListLibs = async (resourceDir: string, context: AfterPackContext) => {
  const dir = join(resourceDir, "app.asar.unpacked/node_modules/font-list/libs/");
  const allPlatform = ["win32", "darwin", "linux"];
  const keepPlatform = new Set<string>([context.electronPlatformName]);

  const deletePromises: Promise<void>[] = [];
  for (const platform of allPlatform) {
    if (keepPlatform.has(platform)) continue;
    deletePromises.push(tryRm(join(dir, platform), { recursive: true, force: true }));
  }

  await Promise.all(deletePromises);
};

export default afterPack;
