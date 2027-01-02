const t = require('@babel/types');

/**
 * Lightweight Babel transform for Jest only: maps Vite `import.meta.env`
 * references to Node `process.env` so test suites can override env vars cleanly.
 */
function transformImportMetaEnv() {
  return {
    visitor: {
      MemberExpression(path) {
        const obj = path.node.object;
        if (
          t.isMemberExpression(obj) &&
          t.isMetaProperty(obj.object) &&
          t.isIdentifier(obj.property, { name: 'env' })
        ) {
          if (t.isIdentifier(path.node.property, { name: 'MODE' })) {
            path.replaceWith(
              t.memberExpression(
                t.memberExpression(t.identifier('process'), t.identifier('env')),
                t.identifier('NODE_ENV')
              )
            );
            return;
          }
          if (t.isIdentifier(path.node.property, { name: 'PROD' })) {
            path.replaceWith(
              t.binaryExpression(
                '===',
                t.memberExpression(
                  t.memberExpression(t.identifier('process'), t.identifier('env')),
                  t.identifier('NODE_ENV')
                ),
                t.stringLiteral('production')
              )
            );
            return;
          }
          if (t.isIdentifier(path.node.property, { name: 'DEV' })) {
            path.replaceWith(
              t.binaryExpression(
                '!==',
                t.memberExpression(
                  t.memberExpression(t.identifier('process'), t.identifier('env')),
                  t.identifier('NODE_ENV')
                ),
                t.stringLiteral('production')
              )
            );
            return;
          }
          if (t.isIdentifier(path.node.property, { name: 'BASE_URL' })) {
            path.replaceWith(t.stringLiteral('/'));
            return;
          }
          path.replaceWith(
            t.memberExpression(
              t.memberExpression(t.identifier('process'), t.identifier('env')),
              path.node.property,
              path.node.computed
            )
          );
          return;
        }

        if (t.isMetaProperty(obj) && t.isIdentifier(path.node.property, { name: 'env' })) {
          path.replaceWith(
            t.memberExpression(t.identifier('process'), t.identifier('env'))
          );
        }
      },
    },
  };
}

module.exports = {
  presets: [
    ['@babel/preset-env', { targets: { node: 'current' } }],
    ['@babel/preset-react', { runtime: 'automatic' }],
  ],
  plugins: [transformImportMetaEnv],
};
