import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

for (const format of ["commonjs", "module"]) {
  test(`${format} forwards generated location data to the reader`, () => {
    const viewPath = new URL(
      `../node_modules/@epubjs-react-native/core/lib/${format}/View.js`,
      import.meta.url,
    );
    const view = readFileSync(viewPath, "utf8");

    assert.match(
      view,
      /onLocationsReady\(epubKey,\s*parsedEvent\.locations,\s*totalLocations,\s*currentLocation,\s*progress\)/,
    );
  });
}
