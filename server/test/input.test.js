import test from "node:test";
import assert from "node:assert/strict";
import { meetingCode } from "../../client/src/utils.js";
test("meeting codes and only same-origin invitation paths", () => {
  const parse = (value) => meetingCode(value, "https://meet.test");
  for (const v of [
    " ABC-DEF-GHI ",
    "https://meet.test/meeting/abc-def-ghi/",
    "https://meet.test/meeting/ABC-DEF-GHI?x=1",
  ])
    assert.equal(parse(v), "abc-def-ghi");
  for (const v of [
    "abc",
    "javascript:alert(1)",
    "//evil.test/meeting/abc-def-ghi",
    "https://meet.test.evil/meeting/abc-def-ghi",
    "https://n@meet.test/meeting/abc-def-ghi",
    "https://meet.test/dashboard",
    "https://meet.test/meeting/abc-def-ghi/extra",
  ])
    assert.equal(parse(v), "");
});
