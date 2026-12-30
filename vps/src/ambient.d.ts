interface ReadableStreamBYOBReader {
  readAtLeast(minBytes: number, view: ArrayBufferView): Promise<ReadableStreamReadResult<Uint8Array>>;
}
