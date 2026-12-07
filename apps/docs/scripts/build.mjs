// `astro build`, failing on any TypeDoc warning. starlight-typedoc logs TypeDoc's warnings
// through Astro's logger, so TypeDoc's own treatWarningsAsErrors doesn't fail the build. The
// usual one: a type in a public signature that its package doesn't export. Export it, or mark
// what uses it @internal.
import { spawn } from 'node:child_process';

const child = spawn('astro', ['build'], { stdio: ['inherit', 'pipe', 'pipe'], shell: true });
const warnings = [];
for (const [from, to] of [[child.stdout, process.stdout], [child.stderr, process.stderr]]) {
  let rest = '';
  from.on('data', (chunk) => {
    to.write(chunk);
    const lines = (rest + chunk).split('\n');
    rest = lines.pop();
    for (const line of lines) if (/\[WARN\] \[starlight-typedoc-plugin\]/.test(line)) warnings.push(line);
  });
}
child.on('exit', (code) => {
  if (code) process.exit(code);
  if (warnings.length) {
    console.error(`\n${warnings.length} TypeDoc warning(s):\n${warnings.join('\n')}`);
    process.exit(1);
  }
});
