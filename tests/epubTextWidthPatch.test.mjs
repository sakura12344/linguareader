import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const bundles = ["commonjs", "module"].map((format) => {
  const bundlePath = new URL(
    `../node_modules/@epubjs-react-native/core/lib/${format}/epubjs.js`,
    import.meta.url,
  );
  const bundle = readFileSync(bundlePath, "utf8");
  const methodStart = bundle.indexOf("        textWidth() {");
  const methodEnd = bundle.indexOf("\n        textHeight() {", methodStart);

  assert.notEqual(methodStart, -1, `${format} epub.js textWidth method exists`);
  assert.notEqual(
    methodEnd,
    -1,
    `${format} epub.js textWidth method ends before textHeight`,
  );

  const methodSource = bundle.slice(methodStart, methodEnd);
  return {
    format,
    textWidth: new Function(
      "s",
      `return ({ ${methodSource} }).textWidth;`,
    )({
      borders: () => ({ width: 36 }),
    }),
  };
});

function createRect(left, right, top = 0, bottom = 20) {
  return {
    left,
    right,
    top,
    bottom,
    width: right - left,
    height: bottom - top,
  };
}

function measure(textWidth, { fullRects, positionedElements = [] }) {
  const bodyRect = createRect(0, 450, 0, 646);
  const body = {
    clientWidth: 450,
    offsetWidth: 450,
    textContent: "",
    getBoundingClientRect: () => bodyRect,
    querySelectorAll: () => positionedElements,
  };

  const document = {
    body,
    createRange() {
      return {
        target: null,
        selectNodeContents(target) {
          this.target = target;
        },
        getBoundingClientRect() {
          const rects = this.target === body ? fullRects : this.target.rects;
          const left = Math.min(...rects.map((rect) => rect.left));
          const right = Math.max(...rects.map((rect) => rect.right));
          const top = Math.min(...rects.map((rect) => rect.top));
          const bottom = Math.max(...rects.map((rect) => rect.bottom));
          return createRect(left, right, top, bottom);
        },
        getClientRects() {
          return this.target === body ? fullRects : this.target.rects;
        },
      };
    },
  };

  const context = {
    document,
    window: {
      getComputedStyle: (element) => ({ position: element.position }),
    },
    content: body,
  };

  return textWidth.call(context);
}

for (const { format, textWidth } of bundles) {
  test(`${format} ignores far-off absolute text in chapter width`, () => {
    const hiddenHeading = {
      position: "absolute",
      textContent: "Imprint",
      getBoundingClientRect: () => createRect(-26973, -26876.7, 155, 155),
      rects: [createRect(-26973, -26876.7, 139, 170.5)],
    };

    assert.equal(
      measure(textWidth, {
        fullRects: [
          ...hiddenHeading.rects,
          createRect(18, 432, 20, 40),
          createRect(486, 882, 20, 40),
        ],
        positionedElements: [hiddenHeading],
      }),
      900,
    );
  });

  test(`${format} keeps absolute text positioned within content range`, () => {
    const positionedNote = {
      position: "absolute",
      textContent: "Note",
      getBoundingClientRect: () => createRect(50, 100, 50, 70),
      rects: [createRect(50, 100, 50, 70)],
    };

    assert.equal(
      measure(textWidth, {
        fullRects: [createRect(18, 432, 20, 40), ...positionedNote.rects],
        positionedElements: [positionedNote],
      }),
      450,
    );
  });

  test(`${format} keeps normal text spread across distant columns`, () => {
    assert.equal(
      measure(textWidth, {
        fullRects: [
          createRect(18, 432, 20, 40),
          createRect(21618, 22032, 20, 40),
        ],
      }),
      22050,
    );
  });

  test(`${format} keeps ordinary negative-coordinate content`, () => {
    assert.equal(
      measure(textWidth, {
        fullRects: [createRect(-30, 414, 20, 40)],
      }),
      480,
    );
  });

  test(`${format} keeps extreme negative coordinates outside positioned text`, () => {
    const relativeContent = {
      position: "relative",
      textContent: "Offset content",
      getBoundingClientRect: () => createRect(-3000, -2800, 20, 40),
      rects: [createRect(-3000, -2800, 20, 40)],
    };

    assert.equal(
      measure(textWidth, {
        fullRects: [...relativeContent.rects, createRect(18, 432, 20, 40)],
        positionedElements: [relativeContent],
      }),
      3468,
    );
  });

  test(`${format} does not discard an absolute image without text`, () => {
    const image = {
      position: "absolute",
      textContent: "",
      getBoundingClientRect: () => createRect(-3000, -2800, 20, 220),
      rects: [createRect(-3000, -2800, 20, 220)],
    };

    assert.equal(
      measure(textWidth, {
        fullRects: [...image.rects, createRect(18, 432, 20, 40)],
        positionedElements: [image],
      }),
      3468,
    );
  });
}
