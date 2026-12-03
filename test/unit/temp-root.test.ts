import { basename } from "path"
import { tmpdir } from "os"
import { describe, expect, it } from "vitest"

// The runs once left thousands of temp dirs in the system's (see ../temp-root.ts)
describe("test temp files", () => {
  it("land under a temp root of the run's own, which the run removes", () => {
    expect(basename(tmpdir())).toMatch(/^envos-app-tests-/)
  })
})
