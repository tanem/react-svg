import path from 'path'
import shell from 'shelljs'

shell
  .ls('-d', path.join(process.cwd(), 'test', 'react', '*'))
  .forEach((reactDir) => {
    const reactVersion = path.basename(reactDir)
    shell.echo(`Starting React ${reactVersion} tests`)
    // These installs have no lock file, and npm doesn't read the root .npmrc
    // from here, so the minimum release age has to be passed explicitly. Keep it
    // in step with .npmrc. `fatal` because a failed install would otherwise fall
    // back to the React in the root node_modules, and pass.
    shell.exec(
      'npm i --no-package-lock --min-release-age=3 --quiet --no-progress',
      { cwd: reactDir, fatal: true },
    )
    const { code } = shell.exec(
      'npx jest --config ./config/jest/config.src.js --coverage false',
      { env: { ...process.env, REACT_VERSION: reactVersion }, fatal: true },
    )
    if (code !== 0) {
      shell.echo(`Fail testing React ${reactVersion}`)
      shell.exit(code)
    }
    shell.echo(`Success testing React ${reactVersion}`)
  })
