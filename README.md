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

`/wp-json/oyiso/v1/settings`

- `GET` 查询当前设置
- `PATCH` 更新指定字段并返回保存结果

### 可用字段

`oyiso_wc_` 字段在 WooCommerce 启用时可用。

#### 功能开关

值为 JSON 布尔值 `true` 或 `false`。

| 功能 | 字段 |
| --- | --- |
| Elementor 小部件 | `opt-elementor-widgets` |
| 产品信息表 | `oyiso_wc_product_table_enabled` |
| 变体拆分 | `oyiso_wc_variation_split_enabled` |
| 运输维护 | `oyiso_wc_shipping_maintenance_enabled` |
| 下单维护 | `oyiso_wc_checkout_maintenance_enabled` |

#### 变体工具

在 `oyiso_wc_variation_quick_ops` 对象内提交布尔值。

| 功能 | 字段 |
| --- | --- |
| 快速属性 | `oyiso_wc_quick_attributes_enabled` |
| 变体快编 | `oyiso_wc_variation_inline_enabled` |
| 封面匹配 | `oyiso_wc_variation_image_match_enabled` |
| 批量操作 | `oyiso_wc_variation_sku_batch_enabled` |
| 解除分页 | `oyiso_wc_variation_inline_unlimited_pagination` |

#### 结账维护文案

在 `oyiso_wc_checkout_maintenance_options` 对象内提交字符串。

| 内容 | 字段 |
| --- | --- |
| 弹窗标题 | `title` |
| 客户提示 | `message` |
| 按钮文字 | `button` |

`message` 支持后台允许的 HTML。文案留空时使用默认值。

### PATCH 示例

```json
{
  "oyiso_wc_product_table_enabled": true,
  "oyiso_wc_checkout_maintenance_options": {
    "message": "Checkout will reopen shortly."
  }
}
```

### 调用要求

- 两种方法都需要 WordPress 认证和 `manage_options` 权限。外部脚本可通过 HTTPS 使用 WordPress 应用程序密码。
- `PATCH` 使用 `Content-Type: application/json`，仅提交需要修改的字段。
- `400` 表示请求字段或类型无效，整次更新不会保存。`409` 表示保存冲突，可以重试。
