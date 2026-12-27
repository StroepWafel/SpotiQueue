const fs = require('fs');
const path = require('path');

function toDataUrl(abs) {
  const source = fs.readFileSync(abs, 'utf8').replace(
    /from\s+['"](\.{1,2}\/[^'"]+)['"]/g,
    (_m, rel) => {
      const target = path.resolve(path.dirname(abs), path.extname(rel) ? rel : `${rel}.js`);
      return `from '${toDataUrl(target)}'`;
    }
  );
  return `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
}

/** Load a browser ES module from a test, on Node 20 and later. */
function loadEsm(file) {
  return import(toDataUrl(path.resolve(__dirname, '../../..', file)));
}

module.exports = { loadEsm };
