import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const cli = fileURLToPath(new URL('./autobuild.mjs', import.meta.url))

const testEnvironment = {
  ...process.env,
  TAURI_SIGNING_PRIVATE_KEY: undefined,
  TAURI_SIGNING_PRIVATE_KEY_PASSWORD: undefined,
  TAURI_SIGNING_PRIVATE_KEY_PATH: undefined,
}

function run(args, env, cwd, nodeOptions = []) {
  return execFileSync(process.execPath, [...nodeOptions, cli, ...args], {
    env: { ...testEnvironment, ...env },
    cwd,
    encoding: 'utf8',
    stdio: 'pipe',
  }).trim()
}

test('same-day runs, reruns and the next year use increasing numeric installer versions', () => {
  const version = (runNumber, attempt, date = '2026-12-31') => {
    const clock = `import { mock } from 'node:test'; mock.timers.enable({ apis: ['Date'], now: Date.parse('${date}') })`
    return run(
      ['version'],
      { GITHUB_RUN_NUMBER: runNumber, GITHUB_RUN_ATTEMPT: attempt },
      undefined,
      ['--import', `data:text/javascript,${encodeURIComponent(clock)}`],
    )
  }
  assert.equal(version('998', '1'), '2.6.63873')
  assert.equal(version('998', '2'), '2.6.63874')
  assert.equal(version('999', '1'), '2.6.63937')
  assert.equal(version('1000', '1', '2027-01-01'), '2.7.1')
  assert.throws(() => version('1000', '65'))
})

const tauri = fileURLToPath(import.meta.resolve('@tauri-apps/cli/tauri.js'))

function build(t, repository) {
  const cwd = mkdtempSync(join(tmpdir(), 'autobuild-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  mkdirSync(join(cwd, 'src-tauri'))
  for (const file of [
    'package.json',
    'src-tauri/Cargo.toml',
    'src-tauri/tauri.conf.json',
  ]) {
    cpSync(file, join(cwd, file))
  }
  execFileSync(
    process.execPath,
    [tauri, 'signer', 'generate', '--ci', '-w', 'test.key'],
    {
      cwd,
      stdio: 'ignore',
      env: testEnvironment,
    },
  )
  const read = (file) => readFileSync(join(cwd, file), 'utf8')
  const env = {
    GITHUB_RUN_NUMBER: '1000',
    GITHUB_RUN_ATTEMPT: '1',
    GITHUB_REPOSITORY: repository,
    GITHUB_REF: 'refs/heads/dev',
    TAURI_SIGNING_PUBLIC_KEY: read('test.key.pub').trim(),
  }
  return {
    cwd,
    env,
    read,
    invoke: (command, ...args) => run([command, ...args], env, cwd),
  }
}

test('each build embeds only its own update channel and public key', (t) => {
  for (const owner of ['alice', 'bob']) {
    const repository = `${owner}/test`
    const { invoke, read, env } = build(t, repository)
    invoke('configure')
    const config = JSON.parse(read('src-tauri/tauri.conf.json'))
    assert.deepEqual(config.plugins.updater, {
      pubkey: env.TAURI_SIGNING_PUBLIC_KEY,
      endpoints: [
        `https://raw.githubusercontent.com/${repository}/refs/heads/autobuild-updates/latest.json`,
      ],
    })
    assert.equal(config.plugins.autobuild.repository, repository)
    assert.equal(config.version, '2.7.1')
    assert.equal(JSON.parse(read('package.json')).version, '2.7.1')
    assert.match(read('src-tauri/Cargo.toml'), /^version = "2\.7\.1"$/m)
    assert.ok(!JSON.stringify(config).includes(read('test.key').trim()))
  }
})

test('a secret passed in place of a public key cannot enter build files or diagnostics', (t) => {
  const { env, read, invoke } = build(t, 'alice/test')
  const secret = read('test.key').trim()
  const publicKey = env.TAURI_SIGNING_PUBLIC_KEY
  env.TAURI_SIGNING_PUBLIC_KEY = secret
  assert.throws(
    () => invoke('configure'),
    (error) => !String(error).includes(secret),
  )
  env.TAURI_SIGNING_PUBLIC_KEY = `${publicKey}=${secret}`
  assert.throws(
    () => invoke('configure'),
    (error) => !String(error).includes(secret),
  )
  assert.ok(!read('src-tauri/tauri.conf.json').includes(secret))
})

const matrix = {
  'x86_64-pc-windows-msvc': ['nsis/Clash Verge_2.7.1_x64-setup.exe'],
  'aarch64-pc-windows-msvc': ['nsis/Clash Verge_2.7.1_arm64-setup.exe'],
  'aarch64-apple-darwin': [
    'dmg/Clash Verge_2.7.1_aarch64.dmg',
    'dmg/Clash Verge_2.7.1_aarch64.app.tar.gz',
  ],
  'x86_64-apple-darwin': [
    'dmg/Clash Verge_2.7.1_x64.dmg',
    'dmg/Clash Verge_2.7.1_x64.app.tar.gz',
  ],
  'x86_64-unknown-linux-gnu': [
    'deb/Clash Verge_2.7.1_amd64.deb',
    'rpm/Clash Verge-2.7.1-1.x86_64.rpm',
  ],
  'aarch64-unknown-linux-gnu': [
    'deb/Clash Verge_2.7.1_arm64.deb',
    'rpm/Clash Verge-2.7.1-1.aarch64.rpm',
  ],
  'armv7-unknown-linux-gnueabihf': [
    'deb/Clash Verge_2.7.1_armhf.deb',
    'rpm/Clash Verge-2.7.1-1.armhfp.rpm',
  ],
}

function bundle(cwd, target, files) {
  for (const file of files) {
    const dir = join(cwd, 'target', target, 'release/bundle')
    mkdirSync(join(dir, file.split('/')[0]), { recursive: true })
    writeFileSync(join(dir, file), file)
  }
}

test('collects the verified macOS archive and the matching first-install DMG', (t) => {
  const { cwd, invoke, read } = build(t, 'alice/test')
  const target = 'aarch64-apple-darwin'
  invoke('configure')
  bundle(cwd, target, matrix[target])
  invoke('collect', target)
  assert.equal(
    read(`staging/${target}/clash-2.7.1-arm64.dmg`),
    matrix[target][0],
  )
  assert.equal(
    read(`staging/${target}/clash-2.7.1-arm64.app.tar.gz`),
    matrix[target][1],
  )
})

test('two bundles for the same architecture and format abort collection', (t) => {
  const { cwd, invoke } = build(t, 'alice/test')
  const target = 'aarch64-apple-darwin'
  invoke('configure')
  bundle(cwd, target, [...matrix[target], 'dmg/Duplicate_2.7.1_aarch64.dmg'])
  assert.throws(() => invoke('collect', target), /Expected exactly one/)
})

function stageAll(t) {
  const buildDir = build(t, 'alice/test')
  const { cwd, invoke } = buildDir
  invoke('configure')
  for (const [target, files] of Object.entries(matrix)) {
    bundle(cwd, target, files)
    invoke('collect', target)
  }
  return buildDir
}

function sign({ cwd, read, env }) {
  return run(
    ['sign'],
    {
      ...env,
      TAURI_SIGNING_PRIVATE_KEY: read('test.key').trim(),
      TAURI_SIGNING_PRIVATE_KEY_PASSWORD: '',
    },
    cwd,
  )
}

const expected = {
  'windows-aarch64-nsis': 'arm64-setup.exe',
  'windows-x86_64-nsis': 'x64-setup.exe',
  'darwin-aarch64-app': 'arm64.app.tar.gz',
  'darwin-x86_64-app': 'x64.app.tar.gz',
  'linux-x86_64-deb': 'x64.deb',
  'linux-x86_64-rpm': 'x64.rpm',
  'linux-aarch64-deb': 'arm64.deb',
  'linux-aarch64-rpm': 'arm64.rpm',
  'linux-armv7-deb': 'armv7.deb',
  'linux-armv7-rpm': 'armv7.rpm',
}

test('publishing input includes exactly ten signed updater targets and two DMGs', (t) => {
  const release = stageAll(t)
  const { read, invoke } = release
  assert.ok(!sign(release).includes(read('test.key').trim()))
  invoke('manifest')
  const manifest = JSON.parse(read('latest.json'))
  assert.equal(manifest.repository, 'alice/test')
  assert.equal(manifest.version, '2.7.1')
  assert.deepEqual(
    Object.keys(manifest.platforms).sort(),
    Object.keys(expected).sort(),
  )
  for (const [platform, suffix] of Object.entries(expected)) {
    const name = `clash-2.7.1-${suffix}`
    const { signature, url } = manifest.platforms[platform]
    assert.equal(
      url,
      `https://github.com/alice/test/releases/download/autobuild-2.7.1/${name}`,
    )
    assert.equal(signature, read(`release-assets/${name}.sig`).trim())
    assert.ok(
      Buffer.from(signature, 'base64').toString().includes(`\tfile:${name}`),
    )
  }
  for (const label of ['arm64', 'x64']) {
    assert.ok(read(`release-assets/clash-2.7.1-${label}.dmg`).endsWith('.dmg'))
  }
})

test('no manifest survives a missing package, signature, wrong key, modified or swapped signed package', (t) => {
  const release = stageAll(t)
  const { cwd, env, invoke } = release
  sign(release)
  const path = join(cwd, 'release-assets/clash-2.7.1-arm64.deb')
  const sig = `${path}.sig`
  const original = readFileSync(path)
  const signature = readFileSync(sig)
  const expectBlocked = () => {
    assert.throws(() => invoke('manifest'))
    assert.ok(!existsSync(join(cwd, 'latest.json')))
  }
  rmSync(sig)
  expectBlocked()
  writeFileSync(sig, 'not-a-signature')
  expectBlocked()
  writeFileSync(sig, signature)
  rmSync(path)
  expectBlocked()
  writeFileSync(path, 'altered')
  expectBlocked()
  const other = join(cwd, 'release-assets/clash-2.7.1-x64.deb')
  cpSync(other, path)
  cpSync(`${other}.sig`, sig)
  expectBlocked()
  writeFileSync(path, original)
  writeFileSync(sig, signature)
  env.TAURI_SIGNING_PUBLIC_KEY = build(
    t,
    'bob/test',
  ).env.TAURI_SIGNING_PUBLIC_KEY
  expectBlocked()
})

test('a non-dev run is refused before trying to access any signing credentials', (t) => {
  const { invoke, env } = build(t, 'alice/test')
  env.GITHUB_REF = 'refs/heads/main'
  assert.throws(() => invoke('sign'), /requires refs\/heads\/dev/)
})

test('the signer rejects bundles from another fork or changed since collection', (t) => {
  const release = stageAll(t)
  release.env.GITHUB_REPOSITORY = 'bob/test'
  assert.throws(() => sign(release), /mismatch/)
  release.env.GITHUB_REPOSITORY = 'alice/test'
  writeFileSync(
    join(
      release.cwd,
      'staging/x86_64-pc-windows-msvc/clash-2.7.1-x64-setup.exe',
    ),
    'substituted',
  )
  assert.throws(() => sign(release), /mismatch/)
})

test('the channel and all platform entries travel in a single signed manifest', (t) => {
  const release = stageAll(t)
  const { env, invoke, read } = release
  sign(release)
  env.GITHUB_REPOSITORY = 'bob/test'
  assert.throws(() => invoke('manifest'), /mismatch/)
  env.GITHUB_REPOSITORY = 'alice/test'
  invoke('manifest')
  const { manifestSignature, ...payload } = JSON.parse(read('latest.json'))
  assert.ok(
    Buffer.from(manifestSignature, 'base64')
      .toString()
      .includes('\tfile:manifest.json'),
  )
  assert.equal(manifestSignature, read('staging/manifest.json.sig').trim())
  assert.equal(read('staging/manifest.json'), JSON.stringify(payload))
  assert.deepEqual(Object.keys(payload), ['platforms', 'repository', 'version'])
  assert.deepEqual(Object.keys(payload.platforms), Object.keys(expected).sort())
  assert.deepEqual(Object.keys(payload.platforms['linux-armv7-rpm']), [
    'signature',
    'url',
  ])
})
