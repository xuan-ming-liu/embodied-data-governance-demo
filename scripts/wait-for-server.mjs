import { setTimeout } from 'node:timers/promises';
const url = process.argv[2];
if (!url) throw new Error('Usage: node scripts/wait-for-server.mjs <url>');
let ready = false;
for (let attempt = 0; attempt < 40; attempt++) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(1000) });
    if (response.ok) {
      ready = true;
      break;
    }
  } catch {
    // The server may still be binding its socket.
  }
  await setTimeout(250);
}
if (!ready) throw new Error(`Server did not become ready: ${url}`);
