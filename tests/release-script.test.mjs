import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import test from "node:test";

const releaseScript = readFileSync(new URL("../release.sh", import.meta.url), "utf8");
const releaseScriptMode = statSync(new URL("../release.sh", import.meta.url)).mode;

test("release script is directly executable as documented", { skip: process.platform === "win32" }, () => {
  assert.notEqual(releaseScriptMode & 0o111, 0);
});

test("release script publishes the versioned ZIP as a GitHub Release asset", () => {
  assert.match(releaseScript, /tag="\$\(git describe --tags --exact-match HEAD\)"/);
  assert.match(releaseScript, /zip_path="release\/ai-subtitle-translator-\$\{tag\}\.zip"/);
  assert.match(releaseScript, /gh release view "\$tag"/);
  assert.match(releaseScript, /gh release upload "\$tag" "\$zip_path" --clobber/);
  // Releases are titled "AST v0.2.0", both new ones and ones re-uploaded to.
  assert.match(releaseScript, /title="AST \$\{tag\}"/);
  assert.match(releaseScript, /gh release edit "\$tag" --title "\$title"/);
  assert.match(releaseScript, /gh release create "\$tag" "\$zip_path" --title "\$title" --generate-notes/);
});

test("release packaging leaves out dot files and folders such as local tool state", () => {
  const packager = readFileSync(new URL("../scripts/release.mjs", import.meta.url), "utf8");
  assert.match(packager, /function isHiddenPath\(relativePath\) \{\s*return toZipPath\(relativePath\)\.split\("\/"\)\.some\(\(segment\) => segment\.startsWith\("\."\)\);/);
  assert.match(packager, /\(await listFiles\(sourceDir\)\)\.filter\(\(file\) => !isHiddenPath\(relative\(sourceDir, file\)\)\)/);
  assert.match(packager, /return isHiddenPath\(file\)\s*\|\| firstSegment === "docs"/);
});

test("release script uses hand-written notes from release-notes/<tag>.md when they exist", () => {
  assert.match(releaseScript, /notes_file="release-notes\/\$\{tag\}\.md"/);
  assert.match(releaseScript, /gh release create "\$tag" "\$zip_path" --title "\$title" --notes-file "\$notes_file"/);
  assert.match(releaseScript, /gh release edit "\$tag" --title "\$title" --notes-file "\$notes_file"/);
});
