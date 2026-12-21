const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

exports.default = async function afterPack(context) {
  if (context.electronPlatformName === 'darwin' && !process.env.CSC_LINK) {
    const appName = `${context.packager.appInfo.productFilename}.app`;
    const appPath = path.join(context.appOutDir, appName);
    if (fs.existsSync(appPath)) {
      const { walkAsync } = require('@electron/osx-sign/dist/cjs/util');
      execFileSync('xattr', ['-cr', appPath], { stdio: 'inherit' });
      const children = await walkAsync(path.join(appPath, 'Contents'));
      children.sort((a, b) => b.split(path.sep).length - a.split(path.sep).length);
      for (const filePath of [...children, appPath]) {
        execFileSync('codesign', ['--force', '--sign', '-', filePath], { stdio: 'inherit' });
      }
      execFileSync('codesign', ['--verify', '--deep', '--verbose=2', appPath], { stdio: 'inherit' });
    }
    return;
  }

  if (context.electronPlatformName !== 'linux') return;

  const execName = context.packager.executableName;
  const binPath = path.join(context.appOutDir, execName);
  const realBinPath = path.join(context.appOutDir, `${execName}.bin`);

  if (!fs.existsSync(binPath) || fs.existsSync(realBinPath)) return;

  fs.renameSync(binPath, realBinPath);
  const wrapper = `#!/bin/sh\nHERE="$(dirname "$(readlink -f "$0")")"\nexec "$HERE/${execName}.bin" --no-sandbox "$@"\n`;
  fs.writeFileSync(binPath, wrapper, { mode: 0o755 });
};
