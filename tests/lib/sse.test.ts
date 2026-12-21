// The Server-Sent Events parser, fed the pieces a network might hand over. Made-up events only.
import { SseParser } from '../../src/lib/sse';

const imp = (n: number) => JSON.stringify({ id: `imp-${n}`, state: 'copying', files_done: n });

describe('SseParser', () => {
  test('one event in one piece', () => {
    expect(new SseParser().feed(`event: import\ndata: ${imp(1)}\n\n`)).toEqual([{ event: 'import', data: imp(1) }]);
  });

  test('an event split mid-line, mid-field and between lines', () => {
    const text = `event: import\ndata: ${imp(2)}\n\n`;
    for (let cut = 1; cut < text.length; cut++) {
      const p = new SseParser();
      const got = [...p.feed(text.slice(0, cut)), ...p.feed(text.slice(cut))];
      expect(got, `cut at ${cut}`).toEqual([{ event: 'import', data: imp(2) }]);
    }
  });

  test('byte by byte, with \\r\\n line ends split between pieces', () => {
    const text = `event: import\r\ndata: ${imp(3)}\r\n\r\nevent: ping\r\ndata: {}\r\n\r\n`;
    const p = new SseParser();
    const got = [...text].flatMap((c) => p.feed(c));
    expect(got).toEqual([
      { event: 'import', data: imp(3) },
      { event: 'ping', data: '{}' },
    ]);
  });

  test('several events in one piece, with a ping and a comment between', () => {
    const got = new SseParser().feed(`: keep-alive\n\nevent: import\ndata: ${imp(1)}\n\nevent: ping\ndata: \n\nevent: import\ndata: ${imp(2)}\n\n`);
    expect(got.map((e) => e.event)).toEqual(['import', 'ping', 'import']);
    expect(JSON.parse(got[2].data).id).toBe('imp-2');
  });

  test('an event without a closing blank line waits for it', () => {
    const p = new SseParser();
    expect(p.feed(`event: import\ndata: ${imp(4)}\n`)).toEqual([]);
    expect(p.feed('\n')).toEqual([{ event: 'import', data: imp(4) }]);
  });

  test('multi-line data, no space after the colon, ids, retry, a BOM and lone \\r line ends', () => {
    const p = new SseParser();
    // the last \r could be half of \r\n, so the event comes with the next piece
    expect(p.feed('\uFEFFid: 7\rretry: 2500\revent:import\rdata:a\rdata: b\r\r')).toEqual([]);
    const got = p.feed(': next');
    expect(got).toEqual([{ event: 'import', data: 'a\nb', id: '7' }]);
    expect(p.retry).toBe(2500);
  });

  test('no event name means "message"; an empty event (no data) is not sent', () => {
    expect(new SseParser().feed('event: import\n\ndata: x\n\n')).toEqual([{ event: 'message', data: 'x' }]);
  });

  test('reset() drops a half-received event', () => {
    const p = new SseParser();
    p.feed('event: import\ndata: {"half"');
    p.reset();
    expect(p.feed(`event: ping\ndata: {}\n\n`)).toEqual([{ event: 'ping', data: '{}' }]);
  });
});
