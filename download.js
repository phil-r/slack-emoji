const { createWriteStream } = require('node:fs');
const { extname } = require('node:path');
const { pipeline } = require('node:stream/promises');
const { SLACK_TOKEN } = require('./config.json');

const API_URL = 'https://slack.com/api/emoji.list';

async function main() {
  const response = await fetch(API_URL, {
    headers: { Authorization: `Bearer ${SLACK_TOKEN}` },
    redirect: 'error',
  });
  const obj = await response.json();
  if (!response.ok || obj?.ok !== true) {
    throw new Error(obj?.error || (response.ok ? 'unexpected response' : `HTTP ${response.status}`));
  }
  if (!obj.emoji || typeof obj.emoji !== 'object' || Array.isArray(obj.emoji)) {
    throw new Error('unexpected response');
  }

  const entries = Object.entries(obj.emoji).values();
  await Promise.all(Array.from({ length: 10 }, async () => {
    for (const [name, uri] of entries) {
      if (typeof uri !== 'string' || !/^https?:\/\//i.test(uri)) continue;
      try {
        await download(name, uri);
      } catch (err) {
        console.error(`Download failed for ${name}: ${err.message}`);
        process.exitCode = 1;
      }
    }
  }));
  if (!process.exitCode) console.log('all emojis have been downloaded to `/downloads` folder');
}

async function download(name, uri) {
  const response = await fetch(uri);
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw new Error(`HTTP ${response.status}`);
  }
  const extension = extname(new URL(uri).pathname);
  await pipeline(response.body, createWriteStream(`downloads/${name}${extension}`));
}

main().catch((err) => {
  console.error(`Slack emoji.list failed: ${err.message}`);
  process.exitCode = 1;
});
