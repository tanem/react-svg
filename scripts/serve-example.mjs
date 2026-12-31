import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:net'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const host = '127.0.0.1'

// Each example is served by its own server, so that server's config is under
// test too. That matters for the missing SVGs in `fallbacks` and `loading`, and
// for the content type in `no-extension`. They are started directly rather than
// through npm, so that there is one process to stop.
const vite = (port) => [
  'node_modules/.bin/vite',
  ['preview', '--host', host, '--port', port, '--strictPort'],
]
const servers = {
  'no-extension': (port) => [process.execPath, ['serve.cjs', port]],
  ssr: (port) => [
    'node_modules/.bin/next',
    ['start', '--hostname', host, '--port', port],
  ],
}

const getFreePort = async () => {
  const server = createServer().listen(0, host)
  await once(server, 'listening')
  const { port } = server.address()
  server.close()
  await once(server, 'close')
  return String(port)
}

const isListening = (url) =>
  fetch(url).then(
    () => true,
    () => false,
  )

/**
 * Serves the built output of a prepared example.
 *
 * @param {string} exampleDir
 * @returns {Promise<{ stop: () => Promise<void>, url: string }>}
 */
export const serveExample = async (exampleDir) => {
  const port = await getFreePort()
  const [command, args] = (servers[path.basename(exampleDir)] ?? vite)(port)
  const child = spawn(path.resolve(exampleDir, command), args, {
    cwd: exampleDir,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const exited = once(child, 'exit')
  let output = ''
  child.stdout.on('data', (chunk) => (output += chunk))
  child.stderr.on('data', (chunk) => (output += chunk))

  const isRunning = () => child.exitCode === null && child.signalCode === null
  const stop = async () => {
    if (isRunning()) {
      child.kill()
      await exited
    }
  }

  const url = `http://${host}:${port}/`
  const deadline = Date.now() + 20_000
  while (isRunning() && Date.now() < deadline) {
    if (await isListening(url)) {
      return { stop, url }
    }
    await sleep(100)
  }
  await stop()
  throw new Error(`${path.basename(exampleDir)} did not start:\n${output}`)
}
