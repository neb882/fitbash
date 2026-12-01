import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// The README is the repository's front page on GitHub. A picture it points at that isn't in the
// repository shows there as a broken image, and nothing else would notice.

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const readme = readFileSync(path.join(root, "README.md"), "utf8");
const pictures = [...readme.matchAll(/!\[([^\]]*)\]\(([^)\s]+)\)/g)].map(([, words, file]) => ({ words, file }));

test("every picture the README shows is in the repository, by a path GitHub can follow", () => {
  assert.ok(pictures.length >= 3, "the README shows the page: its first screen, an outfit made, and a phone");
  for (const { file } of pictures) {
    // A path inside the repository, so the picture also shows in a fork or a copy.
    assert.doesNotMatch(file, /^(https?:)?\/\//, file);
    assert.doesNotMatch(file, /^\//, file);
    assert.ok(existsSync(path.join(root, file)), `${file} is not in the repository`);
    assert.ok(statSync(path.join(root, file)).size > 10_000, `${file} is too small to be a screenshot`);
  }
});

test("every picture in the README says what it shows, for someone who cannot see it", () => {
  for (const { words, file } of pictures) assert.ok(words.trim().length >= 40, `${file} needs a description, has: "${words}"`);
});
