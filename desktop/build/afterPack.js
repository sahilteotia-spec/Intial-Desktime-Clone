const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

exports.default = async function afterPack(context) {
  if (context.electronPlatformName === 'darwin' && !process.env.CSC_LINK) {
    const appName = `${context.packager.appInfo.productFilename}.app`;
    const appPath = path.join(context.appOutDir, appName);
    if (fs.existsSync(appPath)) {
      // Universal builds strip Electron's default ad-hoc Mach-O signature; re-sign ad-hoc so macOS Gatekeeper shows "Open Anyway" instead of "damaged"
      execFileSync('codesign', ['--force', '--deep', '--sign', '-', appPath], { stdio: 'inherit' });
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
