/**
 * Metro for a package inside the Labib workspace (labib/mobile next to labib/packages and AppuBot's packages).
 * Expo's default config already watches the workspace root and finds hoisted and linked packages; this adds one
 * thing: @labib/avatar's index also exports a React DOM element that imports a stylesheet, which a phone has no use
 * for (the phone draws the faces' SVG itself), so a `.css` import resolves to an empty module. And a `.md` file is its
 * text (metro.md-transformer.js): the hiring catalogue (src/platform/catalogue.ts).
 */
const { getDefaultConfig } = require('expo/metro-config');
const path = require('node:path');

const config = getDefaultConfig(__dirname);

const emptyModule = path.join(__dirname, 'src/platform/emptyModule.js');
const resolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName.endsWith('.css')) return { type: 'sourceFile', filePath: emptyModule };
  return (resolveRequest ?? context.resolveRequest)(context, moduleName, platform);
};

config.resolver.sourceExts = [...config.resolver.sourceExts, 'md'];
config.transformer.babelTransformerPath = require.resolve('./metro.md-transformer.js');

module.exports = config;
