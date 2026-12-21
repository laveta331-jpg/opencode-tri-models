# Tri Models · OpenCode 模型管理

中文 · [English](README.en.md)

插件加载时读取 OpenCode 界面语言。中文界面显示中文，其他语言显示英文。切换语言后如插件仍显示原语言，请在「设置 → 扩展 → 插件」重新加载 Tri Models。

在 OpenCode Desktop 的 **设置 → 模型管理** 中管理一个 OpenAI 兼容网关，查询公开模型参数，按需检查接口能力。

| 页面 | 功能 |
| --- | --- |
| 自定义模型 | 从 `/models` 发现模型，手动添加、编辑、切换默认模型，列表每页 20 条 |
| 模型资料同步 | 搜索 9 个公开资料源，匹配上下文、最大输出和推理档位；默认每 7 天同步，单个来源失败时保留已有资料 |
| 模型体检中心 | 检查连通性、流式输出、工具调用、JSON 和可选的 TraceOne 行为指纹 |

## 界面预览

### 自定义模型

![自定义模型：配置网关、查看模型参数和切换默认模型](docs/screenshots/custom-models.png)

### 模型资料同步

![模型资料同步：设置同步周期、搜索模型 ID 和查看各来源的同步状态](docs/screenshots/catalog-sync.png)

### 模型体检中心

![模型体检中心：选择模型和体检模式，查看测试项目及请求次数上限](docs/screenshots/health-check.png)

## 安装

目标环境：Windows、OpenCode Desktop 2.6.5（GUI contract 1.22）、Node.js 24。请确保桌面应用的 PATH 能找到 `node`。无需安装 npm 依赖。

1. 备份 `~/.config/opencode/opencode.json`。当前版本使用严格 JSON，要求已有 `providers.custom`，且其 `package` 为 `@opencode/ai/providers/openai-compatible`。不支持 JSONC、项目级配置和自定义配置目录。
2. 下载并解压源码，将其中的 `tri-models` 文件夹复制到 `~/.config/opencode/plugins/`，确保 `~/.config/opencode/plugins/tri-models/plugin.toml` 存在。请保留目录名和全部子目录。Windows 下 `~` 对应用户主目录。
3. 在 **设置 → 扩展 → 插件** 中检查并启用 **Tri · 自定义模型**，然后进入 **设置 → 模型管理**。如更新已有安装，请先将旧插件移到插件目录外备份。

以下为 `providers` 配置示例。请合并到已有配置中，保留其他字段，并将示例地址替换为可信网关。不要在公开仓库或 Issue 中提交密钥。

```json
{
  "providers": {
    "custom": {
      "package": "@opencode/ai/providers/openai-compatible",
      "settings": { "baseURL": "https://example.org/v1" },
      "models": {}
    }
  }
}
```

## 数据与权限

- `process` 权限用于启动本地 Node.js。保存操作会重写全局 JSON 配置，手动填写的 API Key 以明文保存在该文件中。建议使用 HTTPS。模型发现和体检暂不解析密钥引用。
- 资料同步访问公开文档，不向文档站点发送网关密钥。缓存位于 `~/.tri-opencode/model-library.json`。公开资料可能滞后，匹配后请检查参数再保存。
- 模型发现会向所填网关请求模型列表。点击开始体检后会发送测试请求，**可能产生费用**；离开设置页不会自动停止。行为指纹仅提供参考，不能证明服务端实际模型身份。
- 卸载时移除插件目录即可；配置和缓存保留。如要还原模型设置，请使用自己的备份。

## 本地测试

在仓库根目录执行 `node --test`。测试使用临时配置和本地模拟服务，无需真实密钥。

## 第三方资料

行为指纹使用 [TraceOne](https://github.com/wangchao0708/TraceOne) 的 Codex 快照。参见 [版本与来源](tri-models/vendor/traceone/README.md)、[许可证](tri-models/vendor/traceone/LICENSE) 和 [第三方声明](tri-models/vendor/traceone/third_party/NOTICE.md)。
