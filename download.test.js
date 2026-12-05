const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { setImmediate } = require('node:timers/promises');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, 'download.js'), 'utf8');
const api = 'https://slack.com/api/emoji.list';

async function run(fetch, dir) {
  const errors = [];
  const messages = [];
  const process = {};
  await vm.runInNewContext(source, {
    require(id) {
      if (id === './config.json') return { SLACK_TOKEN: 'test-token' };
      if (id === 'node:fs') {
        return {
          createWriteStream(filename) {
            assert.ok(dir, 'unexpected file write');
            return fs.createWriteStream(path.join(dir, filename));
          },
        };
      }
      return require(id);
    },
    console: { error: message => errors.push(message), log: message => messages.push(message) },
    fetch,
    URL,
    process,
  }, { filename: 'download.js' });
  return { errors, messages, exitCode: process.exitCode };
}

test('reports a Slack scope error and exits unsuccessfully', async () => {
  const { errors, exitCode } = await run((url) => {
    assert.equal(url, api);
    return Response.json({ ok: false, error: 'missing_scope' });
  });

  assert.deepEqual(errors, ['Slack emoji.list failed: missing_scope']);
  assert.equal(exitCode, 1);
});

test('downloads emoji files with bounded concurrency, skipping aliases and authenticating only to Slack', async (t) => {
  const dir = fs.mkdtempSync(path.join(__dirname, '.download-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const downloads = path.join(dir, 'downloads');
  fs.mkdirSync(downloads);

  const emoji = { shortcut: 'alias:emoji0' };
  const files = Array.from({ length: 11 }, (_, i) => `emoji${i}`);
  for (const name of files) emoji[name] = `https://assets.example/${name}.png?size=128`;
  const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
  let active = 0;
  let peak = 0;

  const { errors, messages, exitCode } = await run(async (url, options) => {
    if (url === api) {
      assert.equal(options.headers.Authorization, 'Bearer test-token');
      assert.equal(options.redirect, 'error');
      return Response.json({ ok: true, emoji });
    }
    assert.ok(Object.values(emoji).includes(url) && url.startsWith('https://assets.example/'));
    assert.equal(options, undefined);
    peak = Math.max(peak, ++active);
    await setImmediate();
    active--;
    return new Response(bytes);
  }, dir);

  assert.deepEqual(errors, []);
  assert.equal(exitCode, undefined);
  assert.equal(messages.length, 1);
  assert.equal(peak, 10);
  assert.deepEqual(fs.readdirSync(downloads).sort(), files.map(name => `${name}.png`).sort());
  for (const name of files) assert.deepEqual(fs.readFileSync(path.join(downloads, `${name}.png`)), bytes);
});

test('reports an asset HTTP error instead of writing the error body', async () => {
  const { errors, messages, exitCode } = await run((url) => url === api
    ? Response.json({ ok: true, emoji: { missing: 'https://assets.example/missing.png' } })
    : new Response('Not found', { status: 404 }));

  assert.deepEqual(errors, ['Download failed for missing: HTTP 404']);
  assert.deepEqual(messages, []);
  assert.equal(exitCode, 1);
});
