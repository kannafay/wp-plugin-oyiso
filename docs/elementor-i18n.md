# 插件多语言规则

本插件采用「后台硬编码简体中文 + 前台走翻译函数」的策略。

另见：

- `docs/elementor-widget-compat.md`

## 1. 后台与编辑界面：直接硬编码中文

凡是仅面向站点管理员的后台界面文案，直接写简体中文，不需要套翻译函数：

- 插件后台设置页（`src/admin/` 与各模块 `settings.php`）
- AI 助手界面与后台工具管理
- Elementor 编辑器侧栏控件 UI（小部件名称、控件标签、分组标题、配置选项与说明等）

## 2. 站点前台内容：使用 `oyiso_t()` / `oyiso_t_sprintf()`

定义在 `src/i18n.php`，按站点语言（`get_locale()`）读取 `languages/oyiso-{locale}.mo`。

凡是面向**前台访客**展示的文本或默认值，均使用 `oyiso_t()`（带变量占位符用 `oyiso_t_sprintf()`）：

- Elementor 小部件前台渲染、右侧实时预览、可编辑文本控件的 `default`
- 前台弹窗/按钮/空状态/状态提示、AJAX 返回消息、本地化 JS 字符串
- WooCommerce 下单维护默认文案、结账恶意输入拦截提示、登录保护拦截提示等

## 3. i18n 命令说明

```bash
pnpm i18n:extract
pnpm i18n:sync
pnpm i18n:prune
pnpm i18n:check
pnpm i18n:build
```

- `pnpm i18n:extract`：扫描源码中的 `oyiso_t()`、`oyiso_t_sprintf()`，更新 `languages/oyiso.pot`
- `pnpm i18n:sync`：向 `languages/oyiso-*.po` 追加缺失的 `msgid`（不覆盖已有译文）
- `pnpm i18n:prune`：清理 `languages/oyiso-*.po` 中已不在 `.pot` 内的旧条目
- `pnpm i18n:check`：严格检查缺失、多余、空翻译与 fuzzy 条目
- `pnpm i18n:build`：将 `languages/oyiso-*.po` 编译为对应的 `.mo`

## 4. 推荐工作流

新增或修改前台英文源文案后：

```bash
pnpm i18n:sync
# 补齐 languages/oyiso-*.po 中新增条目的译文
pnpm i18n:check
pnpm i18n:build
```

删除旧前台文案后，补跑 `pnpm i18n:prune && pnpm i18n:check && pnpm i18n:build`。
