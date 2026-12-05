const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, 'download.js'), 'utf8');

test('reports a Slack scope error and exits unsuccessfully', () => {
  const errors = [];
  const process = {};

  vm.runInNewContext(source, {
    require(id) {
      if (id === './config.json') return { SLACK_TOKEN: 'test-token' };
      if (id === 'request') {
        return (_options, callback) => callback(null, { statusCode: 200 }, {
          ok: false,
          error: 'missing_scope',
        });
      }
      return require(id);
    },
    console: { error: message => errors.push(message) },
    process,
  }, { filename: 'download.js' });

  assert.deepEqual(errors, ['Slack emoji.list failed: missing_scope']);
  assert.equal(process.exitCode, 1);
});
