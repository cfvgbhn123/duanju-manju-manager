import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
await build({entryPoints:['tests/database.test.ts','tests/generation.test.ts'], outdir:'.test-build',bundle:true,platform:'node',format:'cjs',packages:'external'});
const result = spawnSync(process.execPath, ['--test','.test-build/database.test.js','.test-build/generation.test.js'], {stdio:'inherit'});
process.exit(result.status ?? 1);
