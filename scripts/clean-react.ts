import path from 'path'
import shell from 'shelljs'

shell
  .ls('-d', path.join(process.cwd(), 'test', 'react', '*'))
  .forEach((reactDir) => {
    shell
      .ls('-A', reactDir)
      .filter((name) => name !== 'package.json')
      .forEach((name) => shell.rm('-rf', path.join(reactDir, name)))
  })
