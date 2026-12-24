// scratch: the real notarized helper, judged by today's command and by --deep. Runs none of its code.
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { zstdDecompressSync } from 'node:zlib'
const dir = mkdtempSync(join(process.env.RUNNER_TEMP, 'real-'))
const asset = `orca-daemon-runtime-darwin-${process.arch}.zst`
const base =
  'https://github.com/stablyai/orca-adhoc/releases/download/v1.4.322-adhoc.20261224101229'
const get = async (n) => Buffer.from(await (await fetch(`${base}/${n}`)).arrayBuffer())
const zst = await get(asset)
const sums = String(await get(`${asset}.sha256`))
if (!sums.includes(createHash('sha256').update(zst).digest('hex'))) {
  throw new Error('checksum')
}
writeFileSync(join(dir, 'a.tar'), zstdDecompressSync(zst))
const fresh = (name) => {
  mkdirSync(join(dir, name))
  execFileSync('/usr/bin/tar', ['-xf', join(dir, 'a.tar'), '-C', join(dir, name)])
  return join(dir, name, 'Orca Agents.app')
}
const req =
  '=(identifier "com.stablyai.orca" and anchor apple generic and certificate leaf[subject.OU] = "6CX3WHS9HZ") and notarized'
const judge = (bundle, deep) => {
  const t = performance.now()
  const r = spawnSync(
    '/usr/bin/codesign',
    ['--verify', ...(deep ? ['--deep'] : []), '--strict', '-R', req, bundle],
    { encoding: 'utf8' }
  )
  return {
    ok: r.status === 0,
    ms: Math.round(performance.now() - t),
    err: r.stderr
      .trim()
      .split('\n')
      .map((l) => l.replaceAll(dir, ''))
      .join(' | ')
  }
}
const show = (name, bundle) => {
  for (const deep of [false, true]) {
    const r = judge(bundle, deep)
    console.log(
      `[real] ${name} ${deep ? '--deep' : 'today '}: ${r.ok ? 'ACCEPTED' : 'refused'} ${r.err}`
    )
  }
}
show('good', fresh('good'))
for (const n of ['orca-terminal-host', 'orca-process-query']) {
  const m = fresh(`mod-${n}`)
  const f = join(m, 'Contents/MacOS', n)
  const b = readFileSync(f)
  b[b.length >> 1] ^= 0xff
  writeFileSync(f, b)
  show(`modified ${n}`, m)
  const p = fresh(`rep-${n}`)
  const g = join(p, 'Contents/MacOS', n)
  cpSync('/usr/bin/true', g)
  execFileSync('/usr/bin/codesign', ['--force', '--sign', '-', g], { stdio: 'ignore' })
  show(`replaced ${n}`, p)
}
// A new copy each time: the app always checks files it has just unpacked.
const times = { today: [], deep: [] }
for (let i = 0; i < 12; i++) {
  for (const deep of i % 2 ? [true, false] : [false, true]) {
    const r = judge(fresh(`t${i}${deep}`), deep)
    if (!r.ok) {
      throw new Error(r.err)
    }
    times[deep ? 'deep' : 'today'].push(r.ms)
  }
}
for (const [k, v] of Object.entries(times)) {
  console.log(`[real] time ${k}: median ${[...v].sort((a, b) => a - b)[6]} ms, all ${v.join(' ')}`)
}
