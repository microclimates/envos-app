import { mkdtempSync, rmSync } from "fs"
import { tmpdir } from "os"
import { join } from "path"

// Global setup: the run's temp files all land under one root (the test workers inherit TMPDIR, and os.tmpdir() reads
// it on every call), removed when the run ends. A test that makes a temp dir needn't clean it up, and a skipped or
// failed one can't leave it behind.
export default function setup(): () => void {
  const systemTmp = tmpdir()
  const root = mkdtempSync(join(systemTmp, "envos-app-tests-"))
  process.env.TMPDIR = root
  return () => {
    process.env.TMPDIR = systemTmp
    rmSync(root, { recursive: true, force: true })
  }
}
