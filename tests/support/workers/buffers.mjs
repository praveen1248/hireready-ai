// Buffers don't count towards Node's heap limit. Stops growing at 1 GB, in case the limit under test fails.
const buffers = [];
while (buffers.length < 256) {
  buffers.push(new Uint8Array(4 * 1024 * 1024).fill(1));
  const until = Date.now() + 10;
  while (Date.now() < until);
}
for (;;);
