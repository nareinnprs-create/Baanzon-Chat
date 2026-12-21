const LF = String.fromCharCode(10);

export function parseSSEBlocks(buffer) {
  const blocks = buffer.split(LF + LF);
  const rest = blocks.pop() ?? '';
  const events = [];
  for (const block of blocks) {
    const dataLines = block
      .split(LF)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trimStart());
    if (dataLines.length === 0) {
      continue;
    }
    const raw = dataLines.join(LF); try { events.push(JSON.parse(raw)); } catch { events.push(raw); }
  }
  return { events, rest };
}
