const { test } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');

let leakedWindow = null;

test('test-guard preload patches assert, JSDOM, and t.after without OOM on React-like DOM failures', t => {
    assert.equal(Boolean(assert.__oyisoGuardPatched), true, 'assert/strict is guarded');
    assert.equal(Boolean(JSDOM.__oyisoGuardPatched), true, 'JSDOM constructor is guarded');

    const dom = new JSDOM('<!doctype html><html><body><button id="a" class="btn primary">A</button><button id="b" class="btn primary">B</button></body></html>');
    leakedWindow = dom.window; // Intentionally NOT calling dom.window.close() to verify auto-close in afterEach.

    const btnA = dom.window.document.getElementById('a');
    const btnB = dom.window.document.getElementById('b');
    // Simulate React Fiber cyclic own enumerable property that explodes Node 24 util.inspect.
    const fiber = { tag: 5, stateNode: btnA, memoizedProps: { children: [btnA, btnB] } };
    fiber.return = fiber;
    fiber.alternate = { ...fiber, alternate: fiber };
    btnA.__reactFiber$test = fiber;
    btnB.__reactFiber$test = fiber;

    assert.throws(
        () => assert.equal(btnA, null),
        err => err instanceof assert.AssertionError && /\[DOM <button#a\.btn\.primary>\]/.test(err.message),
        'summarizes DOM element instead of expanding React Fiber graph'
    );

    // Two distinct elements with identical summary must still fail assert.equal.
    btnA.removeAttribute('id');
    btnB.removeAttribute('id');
    assert.throws(
        () => assert.equal(btnA, btnB),
        err => err instanceof assert.AssertionError && /actual instance/.test(err.message),
        'distinct DOM nodes with identical summary still throw AssertionError'
    );

    let afterRan = false;
    t.after(() => { afterRan = true; });
    assert.equal(afterRan, false);
});

test('test-guard auto-closes forgotten JSDOM windows after previous test ends', () => {
    assert.ok(leakedWindow, 'previous test created a JSDOM window');
    // JSDOM sets _globalProxy / clears timers & marks closed when window.close() runs.
    let threwOrEmpty = false;
    try {
        // After window.close(), creating a timer is ignored and document is detached/closed.
        const id = leakedWindow.setTimeout(() => {}, 1000);
        threwOrEmpty = id === undefined || id === 0 || leakedWindow._closed === true;
    } catch {
        threwOrEmpty = true;
    }
    assert.equal(threwOrEmpty, true, 'forgotten JSDOM window was automatically closed by test-guard');
    leakedWindow = null;
});
