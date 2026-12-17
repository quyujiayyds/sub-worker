# Sub-Worker v2.3.4 升级说明

本版保留订阅地址、权限划分、KV 数据结构和 Otter 下发规则，无需迁移数据。升级前保留当前版本的代码和绑定配置，便于回退。

## 行为变化

1. 旧版和管理路径中未捕获的 KV 绑定或请求异常统一返回 `500 {"ok":false,"error":"internal_error"}`，并带 `Cache-Control: no-store`。响应不再暴露运行时错误页、堆栈、请求 URL 或凭据；服务端日志仅记录异常消息。API v2 原有的固定错误响应保持不变。
2. API v2 的 `GET /api/v2/sources` 和 `GET /api/v2/pipelines` 会校验 KV key 后缀与记录的 `id`、`schema_version`、类型及必要字段。损坏、跨 key、类型错误或带删除标记的记录会被跳过，不再导致整页 500，也不会把其他 key 下的记录列入结果。正常记录格式未变。
3. API v2 的节点名称校验现在额外拒绝 `U+0085`、`U+2028`、`U+2029`（此前 v2 仅拒绝 ASCII 控制字符，v1 输出会转义这些字符）。如来源中存在仅靠这些字符组成名称的节点，会在 v2 返回 `422 invalid_node_name`。
4. 节点保存接口遇到无效链接时仍返回 `400 invalid node link`，但不再在错误信息中附带链接前 60 个字符（可能包含凭据）。
5. 内部优化：流式请求体改为分块解码后一次 `join`；上报鉴权只解析一次 Bearer，并移除与管理员列表重复的旧 `TOKEN` 检查；单机/聚合订阅只构建一次只读 token 列表；`DELETE report` 复用预计算的空字符串 SHA-256。接口语义、KV 读写次数和响应字节均未改变。

## 部署与回退

1. 下载发布文件并使用 `SHA256SUMS` 核对完整性。保留已有 `SUBS`、可选 `SUB_STORE_DATA`、Secrets、路由和功能开关。
2. Dashboard 用户可将 `worker.single.js` 内容替换到现有 Worker，预览后部署。Wrangler 用户可解压源码包，沿用实际的 Worker 名称和 KV 配置，运行 `pnpm install --frozen-lockfile`、`pnpm build:single`、`pnpm test`、`pnpm verify:runtime` 和 `pnpm check`，确认目标环境后使用 `pnpm deploy`。请勿将模板中的 KV 占位符用于生产。
3. 检查 `/health` 的 `version` 为 `2.3.4`，再用现有客户端刷新单机及聚合订阅，核对手工节点与 WebUI。启用 API v2 时，可额外请求 `GET /api/v2/sources` 与 `GET /api/v2/pipelines` 确认列表正常。
4. 需要回退时，在 Cloudflare 版本历史中恢复原部署，或使用旧版代码重新部署到同一 Worker。无需删除 KV 记录或重设客户端订阅地址。

## 本地验证

| 环境 | Node.js | 测试结果 |
| --- | --- | --- |
| Windows 11，本机 | 24.21.0 | 3 轮各 250/250 |
| Debian 13，WSL2 | 20.19.2 | 1 轮 250/250 |
| Ubuntu 24.04，Docker | 24.24.0 | 1 轮 250/250 |
| Alpine 3.25，Docker | 26.13.1 | 1 轮 250/250 |

Ubuntu 24.04 容器自带的 Node.js 18.19.1 缺少测试所需的 API（与 v2.3.3 相同）；表中 Ubuntu 结果使用从 Node 24 镜像提取的 Node.js 24.24.0。Windows 上还完成了：

- `node scripts/build-single.mjs`：生成 175,344 字节的 `worker.single.js`（SHA-256 `abe6881d8dcecc5c429d65c1958b29c44eeb3f5cb5fc6763d64faa11edf0376d`）；
- `node scripts/verify-runtime.mjs`：workerd/Miniflare 集成验证通过（Otter UA 与显式覆盖矩阵、v2 策略、能力接口、下划线机器名、IPv6 证书指纹、显式清空、健康检查与认证、Unicode 来源、流水线、TTL 产物与下载）；
- `npm run check`：Wrangler 4.151.2 `deploy --dry-run` 通过；
- `MIHOMO_BIN=... SING_BOX_BIN=... node scripts/verify-client-configs.mjs`：Mihomo Meta v1.19.34 与 sing-box 1.14.3 共检查 9 份生成配置（三款 Manager 样例、IPv6/XUDP、Otter-only 订阅），全部通过。

## 订阅生成耗时

本版未改动聚合订阅热路径；认证与请求体读取的微优化主要影响管理接口、流式请求体和大请求错误路径。下表是同一台 Windows 机器、Node.js 24.21.0、内存 KV 中 25 台显式排序机器 × 20 个 ASCII Trojan 链接的 3 次独立运行中位数（每轮 7 轮 × 50 请求，毫秒/请求，两版交替预热后测量）：

| 格式 | v2.3.3 | v2.3.4 |
| --- | ---: | ---: |
| links | 0.565 | 0.575 |
| base64 | 0.584 | 0.572 |
| clash | 1.864 | 1.712 |
| singbox | 0.850 | 0.846 |

两版响应逐字节一致，每个请求仍使用 1 次 KV list 和 26 次 get；上述差异在本地运行波动范围内。基准仅测量本地订阅生成与响应读取，未计入 Cloudflare 实际 KV 延迟、网络握手或代理传输。单文件产物由 174,097 字节变为 175,344 字节（新增错误处理代码）。

在源码目录执行以下命令即可复测。第二个参数指向旧版 `worker.single.js` 文件；省略该参数时只测当前版本。

```bash
node scripts/benchmark-aggregate.mjs ../sub-worker-v2.3.3/worker.single.js
```
