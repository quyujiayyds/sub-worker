# Sub-Worker v2.3.3 升级说明

本版保留订阅地址、权限划分、KV 数据结构和 Otter 下发规则，无需批量迁移数据。升级前保留当前版本的代码和绑定配置，便于回退。

## 行为变化

1. 保存节点时，`If-Match` 比对当前可见的 `updated_at`。手工覆盖优先，其次是自动上报或旧版快照。过期版本和已删除的机器返回 `409`，可刷新后再编辑。未传该请求头时仍可直接保存。KV 为最终一致性存储，版本检查无法提供跨请求的原子锁。
2. 当历史空 `manual:` 与旧版 `sub:` 手工配置共存，列表、编辑页和聚合订阅会正确标记手工状态。首次上报或清空自动快照前会保留旧手工配置。
3. 显式机器顺序优先。未设置顺序的同地区机器按机器名排序，每台机器的节点连续出现。机器内部仍采用手工顺序或原有协议优先级。
4. Snell 的 `tfo=true` 或 `tfo=false` 传递到 Mihomo 的 `tfo` 和 sing-box 的 `tcp_fast_open`。原链接未指定时沿用客户端默认值。实际生效取决于客户端、操作系统与网络路径。

## 部署与回退

1. 下载发布文件并使用 `SHA256SUMS` 核对完整性。保留已有 `SUBS`、可选 `SUB_STORE_DATA`、Secrets、路由和功能开关。
2. Dashboard 用户可将 `worker.single.js` 内容替换到现有 Worker，预览后部署。Wrangler 用户可解压源码包，沿用实际的 Worker 名称和 KV 配置，运行 `pnpm install --frozen-lockfile`、`pnpm build:single`、`pnpm test`、`pnpm verify:runtime` 和 `pnpm check`，确认目标环境后使用 `pnpm deploy`。请勿将模板中的 KV 占位符用于生产。
3. 检查 `/health` 的 `version` 为 `2.3.3`，再用现有客户端刷新单机及聚合订阅，核对机器顺序和手工节点。对新旧数据混用的机器，建议复核一次手工覆盖状态。
4. 需要回退时，在 Cloudflare 版本历史中恢复原部署，或使用旧版代码重新部署到同一 Worker。无需删除 KV 记录或重设客户端订阅地址。

## 本地验证

| 环境 | Node.js | 测试结果 |
| --- | --- | --- |
| Debian 13.7，WSL2 | 20.19.2 | 两轮各 248/248 |
| Ubuntu 24.04.5，Docker | 24.21.0 | 两轮各 248/248 |
| Alpine 3.25.0，Docker | 26.13.1 | 两轮各 248/248 |

Ubuntu 24.04 预装的 Node.js 18.19.1 缺少测试所需的 API。上述 Ubuntu 结果使用与 CI 相同主版本的 Node.js 24。构建、Miniflare/workerd 和 Wrangler 4.151.2 dry-run 在 Windows 的 Node.js 24.21.0 上完成。Mihomo Meta v1.19.34 与 sing-box 1.14.0 在 Debian 下共检查 9 份生成配置，涵盖三款 Manager 的样例、IPv6/XUDP 和 Otter 单独订阅。

## 订阅生成耗时

本地使用 Node.js 24.21.0，内存 KV 中放置 25 台显式排序的机器，每台 20 个 ASCII Trojan 链接。针对 `/sub/all` 各格式分别预热，再交替运行两个版本，每次 7 轮、每轮 50 个请求。表中给出两次独立运行的每轮平均耗时中位数范围，单位为毫秒/请求。

| 格式 | v2.3.2 | v2.3.3 |
| --- | ---: | ---: |
| links | 0.541–0.544 | 0.416–0.426 |
| base64 | 0.644–0.710 | 0.355–0.389 |
| clash | 1.377–1.406 | 1.238–1.284 |
| singbox | 0.711–0.715 | 0.605–0.606 |

两版响应在该数据集上逐字节一致，每个请求使用 1 次 KV list 和 26 次 get。基准仅测量本地订阅生成与响应读取，未计入 Cloudflare 实际 KV 延迟、网络握手或代理传输。单文件产物由 179,422 字节缩减到 174,097 字节。

在源码目录执行以下命令即可复测。第二个参数指向已解压的旧版源码目录中的单文件。省略该参数时只测当前版本。

```bash
node scripts/benchmark-aggregate.mjs ../sub-worker-v2.3.2/worker.single.js
```
