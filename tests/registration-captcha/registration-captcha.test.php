<?php

declare(strict_types=1);

$wpLoad = getenv('OYISO_WP_LOAD') ?: dirname(__DIR__, 5) . '/wp-load.php';
require_once $wpLoad;

$checks = 0;
$check = static function (bool $condition, string $message) use (&$checks): void {
    $checks++;
    if (!$condition) {
        fwrite(STDERR, "FAIL: {$message}\n");
        exit(1);
    }
};

$solvePow = static function (string $salt, string $prefix = '000'): string {
    for ($i = 0; $i < 250000; $i++) {
        $nonce = base_convert((string) $i, 10, 36);
        if (str_starts_with(hash('sha256', $salt . ':' . $nonce), $prefix)) {
            return $nonce;
        }
    }
    return '';
};

$_SERVER['REMOTE_ADDR'] = '203.0.113.42';

// 1. Defaults & sanitization
$expectedDefaultAccent = class_exists('Oyiso_General_Settings')
    ? Oyiso_General_Settings::defaultStorefrontAccent(Oyiso_Registration_Captcha::DEFAULT_BUILTIN_ACCENT)
    : Oyiso_Registration_Captcha::DEFAULT_BUILTIN_ACCENT;
$defaults = Oyiso_Registration_Captcha::getDefaults();
$check($defaults['provider'] === 'builtin' && $defaults['builtin_mode'] === 'slider', 'Default provider must be built-in slider.');
$check($defaults['builtin_accent'] === $expectedDefaultAccent, 'Default built-in accent must follow active admin accent.');
$check($defaults['language'] === 'site', 'Default language must follow site locale.');
$check($defaults['wp_register'] === true && $defaults['wc_register'] === true && $defaults['wc_checkout_register'] === true, 'Registration scopes default on.');
$check($defaults['wp_login'] === false && $defaults['lost_password'] === false, 'Login and lost password scopes default off.');

$sanitized = Oyiso_Registration_Captcha::sanitizeSettings([
    'provider' => 'invalid',
    'builtin_mode' => 'math',
    'builtin_accent' => '#0F8',
    'language' => 'pl_PL',
    'min_submit_seconds' => 99,
    'rate_limit_max' => 0,
    'rate_limit_window_minutes' => 9999,
    'turnstile_site_key' => " 0x4AAA_test \n ",
]);
$check($sanitized['provider'] === 'builtin', 'Invalid provider falls back to builtin.');
$check($sanitized['builtin_mode'] === 'math', 'Valid builtin_mode preserved.');
$check($sanitized['builtin_accent'] === '#00ff88', '3-char hex builtin_accent normalized to lowercase 6-char hex.');
$check(Oyiso_Registration_Captcha::sanitizeSettings(['builtin_accent' => 'javascript:alert(1)'])['builtin_accent'] === $expectedDefaultAccent, 'Invalid builtin_accent falls back to default.');
$check($sanitized['language'] === 'pl_PL', 'Valid language preserved.');
$check(Oyiso_Registration_Captcha::sanitizeSettings(['language' => 'xx_XX'])['language'] === 'site', 'Invalid language falls back to site.');
$check($sanitized['min_submit_seconds'] === 15, 'min_submit_seconds clamped to 15.');
$check($sanitized['rate_limit_max'] === 1, 'rate_limit_max clamped to 1.');
$check($sanitized['rate_limit_window_minutes'] === 1440, 'rate_limit_window_minutes clamped to 1440.');
$check($sanitized['turnstile_site_key'] === '0x4AAA_test', 'Turnstile key stripped of whitespace/control chars.');
$check(Oyiso_Registration_Captcha::sanitizeSettings(['builtin_mode' => 'click'])['builtin_mode'] === 'click', 'Click mode preserved by sanitizeSettings.');
$check(Oyiso_Registration_Captcha::sanitizeSettings(['builtin_mode' => 'code'])['builtin_mode'] === 'code', 'Code mode preserved by sanitizeSettings.');
$check(Oyiso_Registration_Captcha::sanitizeSettings(['builtin_mode' => 'bogus'])['builtin_mode'] === 'slider', 'Invalid builtin_mode falls back to slider.');

// Verify exact tab order in settings schema: 点击验证, 滑块验证, 输入验证码, 算术验证码
$fields = Oyiso_Registration_Captcha::getSettingsFields();
$builtinTabs = $fields[1]['tabs'][0]['fields'][0]['tabs'][0]['fields'][0]['tabs'] ?? [];
$check(
    array_column($builtinTabs, 'value') === ['click', 'slider', 'code', 'math']
    && array_column($builtinTabs, 'title') === ['点击验证', '滑块验证', '输入验证码', '算术验证码'],
    'Built-in mode tabs must be ordered: 点击验证, 滑块验证, 输入验证码, 算术验证码.'
);

// 1b. Language resolution, Accept-Language q-weights, Turnstile language mapping, and preview widget data
$check(Oyiso_Registration_Captcha::resolveLocale(['language' => 'zh_CN']) === 'zh_CN', 'Explicit zh_CN locale resolves directly.');
$check(Oyiso_Registration_Captcha::resolveLocale(['language' => 'auto'], 'ja-JP;q=0.9, pl-PL;q=0.7, en-US;q=0.5') === 'pl_PL', 'Auto mode picks highest-q supported language.');
$check(Oyiso_Registration_Captcha::resolveLocale(['language' => 'auto'], 'de-DE;q=0.9, pl-PL;q=0.7') === 'de_DE', 'Auto mode resolves newly added European locales such as de_DE.');
$check(Oyiso_Registration_Captcha::resolveLocale(['language' => 'auto'], 'fr-FR;q=0.8, nl-NL;q=0.9') === 'nl_NL', 'Auto mode picks highest-q among newly added European locales.');
$check(Oyiso_Registration_Captcha::resolveLocale(['language' => 'auto'], 'en-US;q=0.6, zh-CN;q=0.9') === 'zh_CN', 'Auto mode respects q-weight over header order.');
$check(Oyiso_Registration_Captcha::resolveTurnstileLanguage(['language' => 'auto']) === 'auto', 'Turnstile auto language maps to auto.');
$check(Oyiso_Registration_Captcha::resolveTurnstileLanguage(['language' => 'zh_CN']) === 'zh-cn', 'Turnstile zh_CN maps to zh-cn.');
$check(Oyiso_Registration_Captcha::resolveTurnstileLanguage(['language' => 'de_DE']) === 'de', 'Turnstile de_DE maps to de.');
$check(Oyiso_Registration_Captcha::resolveTurnstileLanguage(['language' => 'pl_PL']) === 'pl', 'Turnstile pl_PL maps to pl.');
$check(Oyiso_Registration_Captcha::resolveTurnstileLanguage(['language' => 'en_AU']) === 'en', 'Turnstile en_AU maps to en.');
$check(Oyiso_Registration_Captcha::translate('Slide right to verify', ['language' => 'zh_CN']) === '向右拖动滑块完成验证', 'Built-in translate loads zh_CN catalog.');
$check(Oyiso_Registration_Captcha::translate('Slide right to verify', ['language' => 'de_DE']) === 'Zum Bestätigen nach rechts ziehen', 'Built-in translate loads de_DE catalog.');
$check(Oyiso_Registration_Captcha::translate('Slide right to verify', ['language' => 'fr_FR']) === 'Glissez vers la droite pour vérifier', 'Built-in translate loads fr_FR catalog.');
$check(Oyiso_Registration_Captcha::translate('Slide right to verify', ['language' => 'es_ES']) === 'Desliza a la derecha para verificar', 'Built-in translate loads es_ES catalog.');
$check(Oyiso_Registration_Captcha::translate('Slide right to verify', ['language' => 'it_IT']) === 'Scorri verso destra per verificare', 'Built-in translate loads it_IT catalog.');
$check(Oyiso_Registration_Captcha::translate('Slide right to verify', ['language' => 'sk_SK']) === 'Posunutím doprava overte', 'Built-in translate loads sk_SK catalog.');
$check(Oyiso_Registration_Captcha::translate('Slide right to verify', ['language' => 'nl_NL']) === 'Sleep naar rechts om te verifiëren', 'Built-in translate loads nl_NL catalog.');
$check(Oyiso_Registration_Captcha::translate('Slide right to verify', ['language' => 'pl_PL']) === 'Przesuń w prawo, aby zweryfikować', 'Built-in translate loads pl_PL catalog.');
$check(Oyiso_Registration_Captcha::translate('Slide right to verify', ['language' => 'en_AU']) === 'Slide right to verify', 'Built-in translate loads en_AU catalog.');
$check(Oyiso_Registration_Captcha::translate('Click to verify', ['language' => 'zh_CN']) === '点击完成验证', 'Built-in translate loads zh_CN click prompt.');
$check(Oyiso_Registration_Captcha::translate('Click to verify', ['language' => 'pl_PL']) === 'Kliknij, aby zweryfikować', 'Built-in translate loads pl_PL click prompt.');
$check(Oyiso_Registration_Captcha::translate('Enter the code', ['language' => 'zh_CN']) === '请输入验证码', 'Built-in translate loads zh_CN code prompt.');

$previewData = Oyiso_Registration_Captcha::previewWidgetData();
$check(
    is_array($previewData['bundles'] ?? null)
    && isset($previewData['bundles']['pl_PL']['slidePrompt'], $previewData['bundles']['zh_CN']['slidePrompt'])
    && $previewData['bundles']['pl_PL']['slidePrompt'] === 'Przesuń w prawo, aby zweryfikować'
    && $previewData['bundles']['zh_CN']['slidePrompt'] === '向右拖动滑块完成验证'
    && ($previewData['bundles']['zh_CN']['clickPrompt'] ?? '') === '点击完成验证'
    && ($previewData['bundles']['zh_CN']['enterCode'] ?? '') === '请输入验证码'
    && ($previewData['bundles']['pl_PL']['clickPrompt'] ?? '') === 'Kliknij, aby zweryfikować'
    && !empty($previewData['nonce'])
    && isset($previewData['localeLabels']['pl_PL'])
    && ($previewData['accentChannel'] ?? '') === 'captcha'
    && isset($previewData['initial']['builtin_accent']),
    'previewWidgetData exposes all localized bundles, labels, accent channel, and AJAX preview config.'
);

$accentVars = Oyiso_Registration_Captcha::buildAccentStyleVars('#0f766e');
$check(
    str_contains($accentVars, '--oyiso-rc-primary:#0f766e;')
    && str_contains($accentVars, '--oyiso-rc-primary-fg:#ffffff;')
    && str_contains($accentVars, '--oyiso-rc-ring:rgba(15,118,110,0.24);'),
    'buildAccentStyleVars computes CSS custom properties from accent hex.'
);
$lightAccentVars = Oyiso_Registration_Captcha::buildAccentStyleVars('#facc15');
$check(str_contains($lightAccentVars, '--oyiso-rc-primary-fg:#141926;'), 'High-luminance accent picks dark foreground for icon contrast.');

ob_start();
Oyiso_Registration_Captcha::renderField('wp_register', array_merge($defaults, ['builtin_accent' => '#0f766e']));
$builtinHtml = (string) ob_get_clean();
$check(str_contains($builtinHtml, '--oyiso-rc-primary:#0f766e;'), 'Built-in renderField outputs accent CSS variables on wrapper.');

// Preview scope verifies once on server and cannot be replayed on wp_register
$pch = Oyiso_Registration_Captcha::issueChallenge('preview', 'slider');
$ppow = $solvePow((string) $pch['salt'], (string) $pch['prefix']);
$check(
    Oyiso_Registration_Captcha::verifyBuiltin('preview', [
        'oyiso_captcha_id' => $pch['id'],
        'oyiso_captcha_pow' => $ppow,
        'oyiso_captcha_duration' => 300,
        'oyiso_captcha_moves' => 5,
    ], $defaults) === true,
    'Preview slider challenge verifies through real server-side PoW check.'
);
$pchCross = Oyiso_Registration_Captcha::issueChallenge('preview', 'slider');
$ppowCross = $solvePow((string) $pchCross['salt'], (string) $pchCross['prefix']);
$check(
    is_wp_error(Oyiso_Registration_Captcha::verifyBuiltin('wp_register', [
        'oyiso_captcha_id' => $pchCross['id'],
        'oyiso_captcha_pow' => $ppowCross,
        'oyiso_captcha_duration' => 300,
        'oyiso_captcha_moves' => 5,
    ], $defaults)),
    'Preview challenge token cannot be replayed against wp_register.'
);

// 2. Built-in slider: PoW + single-use + scope + duration/moves checks
$sliderSettings = array_merge($defaults, ['honeypot_enabled' => false, 'rate_limit_enabled' => false]);
$ch = Oyiso_Registration_Captcha::issueChallenge('wp_register', 'slider');
$pow = $solvePow((string) $ch['salt'], (string) $ch['prefix']);
$check($pow !== '', 'PoW solver finds valid nonce.');

// Wrong scope rejected (and consumes challenge)
Oyiso_Registration_Captcha::resetRequestState();
$wrongScope = Oyiso_Registration_Captcha::verifySubmission('wc_register', [
    'oyiso_captcha_id' => $ch['id'],
    'oyiso_captcha_pow' => $pow,
    'oyiso_captcha_duration' => 450,
    'oyiso_captcha_moves' => 8,
], $sliderSettings);
$check(is_wp_error($wrongScope), 'Challenge issued for wp_register must fail on wc_register.');

// Valid slider verification succeeds once, then replay fails
$ch2 = Oyiso_Registration_Captcha::issueChallenge('wp_register', 'slider');
$pow2 = $solvePow((string) $ch2['salt'], (string) $ch2['prefix']);
Oyiso_Registration_Captcha::resetRequestState();
$okSlider = Oyiso_Registration_Captcha::verifySubmission('wp_register', [
    'oyiso_captcha_id' => $ch2['id'],
    'oyiso_captcha_pow' => $pow2,
    'oyiso_captcha_duration' => 520,
    'oyiso_captcha_moves' => 12,
], $sliderSettings);
$check($okSlider === true, 'Valid slider PoW + telemetry passes verification.');

Oyiso_Registration_Captcha::resetRequestState();
$replay = Oyiso_Registration_Captcha::verifySubmission('wp_register', [
    'oyiso_captcha_id' => $ch2['id'],
    'oyiso_captcha_pow' => $pow2,
    'oyiso_captcha_duration' => 520,
    'oyiso_captcha_moves' => 12,
], $sliderSettings);
$check(is_wp_error($replay), 'Replaying consumed slider challenge must fail.');

// Bad moves / instant drag fails
$ch3 = Oyiso_Registration_Captcha::issueChallenge('wp_register', 'slider');
$pow3 = $solvePow((string) $ch3['salt'], (string) $ch3['prefix']);
Oyiso_Registration_Captcha::resetRequestState();
$badDrag = Oyiso_Registration_Captcha::verifySubmission('wp_register', [
    'oyiso_captcha_id' => $ch3['id'],
    'oyiso_captcha_pow' => $pow3,
    'oyiso_captcha_duration' => 20,
    'oyiso_captcha_moves' => 1,
], $sliderSettings);
$check(is_wp_error($badDrag), 'Sub-human drag duration/moves must fail.');

// 3. Built-in math challenge (stateless HMAC token: zero DB writes on issue, no plaintext leak)
$mathSettings = array_merge($sliderSettings, ['builtin_mode' => 'math']);
$mch = Oyiso_Registration_Captcha::issueChallenge('wc_register', 'math');
$check(
    str_contains((string) $mch['svg'], '<svg')
    && str_contains((string) $mch['svg'], 'oyiso-captcha-math-svg')
    && str_contains((string) $mch['svg'], 'oyiso-captcha-svg-glyph')
    && !str_contains((string) $mch['svg'], '<text')
    && !isset($mch['expr_aria']),
    'Math challenge emits stroked path SVG without plaintext text nodes or expr_aria.'
);
$check(str_contains((string) $mch['id'], '.'), 'Challenge ID uses stateless signed token format.');
$check(get_transient('oyiso_captcha_ch_' . $mch['id']) === false, 'Stateless challenge writes zero transients on issue.');

$createMathRef = new ReflectionMethod(Oyiso_Registration_Captcha::class, 'createMathChallenge');
$createMathRef->setAccessible(true);
$mchKnown = $createMathRef->invoke(null, 'wc_register', 9, '+', 4);

Oyiso_Registration_Captcha::resetRequestState();
$okMath = Oyiso_Registration_Captcha::verifySubmission('wc_register', [
    'oyiso_captcha_id' => $mchKnown['id'],
    'oyiso_captcha_answer' => '13',
], $mathSettings);
$check($okMath === true, 'Correct math answer passes stateless verification.');

Oyiso_Registration_Captcha::resetRequestState();
$replayMath = Oyiso_Registration_Captcha::verifySubmission('wc_register', [
    'oyiso_captcha_id' => $mchKnown['id'],
    'oyiso_captcha_answer' => '13',
], $mathSettings);
$check(is_wp_error($replayMath), 'Replaying consumed math challenge token must fail.');

$mchWrong = $createMathRef->invoke(null, 'wc_register', 12, '-', 5);
Oyiso_Registration_Captcha::resetRequestState();
$badMath = Oyiso_Registration_Captcha::verifySubmission('wc_register', [
    'oyiso_captcha_id' => $mchWrong['id'],
    'oyiso_captcha_answer' => '999',
], $mathSettings);
$check(is_wp_error($badMath), 'Wrong math answer fails.');

Oyiso_Registration_Captcha::resetRequestState();
$tamperedToken = Oyiso_Registration_Captcha::verifySubmission('wc_register', [
    'oyiso_captcha_id' => $mchKnown['id'] . 'x',
    'oyiso_captcha_answer' => '13',
], $mathSettings);
$check(is_wp_error($tamperedToken), 'Tampered challenge signature must fail without DB writes.');

// 3b. Built-in click challenge (PoW + duration + single-use + scope + renderField)
$clickSettings = array_merge($sliderSettings, ['builtin_mode' => 'click']);
$cch = Oyiso_Registration_Captcha::issueChallenge('wp_register', 'click');
$cpow = $solvePow((string) $cch['salt'], (string) $cch['prefix']);
$check(($cch['mode'] ?? '') === 'click' && $cpow !== '', 'Click challenge issues stateless PoW token.');

Oyiso_Registration_Captcha::resetRequestState();
$badClickFast = Oyiso_Registration_Captcha::verifySubmission('wp_register', [
    'oyiso_captcha_id' => $cch['id'],
    'oyiso_captcha_pow' => $cpow,
    'oyiso_captcha_duration' => 15,
], $clickSettings);
$check(is_wp_error($badClickFast), 'Click challenge rejects sub-100ms instant click.');

$cch2 = Oyiso_Registration_Captcha::issueChallenge('wp_register', 'click');
$cpow2 = $solvePow((string) $cch2['salt'], (string) $cch2['prefix']);
Oyiso_Registration_Captcha::resetRequestState();
$okClick = Oyiso_Registration_Captcha::verifySubmission('wp_register', [
    'oyiso_captcha_id' => $cch2['id'],
    'oyiso_captcha_pow' => $cpow2,
    'oyiso_captcha_duration' => 260,
], $clickSettings);
$check($okClick === true, 'Valid click PoW + duration passes verification.');

Oyiso_Registration_Captcha::resetRequestState();
$replayClick = Oyiso_Registration_Captcha::verifySubmission('wp_register', [
    'oyiso_captcha_id' => $cch2['id'],
    'oyiso_captcha_pow' => $cpow2,
    'oyiso_captcha_duration' => 260,
], $clickSettings);
$check(is_wp_error($replayClick), 'Replaying consumed click challenge fails.');

$pClick = Oyiso_Registration_Captcha::issueChallenge('preview', 'click');
$pClickPow = $solvePow((string) $pClick['salt'], (string) $pClick['prefix']);
$check(
    Oyiso_Registration_Captcha::verifyBuiltin('preview', [
        'oyiso_captcha_id' => $pClick['id'],
        'oyiso_captcha_pow' => $pClickPow,
        'oyiso_captcha_duration' => 240,
    ], $clickSettings) === true,
    'Preview click challenge verifies via server PoW check.'
);

ob_start();
Oyiso_Registration_Captcha::renderField('wp_register', array_merge($defaults, ['builtin_mode' => 'click', 'language' => 'zh_CN']));
$clickHtml = (string) ob_get_clean();
$check(
    str_contains($clickHtml, 'oyiso-captcha-click')
    && str_contains($clickHtml, 'role="checkbox"')
    && str_contains($clickHtml, '点击完成验证'),
    'Click renderField outputs accessible checkbox button with localized prompt.'
);

// 3c. Built-in code challenge (pure stroked-path SVG, zero <text>, case-insensitive verify, single-use)
$codeSettings = array_merge($sliderSettings, ['builtin_mode' => 'code']);
$kch = Oyiso_Registration_Captcha::issueChallenge('wc_register', 'code');
$check(
    ($kch['mode'] ?? '') === 'code'
    && str_contains((string) $kch['svg'], '<svg')
    && str_contains((string) $kch['svg'], 'oyiso-captcha-code-svg')
    && str_contains((string) $kch['svg'], 'oyiso-captcha-svg-glyph')
    && !str_contains((string) $kch['svg'], '<text'),
    'Code challenge emits pure stroked path SVG without <text> nodes.'
);

$createCodeRef = new ReflectionMethod(Oyiso_Registration_Captcha::class, 'createCodeChallenge');
$createCodeRef->setAccessible(true);
$kchKnown = $createCodeRef->invoke(null, 'wc_register', 'A7K3');

Oyiso_Registration_Captcha::resetRequestState();
$okCode = Oyiso_Registration_Captcha::verifySubmission('wc_register', [
    'oyiso_captcha_id' => $kchKnown['id'],
    'oyiso_captcha_answer' => 'a7k3',
], $codeSettings);
$check($okCode === true, 'Code challenge verifies case-insensitively.');

Oyiso_Registration_Captcha::resetRequestState();
$replayCode = Oyiso_Registration_Captcha::verifySubmission('wc_register', [
    'oyiso_captcha_id' => $kchKnown['id'],
    'oyiso_captcha_answer' => 'A7K3',
], $codeSettings);
$check(is_wp_error($replayCode), 'Replaying consumed code challenge fails.');

$kchWrong = $createCodeRef->invoke(null, 'wc_register', 'M4P9');
Oyiso_Registration_Captcha::resetRequestState();
$badCode = Oyiso_Registration_Captcha::verifySubmission('wc_register', [
    'oyiso_captcha_id' => $kchWrong['id'],
    'oyiso_captcha_answer' => 'ZZZZ',
], array_merge($codeSettings, ['language' => 'zh_CN']));
$check(
    is_wp_error($badCode)
    && $badCode->get_error_code() === 'oyiso_captcha_invalid'
    && $badCode->get_error_message() === '验证码不正确，请重试。',
    'Wrong code fails with oyiso_captcha_invalid and localized message.'
);

ob_start();
Oyiso_Registration_Captcha::renderField('wc_register', array_merge($defaults, ['builtin_mode' => 'code', 'language' => 'zh_CN']));
$codeHtml = (string) ob_get_clean();
$check(
    str_contains($codeHtml, 'oyiso-captcha-code')
    && str_contains($codeHtml, 'oyiso-captcha-code-input')
    && str_contains($codeHtml, 'oyiso-captcha-code-svg')
    && !str_contains($codeHtml, '<text'),
    'Code renderField outputs stroked SVG and code input.'
);

// 4. Honeypot & timing checks
$hpSettings = array_merge($defaults, ['honeypot_enabled' => true, 'min_submit_seconds' => 3]);
$nowTs = time();
$validTs = $nowTs - 5;

$trapFilled = Oyiso_Registration_Captcha::verifyHoneypot('wp_register', [
    'oyiso_hp_website' => 'https://spam.example',
    'oyiso_hp_ts' => (string) $validTs,
    'oyiso_hp_sig' => Oyiso_Registration_Captcha::signTimestamp('wp_register', $validTs),
], $hpSettings);
$check(is_wp_error($trapFilled) && $trapFilled->get_error_code() === 'oyiso_captcha_honeypot', 'Filled honeypot must be rejected.');

$tooFast = Oyiso_Registration_Captcha::verifyHoneypot('wp_register', [
    'oyiso_hp_website' => '',
    'oyiso_hp_ts' => (string) $nowTs,
    'oyiso_hp_sig' => Oyiso_Registration_Captcha::signTimestamp('wp_register', $nowTs),
], $hpSettings);
$check(is_wp_error($tooFast) && $tooFast->get_error_code() === 'oyiso_captcha_too_fast', 'Too-fast registration submit must be rejected.');

$tamperedSig = Oyiso_Registration_Captcha::verifyHoneypot('wp_register', [
    'oyiso_hp_website' => '',
    'oyiso_hp_ts' => (string) $validTs,
    'oyiso_hp_sig' => 'bad-signature',
], $hpSettings);
$check(is_wp_error($tamperedSig), 'Tampered timestamp signature must be rejected.');

$hpOk = Oyiso_Registration_Captcha::verifyHoneypot('wp_register', [
    'oyiso_hp_website' => '',
    'oyiso_hp_ts' => (string) $validTs,
    'oyiso_hp_sig' => Oyiso_Registration_Captcha::signTimestamp('wp_register', $validTs),
], $hpSettings);
$check($hpOk === true, 'Clean honeypot with valid elapsed time passes.');

$loginFastOk = Oyiso_Registration_Captcha::verifyHoneypot('wp_login', [
    'oyiso_hp_website' => '',
], $hpSettings);
$check($loginFastOk === true, 'wp_login skips min_submit_seconds to avoid breaking password managers.');

// 5. Turnstile verification via filter override (no real network call)
$tsSettings = array_merge($defaults, [
    'provider' => 'turnstile',
    'turnstile_site_key' => '0x4AAA_site',
    'turnstile_secret_key' => '0x4AAA_secret',
    'honeypot_enabled' => false,
    'rate_limit_enabled' => false,
]);

$siteHost = strtolower((string) wp_parse_url(home_url(), PHP_URL_HOST));
$passFilter = static fn() => ['response' => ['code' => 200], 'body' => wp_json_encode(['success' => true, 'hostname' => $siteHost, 'action' => 'wp_register'])];
add_filter('oyiso_turnstile_verify_response', $passFilter, 10, 4);
Oyiso_Registration_Captcha::resetRequestState();
$tsPass = Oyiso_Registration_Captcha::verifySubmission('wp_register', ['cf-turnstile-response' => 'valid-token'], $tsSettings);
remove_filter('oyiso_turnstile_verify_response', $passFilter, 10);
$check($tsPass === true, 'Turnstile success response with matching hostname & action passes verification.');

$wrongHostFilter = static fn() => ['response' => ['code' => 200], 'body' => wp_json_encode(['success' => true, 'hostname' => 'evil.example', 'action' => 'wp_register'])];
add_filter('oyiso_turnstile_verify_response', $wrongHostFilter, 10, 4);
Oyiso_Registration_Captcha::resetRequestState();
$tsWrongHost = Oyiso_Registration_Captcha::verifySubmission('wp_register', ['cf-turnstile-response' => 'valid-token'], $tsSettings);
remove_filter('oyiso_turnstile_verify_response', $wrongHostFilter, 10);
$check(is_wp_error($tsWrongHost), 'Turnstile response from mismatched hostname must be rejected.');

$wrongActionFilter = static fn() => ['response' => ['code' => 200], 'body' => wp_json_encode(['success' => true, 'hostname' => $siteHost, 'action' => 'wp_login'])];
add_filter('oyiso_turnstile_verify_response', $wrongActionFilter, 10, 4);
Oyiso_Registration_Captcha::resetRequestState();
$tsWrongAction = Oyiso_Registration_Captcha::verifySubmission('wp_register', ['cf-turnstile-response' => 'valid-token'], $tsSettings);
remove_filter('oyiso_turnstile_verify_response', $wrongActionFilter, 10);
$check(is_wp_error($tsWrongAction), 'Turnstile response with mismatched action scope must be rejected.');

$failFilter = static fn() => ['response' => ['code' => 200], 'body' => wp_json_encode(['success' => false, 'error-codes' => ['invalid-input-response']])];
add_filter('oyiso_turnstile_verify_response', $failFilter, 10, 4);
Oyiso_Registration_Captcha::resetRequestState();
$tsFail = Oyiso_Registration_Captcha::verifySubmission('wp_register', ['cf-turnstile-response' => 'bad-token'], $tsSettings);
remove_filter('oyiso_turnstile_verify_response', $failFilter, 10);
$check(is_wp_error($tsFail), 'Turnstile failure response rejects submission.');

$netErrFilter = static fn() => new WP_Error('http_request_failed', 'timeout');
add_filter('oyiso_turnstile_verify_response', $netErrFilter, 10, 4);
Oyiso_Registration_Captcha::resetRequestState();
$tsClosed = Oyiso_Registration_Captcha::verifySubmission('wp_register', ['cf-turnstile-response' => 'tok'], array_merge($tsSettings, ['turnstile_fail_open' => false]));
Oyiso_Registration_Captcha::resetRequestState();
$tsOpen = Oyiso_Registration_Captcha::verifySubmission('wp_register', ['cf-turnstile-response' => 'tok'], array_merge($tsSettings, ['turnstile_fail_open' => true]));
remove_filter('oyiso_turnstile_verify_response', $netErrFilter, 10);
$check(is_wp_error($tsClosed) && $tsOpen === true, 'Turnstile network failure respects turnstile_fail_open.');

// Unconfigured Turnstile keys never lock out login
Oyiso_Registration_Captcha::resetRequestState();
$tsNoKeys = Oyiso_Registration_Captcha::verifySubmission('wp_login', [], array_merge($tsSettings, ['turnstile_site_key' => '', 'turnstile_secret_key' => '']));
$check($tsNoKeys === true, 'Incomplete Turnstile keys safely skip enforcement on login.');

// 6. Per-IP registration rate limit (isolated DB option cleaned up in finally)
global $wpdb;
$rlIp = '198.51.100.' . random_int(10, 240);
$_SERVER['REMOTE_ADDR'] = $rlIp;
$rlSettings = array_merge($defaults, [
    'honeypot_enabled' => false,
    'rate_limit_enabled' => true,
    'rate_limit_max' => 2,
    'rate_limit_window_minutes' => 15,
]);
try {
    for ($attempt = 1; $attempt <= 2; $attempt++) {
        $rch = Oyiso_Registration_Captcha::issueChallenge('wp_register', 'slider');
        $rpow = $solvePow((string) $rch['salt'], (string) $rch['prefix']);
        Oyiso_Registration_Captcha::resetRequestState();
        $res = Oyiso_Registration_Captcha::verifySubmission('wp_register', [
            'oyiso_captcha_id' => $rch['id'],
            'oyiso_captcha_pow' => $rpow,
            'oyiso_captcha_duration' => 320,
            'oyiso_captcha_moves' => 6,
        ], $rlSettings);
        $check($res === true, "Registration attempt {$attempt}/2 should pass rate limit.");
    }
    $rch3 = Oyiso_Registration_Captcha::issueChallenge('wp_register', 'slider');
    $rpow3 = $solvePow((string) $rch3['salt'], (string) $rch3['prefix']);
    Oyiso_Registration_Captcha::resetRequestState();
    $res3 = Oyiso_Registration_Captcha::verifySubmission('wp_register', [
        'oyiso_captcha_id' => $rch3['id'],
        'oyiso_captcha_pow' => $rpow3,
        'oyiso_captcha_duration' => 320,
        'oyiso_captcha_moves' => 6,
    ], $rlSettings);
    $check(is_wp_error($res3) && $res3->get_error_code() === 'oyiso_reg_rate_limited', '3rd registration attempt within limit=2 must be rate-limited.');
} finally {
    $hash = hash_hmac('sha256', $rlIp, wp_salt('auth'));
    $wpdb->delete($wpdb->options, ['option_name' => '_oyiso_reg_rl_' . substr($hash, 0, 48)]);
}

// 7. Checkout guest without createaccount is not validated; classic checkout registration must not fail wc_register double-check
wp_set_current_user(0);
$_POST = [];
$check(Oyiso_Registration_Captcha::shouldValidateCheckoutRegistration(['createaccount' => 0]) === false, 'Guest checkout without createaccount must skip registration CAPTCHA.');
$check(Oyiso_Registration_Captcha::shouldValidateCheckoutRegistration(['createaccount' => 1]) === true, 'Guest checkout with createaccount must enforce registration CAPTCHA.');

$coCh = Oyiso_Registration_Captcha::issueChallenge('wc_checkout_register', 'slider');
$coPow = $solvePow((string) $coCh['salt'], (string) $coCh['prefix']);
$coTs = time() - 5;
$_POST = [
    'createaccount' => '1',
    'woocommerce-process-checkout-nonce' => 'demo',
    'oyiso_hp_website' => '',
    'oyiso_hp_ts' => (string) $coTs,
    'oyiso_hp_sig' => Oyiso_Registration_Captcha::signTimestamp('wc_checkout_register', $coTs),
    'oyiso_captcha_id' => $coCh['id'],
    'oyiso_captcha_pow' => $coPow,
    'oyiso_captcha_duration' => '420',
    'oyiso_captcha_moves' => '8',
];
$coSettings = array_merge($defaults, ['rate_limit_enabled' => false]);
Oyiso_Registration_Captcha::resetRequestState();
$coStep1 = Oyiso_Registration_Captcha::verifySubmission('wc_checkout_register', $_POST, $coSettings);
$check($coStep1 === true, 'Classic checkout validation passes wc_checkout_register once.');
$coStep2Errors = Oyiso_Registration_Captcha::validateWooCommerceRegistration(new WP_Error(), $coSettings);
$check(!$coStep2Errors->has_errors(), 'Subsequent woocommerce_registration_errors during classic checkout must not re-fail under wc_register.');

// When wc_checkout_register is disabled but wc_register is enabled, classic checkout must not be hijacked
Oyiso_Registration_Captcha::resetRequestState();
$_POST = ['woocommerce-process-checkout-nonce' => 'demo'];
$coDisabledErrors = Oyiso_Registration_Captcha::validateWooCommerceRegistration(
    new WP_Error(),
    array_merge($defaults, ['wc_register' => true, 'wc_checkout_register' => false, 'rate_limit_enabled' => false])
);
$check(!$coDisabledErrors->has_errors(), 'Disabled wc_checkout_register must not be hijacked by wc_register on checkout.');
$_POST = [];

// Clean up any consumed-nonce markers written during this test run
$wpdb->query("DELETE FROM {$wpdb->options} WHERE option_name LIKE '\_oyiso\_cap\_used\_%'");

// 8. Admin preview stylesheet enqueues on plugins_page_oyiso (and skips unrelated admin screens)
$admins = get_users(['role' => 'administrator', 'number' => 1, 'fields' => 'ID']);
if (!empty($admins)) {
    wp_set_current_user((int) $admins[0]);
    wp_dequeue_style('oyiso-registration-captcha');
    Oyiso_Registration_Captcha::enqueueAdminAssets('edit.php');
    $check(!wp_style_is('oyiso-registration-captcha', 'enqueued'), 'Captcha stylesheet must not enqueue on unrelated admin pages.');
    Oyiso_Registration_Captcha::enqueueAdminAssets('plugins_page_oyiso');
    $check(wp_style_is('oyiso-registration-captcha', 'enqueued'), 'Captcha stylesheet must enqueue on Oyiso settings page (plugins_page_oyiso).');
    wp_dequeue_style('oyiso-registration-captcha');
    wp_set_current_user(0);
}

echo "Registration CAPTCHA PHP checks passed ({$checks} assertions).\n";
