// Builds and packs the library, installs the tarball into a copy of each
// example, then checks the built examples in a real browser. Usage:
//
//   npm run verify                          every example
//   npm run verify -- loading ssr           only these
//   npm run verify -- --serve basic-usage   serve one to look at, until Ctrl-C
//
// Kept out of `npm test`, because release.yml publishes the dist/ it leaves
// behind: the examples have no lock files, so this installs and runs unpinned
// third-party code.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'

import { serveExample } from './serve-example.mjs'

const rootDir = path.resolve(import.meta.dirname, '..')
const examplesDir = path.join(rootDir, 'examples')
const concurrency = 6

// Aborted by Ctrl-C or SIGTERM. Everything started here is stopped and waited
// for before the working copies are removed. SIGINT, because Playwright shuts
// its workers down on that and not on SIGTERM.
const interruption = new AbortController()
const { signal } = interruption

const run = (command, args, { cwd = rootDir, env, quiet = false } = {}) =>
  new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      env: { ...process.env, ...env },
      killSignal: 'SIGINT',
      signal,
      stdio: quiet ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    })
    let output = ''
    child.stdout?.on('data', (chunk) => (output += chunk))
    child.stderr?.on('data', (chunk) => (output += chunk))
    child.on('error', (error) => {
      if (!signal.aborted) {
        reject(error)
      }
    })
    child.on('close', (code) => {
      if (code === 0) {
        resolve()
      } else {
        const failure = `"${command} ${args.join(' ')}" exited with ${code}`
        reject(new Error(`${failure}\n${output}`.trim()))
      }
    })
  })

const timed = async (label, task) => {
  const start = Date.now()
  await task()
  console.log(`${label}: ${((Date.now() - start) / 1000).toFixed(1)}s`)
}

const prepareExample = async (name, workDir, tarball) => {
  const exampleDir = path.join(workDir, 'examples', name)
  const leftovers = ['.next', 'dist', 'node_modules', 'package-lock.json']
  fs.cpSync(path.join(examplesDir, name), exampleDir, {
    filter: (source) => !leftovers.includes(path.basename(source)),
    recursive: true,
  })

  const manifestPath = path.join(exampleDir, 'package.json')
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  if (manifest.dependencies['react-svg'] !== 'latest') {
    throw new Error('its package.json has to depend on react-svg "latest"')
  }
  manifest.dependencies['react-svg'] = `file:${tarball}`
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2))

  const options = {
    cwd: exampleDir,
    env: { NEXT_TELEMETRY_DISABLED: '1' },
    quiet: true,
  }
  // Every example gets its own install rather than a shared, hoisted one, which
  // would hide a dependency that an example uses but does not declare. npm
  // doesn't read the root .npmrc from here, so the minimum release age has to be
  // passed explicitly. Keep it in step with .npmrc.
  await run(
    'npm',
    [
      'install',
      '--ignore-scripts',
      '--min-release-age=3',
      '--no-audit',
      '--no-fund',
    ],
    options,
  )
  await run('npm', ['run', 'build'], options)
  // Vite strips types without checking them.
  if (fs.existsSync(path.join(exampleDir, 'tsconfig.json'))) {
    await run('npx', ['--no-install', 'tsc', '--noEmit'], options)
  }
}

const prepareExamples = async (names, workDir, tarball) => {
  const failed = []
  const queue = [...names]
  const worker = async () => {
    for (let name = queue.shift(); name; name = queue.shift()) {
      try {
        await prepareExample(name, workDir, tarball)
        console.log(`  ${name}`)
      } catch (error) {
        signal.throwIfAborted()
        failed.push(name)
        // Removed so that the browser checks cover only what was built.
        fs.rmSync(path.join(workDir, 'examples', name), {
          force: true,
          recursive: true,
        })
        console.error(`  ${name} FAILED: ${error.message}`)
      }
    }
  }
  // Settled, so that an interruption waits for every install to stop.
  await Promise.allSettled(Array.from({ length: concurrency }, worker))
  signal.throwIfAborted()
  return failed
}

const serveUntilStopped = async (exampleDir) => {
  const { stop, url } = await serveExample(exampleDir)
  console.log(`\nServing at ${url} - Ctrl-C to stop`)
  if (!signal.aborted) {
    await once(signal, 'abort')
  }
  await stop()
}

const main = async () => {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { serve: { type: 'boolean' } },
  })
  const allNames = fs
    .readdirSync(examplesDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
  const names = positionals.length > 0 ? positionals : allNames
  const unknown = names.filter((name) => !allNames.includes(name))
  if (unknown.length > 0) {
    throw new Error(
      `No such example: ${unknown.join(', ')}. Choose from: ${allNames.join(', ')}`,
    )
  }
  if (values.serve && positionals.length !== 1) {
    throw new Error('--serve takes exactly one example')
  }

  // Outside the repository, so that an example cannot resolve a package from
  // the root node_modules. `realpath` because macOS's temporary directory is a
  // symlink, which Vite resolves in some places and not in others.
  const workDir = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), 'react-svg-verify-')),
  )
  process.on('exit', () =>
    fs.rmSync(workDir, { force: true, maxRetries: 5, recursive: true }),
  )
  process.on('SIGINT', () => interruption.abort())
  process.on('SIGTERM', () => interruption.abort())

  if (!values.serve) {
    // A screenshot left from an earlier run would pass for this one's.
    fs.rmSync(path.join(rootDir, 'verify-results'), {
      force: true,
      recursive: true,
    })
  }

  if (!fs.existsSync(path.join(rootDir, 'node_modules'))) {
    await run('npm', ['ci'])
  }
  await timed('Library built', () => run('npm', ['run', 'build']))
  await run('npm', ['pack', '--silent', '--pack-destination', workDir])
  const tarball = path.join(
    workDir,
    fs.readdirSync(workDir).find((file) => file.endsWith('.tgz')),
  )

  let failed = []
  await timed('Examples installed and built', async () => {
    failed = await prepareExamples(names, workDir, tarball)
  })

  if (values.serve) {
    if (failed.length === 0) {
      await serveUntilStopped(path.join(workDir, 'examples', names[0]))
    }
  } else if (failed.length < names.length) {
    await run('npx', [
      '--no-install',
      'playwright',
      'install',
      '--only-shell',
      'chromium',
    ])
    await timed('Browser checks', () =>
      run('npx', ['--no-install', 'playwright', 'test'], {
        env: { VERIFY_EXAMPLES_DIR: path.join(workDir, 'examples') },
      }),
    )
  }

  if (failed.length > 0) {
    throw new Error(`Did not install and build: ${failed.join(', ')}`)
  }
}

main().catch((error) => {
  console.error(signal.aborted ? '\nInterrupted' : `\n${error.message}`)
  process.exit(signal.aborted ? 130 : 1)
})
