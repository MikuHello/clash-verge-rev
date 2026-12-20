<h1 align="center">
  <br>
  Clash Verge Rev
</h1>

<p align="center">基于 Tauri 2 和 mihomo 的跨平台代理客户端。</p>

## 下载与安装

请从当前仓库主页的 **Releases** 下载对应安装包。

支持以下平台：

- Windows x64、x86 和 ARM64
- Linux x64、ARM64 和 ARMv7
- macOS 11 及以上版本（Intel 和 Apple 芯片）

发布类型：

| 类型      | 说明                               |
| --------- | ---------------------------------- |
| Stable    | 正式版本，适合日常使用             |
| AutoBuild | 滚动构建版本，可能包含尚未稳定的改动 |

未集成更新器的旧版需要手动覆盖安装一次带更新器的 AutoBuild。选择同一仓库、系统和架构的版本，macOS 首次安装用 DMG，Linux 保持原有 DEB 或 RPM 格式。AutoBuild 支持 Windows x64 和 ARM64。

之后在设置页点击「检查更新」才会访问构建所属仓库，确认后才下载并验签。发布新版不会触发客户端联网。维护者可参考 [Autobuild 发布说明](scripts/release/README.md)。

## macOS 升级提示

TUN 的系统 DNS 由 Mihomo 管理，默认 Auto 保持 macOS 现有的系统 DNS。应用不再自动恢复物理网卡的 DNS，也不删除旧版记录。升级后请在「系统设置 → 网络 → 当前网络服务 → 详细信息 → DNS」检查旧版遗留的服务器地址，按所在网络的要求手动调整。切换网络后请分别检查局域网域名解析和分流规则。

## 功能

- 基于 Rust 和 Tauri 2
- 内置 mihomo 内核
- 支持系统代理、守卫和 TUN 模式
- 支持配置文件管理、Merge、Script 与语法提示
- 支持代理组、规则、托盘图标、主题颜色和 CSS 自定义
- 支持 WebDAV 配置备份与同步

## 本地开发

安装 [Tauri 所需的系统依赖](https://tauri.app/start/prerequisites/) 后执行：

```shell
corepack enable
pnpm install
pnpm run prebuild
pnpm dev
```

常用命令：

```shell
pnpm lint
pnpm test
pnpm build
```

日常开发可用 `pnpm dev:sidecar` 以无特权 Sidecar 模式启动。开发版与正式版共用同一个系统服务。`pnpm dev:service` 默认会在安装前停止。确认要安装或替换系统服务时，运行 `pnpm dev:service --replace-system-service`，该操作可能请求管理员权限并影响已安装的正式版。

若应用安装目录受系统保护（例如 Windows 的 Program Files 或 Linux 的 /usr/bin），单独更新内核可能因无写入权限而失败。此时请通过对应平台的正式安装包升级，保留安装目录的权限设置。

## 许可证

本项目采用 [GPL-3.0](./LICENSE) 许可证。
