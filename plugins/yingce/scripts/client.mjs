import { call } from './bridge.mjs';

const argv = process.argv.slice(2);
const endpointIndex = argv.indexOf('--endpoint');
let file;
if (endpointIndex >= 0) {
  file = argv[endpointIndex + 1];
  if (!file) throw new Error('--endpoint 需要文件路径');
  argv.splice(endpointIndex, 2);
}
const [command, method, ...rest] = argv;
const name = command === 'status' ? 'system.status' : command === 'methods' ? 'system.methods' : command === 'call' ? method : null;
if (!name) throw new Error('用法：client.mjs status|methods|call <method> [JSON 参数...] [--endpoint <路径>]');
try {
  const result = await call(name, rest.map(value => JSON.parse(value)), file);
  console.log(JSON.stringify(result));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
