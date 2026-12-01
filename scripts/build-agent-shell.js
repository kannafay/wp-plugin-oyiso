const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { build } = require('esbuild');

const repo = path.resolve(__dirname, '..');
const settings = process.argv[2] === 'settings';
const entry = settings ? 'src/admin/ui/settings.jsx' : 'src/ai-agent/ui/agent-shell.jsx';
const bundle = settings ? 'src/admin/assets/settings-view' : 'src/ai-agent/assets/agent-shell';
const output = bundle + '.js';
const runtime = {
  '@wordpress/element': ['wp-element', 'wp.element'],
  react: ['react', 'React'],
  'react-dom': ['react-dom', 'ReactDOM'],
  'react/jsx-runtime': ['react-jsx-runtime', 'ReactJSXRuntime'],
};

async function buildAgentShell() {
  const dependencies = new Set();
  const result = await build({
    absWorkingDir: repo,
    entryPoints: [entry],
    outfile: output,
    bundle: true,
    minify: true,
    write: false,
    metafile: true,
    jsx: 'automatic',
    target: 'es2020',
    define: { 'process.env.NODE_ENV': '"production"' },
    plugins: [{
      name: 'wordpress-runtime',
      setup(context) {
        context.onResolve({ filter: /^(?:@wordpress\/element|react|react-dom|react\/jsx-runtime)$/ }, args => {
          dependencies.add(runtime[args.path][0]);
          return { namespace: 'wordpress', path: args.path };
        });
        context.onLoad({ filter: /.*/, namespace: 'wordpress' }, args => ({
          contents: 'module.exports = window.' + runtime[args.path][1] + ';',
        }));
      },
    }],
  });
  const script = result.outputFiles[0].text;
  const version = createHash('sha256').update(script).digest('hex').slice(0, 16);
  const handles = [...dependencies].sort().map(handle => "'" + handle + "'").join(', ');
  const manifest = "<?php\nreturn ['dependencies' => [" + handles + "], 'version' => '" + version + "'];\n";

  const packages = new Map();
  const scriptMeta = result.metafile.outputs[output];
  for (const [filename, input] of Object.entries(scriptMeta.inputs)) {
    const dependency = filename.match(/^((?:.*\/)?node_modules\/((?:@[^/]+\/)?[^/]+))\//);
    if (dependency && input.bytesInOutput > 0) packages.set(dependency[2], dependency[1]);
  }
  const licenses = await Promise.all([...packages].sort().map(async ([name, folder]) => {
    const directory = path.join(repo, folder);
    const files = await fs.readdir(directory);
    const license = files.find(file => /^licen[cs]e(?:\.[a-z]+)?$/i.test(file));
    if (!license) throw new Error('Bundled dependency is missing a license file: ' + name);
    return name + '\n' + (await fs.readFile(path.join(directory, license), 'utf8')).trim();
  }));

  await Promise.all([
    fs.writeFile(path.join(repo, output), script),
    fs.writeFile(path.join(repo, bundle + '.asset.php'), manifest),
    fs.writeFile(path.join(repo, bundle + '.LICENSE.txt'), licenses.join('\n\n') + '\n'),
  ]);
}

buildAgentShell().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
