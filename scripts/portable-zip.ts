import { createWriteStream } from "node:fs";
import { mkdtemp, readdir, rename, rm } from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { ZipFile } from "yazl";
import type { CompressionLevel } from "electron-builder";

/**
 * 直接从已完成签名步骤的程序目录生成便携包，标记只存在于 ZIP 内
 * @param appDir - 当前架构的解包目录
 * @param file - 最终 ZIP 路径
 * @param compression - Windows 打包压缩级别
 */
export async function writePortableZip(
  appDir: string,
  file: string,
  compression: CompressionLevel,
) {
  const entries = await readdir(appDir, { recursive: true, withFileTypes: true });
  // 拒绝带有旧便携数据的目录，也不让 yazl 跟随链接读取包外文件
  for (const entry of entries) {
    const name = path.relative(appDir, path.join(entry.parentPath, entry.name));
    if (entry.isSymbolicLink() || /^(?:\.portable|SakuraPlayerData)$/i.test(name))
      throw new Error(`便携包包含链接或已有便携数据：${name}`);
  }
  const staging = await mkdtemp(path.join(path.dirname(file), ".portable-"));
  try {
    const temp = path.join(staging, "app.zip");
    const zip = new ZipFile();
    const output = createWriteStream(temp);
    zip.on("error", (error) => output.destroy(error));
    const compressionLevel = { store: 0, normal: 6, maximum: 9 }[compression];
    zip.addBuffer(Buffer.alloc(0), ".portable", { compress: false });
    zip.addEmptyDirectory("SakuraPlayerData");
    for (const entry of entries) {
      const source = path.join(entry.parentPath, entry.name);
      const name = path.relative(appDir, source).split(path.sep).join("/");
      if (entry.isDirectory()) zip.addEmptyDirectory(name);
      else zip.addFile(source, name, { compressionLevel });
    }
    zip.end();
    await pipeline(zip.outputStream, output);
    await rename(temp, file);
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}
