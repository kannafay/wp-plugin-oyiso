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

- `GET` 查询全部已开放的非敏感设置
- `PATCH` 局部更新指定字段并返回最新设置

### 可用字段

默认排除所有密钥、Webhook、自定义代码注入字段及接口自身启停开关。`oyiso_wc_` 与订单通知字段随时可读写（运行时仅在 WooCommerce 启用时生效）。

#### 店铺后台工具

| 功能 | 字段 | 类型 / 说明 |
| --- | --- | --- |
| 商品目录开关 | `oyiso_wc_product_table_enabled` | 布尔值 |
| 商品目录配置 | `oyiso_wc_product_table_options` | 对象：`slug`（字符串，默认 `catalog`）、`access_mode`（`public`/`admin`/`token`，访问密钥不通过 API 暴露）、`extra_fields`（字段名数组） |
| 变体拆分开关 | `oyiso_wc_variation_split_enabled` | 布尔值 |
| 变体拆分配置 | `oyiso_wc_variation_split_options` | 对象：`naming_rule`、`new_product_status`（`publish`/`draft`/`pending`）、`original_product_action`（`keep`/`draft`/`trash`）、`copy_fields`（数组） |
| 变体快捷运维 | `oyiso_wc_variation_quick_ops` | 对象内布尔值：`oyiso_wc_quick_attributes_enabled`、`oyiso_wc_variation_inline_enabled`、`oyiso_wc_variation_image_match_enabled`、`oyiso_wc_variation_sku_batch_enabled`、`oyiso_wc_variation_inline_unlimited_pagination` |

#### 前台展示

| 功能 | 字段 | 类型 / 说明 |
| --- | --- | --- |
| 变体色块开关 | `oyiso_wc_variation_swatches_enabled` | 布尔值 |
| 展示与外观配置 | `oyiso_wc_variation_swatches_options` | 对象：`single_enabled`、`single_show_selected`、`card_mode`（`hybrid`/`modal`/`off`）、`card_limit_mode`（`auto`/`fixed`）、`card_max_rows`（1–5）、`card_max_swatches`（0–99）、`card_primary_attribute`（空或 `pa_*`）、`card_update_image`、`modal_show_sku`、`after_add_to_cart`（`drawer`/`stay`/`redirect`）、`show_tooltip`、`tooltip_font_size`（10–20）、`default_style`（`auto_image`/`image_label`/`label`）、`swatch_image_size`、`oos_behavior`（`cross`/`blur`/`hide`）、`border_radius`（0–999）、`swatch_size`（20–72，默认 42）、`card_swatch_size`（18–56，默认 32）、`accent_mode`（`follow`/`custom`）、`accent_color`、`accent_text_mode`（`auto`/`custom`）、`accent_text_color` |
| 文章商品卡片开关 | `oyiso_wc_post_product_cards_enabled` | 布尔值 |
| 文章商品卡片配置 | `oyiso_wc_post_product_cards_options` | 对象：`template`（`editorial`/`showcase`/`minimal`/`spotlight`/`compact`/`glass`）、`theme`（`light`/`dark`）、`accent_mode`（`follow`/`custom`）、`accent`（HEX 色值）、`placement`（`smart_inline`/`after_content`/`before_content`/`after_first_p`/`manual_only`）、`section_title`（最多 60 字符）、`cta_text`（最多 32 字符）、`show_price`、`show_attributes`、`show_excerpt`、`open_new_tab`、`nofollow` |
| 网站合规弹窗开关 | `oyiso_compliance_popup_enabled` | 布尔值 |
| 网站合规弹窗配置 | `oyiso_compliance_popup_options` | 对象：`age_enabled`、`age_minimum`（13–25）、`age_title`、`age_message`、`age_confirm_button`、`age_deny_button`、`age_deny_url`、`age_remember_days`（0–365）、`cookie_enabled`、`cookie_layout`（`card`/`banner`/`modal`）、`cookie_title`、`cookie_message`、`cookie_accept_button`、`cookie_reject_button`、`cookie_privacy_url`、`cookie_privacy_label`、`cookie_remember_days`（1–365）、`template`、`theme`（`light`/`dark`）、`accent_mode`（`follow`/`custom`）、`accent`、`bypass_role`（`off`/`admin`/`logged_in`）、`excluded_pages`（页面 ID 字符串数组）、`seo_allow_bots` |

#### 结账与配送

| 功能 | 字段 | 类型 / 说明 |
| --- | --- | --- |
| 结账弹窗开关 | `oyiso_wc_checkout_maintenance_enabled` | 布尔值 |
| 结账弹窗配置 | `oyiso_wc_checkout_maintenance_options` | 对象：`mode`（`block` 下单维护拦截 / `confirm` 下单前二次确认）、`template`（`default`/`minimal`/`soft`/`sheet`/`editorial`/`banner`/`outline`/`compact`）、`theme`（`light`/`dark`）、`accent_mode`（`follow`/`custom`）、`accent`（HEX 色值）、`title`、`message`、`button`、`confirm_title`、`confirm_message`、`confirm_button`、`confirm_cancel_button` |
| 运输维护开关 | `oyiso_wc_shipping_maintenance_enabled` | 布尔值 |
| 运输维护规则 | `oyiso_wc_shipping_maintenance_rules` | 对象数组：`{ method, enabled, mode: "hide"\|"disabled", message }` |
| 结账表单定制 | `oyiso_wc_checkout_form_enabled`、`oyiso_wc_checkout_form_core_fields`、`oyiso_wc_checkout_form_custom_fields` | 开关为布尔值；核心字段为字段规则对象（`address_1` 支持 `split_house_number` 与 `split_countries` 生效国家列表，`phone` 支持 `validate_format` 与 `phone_format` 国际/本地格式切换，`postcode` 支持 `validate_format` 全国家邮编校验）、额外字段为自定义字段数组 |
| 订单通知开关与格式 | `woo_notify`、`woo_new_order_email_html_archive`、`woo_new_order_email_image_format` | 前两项为布尔值，图片格式为 `png`/`jpeg`（密钥与接收端不通过 API 暴露） |

#### 编辑器、扩展与浏览量

| 功能 | 字段 | 类型 / 说明 |
| --- | --- | --- |
| 编辑器切换 | `opt-editor-post`、`opt-editor-page`（兼容旧布尔键 `opt-gutenberg-post`、`opt-gutenberg-page`） | 枚举：`block`（区块）/ `classic`（经典）/ `oyiso`（橘子猫头编辑器） |
| 禁用评论 | `opt-disable-comments`、`opt-disable-comments-scope`、`opt-disable-comments-post-types`、`opt-disable-comments-show-existing`、`opt-disable-comments-xmlrpc`、`opt-disable-comments-rest` | `scope` 为 `selected`/`all`，`post-types` 为内容类型数组，其余为布尔值 |
| 浏览量统计 | `oyiso_content_view_metrics_options` | 对象内布尔值：文章/商品/页面对应的 `*_enabled`、`*_show_column`、`*_polling` |
| 第三方插件扩展 | `opt-elementor-widgets`、`oyiso_elementor_widgets_options`、`oyiso_seopress_remove_archive_links` | 前后两项为布尔值；`oyiso_elementor_widgets_options` 为对象内布尔值：`info_card`、`coupon_display`、`coupon_lottery` |

#### 安全与自动更新

| 功能 | 字段 | 类型 / 说明 |
| --- | --- | --- |
| 基础安全防护 | `opt-disable-pingback`、`opt-disable-xmlrpc`、`opt-disable-file-edit`、`opt-checkout-input-protection` | 布尔值 |
| 登录尝试限制 | `opt-limit-login`、`opt-login-max-attempts`（3–20）、`opt-login-window-minutes`（1–60）、`opt-login-lock-minutes`（1–1440） | 开关为布尔值，阈值为整数 |
| 注册人机验证 | `opt-registration-captcha`、`oyiso_registration_captcha_options` | 开关为布尔值；配置对象含 `provider`（`builtin`/`turnstile`）、`builtin_mode`（`click`/`slider`/`code`/`math`）、`builtin_theme`、`accent_mode`（`follow`/`custom`）、`builtin_accent`（十六进制强调色）、`language`（`site`/`auto`/语言代码）、`turnstile_site_key`（Secret Key 不通过 API 暴露）、`turnstile_theme`、`turnstile_size`、`turnstile_fail_open`、`wp_register`、`wc_register`、`wc_checkout_register`、`wp_login`、`lost_password`、`honeypot_enabled`、`min_submit_seconds`（0–15）、`rate_limit_enabled`、`rate_limit_max`（1–50）、`rate_limit_window_minutes`（5–1440） |
| 屏蔽自动更新 | `opt-ban-wp-core-auto-update`、`opt-ban-wp-plugin-auto-update`、`opt-ban-wp-theme-auto-update` | 布尔值 |

#### AI 助手与插件常规设置

| 功能 | 字段 | 类型 / 说明 |
| --- | --- | --- |
| AI 助手开关与入口 | `agent_enabled`、`agent_frontend` | 布尔值 |
| AI 个性化偏好 | `agent_language`、`agent_reply_language`、`agent_reply_detail`、`agent_instructions` | 字符串（`reply_detail` 为 `brief`/`standard`/`detailed`；模型密钥与写入授权不通过 API 暴露） |
| 主题与品牌色 | `oyiso_admin_accent_color`、`oyiso_storefront_accent_mode`、`oyiso_storefront_accent_color` | 强调色为 HEX 色值，前台模式为 `follow_admin`/`custom` |
| 工具栏与运维开关 | `oyiso_show_admin_bar_menu`、`oyiso_trust_proxy_headers`、`oyiso_debug_logging`、`oyiso_delete_data_on_uninstall` | 布尔值 |

### PATCH 示例

```json
{
  "oyiso_wc_product_table_enabled": true,
  "oyiso_wc_variation_swatches_enabled": true,
  "oyiso_wc_variation_swatches_options": {
    "card_mode": "hybrid",
    "card_max_swatches": 6
  },
  "oyiso_wc_checkout_maintenance_options": {
    "template": "default",
    "theme": "light",
    "message": "Checkout will reopen shortly."
  }
}
```

### 调用要求

- 两种方法都需要 WordPress 认证和 `manage_options` 权限。外部脚本可通过 HTTPS 使用 WordPress 应用程序密码。
- `PATCH` 使用 `Content-Type: application/json`，仅提交需要修改的字段；对象类型按字段局部合并，数组类型整组替换。
- `400` 表示请求字段或类型无效，整次更新不会保存。`409` 表示保存冲突，可以重试。

## MCP 服务

`/wp-json/oyiso/v1/mcp`

在后台「插件管理 → MCP 服务」开启后，供外部 AI 客户端（Cursor、Claude Code、Antigravity、VS Code、Claude Desktop 等）直接连接：

- **独立 Streamable HTTP 端点**：支持 JSON-RPC 2.0（`initialize`、`ping`、`tools/list`、`tools/call`、`resources/list`、`resources/read`）。
- **官方 `mcp-adapter` 兼容**：同步通过 WordPress Abilities API（`oyiso/*`，`meta.mcp.public = true`）注册工具，安装 `mcp-adapter` 时自动接入。
- **开放工具**：`oyiso-get-overview`、`oyiso-get-settings-schema`、`oyiso-get-settings`、`oyiso-update-settings`、`oyiso-get-maintenance-status`、`oyiso-set-checkout-maintenance`、`oyiso-list-dynamic-options`。
- **只读资源**：`oyiso://overview`、`oyiso://settings`、`oyiso://settings-schema`。
- **认证与边界**：需 WordPress 管理员认证（`manage_options`），与 REST API 开关独立；默认排除所有密钥、Webhook 与自定义代码注入字段。
