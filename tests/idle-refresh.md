# 代理视图与运行时长的空闲对照测试

## 前端回归

运行 `pnpm exec vitest run tests/app-data-provider.test.tsx`。测试挂载真实的数据提供者、隧道弹窗和首页信息卡，在 Tauri IPC 边界提供本机样例，用虚拟时钟控制时间。对同一份 2,000 节点数据，设置页的隧道弹窗保持关闭，清除初始请求记录后推进 600 秒。

| IPC 命令 | 基线 20bf677e | 按需刷新 |
| --- | ---: | ---: |
| `get_proxy_view` | 40 | 0 |
| `get_app_uptime` | 100 | 0 |

计数来自 IPC 调用，包含查询缓存的去重效果。复测旧版时把本次的测试文件和 Vitest 配置带到基线，只跑 `-t 'leaves the settings page idle'`。预期断言失败，实际计数列在差异中。这个测试没有启动桌面进程或 Mihomo，不能据此推算网络请求、CPU、唤醒和内存。

## Windows 真机复测

在隔离测试用户或虚拟机中分别运行两个版本的 `pnpm dev:sidecar`，使用相同的 Mihomo 版本、WebView 和显示设置。关闭系统代理、TUN 和其他产生代理流量的程序。用 PowerShell 7 生成一份仅引用回环地址的本地测试订阅，两个版本均导入同一文件。

```powershell
$profileFile = Join-Path ([IO.Path]::GetTempPath()) ("idle-" + [guid]::NewGuid() + ".yaml")
@(
  "proxies:"
  0..1999 | ForEach-Object { "  - {name: node-$_, type: socks5, server: 127.0.0.1, port: 1080}" }
  "proxy-groups:"
  "  - name: Example"
  "    type: select"
  "    proxies:"
  0..1999 | ForEach-Object { "      - node-$_" }
  "rules:"
  "  - MATCH,Example"
) | Set-Content -LiteralPath $profileFile -Encoding utf8
$profileFile
```

1. 等待启动和重载结束。进入设置页，不打开弹窗，保留前台可见状态。预热 60 秒后开始 600 秒记录。
2. 单独做一次请求计数。在 WebView 开发者工具的 `src/services/cmds.ts` 为两处 IPC 调用各加一个 `console.count` 日志点，清空计数后开始。分别记录本机应用 IPC 次数和 Mihomo 控制请求次数。若控制器使用本地 IPC，需在控制器客户端边界记录方法与路径，例如 `GET /proxies`、`GET /providers/proxies`。按实际调用计数，不用 IPC 次数乘二。通过测试环境的出站审计或目标服务访问日志按应用、内核分别记录外部请求，单列失败重试。连接数与请求数不要混用，无法解码时标记未测。
3. 关闭开发者工具，重复相同场景采集进程数据。记录应用、所属 WebView 子进程及 Mihomo 的 PID，依次传入下方脚本。CPU 百分比以一个逻辑核为 100%，工作集取起止两次读数。用 Windows Performance Recorder 同期捕获 CPU 调度事件，在 Windows Performance Analyzer 的精确 CPU 视图按 PID 汇总线程从等待到就绪的次数，排除抢占后重新调度。记录每个 PID 的原始值。
4. 返回首页和代理页，打开及关闭隧道和连接规则弹窗，分别检查首次显示、托盘切换、重载、外部控制器改选节点、最小化和恢复。外部控制器改选应在下次 15 秒轮询反映，其他可见性和配置事件无需等到下一轮。信息卡滚出视口后停止计时，恢复显示或唤醒后与应用运行时长对照。

```powershell
function Measure-IdleProcess {
  param([Parameter(Mandatory)][int[]]$ProcessIds, [int]$Seconds = 600)
  $before = Get-Process -Id $ProcessIds -ErrorAction Stop |
    Select-Object Id, ProcessName, StartTime, CPU, WorkingSet64
  $watch = [Diagnostics.Stopwatch]::StartNew()
  Start-Sleep -Seconds $Seconds
  foreach ($sample in $before) {
    $after = Get-Process -Id $sample.Id -ErrorAction Stop
    if ($after.StartTime -ne $sample.StartTime) { throw "PID reused" }
    [pscustomobject]@{
      Name = $sample.ProcessName
      Id = $sample.Id
      CpuPercent = [math]::Round(($after.CPU - $sample.CPU) * 100 / $watch.Elapsed.TotalSeconds, 4)
      InitialMiB = [math]::Round($sample.WorkingSet64 / 1MB, 2)
      FinalMiB = [math]::Round($after.WorkingSet64 / 1MB, 2)
    }
  }
}
# 用实际 PID 替换示例值
Measure-IdleProcess -ProcessIds 101,102,103
```

保留版本、硬件、时段和各进程的本机请求、外部请求、CPU、唤醒次数、工作集。每个版本至少重复三次，比较中位数及范围。验收关注空闲周期请求归零和显示正确，资源变化按实测记录。
