"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { openPromise } = require("yauzl");
const { writePortableZip } = require("../../scripts/portable-zip.ts");
const { default: afterPack } = require("../../scripts/after-pack.ts");
const { Arch } = require("electron-builder");

test("便携包拒绝混入已有用户数据或指向解包目录外的链接", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "sakura-zip-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const app = path.join(root, "app");
  const data = path.join(app, "SakuraPlayerData");
  const file = path.join(root, "test.zip");
  await fs.mkdir(data, { recursive: true });
  await fs.writeFile(path.join(data, "settings.json"), "{}");
  await assert.rejects(writePortableZip(app, file, "normal"), /SakuraPlayerData/);
  await fs.rename(data, path.join(root, "outside"));
  await fs.symlink(path.join(root, "outside"), path.join(app, "linked"), "junction");
  await assert.rejects(writePortableZip(app, file, "normal"), /linked/);
  assert.deepEqual((await fs.readdir(root)).sort(), ["app", "outside"]);
});

test("Windows 打包前检查实际原生模块和工作进程的架构", async (t) => {
  const appOutDir = await fs.mkdtemp(path.join(os.tmpdir(), "sakura-arch-"));
  t.after(() => fs.rm(appOutDir, { recursive: true, force: true }));
  const dir = path.join(appOutDir, "resources", "native");
  await fs.mkdir(dir, { recursive: true });
  const context = {
    appOutDir,
    arch: Arch.arm64,
    electronPlatformName: "win32",
    packager: { platform: { name: "windows" } },
  };
  const header = Buffer.alloc(128);
  header.write("MZ");
  header.writeUInt32LE(80, 60);
  header.write("PE", 80);
  header.writeUInt16LE(0xaa64, 84);
  for (const name of [
    "audio-engine",
    "audio-capture",
    "media-ctrl",
    "taskbar-lyric",
    "taskbar-thumbnail",
    "opencc",
  ])
    await fs.writeFile(path.join(dir, name + ".node"), header);
  await fs.writeFile(path.join(dir, "lyric-alignment.exe"), header);
  await assert.rejects(afterPack(context), /vocal-worker/);
  const worker = path.join(dir, "vocal-worker.exe");
  await fs.writeFile(worker, header);
  await afterPack(context);
  header.writeUInt16LE(0x8664, 84);
  await fs.writeFile(worker, header);
  await assert.rejects(afterPack(context), /vocal-worker/);
});

test("便携标记仅写入 ZIP，保留程序目录和已签名文件的内容", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "sakura-zip-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const app = path.join(root, "win-arm64-unpacked");
  const file = path.join(root, "app-arm64-portable.zip");
  const data = Buffer.from("签名后的程序");
  await fs.mkdir(path.join(app, "资源"), { recursive: true });
  await fs.writeFile(path.join(app, "资源", "player.exe"), data);
  await writePortableZip(app, file, "normal");
  assert.deepEqual(await fs.readdir(app), ["资源"]);
  assert.deepEqual((await fs.readdir(root)).sort(), [path.basename(file), path.basename(app)]);

  const zip = await openPromise(file);
  const names = [];
  for await (const entry of zip.eachEntry()) {
    names.push(entry.fileName);
    if (entry.fileName === "资源/player.exe") {
      const stream = await zip.openReadStreamPromise(entry);
      assert.deepEqual(Buffer.concat(await stream.toArray()), data);
    } else {
      assert.equal(entry.uncompressedSize, 0);
    }
  }
  assert.deepEqual(names.sort(), [".portable", "SakuraPlayerData/", "资源/", "资源/player.exe"]);
});

test("便携包写入失败后清理临时目录并保留原有目标", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "sakura-zip-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const app = path.join(root, "app");
  const occupied = path.join(root, "occupied.zip");
  await fs.mkdir(app);
  await fs.mkdir(occupied);
  await assert.rejects(writePortableZip(app, occupied, "normal"));
  assert.deepEqual((await fs.readdir(root)).sort(), ["app", "occupied.zip"]);
  assert.ok((await fs.stat(occupied)).isDirectory());
});
