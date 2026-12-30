import path from "node:path";
import { type Arch, build, Target, WinPackager } from "electron-builder";
import { configureBuildCommand, createYargs } from "electron-builder/out/builder.js";
import { wrap } from "electron-builder/out/cli/cli-util.js";
import { writePortableZip } from "./portable-zip";

class PortableZipTarget extends Target {
  readonly options = null;

  /**
   * 复用安装包的架构、签名和产物命名配置
   * @param outDir - 发行物目录
   * @param packager - 当前 Windows 打包器
   */
  constructor(
    readonly outDir: string,
    private readonly packager: WinPackager,
  ) {
    super("zip");
  }

  /**
   * 在压缩完成后通知发布流程，保证校验基于最终文件
   * @param appDir - 当前架构的解包目录
   * @param arch - 当前目标架构
   */
  async build(appDir: string, arch: Arch): Promise<void> {
    const packager = this.packager;
    const name = packager.expandArtifactNamePattern(this.options, "zip", arch, undefined, false);
    const file = path.join(this.outDir, name);
    await packager.info.emitArtifactBuildStarted({ targetPresentableName: "zip", file, arch });
    await writePortableZip(appDir, file, packager.compression);
    await packager.info.emitArtifactBuildCompleted({
      file,
      arch,
      packager,
      target: this,
      safeArtifactName: packager.computeSafeArtifactName(name, "zip", arch, false),
      isWriteUpdateInfo: false,
    });
  }
}

class WindowsPackager extends WinPackager {
  /**
   * 仅替换 Windows 的 ZIP 目标，安装包仍由原生 NSIS 流程生成
   * @param targets - 命令行或配置选定的目标
   * @param mapper - 注册目标的工厂
   */
  override createTargets(targets: string[], mapper: Parameters<WinPackager["createTargets"]>[1]) {
    super.createTargets(targets, (name, factory) => {
      mapper(name, name === "zip" ? (dir) => new PortableZipTarget(dir, this) : factory);
    });
  }
}

// 沿用 electron-builder 的命令行解析、环境加载和错误处理
const options = configureBuildCommand(createYargs()).strict().parseSync();
await wrap(async (args) => {
  if (process.env.SKIP_NATIVE_BUILD === "true" || process.env.SKIP_NATIVE_BUILD === "1") {
    throw new Error("Windows 打包需要最新原生模块，请取消 SKIP_NATIVE_BUILD 后重试");
  }
  return build({ ...args, platformPackagerFactory: (info) => new WindowsPackager(info) });
})(options);
