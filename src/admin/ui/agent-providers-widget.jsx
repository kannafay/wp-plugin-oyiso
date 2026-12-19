import { useCallback, useEffect, useMemo, useRef, useState } from '@wordpress/element';
import { Dialog } from '@base-ui/react/dialog';
import { Menu } from '@base-ui/react/menu';
import { Ellipsis, Eye, EyeOff, FlaskConical, LoaderCircle, Pencil, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import { SettingsButton, SettingsCheckbox, SettingsEmptyState, SettingsInput, SettingsSelect, SettingsTooltip } from './form-controls';
import { MobileSheetHandle } from './mobile-sheet';
import { OverlayScrollBox } from './scrollbar';

const PRESET_OPTIONS = [
    { value: 'openai', label: 'OpenAI' },
    { value: 'deepseek', label: 'DeepSeek' },
    { value: 'gemini', label: 'Gemini' },
    { value: 'agnes', label: 'Agnes AI' },
    { value: 'custom', label: '自定义' },
];

function validContext(value) {
    return Number.isSafeInteger(value) && value >= 1024 && value <= 16777216;
}

function validModel(id) {
    return new Blob([id]).size <= 200 && !/[\s\x00-\x1f\x7f|]/u.test(id);
}

function modelKeyFor(id, protocol) {
    return protocol === 'gemini' ? id.replace(/^models\//, '') : id;
}

function uniqueModelsFor(values, protocol) {
    const seen = new Set();
    return values.filter(id => {
        const key = modelKeyFor(id, protocol);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    });
}

function endpointKeyFor(url, protocol) {
    return `${String(url || '').trim().replace(/\/+$/, '')}|${protocol}`;
}

function stopBubble(event) {
    event.stopPropagation();
}

export function AgentProvidersWidget({ data }) {
    const config = window.oyisoModelSettings;
    const presets = useMemo(() => data?.presets || {}, [data]);
    const protocols = useMemo(() => data?.protocols || {}, [data]);
    const connectorsUrl = data?.connectorsUrl || '';

    const protocolOptions = useMemo(
        () => Object.entries(protocols).map(([id, item]) => ({ value: id, label: item?.name || id })),
        [protocols]
    );

    const [rows, setRows] = useState(() => (Array.isArray(data?.connections) ? data.connections : []));
    const [selectedIds, setSelectedIds] = useState([]);
    const [testModels, setTestModels] = useState({});
    const [notice, setNotice] = useState({ text: '', error: false });
    const [busy, setBusy] = useState(false);
    const [testingIds, setTestingIds] = useState(() => new Set());
    const revisionRef = useRef(0);
    const busyRef = useRef(false);

    // Provider dialog state
    const [dialogOpen, setDialogOpen] = useState(false);
    const [editingId, setEditingId] = useState('');
    const [editingConfigured, setEditingConfigured] = useState(false);
    const [preset, setPreset] = useState('openai');
    const [name, setName] = useState('');
    const [url, setUrl] = useState('');
    const [protocol, setProtocol] = useState('openai_chat');
    const [apiKey, setApiKey] = useState('');
    const [keyVisible, setKeyVisible] = useState(false);
    const [clearKey, setClearKey] = useState(false);
    const [models, setModels] = useState([]);
    const [dialogNotice, setDialogNotice] = useState('');
    const modelContextsRef = useRef({});
    const modelContextEndpointRef = useRef('');
    const nameInputRef = useRef(null);
    const providerOpenerRef = useRef(null);

    // Nested model dialog state
    const [modelDialogOpen, setModelDialogOpen] = useState(false);
    const [modelMode, setModelMode] = useState('');
    const [catalog, setCatalog] = useState([]);
    const [catalogLoaded, setCatalogLoaded] = useState(false);
    const [catalogStatus, setCatalogStatus] = useState('');
    const [catalogBusy, setCatalogBusy] = useState(false);
    const [catalogSearch, setCatalogSearch] = useState('');
    const [modelSelection, setModelSelection] = useState(() => new Set());
    const [manualText, setManualText] = useState('');
    const [manualBaseModels, setManualBaseModels] = useState([]);
    const [modelNotice, setModelNotice] = useState('');
    const catalogEndpointRef = useRef('');
    const modelRequestRef = useRef(0);
    const modelControllerRef = useRef(null);
    const modelOpenerRef = useRef(null);
    const manualInputRef = useRef(null);
    const savedApiKeyDraftRef = useRef('');

    const api = useCallback(async (route, method = 'GET', bodyData, signal) => {
        if (!config?.url) throw new Error('模型配置接口未初始化。');
        const response = await fetch(config.url + route, {
            method,
            credentials: 'same-origin',
            headers: {
                'X-WP-Nonce': config.nonce,
                'Content-Type': 'application/json',
            },
            ...(bodyData === undefined ? {} : { body: JSON.stringify(bodyData) }),
            ...(signal ? { signal } : {}),
        });
        let result = null;
        try { result = await response.json(); } catch { /* Non-JSON response */ }
        if (!response.ok || !result || typeof result !== 'object') {
            throw new Error(result?.message || `请求失败（HTTP ${response.status}）。`);
        }
        return result;
    }, [config]);

    const abortModelRequest = useCallback(() => {
        modelRequestRef.current += 1;
        modelControllerRef.current?.abort();
        modelControllerRef.current = null;
    }, []);

    useEffect(() => () => abortModelRequest(), [abortModelRequest]);

    function announceModels(nextRows) {
        const contexts = Object.fromEntries(
            nextRows
                .filter(row => row.configured)
                .flatMap(row => row.models
                    .filter(model => validContext(row.context_limits?.[model]?.limit))
                    .map(model => [`${row.id}|${model}`, row.context_limits[model]]))
        );
        document.dispatchEvent(new CustomEvent('oyiso-agent-context-models-updated', { detail: contexts }));
        const modelMap = Object.fromEntries(
            nextRows
                .filter(row => row.configured)
                .flatMap(row => row.models.map(model => [`${row.id}|${model}`, `${row.name} / ${model}`]))
        );
        document.dispatchEvent(new CustomEvent('oyiso-agent-models-updated', { detail: modelMap }));
    }

    function openProviderDialog(row, trigger) {
        if (busyRef.current) return;
        abortModelRequest();
        setModelDialogOpen(false);
        setModelMode('');
        providerOpenerRef.current = trigger || null;

        const nextPreset = row?.preset || 'openai';
        const presetInfo = presets[nextPreset] || {};
        const nextProtocol = row?.protocol || presetInfo.protocol || 'openai_chat';
        const nextUrl = row?.url ?? presetInfo.url ?? '';

        setEditingId(row?.id || '');
        setEditingConfigured(!!row?.configured);
        setPreset(nextPreset);
        setName(row?.name ?? presetInfo.name ?? '');
        setUrl(nextUrl);
        setProtocol(nextProtocol);
        setModels(row ? uniqueModelsFor(row.models || [], nextProtocol) : []);
        setApiKey('');
        savedApiKeyDraftRef.current = '';
        setKeyVisible(false);
        setClearKey(false);
        setDialogNotice('');
        modelContextsRef.current = { ...(row?.context_windows || {}) };
        modelContextEndpointRef.current = endpointKeyFor(nextUrl, nextProtocol);
        setDialogOpen(true);
        queueMicrotask(() => nameInputRef.current?.focus());
    }

    function closeProviderDialog() {
        if (busyRef.current || modelDialogOpen) return;
        abortModelRequest();
        setDialogOpen(false);
        const opener = providerOpenerRef.current;
        queueMicrotask(() => {
            if (opener?.isConnected && !opener.disabled) opener.focus();
        });
    }

    function handlePresetChange(nextPreset) {
        const value = nextPreset || 'custom';
        const info = presets[value] || {};
        const nextProtocol = info.protocol || 'openai_chat';
        setPreset(value);
        setName(info.name || '');
        setUrl(info.url || '');
        setProtocol(nextProtocol);
        setModels([]);
    }

    async function handleSaveProvider() {
        if (busyRef.current || modelDialogOpen || !dialogOpen) return;
        const trimmedName = name.trim();
        const trimmedUrl = url.trim();
        if (!trimmedName) {
            setDialogNotice('请填写连接名称。');
            return;
        }
        if (!trimmedUrl) {
            setDialogNotice('请填写 Base URL。');
            return;
        }

        const uniqueList = uniqueModelsFor(models, protocol);
        const payload = {
            preset,
            name: trimmedName,
            url: trimmedUrl,
            protocol,
            models: uniqueList,
            key: apiKey,
            clear_key: clearKey,
        };
        if (modelContextEndpointRef.current === endpointKeyFor(trimmedUrl, protocol)) {
            const windows = Object.fromEntries(
                Object.entries(modelContextsRef.current).filter(([model, limit]) => uniqueList.includes(model) && validContext(limit))
            );
            if (Object.keys(windows).length) payload.context_windows = windows;
        }

        busyRef.current = true;
        setBusy(true);
        setDialogNotice('');
        let saved = false;
        try {
            const result = await api(`providers${editingId ? '/' + editingId : ''}`, editingId ? 'PUT' : 'POST', payload);
            const nextRows = Array.isArray(result.connections) ? result.connections : [];
            setRows(nextRows);
            revisionRef.current += 1;
            announceModels(nextRows);
            saved = true;
            setNotice({
                text: uniqueList.length
                    ? '提供商已保存，可在 AI 助手中选择模型。'
                    : '提供商已保存。尚未添加模型，暂不可用，可稍后编辑补充。',
                error: false,
            });
        } catch (error) {
            setDialogNotice(error.message || '保存失败。');
        } finally {
            busyRef.current = false;
            setBusy(false);
            if (saved) setDialogOpen(false);
        }
    }

    async function handleDeleteProvider(row) {
        if (busyRef.current) return;
        const confirmed = typeof window.oyisoSettingsConfirm === 'function'
            ? await window.oyisoSettingsConfirm({
                title: '删除模型提供商？',
                description: `删除「${row.name}」及其已保存的密钥？`,
                confirmLabel: '确认删除',
                danger: true,
            })
            : window.confirm(`删除「${row.name}」及其已保存的密钥？`);
        if (!confirmed) return;

        busyRef.current = true;
        setBusy(true);
        try {
            const result = await api(`providers/${row.id}`, 'DELETE');
            const nextRows = Array.isArray(result.connections) ? result.connections : [];
            setRows(nextRows);
            setSelectedIds(prev => prev.filter(id => nextRows.some(item => item.id === id)));
            revisionRef.current += 1;
            announceModels(nextRows);
            setNotice({ text: '提供商已删除。', error: false });
        } catch (error) {
            setNotice({ text: error.message || '删除失败。', error: true });
        } finally {
            busyRef.current = false;
            setBusy(false);
        }
    }

    async function handleBatchDeleteProviders() {
        if (busyRef.current || !selectedIds.length) return;
        const targets = rows.filter(item => selectedIds.includes(item.id));
        if (!targets.length) return;
        const confirmed = typeof window.oyisoSettingsConfirm === 'function'
            ? await window.oyisoSettingsConfirm({
                title: `删除所选 ${targets.length} 个模型提供商？`,
                description: '将删除所选提供商及其已保存的密钥，此操作不可撤销。',
                confirmLabel: '确认删除',
                danger: true,
            })
            : window.confirm(`删除所选 ${targets.length} 个模型提供商及其已保存的密钥？`);
        if (!confirmed) return;

        busyRef.current = true;
        setBusy(true);
        let latestRows = rows;
        let deletedCount = 0;
        let lastError = '';
        try {
            for (const target of targets) {
                try {
                    const result = await api(`providers/${target.id}`, 'DELETE');
                    if (Array.isArray(result.connections)) {
                        latestRows = result.connections;
                    } else {
                        latestRows = latestRows.filter(item => item.id !== target.id);
                    }
                    deletedCount += 1;
                } catch (error) {
                    lastError = error.message || '删除失败。';
                }
            }
            setRows(latestRows);
            setSelectedIds(prev => prev.filter(id => latestRows.some(item => item.id === id)));
            if (deletedCount > 0) {
                revisionRef.current += 1;
                announceModels(latestRows);
            }
            if (lastError) {
                setNotice({
                    text: deletedCount > 0 ? `已删除 ${deletedCount} 个提供商，部分删除失败：${lastError}` : lastError,
                    error: true,
                });
            } else {
                setNotice({ text: `已删除 ${deletedCount} 个提供商。`, error: false });
            }
        } finally {
            busyRef.current = false;
            setBusy(false);
        }
    }

    const activeSelectedIds = useMemo(
        () => selectedIds.filter(id => rows.some(item => item.id === id)),
        [selectedIds, rows]
    );
    const allRowsSelected = rows.length > 0 && activeSelectedIds.length === rows.length;
    const someRowsSelected = activeSelectedIds.length > 0 && activeSelectedIds.length < rows.length;

    async function handleTestConnection(row) {
        if (busyRef.current || !row.configured || !row.models?.length || testingIds.has(row.id)) return;
        const chosenModel = row.models.includes(testModels[row.id]) ? testModels[row.id] : row.models[0];
        if (!chosenModel) return;

        const version = revisionRef.current;
        setTestingIds(prev => new Set(prev).add(row.id));
        const controller = new AbortController();
        const timer = window.setTimeout(() => controller.abort(), 45000);
        setNotice({ text: `正在测试 ${row.name} / ${chosenModel} 的工具调用…`, error: false });

        try {
            const result = await api(`providers/${row.id}/test`, 'POST', { model: chosenModel }, controller.signal);
            setNotice({
                text: version === revisionRef.current
                    ? `${result.provider} / ${result.model}：${result.message}`
                    : '配置已更新，请重新测试连接。',
                error: false,
            });
        } catch (error) {
            if (version === revisionRef.current) {
                setNotice({
                    text: error.name === 'AbortError' ? '连接测试超时，请检查网络后重试。' : (error.message || '连接测试失败。'),
                    error: true,
                });
            }
        } finally {
            window.clearTimeout(timer);
            setTestingIds(prev => {
                const next = new Set(prev);
                next.delete(row.id);
                return next;
            });
        }
    }

    const fetchCatalogModels = useCallback(async (snapshot) => {
        abortModelRequest();
        const reqId = modelRequestRef.current;
        setCatalog([]);
        setCatalogLoaded(false);
        setModelNotice('');
        setCatalogStatus('正在获取模型列表…');
        setCatalogBusy(true);

        const controller = new AbortController();
        modelControllerRef.current = controller;
        const timer = window.setTimeout(() => controller.abort(), 25000);

        try {
            const result = await api('providers/models', 'POST', snapshot, controller.signal);
            if (reqId !== modelRequestRef.current || controller.signal.aborted) return;
            if (!Array.isArray(result.models)) {
                throw new Error('模型列表格式无法识别，请手动添加模型。');
            }
            const parsed = result.models
                .filter(item => typeof item.id === 'string' && item.id && validModel(item.id))
                .map(item => ({
                    id: item.id,
                    name: typeof item.name === 'string' ? item.name : item.id,
                    ...(validContext(item.context_window) ? { context_window: item.context_window } : {}),
                }));
            catalogEndpointRef.current = endpointKeyFor(snapshot.url, snapshot.protocol);
            setCatalog(parsed);
            setCatalogLoaded(true);
            setCatalogStatus(
                result.truncated
                    ? `已获取 ${parsed.length} 个模型，列表未完整返回；其他模型可手动添加。`
                    : parsed.length
                        ? `已获取 ${parsed.length} 个模型。`
                        : '接口未返回可选模型，可以手动添加。'
            );
        } catch (error) {
            if (reqId === modelRequestRef.current) {
                setCatalogStatus('');
                setModelNotice(
                    error.name === 'AbortError'
                        ? '获取模型列表超时，请重试或手动添加模型。'
                        : (error.message || '获取模型列表失败。')
                );
            }
        } finally {
            window.clearTimeout(timer);
            if (reqId === modelRequestRef.current) {
                modelControllerRef.current = null;
                setCatalogBusy(false);
            }
        }
    }, [abortModelRequest, api]);

    function openModelDialog(mode, trigger) {
        if (busyRef.current || !dialogOpen) return;
        abortModelRequest();
        modelOpenerRef.current = trigger || null;
        setModelMode(mode);
        setModelNotice('');
        setModelDialogOpen(true);

        if (mode === 'catalog') {
            setCatalogSearch('');
            setModelSelection(new Set(models));
            fetchCatalogModels({
                id: editingId,
                url: url.trim(),
                protocol,
                key: apiKey,
                clear_key: clearKey,
            });
        } else {
            setManualBaseModels([...models]);
            setManualText('');
            queueMicrotask(() => manualInputRef.current?.focus());
        }
    }

    function closeModelDialog() {
        abortModelRequest();
        setModelDialogOpen(false);
        const opener = modelOpenerRef.current;
        queueMicrotask(() => {
            if (opener?.isConnected && !opener.disabled) opener.focus();
        });
    }

    const parsedManual = useMemo(
        () => uniqueModelsFor(manualText.split(/[\r\n,，]+/).map(id => id.trim()).filter(Boolean), protocol),
        [manualText, protocol]
    );

    const manualPreviewText = useMemo(() => {
        if (!parsedManual.length) return '输入后将显示新增的模型数量。';
        if (parsedManual.some(id => !validModel(id))) {
            return '模型 ID 不能包含空白或竖线，且最长为 200 个字符。';
        }
        const existingKeys = new Set(manualBaseModels.map(id => modelKeyFor(id, protocol)));
        const added = parsedManual.filter(id => !existingKeys.has(modelKeyFor(id, protocol))).length;
        return `将新增 ${added} 个模型${parsedManual.length > added ? `，${parsedManual.length - added} 个已添加` : ''}。`;
    }, [manualBaseModels, parsedManual, protocol]);

    const catalogEntries = useMemo(() => {
        if (!catalogLoaded) return [];
        const existing = new Map(models.map(id => [modelKeyFor(id, protocol), id]));
        const entries = new Map(catalog.map(item => {
            const id = existing.get(modelKeyFor(item.id, protocol)) || item.id;
            return [modelKeyFor(id, protocol), { ...item, id }];
        }));
        for (const id of models) {
            const key = modelKeyFor(id, protocol);
            if (!entries.has(key)) entries.set(key, { id, name: '已添加，未出现在本次列表中' });
        }
        const query = catalogSearch.trim().toLocaleLowerCase();
        return [...entries.values()].filter(({ id, name: itemName }) => (
            !query || `${id} ${itemName}`.toLocaleLowerCase().includes(query)
        ));
    }, [catalog, catalogLoaded, catalogSearch, models, protocol]);

    function applyModels() {
        if (!modelDialogOpen) return;
        const entered = modelMode === 'manual' ? parsedManual : [...modelSelection];
        if (!entered.length) return;
        if (entered.some(id => !validModel(id))) {
            setModelNotice('模型 ID 不能包含空白或竖线，且最长为 200 个字符。');
            return;
        }
        const next = modelMode === 'manual'
            ? uniqueModelsFor([...manualBaseModels, ...entered], protocol)
            : uniqueModelsFor(entered, protocol);
        if (next.length > 30) {
            setModelNotice('最多选择 30 个模型，请减少选择后重试。');
            return;
        }
        const currentEndpoint = endpointKeyFor(url, protocol);
        if (modelMode === 'catalog' && catalogEndpointRef.current === currentEndpoint) {
            if (modelContextEndpointRef.current !== catalogEndpointRef.current) {
                modelContextsRef.current = {};
            }
            for (const model of catalog) {
                const savedId = next.find(id => modelKeyFor(id, protocol) === modelKeyFor(model.id, protocol));
                if (savedId && validContext(model.context_window)) {
                    modelContextsRef.current[savedId] = model.context_window;
                }
            }
            modelContextEndpointRef.current = catalogEndpointRef.current;
        }
        setModels(next);
        closeModelDialog();
    }

    const canApplyModels = modelMode === 'manual'
        ? parsedManual.length > 0
        : (catalogLoaded && modelSelection.size > 0);
    const protocolPlaceholder = protocols[protocol]?.url || 'https://api.example.com/v1';

    return (
        <div
            className="oyiso-agent-settings"
            data-agent-settings=""
            onChange={stopBubble}
            onInput={stopBubble}
            onKeyPress={stopBubble}
        >
            <div className="oyiso-agent-settings-heading">
                <div>
                    <h3>模型提供商</h3>
                    <p className="description">每个连接独立保存密钥，同一家提供商可以添加多次。</p>
                </div>
                <div className="oyiso-agent-settings-heading-actions">
                    {activeSelectedIds.length > 0 ? (
                        <SettingsButton
                            variant="danger"
                            data-provider-batch-delete=""
                            disabled={busy}
                            onClick={handleBatchDeleteProviders}
                        >
                            <Trash2 size={14} strokeWidth={1.8} aria-hidden="true" />
                            删除所选（{activeSelectedIds.length}）
                        </SettingsButton>
                    ) : null}
                    <SettingsButton
                        data-provider-add=""
                        disabled={busy}
                        onClick={event => openProviderDialog(null, event.currentTarget)}
                    >
                        <Plus size={14} strokeWidth={2} aria-hidden="true" />
                        添加提供商
                    </SettingsButton>
                </div>
            </div>

            <p
                data-provider-notice=""
                className={notice.error ? 'is-error' : undefined}
                role="status"
                aria-live="polite"
                hidden={!notice.text}
            >
                {notice.text}
            </p>

            <div className="oyiso-agent-provider-table">
                <table className="widefat">
                    <thead>
                        <tr>
                            <th className="check-column">
                                <SettingsCheckbox
                                    checked={allRowsSelected}
                                    indeterminate={someRowsSelected}
                                    disabled={!rows.length || busy}
                                    data-provider-select-all=""
                                    aria-label="全选模型提供商"
                                    onCheckedChange={checked => setSelectedIds(checked ? rows.map(item => item.id) : [])}
                                />
                            </th>
                            <th>连接名称</th>
                            <th>接口协议</th>
                            <th>模型</th>
                            <th>密钥</th>
                            <th>操作</th>
                        </tr>
                    </thead>
                    <tbody data-provider-rows="">
                        {!rows.length ? (
                            <tr>
                                <td colSpan={6} className="oyiso-table-empty-cell oyiso-agent-provider-empty">
                                    <SettingsEmptyState illustration="providers" title="还没有模型提供商" />
                                </td>
                            </tr>
                        ) : rows.map(row => {
                            const rowModels = Array.isArray(row.models) ? row.models : [];
                            const selectedModel = rowModels.includes(testModels[row.id]) ? testModels[row.id] : (rowModels[0] || '');
                            const modelItems = rowModels.map(id => ({ value: id, label: id }));
                            const isTesting = testingIds.has(row.id);

                            return (
                                <tr key={row.id} data-provider-id={row.id}>
                                    <td className="check-column">
                                        <SettingsCheckbox
                                            checked={activeSelectedIds.includes(row.id)}
                                            disabled={busy}
                                            data-provider-select={row.id}
                                            aria-label={`选择 ${row.name}`}
                                            onCheckedChange={checked => setSelectedIds(prev => (
                                                checked
                                                    ? (prev.includes(row.id) ? prev : [...prev, row.id])
                                                    : prev.filter(id => id !== row.id)
                                            ))}
                                        />
                                    </td>
                                    <td className="oyiso-agent-provider-name-cell">
                                        <span className="oyiso-agent-provider-name">{row.name}</span>
                                        <SettingsTooltip content={row.url} onlyWhenTruncated>
                                            <span className="oyiso-agent-provider-url" data-tooltip-ellipsis="">{row.url}</span>
                                        </SettingsTooltip>
                                    </td>
                                    <td>{protocols[row.protocol]?.name || row.protocol}</td>
                                    <td>
                                        {rowModels.length ? (
                                            <SettingsSelect
                                                id={`oyiso-provider-test-model-${row.id}`}
                                                items={modelItems}
                                                value={selectedModel}
                                                searchable={modelItems.length > 10}
                                                searchPlaceholder="搜索模型…"
                                                aria-label={`${row.name} 的测试模型`}
                                                onValueChange={next => setTestModels(prev => ({ ...prev, [row.id]: next ?? '' }))}
                                            />
                                        ) : '未添加模型，暂不可用'}
                                    </td>
                                    <td>
                                        <span className="oyiso-badge" data-tone={row.configured ? 'success' : 'neutral'}>
                                            <span className="oyiso-badge-dot" aria-hidden="true" />
                                            {row.configured ? '已配置' : '未配置'}
                                        </span>
                                    </td>
                                    <td>
                                        <div className="oyiso-table-actions oyiso-agent-provider-actions">
                                            <SettingsButton
                                                size="sm"
                                                data-provider-edit=""
                                                disabled={busy}
                                                onClick={event => openProviderDialog(row, event.currentTarget)}
                                            >
                                                <Pencil size={12.5} strokeWidth={1.8} aria-hidden="true" />
                                                编辑
                                            </SettingsButton>
                                            <Menu.Root modal={false}>
                                                <SettingsTooltip content="更多操作">
                                                    <Menu.Trigger
                                                        className="oyiso-table-icon-btn oyiso-provider-more-trigger"
                                                        data-provider-more=""
                                                        aria-label={`更多操作：${row.name}`}
                                                        disabled={busy}
                                                    >
                                                        {isTesting
                                                            ? <LoaderCircle size={14} className="oyiso-settings-spinner" aria-hidden="true" />
                                                            : <Ellipsis size={15} strokeWidth={1.9} aria-hidden="true" />}
                                                    </Menu.Trigger>
                                                </SettingsTooltip>
                                                <Menu.Portal>
                                                    <Menu.Positioner className="oyiso-settings-popup-positioner" align="end" sideOffset={6} collisionPadding={10}>
                                                        <Menu.Popup className="oyiso-settings-popup oyiso-settings-menu">
                                                            <Menu.Item
                                                                className="oyiso-settings-popup-item oyiso-agent-provider-test"
                                                                data-provider-test=""
                                                                disabled={busy || !row.configured || !rowModels.length || isTesting}
                                                                onClick={() => handleTestConnection(row)}
                                                            >
                                                                <FlaskConical size={13.5} strokeWidth={1.8} className="oyiso-settings-menu-icon" aria-hidden="true" />
                                                                {isTesting ? '测试中…' : '测试连接'}
                                                            </Menu.Item>
                                                            <Menu.Separator className="oyiso-settings-menu-separator" />
                                                            <Menu.Item
                                                                className="oyiso-settings-popup-item oyiso-settings-menu-danger oyiso-agent-provider-delete"
                                                                data-provider-delete=""
                                                                disabled={busy}
                                                                onClick={() => handleDeleteProvider(row)}
                                                            >
                                                                <Trash2 size={13.5} strokeWidth={1.8} aria-hidden="true" />
                                                                删除
                                                            </Menu.Item>
                                                        </Menu.Popup>
                                                    </Menu.Positioner>
                                                </Menu.Portal>
                                            </Menu.Root>
                                        </div>
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>

            <p className="description">
                提供商在弹窗内单独保存。保存后可在 AI 助手对话框中选择模型。
                {connectorsUrl ? <a href={connectorsUrl}>管理 WordPress 连接器</a> : null}
            </p>

            {/* Provider Add / Edit Dialog */}
            <Dialog.Root
                open={dialogOpen}
                onOpenChange={nextOpen => { if (!nextOpen) closeProviderDialog(); }}
                onOpenChangeComplete={nextOpen => {
                    if (!nextOpen) {
                        setApiKey('');
                        setKeyVisible(false);
                    }
                }}
            >
                <Dialog.Portal>
                    <Dialog.Backdrop className="oyiso-settings-dialog-backdrop oyiso-agent-provider-backdrop" />
                    <Dialog.Popup
                        className="oyiso-agent-provider-dialog oyiso-agent-provider-popup"
                        data-provider-dialog=""
                        onChange={stopBubble}
                        onInput={stopBubble}
                        onKeyPress={stopBubble}
                        onKeyDown={event => {
                            if (event.key === 'Enter' && event.target.matches('input')) {
                                event.preventDefault();
                                handleSaveProvider();
                            }
                        }}
                    >
                        <MobileSheetHandle onClose={closeProviderDialog} disabled={busy} />
                        <div className="oyiso-agent-provider-dialog-heading">
                            <Dialog.Title id="oyiso-provider-dialog-title">
                                {editingId ? '编辑提供商' : '添加提供商'}
                            </Dialog.Title>
                            <button
                                type="button"
                                className="oyiso-agent-provider-close"
                                data-provider-close=""
                                aria-label="关闭"
                                disabled={busy}
                                onClick={closeProviderDialog}
                            >
                                <X size={16} strokeWidth={1.8} aria-hidden="true" />
                            </button>
                        </div>

                        <OverlayScrollBox
                            className="oyiso-agent-provider-dialog-body"
                            viewportClassName="oyiso-agent-dialog-body-viewport"
                            contentClassName="oyiso-agent-dialog-body-content"
                        >
                            <div className="oyiso-agent-provider-fields">
                                <label>
                                    <span id="oyiso-provider-preset-label">提供商预设</span>
                                    <SettingsSelect
                                        id="oyiso-provider-preset"
                                        items={PRESET_OPTIONS}
                                        value={preset}
                                        disabled={busy}
                                        data-provider-field="preset"
                                        aria-labelledby="oyiso-provider-preset-label"
                                        onValueChange={handlePresetChange}
                                    />
                                </label>

                                <label>
                                    连接名称
                                    <SettingsInput
                                        ref={nameInputRef}
                                        type="text"
                                        maxLength={80}
                                        data-provider-field="name"
                                        placeholder="例如：DeepSeek 主账号"
                                        value={name}
                                        disabled={busy}
                                        onChange={event => setName(event.target.value)}
                                    />
                                </label>

                                <label className="oyiso-agent-provider-wide">
                                    Base URL
                                    <SettingsInput
                                        type="url"
                                        maxLength={1000}
                                        spellCheck={false}
                                        data-provider-field="url"
                                        placeholder={protocolPlaceholder}
                                        value={url}
                                        disabled={busy}
                                        onChange={event => setUrl(event.target.value)}
                                    />
                                </label>

                                <label className="oyiso-agent-provider-wide">
                                    <span id="oyiso-provider-protocol-label">接口协议</span>
                                    <SettingsSelect
                                        id="oyiso-provider-protocol"
                                        items={protocolOptions}
                                        value={protocol}
                                        disabled={busy}
                                        data-provider-field="protocol"
                                        aria-labelledby="oyiso-provider-protocol-label"
                                        aria-describedby="oyiso-provider-protocol-desc"
                                        onValueChange={next => setProtocol(next || 'openai_chat')}
                                    />
                                    <span className="description" id="oyiso-provider-protocol-desc">
                                        按服务商文档选择接口协议。Base URL 保留版本路径，无需填写具体端点。
                                    </span>
                                </label>

                                <div className="oyiso-agent-provider-wide oyiso-agent-provider-key">
                                    <label htmlFor="oyiso-provider-key">API Key</label>
                                    <div className="oyiso-agent-key-control">
                                        <SettingsInput
                                            id="oyiso-provider-key"
                                            type={keyVisible ? 'text' : 'password'}
                                            maxLength={4096}
                                            autoComplete="new-password"
                                            data-provider-field="key"
                                            placeholder={editingConfigured ? '已配置，留空保持' : '填写 API Key'}
                                            value={apiKey}
                                            disabled={busy || clearKey}
                                            onChange={event => setApiKey(event.target.value)}
                                        />
                                        <SettingsTooltip content={keyVisible ? '隐藏 API Key' : '显示 API Key'}>
                                            <button
                                                type="button"
                                                className="oyiso-agent-key-toggle"
                                                data-provider-key-toggle=""
                                                aria-controls="oyiso-provider-key"
                                                aria-label={keyVisible ? '隐藏 API Key' : '显示 API Key'}
                                                aria-pressed={keyVisible}
                                                disabled={busy || clearKey}
                                                onClick={() => setKeyVisible(v => !v)}
                                            >
                                                {keyVisible
                                                    ? <EyeOff size={16} strokeWidth={1.8} aria-hidden="true" />
                                                    : <Eye size={16} strokeWidth={1.8} aria-hidden="true" />}
                                            </button>
                                        </SettingsTooltip>
                                    </div>
                                    <span className="description">加密保存，已有密钥留空保持。</span>
                                </div>

                                <label className="oyiso-agent-provider-clear oyiso-setting-choice">
                                    <SettingsCheckbox
                                        checked={clearKey}
                                        disabled={busy || !editingConfigured}
                                        data-provider-field="clear_key"
                                        aria-label="清除已保存的密钥"
                                        onCheckedChange={next => {
                                            setClearKey(next);
                                            if (next) {
                                                savedApiKeyDraftRef.current = apiKey;
                                                setApiKey('');
                                                setKeyVisible(false);
                                            } else if (!apiKey && savedApiKeyDraftRef.current) {
                                                setApiKey(savedApiKeyDraftRef.current);
                                            }
                                        }}
                                    />
                                    <span>清除已保存的密钥</span>
                                </label>

                                <section className="oyiso-agent-provider-wide oyiso-agent-models" aria-labelledby="oyiso-provider-models-title">
                                    <div className="oyiso-agent-models-heading">
                                        <h3 id="oyiso-provider-models-title">
                                            可用模型 <span data-model-count="">{models.length} / 30</span>
                                        </h3>
                                        <div className="oyiso-agent-models-actions oyiso-btn-group" role="group" aria-label="添加模型">
                                            <SettingsButton
                                                data-model-fetch=""
                                                disabled={busy}
                                                onClick={event => openModelDialog('catalog', event.currentTarget)}
                                            >
                                                获取模型列表
                                            </SettingsButton>
                                            <SettingsButton
                                                data-model-add=""
                                                disabled={busy}
                                                onClick={event => openModelDialog('manual', event.currentTarget)}
                                            >
                                                手动添加
                                            </SettingsButton>
                                        </div>
                                    </div>
                                    <OverlayScrollBox
                                        className="oyiso-agent-selected-models"
                                        viewportClassName="oyiso-agent-selected-models-viewport"
                                        data-model-selected=""
                                    >
                                        {!models.length ? (
                                            <p className="oyiso-agent-model-empty">暂未添加模型，可先保存，稍后编辑补充。</p>
                                        ) : models.map(id => (
                                            <div key={id} className="oyiso-agent-selected-model">
                                                <span>{id}</span>
                                                <button
                                                    type="button"
                                                    className="oyiso-agent-model-remove"
                                                    disabled={busy}
                                                    aria-label={`移除模型 ${id}`}
                                                    onClick={() => setModels(prev => prev.filter(item => item !== id))}
                                                >
                                                    <X size={14} strokeWidth={1.8} aria-hidden="true" />
                                                </button>
                                            </div>
                                        ))}
                                    </OverlayScrollBox>
                                    <p className="description">最多选择 30 个模型。用于 Agent 的模型须支持工具调用。</p>
                                </section>
                            </div>
                            <p className="oyiso-agent-provider-dialog-notice" data-provider-dialog-notice="" role="status" aria-live="polite">
                                {dialogNotice}
                            </p>
                        </OverlayScrollBox>

                        <div className="oyiso-agent-provider-dialog-footer">
                            <SettingsButton data-provider-close="" disabled={busy} onClick={closeProviderDialog}>
                                取消
                            </SettingsButton>
                            <SettingsButton
                                variant="primary"
                                data-provider-save=""
                                disabled={busy}
                                onClick={handleSaveProvider}
                            >
                                {busy ? <LoaderCircle size={13} className="oyiso-settings-spinner" aria-hidden="true" /> : null}
                                保存提供商
                            </SettingsButton>
                        </div>
                    </Dialog.Popup>
                </Dialog.Portal>
            </Dialog.Root>

            {/* Nested Model Selection / Manual Entry Dialog */}
            <Dialog.Root
                open={modelDialogOpen}
                onOpenChange={nextOpen => { if (!nextOpen) closeModelDialog(); }}
                onOpenChangeComplete={nextOpen => {
                    if (!nextOpen) {
                        setModelMode('');
                        setManualText('');
                    }
                }}
            >
                <Dialog.Portal>
                    <Dialog.Backdrop className="oyiso-settings-dialog-backdrop oyiso-agent-model-backdrop" />
                    <Dialog.Popup
                        className="oyiso-agent-provider-dialog oyiso-agent-model-dialog oyiso-agent-model-popup"
                        data-model-dialog=""
                        onChange={stopBubble}
                        onInput={stopBubble}
                        onKeyPress={stopBubble}
                        onKeyDown={event => {
                            if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                                event.preventDefault();
                                applyModels();
                            } else if (event.key === 'Enter' && event.target.matches('input')) {
                                event.preventDefault();
                            }
                        }}
                    >
                        <MobileSheetHandle onClose={closeModelDialog} />
                        <div className="oyiso-agent-provider-dialog-heading">
                            <Dialog.Title id="oyiso-model-dialog-title">
                                {modelMode === 'catalog' ? '获取模型列表' : '手动添加模型'}
                            </Dialog.Title>
                            <button
                                type="button"
                                className="oyiso-agent-provider-close"
                                data-model-close=""
                                aria-label="关闭"
                                onClick={closeModelDialog}
                            >
                                <X size={16} strokeWidth={1.8} aria-hidden="true" />
                            </button>
                        </div>

                        <OverlayScrollBox
                            className="oyiso-agent-provider-dialog-body"
                            viewportClassName="oyiso-agent-dialog-body-viewport"
                            contentClassName="oyiso-agent-dialog-body-content"
                        >
                            {modelMode === 'catalog' ? (
                                <div data-model-catalog-view="">
                                    <p className="description">勾选要使用的模型，确认后加入当前提供商。</p>
                                    <label className="screen-reader-text" htmlFor="oyiso-model-search">搜索模型</label>
                                    <SettingsInput
                                        id="oyiso-model-search"
                                        type="search"
                                        placeholder="搜索模型名称或 ID"
                                        data-model-search=""
                                        disabled={!catalogLoaded}
                                        value={catalogSearch}
                                        onChange={event => setCatalogSearch(event.target.value)}
                                    />
                                    <p className="oyiso-agent-model-status" role="status" aria-live="polite" data-model-status="">
                                        {catalogStatus}
                                    </p>
                                    <OverlayScrollBox
                                        className={'oyiso-agent-model-catalog' + (catalogLoaded ? ' is-loaded' : '')}
                                        viewportClassName="oyiso-agent-model-catalog-viewport"
                                        contentClassName="oyiso-agent-model-catalog-content"
                                        data-model-catalog=""
                                    >
                                        {catalogLoaded ? (
                                            !catalogEntries.length ? (
                                                <p className="oyiso-agent-model-empty">
                                                    {catalogSearch.trim() ? '没有匹配的模型。' : '没有可选模型，可以手动添加。'}
                                                </p>
                                            ) : catalogEntries.map(({ id, name: itemName }) => {
                                                const isChecked = modelSelection.has(id);
                                                return (
                                                    <label
                                                        key={id}
                                                        className={'oyiso-agent-model-option' + (isChecked ? ' is-selected' : '')}
                                                    >
                                                        <SettingsCheckbox
                                                            checked={isChecked}
                                                            data-model-option={id}
                                                            aria-label={id}
                                                            onCheckedChange={next => {
                                                                if (next && modelSelection.size >= 30) {
                                                                    setModelNotice('最多选择 30 个模型。');
                                                                    return;
                                                                }
                                                                setModelSelection(prev => {
                                                                    const copy = new Set(prev);
                                                                    if (next) copy.add(id);
                                                                    else copy.delete(id);
                                                                    return copy;
                                                                });
                                                                setModelNotice('');
                                                            }}
                                                        />
                                                        <span>
                                                            <span className="oyiso-agent-model-id">{id}</span>
                                                            {itemName && itemName !== id ? <small>{itemName}</small> : null}
                                                        </span>
                                                    </label>
                                                );
                                            })
                                        ) : null}
                                    </OverlayScrollBox>
                                </div>
                            ) : (
                                <div data-model-manual-view="">
                                    <label className="oyiso-agent-model-manual-label" htmlFor="oyiso-model-manual">模型 ID</label>
                                    <p className="description">每行一个模型 ID，也支持中英文逗号分隔。</p>
                                    <textarea
                                        ref={manualInputRef}
                                        id="oyiso-model-manual"
                                        rows={5}
                                        spellCheck={false}
                                        placeholder={'例如：\nmodel-id-1\nmodel-id-2'}
                                        data-model-manual=""
                                        value={manualText}
                                        onChange={event => setManualText(event.target.value)}
                                    />
                                    <p className="oyiso-agent-model-preview" role="status" aria-live="polite" data-model-preview="">
                                        {manualPreviewText}
                                    </p>
                                </div>
                            )}

                            <p className="oyiso-agent-provider-dialog-notice" role="status" aria-live="polite" data-model-notice="">
                                {modelNotice}
                            </p>
                        </OverlayScrollBox>

                        <div className="oyiso-agent-provider-dialog-footer">
                            {modelMode === 'catalog' ? (
                                <div className="oyiso-agent-model-footer-status" data-model-catalog-actions="">
                                    <SettingsButton
                                        data-model-retry=""
                                        disabled={catalogBusy}
                                        onClick={() => fetchCatalogModels({
                                            id: editingId,
                                            url: url.trim(),
                                            protocol,
                                            key: apiKey,
                                            clear_key: clearKey,
                                        })}
                                    >
                                        <RefreshCw size={13} strokeWidth={1.8} className={catalogBusy ? 'oyiso-settings-spinner' : undefined} aria-hidden="true" />
                                        重新获取
                                    </SettingsButton>
                                    <span className="oyiso-agent-model-selection-count" data-model-selection-count="">
                                        已选 {modelSelection.size} / 30
                                    </span>
                                </div>
                            ) : null}
                            <div className="oyiso-agent-model-footer-actions">
                                <SettingsButton data-model-close="" onClick={closeModelDialog}>
                                    取消
                                </SettingsButton>
                                <SettingsButton
                                    variant="primary"
                                    data-model-apply=""
                                    disabled={!canApplyModels}
                                    onClick={applyModels}
                                >
                                    {modelMode === 'catalog' ? '添加所选模型' : '添加模型'}
                                </SettingsButton>
                            </div>
                        </div>
                    </Dialog.Popup>
                </Dialog.Portal>
            </Dialog.Root>
        </div>
    );
}
