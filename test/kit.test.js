const test = require("node:test");
const assert = require("node:assert/strict");
const {
  createLog,
  applySettings,
  every,
  guard,
  createMenuBarItem,
} = require("../runtime/hs2-kit.js");

function spyConsole(t) {
  const calls = [];
  for (const level of ["debug", "info", "warn", "error"]) {
    t.mock.method(console, level, (...args) => calls.push([level, ...args]));
  }
  return calls;
}

test("createLog prefixes every message with the spoon's name", (t) => {
  const calls = spyConsole(t);
  const log = createLog("Demo");
  log.info("a");
  log.warn("b");
  log.error("c");
  log.debug("d");
  assert.deepEqual(calls, [
    ["info", "[Demo] a"],
    ["warn", "[Demo] b"],
    ["error", "[Demo] c"],
    ["debug", "[Demo] d"],
  ]);
});

test("createLog finds console at call time, so tests may mock it later", (t) => {
  const log = createLog("Demo");
  const calls = spyConsole(t);
  log.info("late");
  assert.deepEqual(calls, [["info", "[Demo] late"]]);
});

test("createLog gates debug on a function, read at each call", (t) => {
  const calls = spyConsole(t);
  let verbose = false;
  const log = createLog("Demo", { debug: () => verbose });
  log.debug("quiet");
  verbose = true;
  log.debug("loud");
  assert.deepEqual(calls, [["debug", "[Demo] loud"]]);
});

test("applySettings sets what it is given and returns the target", () => {
  const target = { a: 1, b: 2 };
  assert.equal(applySettings(target, ["a", "b"], { a: 5 }, "Demo"), target);
  assert.deepEqual(target, { a: 5, b: 2 });
});

test("applySettings rejects an unknown setting by name, changing nothing", () => {
  const target = { a: 1 };
  assert.throws(
    () => applySettings(target, ["a"], { a: 2, nope: 3 }, "Demo"),
    /Demo: unknown setting 'nope'/,
  );
  assert.deepEqual(target, { a: 1 });
});

test("applySettings does not accept inherited names", () => {
  assert.throws(
    () => applySettings({}, ["a"], { toString: 1 }, "Demo"),
    /unknown setting 'toString'/,
  );
});

function fakeTimers(t) {
  const timers = [];
  const before = globalThis.hs;
  globalThis.hs = {
    timer: {
      doEvery(interval, callback) {
        const timer = { interval, callback };
        timers.push(timer);
        return timer;
      },
    },
  };
  t.after(() => {
    globalThis.hs = before;
  });
  return timers;
}

test("every runs the function on a repeating timer and returns the timer", (t) => {
  const timers = fakeTimers(t);
  let runs = 0;
  const timer = every(
    5,
    () => runs++,
    () => {},
  );
  assert.equal(timer, timers[0]);
  assert.equal(timer.interval, 5);
  timer.callback();
  timer.callback();
  assert.equal(runs, 2);
});

test("every reports a throw and keeps the timer callback safe to call again", (t) => {
  const timers = fakeTimers(t);
  const errors = [];
  let runs = 0;
  every(
    1,
    () => {
      runs++;
      if (runs === 1) throw new Error("boom");
    },
    (error) => errors.push(error.message),
  );
  assert.doesNotThrow(() => timers[0].callback());
  timers[0].callback();
  assert.deepEqual(errors, ["boom"]);
  assert.equal(runs, 2);
});

test("guard calls the function with its arguments and returns its result", () => {
  const add = guard(
    (a, b) => a + b,
    () => assert.fail("no error expected"),
  );
  assert.equal(add(2, 3), 5);
});

test("guard passes a throw to onError and returns undefined", () => {
  const errors = [];
  const boom = guard(
    () => {
      throw new Error("boom");
    },
    (error) => errors.push(error.message),
  );
  assert.equal(boom(), undefined);
  assert.deepEqual(errors, ["boom"]);
});

function fakeMenubar(t) {
  const items = [];
  const before = globalThis.hs;
  globalThis.hs = {
    menubar: {
      create(hidden, autosaveName) {
        const item = {
          autosaveName,
          visible: !hidden,
          destroyed: false,
          show() {
            item.visible = true;
          },
          hide() {
            item.visible = false;
          },
          isVisible: () => item.visible,
          destroy() {
            item.destroyed = true;
          },
        };
        items.push(item);
        return item;
      },
    },
  };
  t.after(() => {
    globalThis.hs = before;
  });
  return items;
}

test("createMenuBarItem makes nothing until it is used", (t) => {
  const items = fakeMenubar(t);
  const menuItem = createMenuBarItem("Test");
  menuItem.hide();
  menuItem.destroy();
  assert.equal(items.length, 0);
});

test("createMenuBarItem names its item, also when it makes a new one", (t) => {
  const items = fakeMenubar(t);
  const menuItem = createMenuBarItem("MySpoon");
  menuItem.item();
  menuItem.destroy();
  menuItem.item();
  assert.deepEqual(
    items.map((item) => item.autosaveName),
    ["MySpoon", "MySpoon"],
  );
});

test("createMenuBarItem needs a name", () => {
  for (const missing of [undefined, "", () => {}])
    assert.throws(
      () => createMenuBarItem(missing),
      /autosave name is required/,
    );
});

test("createMenuBarItem makes one hidden item, set up once, and reuses it", (t) => {
  const items = fakeMenubar(t);
  let setups = 0;
  const menuItem = createMenuBarItem("Test", () => setups++);
  const item = menuItem.item();
  assert.equal(item.visible, false);
  assert.equal(menuItem.item(), item);
  menuItem.show();
  menuItem.hide();
  menuItem.show();
  assert.equal(items.length, 1);
  assert.equal(setups, 1);
  assert.equal(item.visible, true);
});

test("createMenuBarItem shows and hides its item, creating it on show", (t) => {
  const items = fakeMenubar(t);
  const menuItem = createMenuBarItem("Test");
  menuItem.show();
  assert.equal(items[0].visible, true);
  assert.equal(menuItem.visible, true);
  menuItem.hide();
  assert.equal(items[0].visible, false);
  assert.equal(menuItem.visible, false);
});

test("createMenuBarItem passes the new item to its setup", (t) => {
  const items = fakeMenubar(t);
  createMenuBarItem("Test", (item) => {
    item.title = "x";
  }).item();
  assert.equal(items[0].title, "x");
});

test("createMenuBarItem destroys its item, and makes a new one if used again", (t) => {
  const items = fakeMenubar(t);
  const menuItem = createMenuBarItem("Test");
  const first = menuItem.item();
  menuItem.destroy();
  assert.equal(first.destroyed, true);
  assert.equal(menuItem.visible, false);
  assert.notEqual(menuItem.item(), first);
  assert.equal(items.length, 2);
});
