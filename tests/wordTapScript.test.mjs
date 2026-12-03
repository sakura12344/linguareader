import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const source = readFileSync(
  new URL('../src/features/reader/wordTapScript.ts', import.meta.url),
  'utf8',
);
const scriptMatch = source.match(/export const WORD_TAP_INJECTION_SCRIPT = `([\s\S]*)`;\s*$/);
assert.ok(scriptMatch, 'word tap injection script exists');
const script = new Function(`return \`${scriptMatch[1]}\`;`)();

function createReader(text) {
  const paragraph = {
    textContent: text,
    closest: () => paragraph,
    contains: (node) => node === paragraph || node === textNode,
  };
  const textNode = { nodeType: 3, nodeValue: text, parentElement: paragraph };
  paragraph.textNode = textNode;
  const listeners = new Map();
  const messages = [];
  let hasSelection = false;

  function createRange() {
    return {
      startContainer: null,
      startOffset: 0,
      endContainer: null,
      endOffset: 0,
      selectNodeContents(root) {
        this.startContainer = root.textNode;
        this.startOffset = 0;
        this.endContainer = root.textNode;
        this.endOffset = text.length;
      },
      setStart(node, offset) {
        this.startContainer = node;
        this.startOffset = offset;
      },
      setEnd(node, offset) {
        this.endContainer = node;
        this.endOffset = offset;
      },
      collapse() {
        this.endContainer = this.startContainer;
        this.endOffset = this.startOffset;
      },
      toString() {
        return text.slice(this.startOffset, this.endOffset);
      },
      getClientRects() {
        if (this.endOffset - this.startOffset !== 1) return [];
        const left = 10 + this.startOffset * 10;
        return [{ left, right: left + 10, top: 0, bottom: 20 }];
      },
    };
  }

  const document = {
    body: {},
    defaultView: { NodeFilter: { SHOW_TEXT: 4 } },
    addEventListener(type, listener) {
      listeners.set(type, listener);
    },
    createRange,
    createTreeWalker() {
      let visited = false;
      return {
        nextNode() {
          if (visited) return null;
          visited = true;
          return textNode;
        },
      };
    },
    getSelection: () => ({ isCollapsed: !hasSelection }),
    caretRangeFromPoint(x, y) {
      const characterIndex = Math.floor((x - 10) / 10);
      if (y < 0 || y >= 20 || characterIndex < 0 || characterIndex >= text.length) return null;
      const range = createRange();
      range.setStart(textNode, characterIndex + 1);
      range.collapse(true);
      return range;
    },
  };

  const contents = { document, section: { href: 'chapter.xhtml' } };
  contents.cfiFromRange = (range) => `cfi-${range.startOffset}-${range.endOffset}`;
  const rendition = {
    getContents: () => [contents],
    on() {},
  };
  const window = {
    ReactNativeWebView: {
      postMessage(message) {
        messages.push(JSON.parse(message));
      },
    },
  };
  runInNewContext(script, { window, document, rendition, console, Date });

  function dispatch(type, x, y = 10) {
    const event = {
      type,
      clientX: x,
      clientY: y,
      changedTouches: type.startsWith('touch')
        ? [{ clientX: x, clientY: y }]
        : undefined,
      prevented: false,
      stopped: false,
      preventDefault() {
        this.prevented = true;
      },
      stopPropagation() {
        this.stopped = true;
      },
    };
    listeners.get(type)(event);
    return event;
  }

  return {
    messages,
    dispatch,
    selectText() {
      hasSelection = true;
    },
  };
}

test('only dispatches a lookup when a point hits a word character', () => {
  const reader = createReader('hello world');

  reader.dispatch('click', 25);
  reader.dispatch('click', 85);
  assert.deepEqual(reader.messages.map(({ word }) => word), ['hello', 'world']);
  assert.deepEqual(reader.messages.map(({ wordOffset }) => wordOffset), [1, 7]);
});

test('ignores whitespace, paragraph edges, images, and an active text selection', () => {
  const reader = createReader('hello world');

  reader.dispatch('click', 65);
  reader.dispatch('click', 5);
  reader.dispatch('click', 130);
  reader.selectText();
  reader.dispatch('click', 25);

  assert.equal(reader.messages.length, 0);
});

test('does not consume a later click after an unhandled touch', () => {
  const reader = createReader('hello world');

  reader.dispatch('touchstart', 65);
  reader.dispatch('touchend', 65);
  const click = reader.dispatch('click', 65);

  assert.equal(reader.messages.length, 0);
  assert.equal(click.prevented, false);
  assert.equal(click.stopped, false);
});

test('suppresses the synthetic click after a handled touch without duplicate lookup', () => {
  const reader = createReader('hello world');

  reader.dispatch('touchstart', 25);
  reader.dispatch('touchend', 25);
  const click = reader.dispatch('click', 25);

  assert.equal(reader.messages.length, 1);
  assert.equal(reader.messages[0].word, 'hello');
  assert.equal(click.prevented, true);
  assert.equal(click.stopped, true);
});
