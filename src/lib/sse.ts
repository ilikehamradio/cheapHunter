/**
 * A Server-Sent Events parser (the text/event-stream format), fed whatever pieces the network hands over: an
 * event may be split anywhere, even between \r and \n, and one piece may hold several events.
 * https://html.spec.whatwg.org/multipage/server-sent-events.html#event-stream-interpretation
 */
export type SseEvent = { event: string; data: string; id?: string };

export class SseParser {
  private buf = '';
  private started = false;
  private data: string[] = [];
  private type = '';
  private lastId: string | undefined;
  /** The reconnect delay the server asked for (retry:), in ms. */
  retry: number | undefined;

  feed(chunk: string): SseEvent[] {
    if (!this.started && chunk) {
      this.started = true;
      if (chunk.charCodeAt(0) === 0xfeff) chunk = chunk.slice(1);
    }
    this.buf += chunk;
    const out: SseEvent[] = [];
    const re = /\r\n|\r|\n/g;
    let start = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(this.buf))) {
      // a \r at the very end may be the first half of \r\n: wait for the next piece
      if (m[0] === '\r' && m.index === this.buf.length - 1) break;
      this.line(this.buf.slice(start, m.index), out);
      start = re.lastIndex;
    }
    this.buf = this.buf.slice(start);
    return out;
  }

  /** Forget a half-received event (after a reconnect). The last id and retry are kept, as the spec says. */
  reset() {
    this.buf = '';
    this.started = false;
    this.data = [];
    this.type = '';
  }

  private line(line: string, out: SseEvent[]) {
    if (line === '') {
      if (this.data.length) out.push({ event: this.type || 'message', data: this.data.join('\n'), ...(this.lastId !== undefined ? { id: this.lastId } : {}) });
      this.data = [];
      this.type = '';
      return;
    }
    if (line.startsWith(':')) return; // a comment (keep-alive)
    const i = line.indexOf(':');
    const field = i < 0 ? line : line.slice(0, i);
    let value = i < 0 ? '' : line.slice(i + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'data') this.data.push(value);
    else if (field === 'event') this.type = value;
    else if (field === 'id') {
      if (!value.includes('\0')) this.lastId = value;
    } else if (field === 'retry' && /^\d+$/.test(value)) this.retry = Number(value);
  }
}
