// Builds the two scripts in dist/ and the licence file for the PDF part.
import { build } from 'esbuild';

const common = { bundle: true, minify: true, format: 'iife', target: 'es2022', logLevel: 'warning' };

await build({ ...common, entryPoints: ['src/index.js'], globalName: 'Uploadwhy', outfile: 'dist/uploadwhy.js' });

// pdf-lib can also put new fonts into a PDF. Nothing here adds fonts, so that code is left out of the build.
const noNewFonts = {
  name: 'no-new-fonts',
  setup(b) {
    b.onLoad({ filter: /pdf-lib[\\/]es[\\/]core[\\/]embedders[\\/]CustomFontEmbedder\.js$/ }, () => ({
      contents: `export default class CustomFontEmbedder {
        static for() { return Promise.reject(new Error('Adding fonts is not part of this build.')); }
      }`,
    }));
  },
};

await build({
  ...common,
  entryPoints: ['src/pdf.js'],
  globalName: 'UploadwhyPdf',
  outfile: 'dist/uploadwhy-pdf.js',
  legalComments: 'none',
  banner: { js: '/* The PDF part of uploadwhy. Contains pdf-lib and its libraries, see uploadwhy-pdf.LICENSES.txt */' },
  plugins: [noNewFonts],
});

await import('./licences.mjs');
