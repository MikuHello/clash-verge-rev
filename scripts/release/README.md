# Autobuild 签名产物

## 首次启用

在公开仓库中启用 GitHub Actions。先配置发布环境，再将工作流放到默认分支和受保护的 `dev`。首次分发 Windows 版本前完成[服务和原生升级验收](../../tests/manual-app-update.md)。

1. 每个仓库独立运行 `pnpm tauri signer generate -w <仓库外的密钥路径>` 生成密钥并妥善备份。把 `.pub` 文件内容设为仓库变量 `TAURI_SIGNING_PUBLIC_KEY`。旧客户端固定使用构建时的公钥，换钥或换仓库后需要手动安装对应构建。
2. 在 Settings → Environments 新建 `autobuild-signing`。在 Deployment branches and tags 选择 Selected branches and tags，只添加 **Branch** 类型的 `dev`。自动发布无需设置人工审批。把私钥文件内容和密码分别存为该环境的 Secrets `TAURI_SIGNING_PRIVATE_KEY` 和 `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`，不要在仓库或组织层提供同名密钥。只有签名步骤会接收这两个值。
3. 限制工作流修改权限，保护 `dev`、`autobuild-*` 标签和 `autobuild-updates` 分支。发布作业的 `GITHUB_TOKEN` 需要 `contents: write`，允许它创建版本标签、预发布及清单分支，并快进清单分支。其他构建作业只读。保留旧发布和附件，旧客户端可能仍在读取缓存的清单。

推送 `dev` 或在 Actions → Auto Build → Run workflow 选择 `dev` 都会自动执行以下流程。其他分支和标签不参与。签名前、上传时和切换清单前复核 `dev` 最新提交。环境分支保护独立于脚本和工作流检查，缺少环境保护时不要放入私钥。

## 生成与核验

在干净的工作目录安装锁定的 pnpm 依赖。以下命令均从仓库根目录运行。脚本读取 Actions 的 `GITHUB_REPOSITORY`、`GITHUB_REF`、`GITHUB_RUN_NUMBER` 和 `GITHUB_RUN_ATTEMPT`，构建和签名各步骤均使用同一公钥。

1. 每个构建目标执行 `node scripts/release/autobuild.mjs configure`。脚本写入 package.json、src-tauri/Cargo.toml 和 src-tauri/tauri.conf.json 的版本，并将仓库写入 `plugins.autobuild.repository`，公钥和唯一清单地址写入 `plugins.updater.pubkey` 与 `plugins.updater.endpoints`。这些改动只用于本次构建。
2. 按原流程构建 Tauri 包。macOS 先运行 `.github/scripts/verify-macos-app`，从验过签的 DMG 生成更新归档。执行 `node scripts/release/autobuild.mjs collect <Rust 目标三元组>`，保留整个 `staging/<目标三元组>/`，包括记录来源和 SHA-256 的 build.json。
3. 在独立的 dev 签名作业汇集同一次构建的七个目录。只接收该次运行的构建产物。执行 `node scripts/release/autobuild.mjs sign`，生成 `release-assets/` 下的 12 个安装包和 12 个签名，并在 staging 下签名清单。签名与核验须保留同一工作目录。
4. 移除签名密钥环境变量。只做本地核验时，运行 `node scripts/release/autobuild.mjs manifest`。脚本用 Cargo 和独立锁定的 minisign-verify 验证所有包、文件名和清单签名，通过后生成 `latest.json`。
5. 工作流在第 3 步后直接运行 `node scripts/release/publish.mjs`，它先执行第 4 步，再将 24 个附件上传到独立的 `autobuild-<版本>` 草稿。发布前后核对 GitHub 返回的附件名和 SHA-256，发布后检查下载地址。最后向 `autobuild-updates` 写入仅含 `latest.json` 的提交。首次创建独立分支，后续基于读取上个版本时的同一提交快进。并发写入冲突时停止，旧清单及其下载地址仍有效。

`node scripts/release/autobuild.mjs version` 输出本次版本。从 2.6 开始，每 1000 次运行递增次版本，每次运行给重跑预留 64 个补丁号。日期与提交号不参与排序。保持 Actions 工作流计数连续。发布端拒绝相同或更低版本。

**故障恢复**　失败可能留下草稿或已上传但未被清单引用的独立预发布。若当前 dev 构建失败，自动重试工作流会整批重跑，最多共三次。手动重试请选择 Re-run all jobs，或对最新 dev 重新运行。每个运行尝试的附件单独收集，只重跑失败作业会缺少其余目标，无法通过签名检查。不要改写旧标签或删除旧附件。

## 客户端契约

唯一清单地址为 `https://raw.githubusercontent.com/<所有者>/<仓库>/refs/heads/autobuild-updates/latest.json`。清单中 `manifestSignature` 是独立的 Tauri 签名。移除此字段后，按 ASCII 字典序递归排列键，序列化为无空格、无换行的 UTF-8 JSON。签名覆盖顶层 `platforms`、`repository`、`version` 及每个目标的 `signature`、`url`。签名的可信注释须以制表符和 `file:manifest.json` 结尾。

客户端校验内置公钥签名、仓库、递增版本和目标，且只接受与预期完全一致的 URL。下载地址为 `https://github.com/<所有者>/<仓库>/releases/download/autobuild-<版本>/clash-<版本>-<架构标签><后缀>`。安装前用同一公钥校验安装包的 Tauri 签名，包括可信注释末尾的制表符和 `file:<预期完整文件名>`，防止旧包或其他架构的合法签名被挪用。

| 清单键 | 架构与文件标签 | 后缀 |
| --- | --- | --- |
| `windows-<架构>-nsis` | x86_64 → x64，aarch64 → arm64 | `-setup.exe` |
| `darwin-<架构>-app` | x86_64 → x64，aarch64 → arm64 | `.app.tar.gz` |
| `linux-<架构>-deb`、`linux-<架构>-rpm` | x86_64 → x64，aarch64 → arm64，armv7 → armv7 | `.deb` 或 `.rpm` |

DMG 仅供首次安装。运行 `node --test scripts/release/autobuild.test.mjs` 会在临时目录内用模拟安装包和临时 Tauri 密钥演练上述流程，用模拟 GitHub 接口演练上传、并发切换和故障恢复，不连接发布源。实际安装、系统签名、授权和重启须在相应平台另行验证。
