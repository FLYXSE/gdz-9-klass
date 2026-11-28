// Evaluate a resheba.top /answers/*.js file (non-strict `var GDZ = {...}`) and
// print the resulting object as JSON on stdout.
const fs = require('fs');
const src = fs.readFileSync(process.argv[2], 'utf8');
(0, eval)(src);                                  // indirect eval: global scope, like <script>
const out = JSON.stringify(globalThis.GDZ);
if (out === undefined) {
  process.stderr.write('GDZ not defined by ' + process.argv[2] + '\n');
  process.exit(1);
}
process.stdout.write(out);
