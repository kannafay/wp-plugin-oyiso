'use strict';

/**
 * Shared Node.js test harness guardrails:
 * 1. Prevents Node 24 AssertionError from inspecting live JSDOM + React Fiber trees (which can spike to 40+ GiB).
 * 2. Releases t.after() hook closures immediately after execution so node:test never pins JSDOM windows across tests.
 * 3. Auto-closes any JSDOM windows created inside a test that were not explicitly closed before the test ended.
 */

const assert = require('node:assert');
const assertStrict = require('node:assert/strict');
const util = require('node:util');

function isDomNode(value) {
    return Boolean(value && typeof value === 'object' && typeof value.nodeType === 'number' && typeof value.nodeName === 'string');
}

function isJsdomWindow(value) {
    if (!value || typeof value !== 'object') return false;
    try {
        return value.window === value && typeof value.document === 'object' && value.document !== null;
    } catch {
        return false;
    }
}

function isReactFiberObject(value) {
    if (!value || typeof value !== 'object') return false;
    const keys = Object.keys(value);
    for (let i = 0; i < keys.length; i += 1) {
        if (keys[i].startsWith('__reactFiber$') || keys[i].startsWith('__reactProps$') || keys[i].startsWith('__reactContainer$')) {
            return true;
        }
    }
    return false;
}

function formatDomSummary(value) {
    if (isDomNode(value)) {
        if (value.nodeType === 1) {
            const tag = String(value.tagName || value.nodeName).toLowerCase();
            const id = value.id ? `#${value.id}` : '';
            const cls = typeof value.className === 'string' && value.className.trim()
                ? '.' + value.className.trim().split(/\s+/).slice(0, 3).join('.')
                : '';
            return `[DOM <${tag}${id}${cls}>]`;
        }
        return `[DOM ${value.nodeName}]`;
    }
    if (isJsdomWindow(value)) {
        return '[JSDOM Window]';
    }
    if (isReactFiberObject(value)) {
        return '[React-attached Object]';
    }
    return value;
}

function sanitizeForDiff(value, seen = new WeakSet(), depth = 0) {
    if (!value || typeof value !== 'object') return value;
    if (isDomNode(value) || isJsdomWindow(value) || isReactFiberObject(value)) {
        return formatDomSummary(value);
    }
    if (depth >= 4) return value;
    if (seen.has(value)) return '[Circular]';
    seen.add(value);
    if (Array.isArray(value)) {
        let changed = false;
        const next = value.map(item => {
            const s = sanitizeForDiff(item, seen, depth + 1);
            if (s !== item) changed = true;
            return s;
        });
        return changed ? next : value;
    }
    const proto = Object.getPrototypeOf(value);
    if (proto === Object.prototype || proto === null) {
        let changed = false;
        const next = {};
        for (const key of Object.keys(value)) {
            const item = value[key];
            const s = sanitizeForDiff(item, seen, depth + 1);
            if (s !== item) changed = true;
            next[key] = s;
        }
        return changed ? next : value;
    }
    return value;
}

function patchAssertModule(mod, strictMode) {
    if (!mod || mod.__oyisoGuardPatched) return;
    Object.defineProperty(mod, '__oyisoGuardPatched', { value: true });

    const origStrictEqual = mod.strictEqual;
    const origNotStrictEqual = mod.notStrictEqual;
    const origEqual = mod.equal;
    const origNotEqual = mod.notEqual;
    const origDeepStrictEqual = mod.deepStrictEqual;
    const origNotDeepStrictEqual = mod.notDeepStrictEqual;
    const origDeepEqual = mod.deepEqual;
    const origNotDeepEqual = mod.notDeepEqual;

    const failStrict = (orig, actual, expected, message) => {
        let sActual = sanitizeForDiff(actual);
        let sExpected = sanitizeForDiff(expected);
        if (Object.is(sActual, sExpected) && !Object.is(actual, expected)) {
            sActual = `${String(sActual)} (actual instance)`;
            sExpected = `${String(sExpected)} (expected instance)`;
        }
        return orig.call(mod, sActual, sExpected, message);
    };

    if (typeof origStrictEqual === 'function') {
        mod.strictEqual = function strictEqual(actual, expected, message) {
            if (Object.is(actual, expected)) return;
            return failStrict(origStrictEqual, actual, expected, message);
        };
    }
    if (typeof origNotStrictEqual === 'function') {
        mod.notStrictEqual = function notStrictEqual(actual, expected, message) {
            if (!Object.is(actual, expected)) return;
            return origNotStrictEqual.call(this, sanitizeForDiff(actual), sanitizeForDiff(expected), message);
        };
    }
    if (typeof origEqual === 'function') {
        mod.equal = function equal(actual, expected, message) {
            if (strictMode ? Object.is(actual, expected) : actual == expected) return; // eslint-disable-line eqeqeq
            return failStrict(origEqual, actual, expected, message);
        };
    }
    if (typeof origNotEqual === 'function') {
        mod.notEqual = function notEqual(actual, expected, message) {
            if (strictMode ? !Object.is(actual, expected) : actual != expected) return; // eslint-disable-line eqeqeq
            return origNotEqual.call(this, sanitizeForDiff(actual), sanitizeForDiff(expected), message);
        };
    }
    if (typeof origDeepStrictEqual === 'function') {
        mod.deepStrictEqual = function deepStrictEqual(actual, expected, message) {
            if (util.isDeepStrictEqual(actual, expected)) return;
            let sActual = sanitizeForDiff(actual);
            let sExpected = sanitizeForDiff(expected);
            if (util.isDeepStrictEqual(sActual, sExpected)) {
                sActual = { actual: sActual, note: 'distinct DOM/React object references' };
                sExpected = { expected: sExpected };
            }
            return origDeepStrictEqual.call(this, sActual, sExpected, message);
        };
    }
    if (typeof origNotDeepStrictEqual === 'function') {
        mod.notDeepStrictEqual = function notDeepStrictEqual(actual, expected, message) {
            if (!util.isDeepStrictEqual(actual, expected)) return;
            return origNotDeepStrictEqual.call(this, sanitizeForDiff(actual), sanitizeForDiff(expected), message);
        };
    }
    if (strictMode && typeof origDeepEqual === 'function') {
        mod.deepEqual = function deepEqual(actual, expected, message) {
            if (util.isDeepStrictEqual(actual, expected)) return;
            let sActual = sanitizeForDiff(actual);
            let sExpected = sanitizeForDiff(expected);
            if (util.isDeepStrictEqual(sActual, sExpected)) {
                sActual = { actual: sActual, note: 'distinct DOM/React object references' };
                sExpected = { expected: sExpected };
            }
            return origDeepEqual.call(this, sActual, sExpected, message);
        };
    }
    if (strictMode && typeof origNotDeepEqual === 'function') {
        mod.notDeepEqual = function notDeepEqual(actual, expected, message) {
            if (!util.isDeepStrictEqual(actual, expected)) return;
            return origNotDeepEqual.call(this, sanitizeForDiff(actual), sanitizeForDiff(expected), message);
        };
    }
}

patchAssertModule(assertStrict, true);
patchAssertModule(assert, false);
if (assert.strict && assert.strict !== assertStrict) {
    patchAssertModule(assert.strict, true);
}

// Track JSDOM windows created inside individual tests so forgotten windows are always closed on test exit.
const activeTestWindowStack = [];

try {
    const jsdomPkg = require('jsdom');
    const OrigJSDOM = jsdomPkg.JSDOM;
    if (typeof OrigJSDOM === 'function' && !OrigJSDOM.__oyisoGuardPatched) {
        class GuardedJSDOM extends OrigJSDOM {
            constructor(...args) {
                super(...args);
                const bucket = activeTestWindowStack[activeTestWindowStack.length - 1];
                const win = this.window;
                if (bucket && win && typeof win.close === 'function') {
                    bucket.add(win);
                    const origClose = win.close.bind(win);
                    let closed = false;
                    win.close = function guardedClose() {
                        if (closed) return;
                        closed = true;
                        bucket.delete(win);
                        return origClose();
                    };
                }
            }
        }
        Object.defineProperty(GuardedJSDOM, '__oyisoGuardPatched', { value: true });
        jsdomPkg.JSDOM = GuardedJSDOM;
    }
} catch {
    // Tests that do not use jsdom do not require it.
}

let afterPatched = false;
const isTestWorker = Boolean(
    process.env.NODE_TEST_CONTEXT
    || (!process.execArgv.includes('--test') && typeof process.argv[1] === 'string' && /\.test\.[cm]?js$/i.test(process.argv[1]))
);

if (isTestWorker) {
    const nodeTest = require('node:test');
    nodeTest.beforeEach(t => {
        activeTestWindowStack.push(new Set());
        if (afterPatched || !t) return;
        afterPatched = true;
        const proto = Object.getPrototypeOf(t);
        if (proto && typeof proto.after === 'function' && !proto.after.__oyisoGuardPatched) {
            const origAfter = proto.after;
            proto.after = function guardedAfterRegister(fn, options) {
                let ref = fn;
                return origAfter.call(this, async function guardedAfterRun(...args) {
                    const target = ref;
                    ref = null;
                    if (target) return await target.apply(this, args);
                }, options);
            };
            Object.defineProperty(proto.after, '__oyisoGuardPatched', { value: true });
        }
    });

    nodeTest.afterEach(() => {
        const bucket = activeTestWindowStack.pop();
        if (!bucket || !bucket.size) return;
        for (const win of Array.from(bucket)) {
            bucket.delete(win);
            try {
                win.close();
            } catch {
                // Ignore already-closed windows.
            }
        }
    });
}
