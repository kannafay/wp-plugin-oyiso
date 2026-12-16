<?php

namespace Oyiso\ElementorWidgets;

defined('ABSPATH') || exit;

use Elementor\Controls_Manager;
use Elementor\Group_Control_Border;
use Elementor\Group_Control_Box_Shadow;
use Elementor\Group_Control_Typography;
use Elementor\Repeater;
use Elementor\Widget_Base;

class Coupon_Lottery extends Widget_Base
{
    public function get_name()
    {
        return 'oyiso_coupon_lottery';
    }

    public function get_title()
    {
        return 'Oyiso 优惠券抽奖';
    }

    public function get_icon()
    {
        return 'eicon-price-table';
    }

    public function get_categories()
    {
        return ['oyiso'];
    }

    public function get_style_depends()
    {
        return ['oyiso-elementor-widgets'];
    }

    public function get_script_depends()
    {
        return ['oyiso-coupon-tabs', 'oyiso-coupon-lottery'];
    }

    protected function register_controls()
    {
        $probability_title = esc_js('概率');

        $this->start_controls_section('content_section', [
            'label' => '内容',
            'tab'   => Controls_Manager::TAB_CONTENT,
        ]);

        $this->add_control('title', [
            'label'   => '标题',
            'type'    => Controls_Manager::TEXT,
            'default' => oyiso_t('Lucky Draw'),
        ]);

        $this->add_control('description', [
            'label'   => '抽奖描述',
            'type'    => Controls_Manager::TEXTAREA,
            'default' => oyiso_t('Enter now for a chance to unlock an exclusive offer - winners can claim their code instantly.'),
        ]);

        $this->add_control('config_revision', [
            'type'    => Controls_Manager::HIDDEN,
            'default' => '',
        ]);

        $this->end_controls_section();

        $this->start_controls_section('lottery_section', [
            'label' => '抽奖设置',
            'tab'   => Controls_Manager::TAB_CONTENT,
        ]);

        $this->add_control('lottery_intro', [
            'type'            => Controls_Manager::RAW_HTML,
            'raw'             => esc_html('每条规则填写一个概率。开启“谢谢参与”后，剩余概率会自动归入“谢谢参与”；关闭时，系统会把所有中奖规则按比例补足到 100%。'),
            'content_classes' => 'elementor-descriptor',
        ]);

        $this->add_control('prize_pool_mode', [
            'label'   => '奖池策略',
            'type'    => Controls_Manager::SELECT,
            'default' => 'unlimited',
            'options' => [
                'unlimited' => '无限量',
                'limited'   => '限量',
            ],
        ]);

        $this->add_control('prize_pool_limit', [
            'label'       => '奖池总量',
            'type'        => Controls_Manager::NUMBER,
            'default'     => 100,
            'min'         => 1,
            'description' => '按中奖次数实时扣减；奖池耗尽后停止抽奖，已中奖用户仍可在有效期内领取使用。',
            'condition'   => [
                'prize_pool_mode' => 'limited',
            ],
        ]);

        $this->add_control('range_type', [
            'label'   => '折扣类型',
            'type'    => Controls_Manager::SELECT,
            'default' => 'percent',
            'options' => [
                'percent' => '百分比折扣',
                'amount'  => '固定金额',
            ],
        ]);

        $percent_rule_repeater = new Repeater();
        $percent_rule_repeater->add_control('mode', [
            'label'   => '规则类型',
            'type'    => Controls_Manager::SELECT,
            'default' => 'range',
            'options' => [
                'range'  => '区间',
                'single' => '单个值',
            ],
        ]);

        $percent_rule_repeater->add_control('start_percent', [
            'label'       => '起始值',
            'type'        => Controls_Manager::SLIDER,
            'size_units'  => ['%'],
            'default'     => [
                'unit' => '%',
                'size' => 10,
            ],
            'range'       => [
                '%' => [
                    'min'  => 1,
                    'max'  => 100,
                    'step' => 1,
                ],
            ],
            'description' => '区间起点。百分比填减免百分比，例如 10 表示减 10%。',
            'condition' => [
                'mode' => 'range',
            ],
        ]);

        $percent_rule_repeater->add_control('end_percent', [
            'label'       => '结束值',
            'type'        => Controls_Manager::SLIDER,
            'size_units'  => ['%'],
            'default'     => [
                'unit' => '%',
                'size' => 30,
            ],
            'range'       => [
                '%' => [
                    'min'  => 1,
                    'max'  => 100,
                    'step' => 1,
                ],
            ],
            'description' => '区间终点。系统会自动生成这个范围内的所有奖项。',
            'condition' => [
                'mode' => 'range',
            ],
        ]);

        $percent_rule_repeater->add_control('value_percent', [
            'label'       => '折扣值',
            'type'        => Controls_Manager::SLIDER,
            'size_units'  => ['%'],
            'default'     => [
                'unit' => '%',
                'size' => 25,
            ],
            'range'       => [
                '%' => [
                    'min'  => 1,
                    'max'  => 100,
                    'step' => 1,
                ],
            ],
            'description' => '单个奖项的值。百分比填减免百分比，例如 25 表示减 25%。',
            'condition'   => [
                'mode' => 'single',
            ],
        ]);

        $percent_rule_repeater->add_control('probability', [
            'label'       => '概率（%）',
            'type'        => Controls_Manager::SLIDER,
            'size_units'  => ['%'],
            'default'     => [
                'unit' => '%',
                'size' => 100,
            ],
            'range'       => [
                '%' => [
                    'min'  => 1,
                    'max'  => 100,
                    'step' => 1,
                ],
            ],
            'description' => '这条规则占用的总概率。区间规则会把这部分概率平均分给区间内每个奖项。',
        ]);

        $this->add_control('percent_rules', [
            'label'       => '奖项规则',
            'type'        => Controls_Manager::REPEATER,
            'fields'      => $percent_rule_repeater->get_controls(),
            'title_field' => '{{{ mode === "range" ? start_percent.size + "% - " + end_percent.size + "%" : value_percent.size + "%" }}} · ' . $probability_title . ' {{{ probability.size }}}%',
            'default'     => [
                [
                    'mode'        => 'range',
                    'start_percent' => [
                        'unit' => '%',
                        'size' => 10,
                    ],
                    'end_percent'   => [
                        'unit' => '%',
                        'size' => 30,
                    ],
                    'probability' => [
                        'unit' => '%',
                        'size' => 100,
                    ],
                ],
            ],
            'description' => '可以混合配置区间和单个值。例如 10-30 填 30%，31-50 填 10%。',
            'condition'   => [
                'range_type' => 'percent',
            ],
        ]);

        $amount_rule_repeater = new Repeater();
        $amount_rule_repeater->add_control('mode', [
            'label'   => '规则类型',
            'type'    => Controls_Manager::SELECT,
            'default' => 'range',
            'options' => [
                'range'  => '区间',
                'single' => '单个值',
            ],
        ]);

        $amount_rule_repeater->add_control('start_amount', [
            'label'       => '起始值',
            'type'        => Controls_Manager::NUMBER,
            'default'     => 10,
            'step'        => 0.1,
            'min'         => 0.1,
            'description' => '区间起点。固定金额模式下直接填写优惠金额。',
            'condition'   => [
                'mode' => 'range',
            ],
        ]);

        $amount_rule_repeater->add_control('end_amount', [
            'label'       => '结束值',
            'type'        => Controls_Manager::NUMBER,
            'default'     => 50,
            'step'        => 0.1,
            'min'         => 0.1,
            'description' => '区间终点。系统会自动生成这个范围内的所有奖项。',
            'condition'   => [
                'mode' => 'range',
            ],
        ]);

        $amount_rule_repeater->add_control('value_amount', [
            'label'       => '折扣值',
            'type'        => Controls_Manager::NUMBER,
            'default'     => 20,
            'step'        => 0.1,
            'min'         => 0.1,
            'description' => '单个奖项的值。固定金额模式下直接填写优惠金额，例如 20。',
            'condition'   => [
                'mode' => 'single',
            ],
        ]);

        $amount_rule_repeater->add_control('probability', [
            'label'       => '概率（%）',
            'type'        => Controls_Manager::SLIDER,
            'size_units'  => ['%'],
            'default'     => [
                'unit' => '%',
                'size' => 100,
            ],
            'range'       => [
                '%' => [
                    'min'  => 1,
                    'max'  => 100,
                    'step' => 1,
                ],
            ],
            'description' => '这条规则占用的总概率。区间规则会把这部分概率平均分给区间内每个奖项。',
        ]);

        $this->add_control('amount_rules', [
            'label'       => '奖项规则',
            'type'        => Controls_Manager::REPEATER,
            'fields'      => $amount_rule_repeater->get_controls(),
            'title_field' => '{{{ mode === "range" ? start_amount + " - " + end_amount : value_amount }}} · ' . $probability_title . ' {{{ probability.size }}}%',
            'default'     => [
                [
                    'mode'         => 'range',
                    'start_amount' => 10,
                    'end_amount'   => 50,
                    'probability'  => [
                        'unit' => '%',
                        'size' => 100,
                    ],
                ],
            ],
            'description' => '可以混合配置区间和单个值。例如 10-30 填 30%，50 填 10%。',
            'condition'   => [
                'range_type' => 'amount',
            ],
        ]);

        $this->add_control('thanks_heading', [
            'label'     => '谢谢参与',
            'type'      => Controls_Manager::HEADING,
            'separator' => 'before',
        ]);

        $this->add_control('enable_thanks', [
            'label'        => '启用“谢谢参与”',
            'type'         => Controls_Manager::SWITCHER,
            'label_on'     => '是',
            'label_off'    => '否',
            'return_value' => 'yes',
            'default'      => 'yes',
            'description'  => '启用后，剩余概率会自动归入“谢谢参与”。',
        ]);

        $this->end_controls_section();

        $this->start_controls_section('rules_section', [
            'label' => '参与规则',
            'tab'   => Controls_Manager::TAB_CONTENT,
        ]);

        $this->add_control('rules_notice', [
            'type'            => Controls_Manager::RAW_HTML,
            'raw'             => esc_html('该抽奖活动仅允许登录用户参与。'),
            'content_classes' => 'elementor-descriptor',
        ]);

        $this->add_control('total_limit', [
            'label'       => '每人总抽奖次数',
            'type'        => Controls_Manager::NUMBER,
            'default'     => 0,
            'min'         => 0,
            'description' => '填 0 表示不限制。',
        ]);

        $this->add_control('win_limit', [
            'label'       => '每人总中奖次数',
            'type'        => Controls_Manager::NUMBER,
            'default'     => 1,
            'min'         => 0,
            'description' => '填 0 表示不限制。',
        ]);

        $this->add_control('daily_limit', [
            'label'       => '每人每日抽奖次数',
            'type'        => Controls_Manager::NUMBER,
            'default'     => 0,
            'min'         => 0,
            'description' => '填 0 表示不限制。',
        ]);

        $this->add_control('daily_win_limit', [
            'label'       => '每人每日中奖次数',
            'type'        => Controls_Manager::NUMBER,
            'default'     => 0,
            'min'         => 0,
            'description' => '填 0 表示不限制。',
        ]);

        $this->add_control('start_at', [
            'label' => '开始时间',
            'type'  => Controls_Manager::DATE_TIME,
        ]);

        $this->add_control('end_at', [
            'label' => '结束时间',
            'type'  => Controls_Manager::DATE_TIME,
        ]);

        $this->add_control('records_per_tab', [
            'label'   => '记录展示条数',
            'type'    => Controls_Manager::NUMBER,
            'default' => 20,
            'min'     => 1,
            'max'     => 100,
        ]);

        $this->end_controls_section();

        $this->start_controls_section('coupon_section', [
            'label' => '优惠券参数',
            'tab'   => Controls_Manager::TAB_CONTENT,
        ]);

        $this->add_control('coupon_template_notice', [
            'type'            => Controls_Manager::RAW_HTML,
            'raw'             => esc_html('所有中奖档位共用同一套 WooCommerce 优惠券参数；中奖后点击领取才会生成优惠券。'),
            'content_classes' => 'elementor-descriptor',
        ]);

        $this->add_control('coupon_prefix', [
            'label'   => '优惠券前缀',
            'type'    => Controls_Manager::TEXT,
            'default' => 'OYL',
        ]);

        $this->add_control('coupon_description', [
            'label'       => '优惠券详情',
            'type'        => Controls_Manager::TEXTAREA,
            'placeholder' => '留空则不展示优惠券详情',
            'description' => '会显示在抽奖结果弹窗中，并写入生成的优惠券。',
        ]);

        $this->add_control('expiry_days', [
            'label'   => '有效天数',
            'type'    => Controls_Manager::NUMBER,
            'default' => 7,
            'min'     => 0,
        ]);

        $this->add_control('minimum_amount', [
            'label' => '最低消费门槛',
            'type'  => Controls_Manager::NUMBER,
            'step'  => 0.01,
            'min'   => 0,
        ]);

        $this->add_control('maximum_amount', [
            'label' => '最高订单金额',
            'type'  => Controls_Manager::NUMBER,
            'step'  => 0.01,
            'min'   => 0,
        ]);

        $this->add_control('maximum_discount', [
            'label'       => '最高折扣金额',
            'type'        => Controls_Manager::NUMBER,
            'step'        => 0.01,
            'min'         => 0,
            'description' => '仅百分比优惠券生效。',
            'condition'   => [
                'range_type' => 'percent',
            ],
        ]);

        $this->add_control('individual_use', [
            'label'        => '不可叠加使用',
            'type'         => Controls_Manager::SWITCHER,
            'return_value' => 'yes',
            'default'      => 'yes',
        ]);

        $this->add_control('exclude_sale_items', [
            'label'        => '特价商品不适用',
            'type'         => Controls_Manager::SWITCHER,
            'return_value' => 'yes',
            'default'      => '',
        ]);

        $this->add_control('free_shipping', [
            'label'        => '支持免运费',
            'type'         => Controls_Manager::SWITCHER,
            'return_value' => 'yes',
            'default'      => '',
        ]);

        $this->add_control('product_ids', [
            'label'       => '指定商品',
            'type'        => Controls_Manager::SELECT2,
            'multiple'    => true,
            'label_block' => true,
            'options'     => $this->get_product_options(),
        ]);

        $this->add_control('excluded_product_ids', [
            'label'       => '排除商品',
            'type'        => Controls_Manager::SELECT2,
            'multiple'    => true,
            'label_block' => true,
            'options'     => $this->get_product_options(),
        ]);

        $this->add_control('category_ids', [
            'label'       => '指定分类',
            'type'        => Controls_Manager::SELECT2,
            'multiple'    => true,
            'label_block' => true,
            'options'     => $this->get_product_category_options(),
        ]);

        $this->add_control('excluded_category_ids', [
            'label'       => '排除分类',
            'type'        => Controls_Manager::SELECT2,
            'multiple'    => true,
            'label_block' => true,
            'options'     => $this->get_product_category_options(),
        ]);

        $this->end_controls_section();

        $this->start_controls_section('style_panel_section', [
            'label' => '面板',
            'tab'   => Controls_Manager::TAB_STYLE,
        ]);

        $this->add_control('accent_color', [
            'label'     => '强调色',
            'type'      => Controls_Manager::COLOR,
            'default'   => '#e5702a',
            'selectors' => [
                '{{WRAPPER}} .oyiso-coupon-lottery' => '--oyiso-lottery-accent: {{VALUE}};',
            ],
        ]);

        $this->add_control('panel_background', [
            'label'     => '背景颜色',
            'type'      => Controls_Manager::COLOR,
            'selectors' => [
                '{{WRAPPER}} .oyiso-coupon-lottery' => '--oyiso-lottery-panel-bg: {{VALUE}};',
            ],
        ]);

        $this->add_control('surface_color', [
            'label'     => '主容器底色',
            'type'      => Controls_Manager::COLOR,
            'selectors' => [
                '{{WRAPPER}} .oyiso-coupon-lottery' => '--oyiso-lottery-surface: {{VALUE}};',
            ],
        ]);

        $this->add_control('surface_soft_color', [
            'label'     => '次级底色',
            'type'      => Controls_Manager::COLOR,
            'selectors' => [
                '{{WRAPPER}} .oyiso-coupon-lottery' => '--oyiso-lottery-surface-soft: {{VALUE}};',
            ],
        ]);

        $this->add_control('line_color', [
            'label'     => '边框颜色',
            'type'      => Controls_Manager::COLOR,
            'selectors' => [
                '{{WRAPPER}} .oyiso-coupon-lottery' => '--oyiso-lottery-line: {{VALUE}};',
            ],
        ]);

        $this->add_group_control(Group_Control_Border::get_type(), [
            'name'     => 'panel_border',
            'selector' => '{{WRAPPER}} .oyiso-coupon-lottery',
        ]);

        $this->add_responsive_control('panel_radius', [
            'label'      => '圆角',
            'type'       => Controls_Manager::DIMENSIONS,
            'size_units' => ['px', '%', 'em', 'rem'],
            'selectors'  => [
                '{{WRAPPER}} .oyiso-coupon-lottery' => 'border-radius: {{TOP}}{{UNIT}} {{RIGHT}}{{UNIT}} {{BOTTOM}}{{UNIT}} {{LEFT}}{{UNIT}};',
            ],
        ]);

        $this->add_responsive_control('panel_padding', [
            'label'      => '内边距',
            'type'       => Controls_Manager::DIMENSIONS,
            'size_units' => ['px', '%', 'em', 'rem'],
            'selectors'  => [
                '{{WRAPPER}} .oyiso-coupon-lottery' => 'padding: {{TOP}}{{UNIT}} {{RIGHT}}{{UNIT}} {{BOTTOM}}{{UNIT}} {{LEFT}}{{UNIT}};',
            ],
        ]);

        $this->add_group_control(Group_Control_Box_Shadow::get_type(), [
            'name'     => 'panel_shadow',
            'selector' => '{{WRAPPER}} .oyiso-coupon-lottery',
        ]);

        $this->end_controls_section();

        $this->start_controls_section('style_text_section', [
            'label' => '标题与文字',
            'tab'   => Controls_Manager::TAB_STYLE,
        ]);

        $this->add_control('title_color', [
            'label'     => '标题颜色',
            'type'      => Controls_Manager::COLOR,
            'selectors' => [
                '{{WRAPPER}} .oyiso-coupon-lottery' => '--oyiso-lottery-title-color: {{VALUE}};',
            ],
        ]);

        $this->add_group_control(Group_Control_Typography::get_type(), [
            'name'     => 'title_typography',
            'selector' => '{{WRAPPER}} .oyiso-coupon-lottery__title',
        ]);

        $this->add_control('description_color', [
            'label'     => '说明颜色',
            'type'      => Controls_Manager::COLOR,
            'selectors' => [
                '{{WRAPPER}} .oyiso-coupon-lottery' => '--oyiso-lottery-description-color: {{VALUE}};',
            ],
        ]);

        $this->add_group_control(Group_Control_Typography::get_type(), [
            'name'     => 'description_typography',
            'selector' => '{{WRAPPER}} .oyiso-coupon-lottery__description',
        ]);

        $this->add_control('text_color', [
            'label'     => '正文颜色',
            'type'      => Controls_Manager::COLOR,
            'selectors' => [
                '{{WRAPPER}} .oyiso-coupon-lottery' => '--oyiso-lottery-text-strong: {{VALUE}};',
            ],
        ]);

        $this->add_control('muted_text_color', [
            'label'     => '辅助文字颜色',
            'type'      => Controls_Manager::COLOR,
            'selectors' => [
                '{{WRAPPER}} .oyiso-coupon-lottery' => '--oyiso-lottery-text-muted: {{VALUE}};',
            ],
        ]);

        $this->end_controls_section();

        $this->start_controls_section('style_status_section', [
            'label' => '状态提示',
            'tab'   => Controls_Manager::TAB_STYLE,
        ]);

        $this->add_control('status_background_color', [
            'label'     => '提示背景',
            'type'      => Controls_Manager::COLOR,
            'selectors' => [
                '{{WRAPPER}} .oyiso-coupon-lottery' => '--oyiso-lottery-status-bg: {{VALUE}};',
            ],
        ]);

        $this->add_control('status_text_color', [
            'label'     => '提示文字',
            'type'      => Controls_Manager::COLOR,
            'selectors' => [
                '{{WRAPPER}} .oyiso-coupon-lottery' => '--oyiso-lottery-status-color: {{VALUE}};',
            ],
        ]);

        $this->end_controls_section();

        $this->start_controls_section('style_button_section', [
            'label' => '按钮',
            'tab'   => Controls_Manager::TAB_STYLE,
        ]);

        $this->add_control('primary_button_background', [
            'label'     => '主按钮背景',
            'type'      => Controls_Manager::COLOR,
            'selectors' => [
                '{{WRAPPER}} .oyiso-coupon-lottery' => '--oyiso-lottery-primary-bg: {{VALUE}}; --oyiso-lottery-primary-border: {{VALUE}};',
            ],
        ]);

        $this->add_control('primary_button_text', [
            'label'     => '主按钮文字',
            'type'      => Controls_Manager::COLOR,
            'selectors' => [
                '{{WRAPPER}} .oyiso-coupon-lottery' => '--oyiso-lottery-primary-text: {{VALUE}};',
            ],
        ]);

        $this->add_control('secondary_button_background', [
            'label'     => '次按钮背景',
            'type'      => Controls_Manager::COLOR,
            'selectors' => [
                '{{WRAPPER}} .oyiso-coupon-lottery' => '--oyiso-lottery-secondary-bg: {{VALUE}};',
            ],
        ]);

        $this->add_control('secondary_button_text', [
            'label'     => '次按钮文字',
            'type'      => Controls_Manager::COLOR,
            'selectors' => [
                '{{WRAPPER}} .oyiso-coupon-lottery' => '--oyiso-lottery-secondary-text: {{VALUE}};',
            ],
        ]);

        $this->end_controls_section();

        $this->start_controls_section('style_record_section', [
            'label' => '记录与弹窗',
            'tab'   => Controls_Manager::TAB_STYLE,
        ]);

        $this->add_control('record_background_color', [
            'label'     => '记录卡背景',
            'type'      => Controls_Manager::COLOR,
            'selectors' => [
                '{{WRAPPER}} .oyiso-coupon-lottery' => '--oyiso-lottery-record-bg: {{VALUE}};',
            ],
        ]);

        $this->add_control('record_border_color', [
            'label'     => '记录卡边框',
            'type'      => Controls_Manager::COLOR,
            'selectors' => [
                '{{WRAPPER}} .oyiso-coupon-lottery' => '--oyiso-lottery-record-border: {{VALUE}};',
            ],
        ]);

        $this->end_controls_section();
    }

    protected function render()
    {
        if (!class_exists('\WooCommerce')) {
            echo '<div class="oyiso-coupon-lottery"><p>' . esc_html(oyiso_t('Please enable WooCommerce first.')) . '</p></div>';
            return;
        }

        $settings = $this->get_settings_for_display();
        $post_id = get_the_ID() ?: 0;
        $widget_id = $this->get_id();
        $widget_key = 'lottery-' . $post_id . '-' . $widget_id;
        $prize_rules = $this->normalize_prize_rules_from_settings($settings);
        $payload = [
            'widget_key'            => $widget_key,
            'post_id'               => $post_id,
            'widget_id'             => $widget_id,
            'config_revision'       => $settings['config_revision'] ?? '',
            'title'                 => $settings['title'] ?? '',
            'description'           => $settings['description'] ?? '',
            'range_type'            => $settings['range_type'] ?? 'percent',
            'prize_rules'           => $prize_rules,
            'draw_value_mode'       => $settings['draw_value_mode'] ?? 'range',
            'min_value'             => $settings['min_value'] ?? 0,
            'max_value'             => $settings['max_value'] ?? 0,
            'default_weight'        => $settings['default_weight'] ?? 1,
            'probability_map'       => $settings['probability_map'] ?? [],
            'custom_prizes'         => $settings['custom_prizes'] ?? [],
            'enable_thanks'         => ($settings['enable_thanks'] ?? '') === 'yes',
            'start_at'              => $settings['start_at'] ?? '',
            'end_at'                => $settings['end_at'] ?? '',
            'total_limit'           => $settings['total_limit'] ?? 0,
            'win_limit'             => $settings['win_limit'] ?? 1,
            'daily_limit'           => $settings['daily_limit'] ?? 0,
            'daily_win_limit'       => $settings['daily_win_limit'] ?? 0,
            'prize_pool_mode'       => $settings['prize_pool_mode'] ?? 'unlimited',
            'prize_pool_limit'      => $settings['prize_pool_limit'] ?? 100,
            'coupon_prefix'         => $settings['coupon_prefix'] ?? 'OYL',
            'coupon_description'    => $settings['coupon_description'] ?? '',
            'expiry_days'           => $settings['expiry_days'] ?? 7,
            'minimum_amount'        => $settings['minimum_amount'] ?? '',
            'maximum_amount'        => $settings['maximum_amount'] ?? '',
            'maximum_discount'      => $settings['maximum_discount'] ?? '',
            'individual_use'        => ($settings['individual_use'] ?? '') === 'yes',
            'exclude_sale_items'    => ($settings['exclude_sale_items'] ?? '') === 'yes',
            'free_shipping'         => ($settings['free_shipping'] ?? '') === 'yes',
            'product_ids'           => $settings['product_ids'] ?? [],
            'excluded_product_ids'  => $settings['excluded_product_ids'] ?? [],
            'category_ids'          => $settings['category_ids'] ?? [],
            'excluded_category_ids' => $settings['excluded_category_ids'] ?? [],
            'records_per_tab'       => $settings['records_per_tab'] ?? 20,
        ];
        $scope_html = \Oyiso_Coupon_Lottery_Module::formatScopeFromPayload($payload);
        $lottery_rules_html = \Oyiso_Coupon_Lottery_Module::formatLotteryRulesFromPayload($payload);
        $signed_payload = \Oyiso_Coupon_Lottery_Module::buildSignedPayload($payload);
        $availability = \Oyiso_Coupon_Lottery_Module::getCurrentAvailability($payload);
        $is_logged_in = is_user_logged_in();
        $can_manage = current_user_can('manage_woocommerce') || current_user_can('edit_shop_coupons') || current_user_can('manage_options');
        ?>
        <section
            class="oyiso-coupon-lottery"
            data-oyiso-coupon-lottery
            data-payload="<?php echo esc_attr($signed_payload['payload']); ?>"
            data-signature="<?php echo esc_attr($signed_payload['signature']); ?>"
            data-widget-key="<?php echo esc_attr($widget_key); ?>"
            data-can-manage="<?php echo $can_manage ? '1' : '0'; ?>"
            data-show-result-meta="<?php echo !empty($payload['enable_thanks']) ? '1' : '0'; ?>"
        >
            <div class="oyiso-coupon-lottery__aurora" aria-hidden="true"></div>
            <div class="oyiso-coupon-lottery__grain" aria-hidden="true"></div>
            <?php if ($availability['prize_pool_remaining'] !== null) : ?>
                <div class="oyiso-coupon-lottery__badge" data-lottery-status-featured>
                    <?php echo esc_html(oyiso_t_sprintf('Prizes remaining: %d', (int) $availability['prize_pool_remaining'])); ?>
                </div>
            <?php else : ?>
                <div class="oyiso-coupon-lottery__badge" data-lottery-status-featured hidden></div>
            <?php endif; ?>
            <div class="oyiso-coupon-lottery__hero">
                <div class="oyiso-coupon-lottery__hero-copy">
                    <?php if (!empty($settings['title'])) : ?>
                        <h3 class="oyiso-coupon-lottery__title"><?php echo esc_html($settings['title']); ?></h3>
                    <?php endif; ?>

                    <?php if (!empty($settings['description'])) : ?>
                        <p class="oyiso-coupon-lottery__description"><?php echo esc_html($settings['description']); ?></p>
                    <?php endif; ?>

                    <?php
                    $status_classes = ['oyiso-coupon-lottery__status'];
                    $status_parts = [];

                    if ($is_logged_in && $availability['allowed']) {
                        if ($availability['total_remaining'] !== null) {
                            $status_parts[] = oyiso_t_sprintf('Total remaining: %d', (int) $availability['total_remaining']);
                        }

                        if ($availability['daily_remaining'] !== null) {
                            $status_parts[] = oyiso_t_sprintf('Remaining today: %d', (int) $availability['daily_remaining']);
                        }

                        if ($status_parts) {
                            $status_classes[] = 'is-grouped';
                        }
                    }
                    ?>
                    <div class="<?php echo esc_attr(implode(' ', $status_classes)); ?>" data-lottery-status>
                        <?php
                        if (!$is_logged_in) {
                            echo esc_html(oyiso_t('Please sign in to enter the draw.'));
                        } elseif (!$availability['allowed']) {
                            echo esc_html($availability['reason']);
                        } else {
                            if ($status_parts) {
                                echo '<span class="oyiso-coupon-lottery__status-pills">';

                                foreach ($status_parts as $part) {
                                    echo '<span class="oyiso-coupon-lottery__status-pill">' . esc_html($part) . '</span>';
                                }

                                echo '</span>';
                            } else {
                                echo esc_html(oyiso_t('You are eligible to enter the draw.'));
                            }
                        }
                        ?>
                    </div>

                    <div class="oyiso-coupon-lottery__actions">
                        <button
                            type="button"
                            class="oyiso-coupon-lottery__button oyiso-coupon-lottery__button--primary"
                            data-lottery-draw
                            data-default-label="<?php echo esc_attr(oyiso_t('Draw Now')); ?>"
                            <?php disabled(!$is_logged_in || !$availability['allowed']); ?>
                        >
                            <span class="oyiso-coupon-lottery__button-shine" aria-hidden="true"></span>
                            <span class="oyiso-coupon-lottery__button-icon" aria-hidden="true">
                                <svg viewBox="0 0 24 24" focusable="false" aria-hidden="true">
                                    <path d="M12 2.75l2.77 5.61 6.19.9-4.48 4.37 1.06 6.17L12 16.89 6.46 19.8l1.06-6.17L3.04 9.26l6.19-.9L12 2.75z" fill="currentColor"></path>
                                </svg>
                            </span>
                            <span class="oyiso-coupon-lottery__button-label"><?php echo esc_html(oyiso_t('Draw Now')); ?></span>
                        </button>
                    </div>

                    <div class="oyiso-coupon-lottery__meta-actions">
                        <?php if ($lottery_rules_html !== '') : ?>
                            <button
                                type="button"
                                class="oyiso-coupon-lottery__text-action"
                                data-coupon-scope="<?php echo esc_attr($lottery_rules_html); ?>"
                                data-coupon-scope-title="<?php echo esc_attr(oyiso_t('Draw Rules')); ?>"
                            >
                                <span class="oyiso-coupon-lottery__text-action-label"><?php echo esc_html(oyiso_t('Draw Rules')); ?></span>
                            </button>
                        <?php endif; ?>

                        <?php if ($scope_html !== '') : ?>
                            <button
                                type="button"
                                class="oyiso-coupon-lottery__text-action"
                                data-coupon-scope="<?php echo esc_attr($scope_html); ?>"
                                data-coupon-scope-title="<?php echo esc_attr(oyiso_t('Coupon Details')); ?>"
                            >
                                <span class="oyiso-coupon-lottery__text-action-label"><?php echo esc_html(oyiso_t('Coupon Details')); ?></span>
                            </button>
                        <?php endif; ?>

                        <?php if ($is_logged_in) : ?>
                            <button type="button" class="oyiso-coupon-lottery__text-action" data-lottery-records>
                                <span class="oyiso-coupon-lottery__text-action-label"><?php echo esc_html(oyiso_t('Draw History')); ?></span>
                            </button>
                        <?php endif; ?>
                    </div>
                </div>

                <div class="oyiso-coupon-lottery__hero-art" aria-hidden="true">
                    <div class="oyiso-coupon-lottery__seal">
                        <span class="oyiso-coupon-lottery__seal-ring oyiso-coupon-lottery__seal-ring--outer"></span>
                        <span class="oyiso-coupon-lottery__seal-ring oyiso-coupon-lottery__seal-ring--middle"></span>
                        <span class="oyiso-coupon-lottery__seal-ring oyiso-coupon-lottery__seal-ring--inner"></span>
                        <span class="oyiso-coupon-lottery__seal-core"></span>
                        <span class="oyiso-coupon-lottery__seal-star oyiso-coupon-lottery__seal-star--one"></span>
                        <span class="oyiso-coupon-lottery__seal-star oyiso-coupon-lottery__seal-star--two"></span>
                        <span class="oyiso-coupon-lottery__seal-star oyiso-coupon-lottery__seal-star--three"></span>
                    </div>
                    <div class="oyiso-coupon-lottery__orbit oyiso-coupon-lottery__orbit--one"></div>
                    <div class="oyiso-coupon-lottery__orbit oyiso-coupon-lottery__orbit--two"></div>
                    <div class="oyiso-coupon-lottery__glow oyiso-coupon-lottery__glow--one"></div>
                    <div class="oyiso-coupon-lottery__glow oyiso-coupon-lottery__glow--two"></div>
                </div>
            </div>

            <?php
            $resultTitleId = 'oyiso-lottery-result-title-' . esc_attr((string) $this->get_id());
            $recordsTitleId = 'oyiso-lottery-records-title-' . esc_attr((string) $this->get_id());
            ?>
            <div class="oyiso-coupon-lottery__modal oyiso-scope-dialog" data-lottery-result-modal hidden>
                <div class="oyiso-coupon-lottery__modal-backdrop oyiso-scope-dialog__backdrop" data-lottery-close></div>
                <div class="oyiso-coupon-lottery__modal-panel oyiso-coupon-lottery__modal-panel--result oyiso-scope-dialog__panel" role="dialog" aria-modal="true" aria-labelledby="<?php echo $resultTitleId; ?>" data-lottery-result-panel>
                    <div class="oyiso-coupon-lottery__modal-header oyiso-scope-dialog__header">
                        <h4 id="<?php echo $resultTitleId; ?>" class="oyiso-coupon-lottery__modal-title oyiso-scope-dialog__title"><?php echo esc_html(oyiso_t('Draw Result')); ?></h4>
                        <button type="button" class="oyiso-coupon-lottery__modal-close oyiso-scope-dialog__close" data-lottery-close aria-label="<?php echo esc_attr(oyiso_t('Close')); ?>"></button>
                    </div>
                    <div class="oyiso-coupon-lottery__modal-content oyiso-scope-dialog__content">
                        <p class="oyiso-coupon-lottery__modal-error" data-lottery-modal-error role="alert" hidden></p>
                        <section class="oyiso-coupon-lottery__result-summary oyiso-scope-dialog__summary">
                            <div class="oyiso-coupon-lottery__result-emblem" aria-hidden="true">
                                <svg class="oyiso-coupon-lottery__result-emblem-art" viewBox="0 0 64 64" focusable="false" aria-hidden="true">
                                    <g class="oyiso-coupon-lottery__result-emblem-ticket-group" transform="rotate(-8 32 32)">
                                        <rect class="oyiso-coupon-lottery__result-emblem-ticket" x="10" y="17" width="44" height="30" rx="10"></rect>
                                        <circle class="oyiso-coupon-lottery__result-emblem-dot" cx="20" cy="32" r="3.6"></circle>
                                        <path class="oyiso-coupon-lottery__result-emblem-line" d="M27.5 28.5H44.5"></path>
                                        <path class="oyiso-coupon-lottery__result-emblem-line" d="M27.5 36H40.5"></path>
                                    </g>
                                </svg>
                            </div>
                            <div class="oyiso-coupon-lottery__result-copy">
                                <div class="oyiso-coupon-lottery__result-summary-label oyiso-scope-dialog__summary-label"><?php echo esc_html(oyiso_t('Current Result')); ?></div>
                                <div class="oyiso-coupon-lottery__result-label oyiso-scope-dialog__summary-code" data-lottery-result-label></div>
                                <p class="oyiso-coupon-lottery__result-message" data-lottery-result-message></p>
                            </div>
                        </section>
                        <section class="oyiso-coupon-lottery__result-details oyiso-scope-dialog__section" data-lottery-result-details hidden>
                            <h5 class="oyiso-scope-dialog__section-title"><?php echo esc_html(oyiso_t('Offer Details')); ?></h5>
                            <div class="oyiso-scope-dialog__section-card">
                                <div class="oyiso-scope-dialog__section-body">
                                    <p class="oyiso-coupon-lottery__result-details-text" data-lottery-result-details-content></p>
                                </div>
                            </div>
                        </section>
                        <div class="oyiso-coupon-lottery__claim-success oyiso-scope-dialog__summary" data-lottery-claim-success hidden>
                            <div class="oyiso-scope-dialog__summary-label"><?php echo esc_html(oyiso_t('Promo Code')); ?></div>
                            <div class="oyiso-coupon-lottery__claim-code oyiso-scope-dialog__summary-code" data-lottery-coupon-code></div>
                        </div>
                        <div class="oyiso-coupon-lottery__modal-actions">
                            <button type="button" class="oyiso-coupon-lottery__button oyiso-coupon-lottery__button--primary" data-lottery-claim hidden>
                                <?php echo esc_html(oyiso_t('Claim Coupon')); ?>
                            </button>
                            <button type="button" class="oyiso-coupon-lottery__button oyiso-coupon-lottery__button--primary" data-lottery-claim-copy hidden>
                                <?php echo esc_html(oyiso_t('Copy Promo Code')); ?>
                            </button>
                            <button type="button" class="oyiso-coupon-lottery__button oyiso-coupon-lottery__button--primary" data-lottery-draw-again hidden>
                                <?php echo esc_html(oyiso_t('Draw Again')); ?>
                            </button>
                        </div>
                    </div>
                </div>
            </div>

            <div class="oyiso-coupon-lottery__modal oyiso-scope-dialog" data-lottery-records-modal hidden>
                <div class="oyiso-coupon-lottery__modal-backdrop oyiso-scope-dialog__backdrop" data-lottery-records-close></div>
                <div class="oyiso-coupon-lottery__modal-panel oyiso-coupon-lottery__modal-panel--wide oyiso-scope-dialog__panel" role="dialog" aria-modal="true" aria-labelledby="<?php echo $recordsTitleId; ?>">
                    <div class="oyiso-coupon-lottery__modal-header oyiso-scope-dialog__header">
                        <h4 id="<?php echo $recordsTitleId; ?>" class="oyiso-coupon-lottery__modal-title oyiso-scope-dialog__title"><?php echo esc_html(oyiso_t('Draw History')); ?></h4>
                        <button type="button" class="oyiso-coupon-lottery__modal-close oyiso-scope-dialog__close" data-lottery-records-close aria-label="<?php echo esc_attr(oyiso_t('Close')); ?>"></button>
                    </div>
                    <div class="oyiso-coupon-lottery__modal-content oyiso-coupon-lottery__modal-content--records oyiso-scope-dialog__content">
                        <p class="oyiso-coupon-lottery__modal-error" data-lottery-modal-error role="alert" hidden></p>
                        <div class="oyiso-coupon-lottery__records-head">
                            <div class="oyiso-coupon-lottery__record-tabs" role="tablist" data-lottery-record-tabs></div>
                        </div>
                        <div class="oyiso-coupon-lottery__records-body" data-lottery-record-panels></div>
                    </div>
                </div>
            </div>
        </section>
        <?php
    }

    private function normalize_prize_rules_from_settings(array $settings): array
    {
        $range_type = ($settings['range_type'] ?? 'percent') === 'amount' ? 'amount' : 'percent';
        $source_rules = $range_type === 'amount'
            ? ($settings['amount_rules'] ?? [])
            : ($settings['percent_rules'] ?? []);

        if (!is_array($source_rules) || empty($source_rules)) {
            return is_array($settings['prize_rules'] ?? null) ? $settings['prize_rules'] : [];
        }

        $normalized = [];

        foreach ($source_rules as $rule) {
            if (!is_array($rule)) {
                continue;
            }

            $mode = ($rule['mode'] ?? 'range') === 'single' ? 'single' : 'range';

            if ($range_type === 'amount') {
                $normalized[] = [
                    'mode'        => $mode,
                    'start_value' => $rule['start_amount'] ?? 0,
                    'end_value'   => $rule['end_amount'] ?? 0,
                    'value'       => $rule['value_amount'] ?? 0,
                    'probability' => $rule['probability'] ?? 0,
                ];

                continue;
            }

            $normalized[] = [
                'mode'        => $mode,
                'start_value' => $rule['start_percent'] ?? 0,
                'end_value'   => $rule['end_percent'] ?? 0,
                'value'       => $rule['value_percent'] ?? 0,
                'probability' => $rule['probability'] ?? 0,
            ];
        }

        return $normalized;
    }

    private function get_product_options(): array
    {
        static $options = null;

        if (is_array($options)) {
            return $options;
        }

        if (!post_type_exists('product')) {
            return $options = [];
        }

        global $wpdb;

        $rows = $wpdb->get_results(
            $wpdb->prepare(
                "SELECT ID, post_title FROM {$wpdb->posts} WHERE post_type = %s AND post_status = %s ORDER BY post_title ASC LIMIT %d",
                'product',
                'publish',
                200
            ),
            ARRAY_A
        );

        $options = [];

        foreach ((array) $rows as $row) {
            $post_id = (int) ($row['ID'] ?? 0);

            if ($post_id > 0) {
                $options[$post_id] = wp_strip_all_tags((string) ($row['post_title'] ?? ''));
            }
        }

        return $options;
    }

    private function get_product_category_options(): array
    {
        static $options = null;

        if (is_array($options)) {
            return $options;
        }

        if (!taxonomy_exists('product_cat')) {
            return $options = [];
        }

        $terms = get_terms([
            'taxonomy'   => 'product_cat',
            'hide_empty' => false,
            'fields'     => 'id=>name',
            'number'     => 200,
            'orderby'    => 'name',
            'order'      => 'ASC',
        ]);

        if (is_wp_error($terms) || !is_array($terms)) {
            return $options = [];
        }

        $options = [];

        foreach ($terms as $term_id => $name) {
            $options[(int) $term_id] = wp_strip_all_tags((string) $name);
        }

        return $options;
    }
}
