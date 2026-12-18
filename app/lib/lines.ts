/** Lines out of a pipe that delivers bytes in chunks; a chunk may end inside a character. */
export class LineBuffer {
  private readonly decoder = new TextDecoder();
  private rest = '';

  push(chunk: Uint8Array): string[] {
    const parts = this.decoder.decode(chunk, { stream: true }).split('\n');
    const head = parts.shift() ?? '';
    if (parts.length === 0) {
      this.rest += head;
      return [];
    }
    const lines = [this.rest + head, ...parts.slice(0, -1)];
    this.rest = parts.at(-1) ?? '';
    return lines;
  }
}
