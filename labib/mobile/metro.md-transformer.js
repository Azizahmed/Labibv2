/**
 * Metro's transformer with one addition: a Markdown file is a module whose value is its text. The catalogue the phone
 * hires from (@labib/catalogue's `data/`, src/platform/catalogue.ts) is Markdown, read by the catalogue's own reader,
 * as the desktop's window embeds it with `?raw`. Everything else goes to Expo's own transformer untouched.
 */
const upstream = require(require.resolve('@expo/metro-config/build/babel-transformer', { paths: [require.resolve('expo/package.json')] }));

module.exports = {
  ...upstream,
  transform(props) {
    if (props.filename.endsWith('.md')) return upstream.transform({ ...props, src: `module.exports = ${JSON.stringify(props.src)};` });
    return upstream.transform(props);
  },
};
