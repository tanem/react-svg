// Run through `npm run verify`, which builds the examples these tests open.
import { expect, type Locator, type Page, test as base } from '@playwright/test'
import fs from 'fs'
import path from 'path'

import { serveExample } from '../scripts/serve-example.mjs'

interface Example {
  /** Loads the example, then asserts what it exists to show. */
  check: (context: Context) => Promise<void>
  /** Problems the example causes on purpose. All of them have to happen. */
  expectedProblems?: string[]
}

interface Context {
  logs: string[]
  open: () => Promise<unknown>
  page: Page
  requests: string[]
}

const aqua = 'rgb(0, 255, 255)'
const blue = 'rgb(0, 0, 255)'
const darkMagenta = 'rgb(139, 0, 139)'
const gray = 'rgb(128, 128, 128)'

const missingSvgProblems = [
  '404: /notfound.svg',
  'console error: Failed to load resource: the server responded with a status of 404 (Not Found) /notfound.svg',
]

const injectedSvg = (parent: Locator | Page) =>
  parent.locator('svg.injected-svg')

const expectSize = async (locator: Locator, size: number) => {
  await expect
    .poll(() => locator.boundingBox())
    .toMatchObject({ height: size, width: size })
}

const checkStyledFromOutside = async ({ open, page }: Context) => {
  await open()
  await expectSize(injectedSvg(page), 200)
  const rect = injectedSvg(page).locator('rect')
  await expect(rect).toHaveCSS('fill', aqua)
  await expect(rect).toHaveCSS('stroke', darkMagenta)
  await expect(rect).toHaveCSS('width', '190px')
  await expect(page.locator('body')).toHaveCSS('background-color', gray)
}

const checkPlainInjection = async ({ open, page }: Context) => {
  await open()
  await expect(injectedSvg(page)).toHaveCount(1)
  await expectSize(injectedSvg(page), 40)
  await expect(injectedSvg(page).locator('rect')).toBeVisible()
}

const examples: Record<string, Example> = {
  accessibility: {
    check: async ({ open, page }) => {
      await open()
      const svg = page.getByRole('img', { exact: true, name: 'A title' })
      await expect(svg).toHaveClass(/injected-svg/)
      await expect(svg).toHaveAccessibleDescription('A description')
      await expect(svg.locator('> title')).toHaveText('A title')
      await expect(svg.locator('> desc')).toHaveText('A description')
    },
  },
  // `evalScripts`, `httpRequestWithCredentials` and `useRequestCache` leave no
  // trace on this page, so only the jsdom suite covers them.
  'api-usage': {
    check: async ({ logs, open, page }) => {
      await open()
      const wrapper = page.locator('#root > span.wrapper-class-name')
      const svg = wrapper.locator('> span > svg.svg-class-name')
      await expect(svg).toBeVisible()
      await expect(svg).toHaveCSS('width', '200px')
      await expect(svg).toHaveAccessibleName('Title')
      await expect(svg).toHaveAccessibleDescription('Description')
      // Unsuffixed, because `renumerateIRIElements` is off.
      await expect(svg.locator('linearGradient')).toHaveId('MyGradient')
      await expect(wrapper).not.toContainText(/Loading|Error!/)

      // The one log so far is the element that `afterInjection` was given.
      expect(logs).toHaveLength(1)
      await svg.click()
      await expect.poll(() => logs[1]).toBe('wrapper onClick')
    },
  },
  'basic-usage': { check: checkPlainInjection },
  'before-injection': {
    check: async ({ open, page }) => {
      await open()
      const svg = page.locator('svg.svg-class-name')
      await expect(svg).toBeVisible()
      await expect(svg).toHaveCSS('width', '200px')
      await expect(svg.locator('> g')).toHaveCSS('fill', blue)
    },
  },
  'css-animation': {
    check: async ({ open, page }) => {
      await open()
      await expect(injectedSvg(page)).toHaveCSS('animation-name', 'none')
      await page.getByRole('button', { name: 'Animate' }).click()
      await expect(injectedSvg(page)).toHaveCSS('animation-name', 'rotate')
      await injectedSvg(page).evaluate((svg) =>
        Promise.all(svg.getAnimations().map(({ finished }) => finished)),
      )
      await expect(injectedSvg(page)).toBeVisible()
    },
  },
  'css-in-js': { check: checkStyledFromOutside },
  'data-url': {
    check: async ({ logs, open, page }) => {
      // Playwright does not report a request for a data URL, so watch for one
      // being made.
      await page.addInitScript(() => {
        const { send } = XMLHttpRequest.prototype
        XMLHttpRequest.prototype.send = function (body) {
          console.log('XMLHttpRequest sent')
          send.call(this, body)
        }
      })
      await open()
      await expect(injectedSvg(page)).toHaveCount(2)
      const [urlEncoded, base64] = await injectedSvg(page).all()
      await expect(urlEncoded).toHaveAttribute('data-src', /^data:.+,%3Csvg/)
      await expect(urlEncoded.locator('path')).toHaveAttribute('d', /^M4\.47 0/)
      await expectSize(urlEncoded, 48)
      await expect(base64).toHaveAttribute('data-src', /^data:.+;base64,/)
      await expect(base64.locator('path')).toHaveAttribute('d', /^M5 1L3 3/)
      await expectSize(base64, 48)
      expect(logs).toEqual([])
    },
  },
  'external-stylesheet': { check: checkStyledFromOutside },
  fallbacks: {
    check: async ({ open, page }) => {
      await open()
      const wrappers = page.locator('#root > div')
      await expect(wrappers).toHaveCount(5)
      for (const [index, alt] of ['nyan', 'doge'].entries()) {
        const image = wrappers.nth(index).getByAltText(alt)
        await expect(image).toBeVisible()
        await expect(image).not.toHaveJSProperty('naturalWidth', 0)
      }
      // The string fallback, 'div', renders an empty one.
      await expect(wrappers.nth(2).locator('> div')).toBeEmpty()
      await expect(wrappers.nth(3)).toHaveText('beforeInjection fallback')
      await expect(wrappers.nth(4)).toHaveText('afterInjection fallback')
      await expect(page.locator('svg')).toHaveCount(0)
    },
    expectedProblems: missingSvgProblems,
  },
  iframe: {
    check: async ({ open, page }) => {
      await open()
      const svg = page.frameLocator('iframe').locator('svg.injected-svg')
      await expectSize(svg, 40)
      await expect(injectedSvg(page)).toHaveCount(0)
    },
  },
  loading: {
    check: async ({ open, page }) => {
      let release = () => {}
      const released = new Promise<void>((resolve) => (release = resolve))
      await page.route('**/*.svg', async (route) => {
        await released
        await route.continue()
      })
      await open()
      const wrappers = page.locator('#root > div')
      const spinners = wrappers.locator('> span')
      await expect(spinners).toHaveCount(2)
      for (const spinner of await spinners.all()) {
        await expect(spinner).toBeVisible()
        await expect(spinner).toHaveCSS('animation-name', /ClipLoader/)
      }

      release()
      await expect(injectedSvg(wrappers.nth(0))).toBeVisible()
      await expect(wrappers.nth(1).getByAltText('doge')).toBeVisible()
      await expect(spinners).toHaveCount(0)
    },
    expectedProblems: missingSvgProblems,
  },
  'no-extension': {
    check: async (context) => {
      await checkPlainInjection(context)
      const url = context.requests.find((request) => request.endsWith('/svg'))
      const response = await context.page.request.get(url!)
      expect(response.headers()['content-type']).toBe('image/svg+xml')
    },
  },
  'sprite-usage': {
    check: async ({ open, page, requests }) => {
      await open()
      await expect(injectedSvg(page)).toHaveCount(3)
      const [star, heart, thumbUp] = await injectedSvg(page).all()
      await expect(star.locator('polygon')).toBeVisible()
      await expect(heart.locator('path')).toHaveAttribute('d', /^M6 2C4\.5/)
      await expect(thumbUp.locator('path')).toHaveAttribute('d', /^M4\.47 0/)
      for (const icon of [star, heart, thumbUp]) {
        await expectSize(icon, 48)
      }
      expect(requests.filter((url) => url.endsWith('.svg'))).toHaveLength(1)
    },
  },
  ssr: {
    check: async (context) => {
      await checkPlainInjection(context)
      // The server renders the empty wrapper, and the browser injects into it.
      const html = await (
        await context.page.request.get(context.page.url())
      ).text()
      expect(html).toContain('<div></div>')
      expect(html).not.toContain('<svg')
    },
  },
  'styled-components': {
    check: async ({ open, page }) => {
      await open()
      await expectSize(injectedSvg(page), 40)
      // The file fills this path, so `none` can only come from `styled()`.
      const shape = injectedSvg(page).locator('g path')
      await expect(shape).toHaveAttribute('fill', 'black')
      await expect(shape).toHaveCSS('fill', 'none')
      await expect(injectedSvg(page).locator('title')).toHaveCount(0)
    },
  },
  'svg-wrapper': {
    check: async ({ open, page }) => {
      await open()
      for (const root of ['#svg-root', '#html-root']) {
        const svg = page.locator(`${root} > svg > svg > svg.injected-svg`)
        // An `svg` created outside the SVG namespace would paint nothing.
        await expect(svg.locator('rect')).toBeVisible()
      }
      await expect(page.locator('#svg-root div, #html-root div')).toHaveCount(0)
    },
  },
  // `scripts/verify.mjs` type-checks this one, which is the point of it.
  typescript: { check: checkPlainInjection },
}

const preparedDir = process.env.VERIFY_EXAMPLES_DIR
if (!preparedDir) {
  throw new Error('Run these with `npm run verify`, which builds the examples')
}

const test = base.extend<{ server: Awaited<ReturnType<typeof serveExample>> }>({
  // A fixture, so that the server is also stopped when a test times out. Each
  // example's test is titled with its name.
  // eslint-disable-next-line no-empty-pattern
  server: async ({}, provide, { title }) => {
    const server = await serveExample(path.join(preparedDir, title))
    await provide(server)
    await server.stop()
  },
})

test('every example has a check', () => {
  const directories = fs
    .readdirSync(path.join(__dirname, '..', 'examples'), {
      withFileTypes: true,
    })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
  expect(Object.keys(examples).sort()).toEqual(directories.sort())
})

for (const name of fs.readdirSync(preparedDir)) {
  if (!examples[name]) {
    continue
  }
  const { check, expectedProblems = [] } = examples[name]

  test(name, async ({ page, server }, testInfo) => {
    const pathOf = (url: string) => url.replace(server.url, '/')
    const logs: string[] = []
    const problems: string[] = []
    const requests: string[] = []

    page.on('console', (message) => {
      if (message.type() === 'error') {
        const source = pathOf(message.location().url)
        problems.push(`console error: ${message.text()} ${source}`)
      } else if (message.type() === 'log') {
        logs.push(message.text())
      }
    })
    page.on('pageerror', (error) => problems.push(`page error: ${error}`))
    page.on('request', (request) => requests.push(request.url()))
    page.on('requestfailed', (request) => {
      const reason = request.failure()?.errorText
      problems.push(`request failed: ${pathOf(request.url())} ${reason}`)
    })
    page.on('response', (response) => {
      if (response.status() >= 400) {
        problems.push(`${response.status()}: ${pathOf(response.url())}`)
      }
    })

    try {
      await check({ logs, open: () => page.goto(server.url), page, requests })
      await page.waitForLoadState('networkidle')
    } finally {
      // Soft, so that a failed check is reported along with these, which often
      // explain it.
      expect.soft(problems.sort()).toEqual([...expectedProblems].sort())
      const screenshot = `verify-results/screenshots/${name}.png`
      await testInfo.attach(name, {
        body: await page.screenshot({ path: screenshot }),
        contentType: 'image/png',
      })
    }
  })
}
