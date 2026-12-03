const { spawnSync } = require('node:child_process');
const { existsSync } = require('node:fs');
const { join, resolve } = require('node:path');

const prefix = resolve(process.argv[2] || '.venv');
const windows = process.platform === 'win32';
const python = join(prefix, windows ? 'Scripts' : 'bin', windows ? 'python.exe' : 'python');
const target = process.argv[3] || 'all';
const requirements = { all: 'requirements.txt', whisper: 'requirements-whisper.txt', vision: 'requirements-vision.txt', links: 'requirements-links.txt' };
const preferred = process.env.PYTHON || (windows ? 'py' : 'python3');

function run(binary, args) {
  const result = spawnSync(binary, args, { stdio: 'inherit', windowsHide: true });
  if (result.status !== 0) {
    throw new Error(result.error?.code === 'ENOENT' ? 'Install Python 3.11–3.13 and add it to PATH.' : 'Python worker setup failed. Check the installer output.');
  }
}

try {
  if (!Object.hasOwn(requirements, target)) throw new Error('Choose all, whisper, vision, or links.');
  if (!existsSync(python)) {
    console.log('Creating the local Python environment…');
    run(preferred, [...(preferred === 'py' ? ['-3'] : []), '-m', 'venv', prefix]);
  }
  run(python, ['-m', 'pip', 'install', '--progress-bar', 'off', '-r', join(__dirname, requirements[target])]);
  console.log('Selected worker components are ready.');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
