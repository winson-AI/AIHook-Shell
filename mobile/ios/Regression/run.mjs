// Run from the repository after npm ci. Never advertises or calls a real agent.
import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createNearby } from '../../../server/nearby.mjs'

const scratch = await mkdtemp(join(tmpdir(), 'aihook-swift-'))
const binary = join(scratch, 'Loopback')
const hub = createNearby(
  { askAgent: async ({ text }) => 'echo-' + text },
  { address: '127.0.0.1', advertise: false }
)
try {
  execFileSync('xcrun', [
    'swiftc', '-D', 'LOCAL_REGRESSION', 'AIHook/Protocol.swift',
    'AIHook/Socket.swift', 'AIHook/Capture.swift', 'Regression/Loopback.swift', '-o', binary
  ], { cwd: join(import.meta.dirname, '..'), stdio: 'inherit' })
  const { url } = await hub.start({ agent: { id: 'echo-fixture', name: 'Echo' } })
  const processUnderTest = spawn(binary, { stdio: ['pipe', 'inherit', 'inherit'], timeout: 35000 })
  processUnderTest.stdin.end(url + '\n')
  const [status] = await once(processUnderTest, 'exit')
  if (status !== 0) throw Error('Loopback regression failed')
} finally {
  await hub.stop()
  await rm(scratch, { recursive: true, force: true })
}
