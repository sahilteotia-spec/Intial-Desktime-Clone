const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const MACHO_MAGICS = new Set([
  0xfeedface, // MH_MAGIC
  0xfeedfacf, // MH_MAGIC_64
  0xcefaedfe, // MH_CIGAM
  0xcffaedfe, // MH_CIGAM_64
  0xcafebabe, // FAT_MAGIC
  0xbebafeca, // FAT_CIGAM
]);

function isMachOFile(filePath) {
  let fd;
  try {
    fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(8);
    const bytesRead = fs.readSync(fd, buf, 0, 8, 0);
    if (bytesRead < 4) return false;
    const magic = buf.readUInt32BE(0);
    if (!MACHO_MAGICS.has(magic)) return false;
    if (magic === 0xcafebabe && bytesRead >= 8) {
      // Distinguish Mach-O universal fat headers (nfat_arch < 20) from Java .class files
      const count = buf.readUInt32BE(4);
      return count > 0 && count < 20;
    }
    return true;
  } catch (e) {
    return false;
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch (e) {}
    }
  }
}

function collectSignables(dirPath, results = []) {
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue;
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      collectSignables(fullPath, results);
      if (
        entry.name.endsWith('.framework') ||
        entry.name.endsWith('.app') ||
        entry.name.endsWith('.xpc')
      ) {
        results.push(fullPath);
      }
    } else if (entry.isFile() && isMachOFile(fullPath)) {
      results.push(fullPath);
    }
  }
  return results;
}

exports.default = async function afterPack(context) {
  if (context.electronPlatformName === 'darwin' && !process.env.CSC_LINK) {
    // Only ad-hoc sign the final merged universal app (never intermediate -x64-temp / -arm64-temp dirs)
    if (String(context.appOutDir || '').endsWith('-temp')) {
      return;
    }
    const appName = `${context.packager.appInfo.productFilename}.app`;
    const appPath = path.join(context.appOutDir, appName);
    if (fs.existsSync(appPath)) {
      execFileSync('xattr', ['-cr', appPath], { stdio: 'inherit' });
      const signables = collectSignables(path.join(appPath, 'Contents'));
      signables.sort((a, b) => b.split(path.sep).length - a.split(path.sep).length);
      for (const targetPath of [...signables, appPath]) {
        execFileSync('codesign', ['--force', '--sign', '-', targetPath], { stdio: 'inherit' });
      }
      execFileSync('codesign', ['--verify', '--deep', '--verbose=2', appPath], { stdio: 'inherit' });
      console.log(`✅ [afterPack] Ad-hoc signed ${signables.length + 1} macOS targets cleanly.`);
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
