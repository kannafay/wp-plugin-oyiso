const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { build } = require('esbuild');

const repo = path.resolve(__dirname, '..');
const TARGETS = {
  agent: {
    entry: 'src/ai-agent/ui/agent-shell.jsx',
    bundle: 'src/ai-agent/assets/agent-shell',
  },
  settings: {
    entry: 'src/admin/ui/settings.jsx',
    bundle: 'src/admin/assets/settings-view',
    copyOverlayScrollbars: true,
  },
  'wc-modals': {
    entry: 'src/plugin-extensions/wc-admin-modals/ui/index.jsx',
    bundle: 'src/plugin-extensions/wc-admin-modals/assets/wc-admin-modals',
  },
  'product-table': {
    entry: 'src/plugin-extensions/woocommerce-product-table/ui/index.jsx',
    bundle: 'src/plugin-extensions/woocommerce-product-table/assets/js/product-table',
  },
  'post-editor': {
    entry: 'src/wp-optimize/gutenberg-editor/ui/post-editor.jsx',
    bundle: 'src/wp-optimize/gutenberg-editor/assets/post-editor',
  },
  'post-product-cards': {
    entry: 'src/plugin-extensions/woocommerce-post-product-cards/ui/metabox.jsx',
    bundle: 'src/plugin-extensions/woocommerce-post-product-cards/assets/post-product-cards-metabox',
  },
};
const targetKey = process.argv[2] && TARGETS[process.argv[2]] ? process.argv[2] : 'agent';
const target = TARGETS[targetKey];
const entry = target.entry;
const bundle = target.bundle;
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
    if (license) {
      return name + '\n' + (await fs.readFile(path.join(directory, license), 'utf8')).trim();
    }
    const pkg = JSON.parse(await fs.readFile(path.join(directory, 'package.json'), 'utf8'));
    if (!pkg.license) throw new Error('Bundled dependency is missing a license file: ' + name);
    const author = typeof pkg.author === 'string' ? pkg.author : pkg.author?.name || '';
    return [name, `License: ${pkg.license}`, author ? `Author: ${author}` : '', pkg.homepage || ''].filter(Boolean).join('\n');
  }));

  const writes = [
    fs.writeFile(path.join(repo, output), script),
    fs.writeFile(path.join(repo, bundle + '.asset.php'), manifest),
    fs.writeFile(path.join(repo, bundle + '.LICENSE.txt'), licenses.join('\n\n') + '\n'),
  ];
  if (target.copyOverlayScrollbars) {
    writes.push(fs.copyFile(
      path.join(repo, 'node_modules/overlayscrollbars/styles/overlayscrollbars.min.css'),
      path.join(repo, 'src/admin/assets/overlayscrollbars.min.css')
    ));
  }
  await Promise.all(writes);
}

buildAgentShell().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
