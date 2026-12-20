# Autobuild 签名产物

每个仓库独立生成一对 Tauri 更新密钥。把 `.pub` 文件内容设为仓库变量 `TAURI_SIGNING_PUBLIC_KEY`。把私钥文件内容和密码分别设为 **仅允许 dev 分支部署** 的 GitHub Environment 密钥 `TAURI_SIGNING_PRIVATE_KEY` 和 `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`。只向 `sign` 步骤注入这两个密钥。脚本检查分支仅用于防误操作，不能代替 GitHub 的环境分支保护。

## 生成与核验

在干净的工作目录安装锁定的 pnpm 依赖。以下命令均从仓库根目录运行。脚本读取 Actions 的 `GITHUB_REPOSITORY`、`GITHUB_REF`、`GITHUB_RUN_NUMBER` 和 `GITHUB_RUN_ATTEMPT`，构建和签名各步骤均使用同一公钥。

1. 每个构建目标执行 `node scripts/release/autobuild.mjs configure`。脚本写入 package.json、src-tauri/Cargo.toml 和 src-tauri/tauri.conf.json 的版本，并将仓库写入 `plugins.autobuild.repository`，公钥和唯一清单地址写入 `plugins.updater.pubkey` 与 `plugins.updater.endpoints`。这些改动只用于本次构建。
2. 按原流程构建 Tauri 包。macOS 先运行 `.github/scripts/verify-macos-app`，从验过签的 DMG 生成更新归档。执行 `node scripts/release/autobuild.mjs collect <Rust 目标三元组>`，保留整个 `staging/<目标三元组>/`，包括记录来源和 SHA-256 的 build.json。
3. 在独立的 dev 签名作业汇集同一次构建的七个目录。只接收该次运行的构建产物。执行 `node scripts/release/autobuild.mjs sign`，生成 `release-assets/` 下的 12 个安装包和 12 个签名，并在 staging 下签名清单。签名与核验须保留同一工作目录。
4. 移除签名密钥环境变量，再执行 `node scripts/release/autobuild.mjs manifest`。此步使用 Cargo 和独立锁定的 minisign-verify 验证所有包、文件名和清单签名。成功后才能使用生成的 `latest.json`。脚本本身不上传或切换发布。先上传全部 `release-assets/*` 到独立标签 `autobuild-<版本>`，最后原子切换 `autobuild-updates` 分支的 `latest.json`，保留旧版本附件。

`node scripts/release/autobuild.mjs version` 输出本次版本。从 2.6 开始，每 1000 次运行递增次版本，每次运行给重跑预留 64 个补丁号。日期与提交号不参与排序。保持 Actions 工作流计数连续。重跑必须重建全部目标，禁止跨次拼包。发布端仍须复核 dev 最新提交和已发布版本，拒绝回退。

## 客户端契约

唯一清单地址为 `https://raw.githubusercontent.com/<所有者>/<仓库>/refs/heads/autobuild-updates/latest.json`。清单中 `manifestSignature` 是独立的 Tauri 签名。移除此字段后，按 ASCII 字典序递归排列键，序列化为无空格、无换行的 UTF-8 JSON。签名覆盖顶层 `platforms`、`repository`、`version` 及每个目标的 `signature`、`url`。签名的可信注释须以制表符和 `file:manifest.json` 结尾。

客户端校验内置公钥签名、仓库、递增版本和目标，且只接受与预期完全一致的 URL。下载地址为 `https://github.com/<所有者>/<仓库>/releases/download/autobuild-<版本>/clash-<版本>-<架构标签><后缀>`。安装前用同一公钥校验安装包的 Tauri 签名，包括可信注释末尾的制表符和 `file:<预期完整文件名>`，防止旧包或其他架构的合法签名被挪用。

| 清单键 | 架构与文件标签 | 后缀 |
| --- | --- | --- |
| `windows-<架构>-nsis` | x86_64 → x64，aarch64 → arm64 | `-setup.exe` |
| `darwin-<架构>-app` | x86_64 → x64，aarch64 → arm64 | `.app.tar.gz` |
| `linux-<架构>-deb`、`linux-<架构>-rpm` | x86_64 → x64，aarch64 → arm64，armv7 → armv7 | `.deb` 或 `.rpm` |

DMG 仅供首次安装。运行 `node --test scripts/release/autobuild.test.mjs` 会在临时目录内用模拟安装包和临时 Tauri 密钥演练上述流程，不连接发布源。实际安装、系统签名、授权和重启须在相应平台另行验证。
