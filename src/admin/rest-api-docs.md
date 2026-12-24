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
| 变体快捷运维 | `oyiso_wc_variation_quick_ops` | 对象内布尔值：`oyiso_wc_quick_attributes_enabled`、`oyiso_wc_variation_inline_enabled`、`oyiso_wc_variation_image_match_enabled`、`oyiso_wc_variation_inline_unlimited_pagination` |

#### 前台展示

| 功能 | 字段 | 类型 / 说明 |
| --- | --- | --- |
| 变体色块开关 | `oyiso_wc_variation_swatches_enabled` | 布尔值 |
| 展示与外观配置 | `oyiso_wc_variation_swatches_options` | 对象：`single_enabled`、`single_show_selected`、`card_mode`（`hybrid`/`modal`/`off`）、`card_limit_mode`（`auto`/`fixed`/`all`）、`card_max_rows`（1–5）、`card_max_swatches`（0–99）、`card_primary_attribute`（空或 `pa_*`）、`card_update_image`、`modal_show_sku`、`modal_default_view`（`small`/`large`/`list`）、`after_add_to_cart`（`drawer`/`stay`/`redirect`）、`show_tooltip`、`tooltip_font_size`（10–20）、`default_style`（`auto_image`/`image_label`/`label`）、`swatch_image_size`、`oos_behavior`（`cross`/`blur`/`hide`）、`border_radius`（0–999）、`swatch_size`（20–72，默认 42）、`card_swatch_size`（18–56，默认 32）、`theme_mode`（`auto`/`light`/`dark`）、`accent_mode`（`follow`/`custom`）、`accent_color`、`accent_text_mode`（`auto`/`custom`）、`accent_text_color` |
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
