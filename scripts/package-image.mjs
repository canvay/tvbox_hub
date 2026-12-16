/**
 * 构建镜像并打包成 tar.gz，不连接路由器、不做远程更新。
 *
 * 用法：pnpm image:build
 * 可选环境变量：
 *   TARGET_ARCH  arm64 | armv7 | amd64（默认 arm64）
 *   IMAGE        镜像名（默认 tvbox-hub:latest）
 */
import { spawn, spawnSync } from "node:child_process";
import { createGzip } from "node:zlib";
import { createWriteStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import { resolve } from "node:path";

const PLATFORMS = {
  arm64: "linux/arm64",
  armv7: "linux/arm/v7",
  amd64: "linux/amd64",
};

const arch = process.env.TARGET_ARCH ?? "arm64";
const image = process.env.IMAGE ?? "tvbox-hub:latest";
const platform = PLATFORMS[arch];
if (!platform) {
  console.error(`未知的 TARGET_ARCH=${arch}，可选：${Object.keys(PLATFORMS).join(", ")}`);
  process.exit(1);
}

const tarPath = resolve(`tvbox-hub-${arch}.tar.gz`);

function run(cmd, args) {
  console.log(`\n$ ${cmd} ${args.join(" ")}`);
  const r = spawnSync(cmd, args, { stdio: "inherit" });
  if (r.error) {
    console.error(r.error.message);
    process.exit(1);
  }
  if (r.status !== 0) process.exit(r.status ?? 1);
}

async function main() {
  console.log(`目标架构: ${arch} (${platform})`);

  run("docker", ["buildx", "build", "--platform", platform, "-t", image, "--load", "."]);

  console.log(`\n==> 打包并压缩为 ${tarPath}`);
  const save = spawn("docker", ["save", image], {
    stdio: ["ignore", "pipe", "inherit"],
  });
  await pipeline(save.stdout, createGzip(), createWriteStream(tarPath));
  const code = await new Promise((r) => save.on("close", r));
  if (code !== 0) throw new Error(`docker save 退出码 ${code}`);

  console.log(`完成: ${tarPath}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
