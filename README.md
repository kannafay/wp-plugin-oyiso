# 橘子猫头 (Oyiso Plugin)

橘子猫头的多功能实用 WordPress 插件。

## 核心功能

### WooCommerce 增强
*   **变体拆分**：支持将 WooCommerce 可变产品一键拆分为独立的单品。支持复制父级与变体的多项数据（图片、价格、SKU、重量尺寸、库存等），并支持完美适配 Woodmart 主题附加设置及 SEOPress（SEO 标题和描述）。
*   **产品信息表**：为网站生成直观的商品信息前端表格，方便查看、分享、复制和导出站点商品数据。

### Elementor 扩展
*   **专属小部件**：为 Elementor 页面编辑器提供橘子猫头专属的小部件分类及组件扩展。

### 辅助与优化
*   **自定义代码**：支持在站点的 `<head>` 或 `<footer>` 区域便捷插入自定义代码（如统计代码、CSS样式、JS脚本等），无需修改主题源码。
*   **WP 优化**：提供多项 WordPress 核心功能及编辑器优化与调整。
*   **通知与备份**：集成网站消息通知（如 Telegram 提醒）与更新备份功能。

## 后台框架
*   本插件后台设置面板基于强大的 [Codestar Framework](https://github.com/Codestar/codestar-framework) 构建，提供现代化且直观的交互体验。

## 设置 REST API

`GET /wp-json/oyiso/v1/settings` 查询设置。`PATCH` 同一路径仅更新 JSON 中传入的字段，返回保存后的设置。两种方法都需要 WordPress 认证和 `manage_options` 权限。外部脚本可通过 HTTPS 使用 WordPress 应用程序密码。

```json
{
  "oyiso_wc_product_table_enabled": true,
  "oyiso_wc_checkout_maintenance_options": {"message": "Checkout will reopen shortly."}
}
```

- `opt-elementor-widgets` 是布尔值。
- `oyiso_wc_product_table_enabled`、`oyiso_wc_variation_split_enabled`、`oyiso_wc_shipping_maintenance_enabled`、`oyiso_wc_checkout_maintenance_enabled` 均为布尔值。
- `oyiso_wc_variation_quick_ops` 包含 `oyiso_wc_quick_attributes_enabled`、`oyiso_wc_variation_inline_enabled`、`oyiso_wc_variation_image_match_enabled`、`oyiso_wc_variation_sku_batch_enabled`、`oyiso_wc_variation_inline_unlimited_pagination`，均为布尔值。
- `oyiso_wc_checkout_maintenance_options` 支持字符串 `title`、`message`、`button`。`message` 使用后台同样的 HTML 清洗规则，留空使用默认提示。

`oyiso_wc_` 字段在 WooCommerce 启用时可用。`PATCH` 请使用 `Content-Type: application/json`。未知字段或类型错误返回 `400`，整次更新不会保存。并行保存冲突返回 `409`，可以重试。
