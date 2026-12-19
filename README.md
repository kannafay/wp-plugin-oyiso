# 橘子猫头 (Oyiso Plugin)

橘子猫头的多功能实用 WordPress 插件。

## 核心功能

### WooCommerce 增强
*   **商品目录**：生成独立无主题/无 SEO 干扰的商品目录页（默认路径 `/catalog`），支持公开/管理员/密钥访问控制、可变商品树形展开、规格查看、批量导出与导入。
*   **变体拆分与快捷运维**：支持可变商品拆分预览、按需勾选拆分，以及后台快速属性、行内改价（显式保存/还原）、封面自动匹配、单个/批量 SKU 生成与不分页加载。
*   **前台展示与合规弹窗**：支持详情页与商品卡片变体色块/选规格弹窗（自动按行适配、主图切换、缺货样式与加购行为）、文章商品卡片（6 套模板与自动/手动插入），以及面向首次访客的年龄验证（18+/21+）与 GDPR Cookie 同意弹窗（8 套模板、明暗主题与 SEO 爬虫放行）。
*   **结账与配送**：支持下单维护拦截与下单前二次确认弹窗（8 套模板与明暗主题）、运输方式维护规则、结账表单定制（核心字段显隐与文案、门牌号按国家拆分、国际/本地手机号与邮编校验及自动占位示例、额外自定义字段）。
*   **订单通知与归档**：支持新订单 Telegram / 企业微信推送与邮件 HTML 截图归档管理。

### 内容、扩展与 AI 助手
*   **Elementor 小部件**：提供信息卡片、优惠券展示与优惠券抽奖 3 个专属小部件，支持按项开关注册与多语言适配。
*   **内容优化与统计**：支持文章/商品/页面浏览量统计与后台实时轮询列、区块/经典/橘子猫头三模式编辑器切换、评论防护、SEOPress 站点地图归档去重与多文件 `<head>`/`<footer>` 自定义代码编辑器。
*   **站点安全与维护**：提供登录限流、注册人机验证（内置点击/滑块/图形码/算术 4 种形态与 Cloudflare Turnstile、蜜罐防刷与 IP 频率限制）、Pingback/XML-RPC/文件编辑防护、结账输入防护、核心/插件/主题自动更新屏蔽，以及设置导入导出备份与 GitHub 检查更新。
*   **AI 助手与开放接口**：内置多模型源 AI 助手（前后台可用、附件管理、工具权限控制），并提供设置 REST API 与 MCP 服务。

## 后台框架与多语言
- 插件设置与 AI 助手采用 React 和 Base UI，适配桌面端、平板与移动端；从 1.x 升级后直接兼容原有设置与备份导入。
- 内置 12 套前台多语言包（英语、简体中文、德语、法语、西班牙语、意大利语、荷兰语、波兰语、捷克语、斯洛伐克语、匈牙利语、罗马尼亚语），随站点语言自动加载。
- 在后台的「插件管理 → REST API」与「插件管理 → MCP 服务」可查看并一键复制接口文档或 MCP 客户端配置。

## 设置 REST API

`/wp-json/oyiso/v1/settings`

- 支持 `GET` 查询与 `PATCH` 局部更新全部已开放的非敏感设置（默认排除所有密钥、Webhook、自定义代码注入字段及接口启停开关），需 WordPress 管理员认证（`manage_options`）。
- 完整字段列表、类型说明与示例请在后台「插件管理 → REST API」查看并一键复制，或参阅 [REST API 文档](src/admin/rest-api-docs.md)。

## MCP 服务

`/wp-json/oyiso/v1/mcp`

在后台「插件管理 → MCP 服务」开启后，供外部 AI 客户端（Cursor、Claude Code、Antigravity、VS Code、Claude Desktop 等）直接连接：

- **独立 Streamable HTTP 端点**：支持 JSON-RPC 2.0（`initialize`、`ping`、`tools/list`、`tools/call`、`resources/list`、`resources/read`）。
- **官方 `mcp-adapter` 兼容**：同步通过 WordPress Abilities API（`oyiso/*`，`meta.mcp.public = true`）注册工具，安装 `mcp-adapter` 时自动接入。
- **开放工具**：`oyiso-get-overview`、`oyiso-get-settings-schema`、`oyiso-get-settings`、`oyiso-update-settings`、`oyiso-get-maintenance-status`、`oyiso-set-checkout-maintenance`、`oyiso-list-dynamic-options`。
- **只读资源**：`oyiso://overview`、`oyiso://settings`、`oyiso://settings-schema`。
- **认证与边界**：需 WordPress 管理员认证（`manage_options`），与 REST API 开关独立；默认排除所有密钥、Webhook 与自定义代码注入字段。
