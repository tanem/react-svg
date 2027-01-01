# Security Policy

## Supported versions

Only the latest release is supported. Fixes land on `master` and go out in the next release; there are no backports to earlier versions.

## Scope

In scope:

- The code published to npm as `react-svg`. That includes any way for an SVG to get past the protections described in the README's [Security](README.md#security) section, such as a `<script>` block running while `evalScripts` is `'never'`, or markup that `beforeInjection` removed still reaching the page.
- The build and release workflows in this repository, where a flaw could affect the published package.

Out of scope:

- The documented effects of injecting an SVG you don't control. Event handlers, `javascript:` links and `<style>` elements are live once injected, unless you remove them in `beforeInjection`. Setting `evalScripts` to `'always'` or `'once'` runs the file's scripts. `src` is not validated for you. The README's [Security](README.md#security) section explains how to handle untrusted SVGs.
- Vulnerabilities in development dependencies that don't affect the published package.
- Vulnerabilities in React or React DOM. Please report those to the [React project](https://github.com/react/react/security/policy).
- The projects in `examples/`, which are for demonstration only.

The one runtime dependency, [`@tanem/svg-injector`](https://github.com/tanem/svg-injector), fetches, parses and injects the SVG, and has the same maintainer. Please report a vulnerability in it [to that project](https://github.com/tanem/svg-injector/security/advisories/new). If you aren't sure which of the two is at fault, report it here.

## Reporting a vulnerability

Please report vulnerabilities privately through GitHub's [private vulnerability reporting](https://github.com/tanem/react-svg/security/advisories/new) rather than opening a public issue.

Expect an initial response within a week. If the report is accepted you'll be credited in the advisory unless you'd rather not be.
