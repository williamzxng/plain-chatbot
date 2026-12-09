export class RequestError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
export const MAX_BODY = 192 * 1024;

export async function readBody(request: Request) {
  if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") {
    throw new RequestError(415, "Send application/json.");
  }
  const tooLarge = () => new RequestError(413, "Request exceeds the 192 KiB body limit.");
  if (Number(request.headers.get("content-length")) > MAX_BODY) throw tooLarge();
  const reader = request.body?.getReader();
  if (!reader) throw new RequestError(400, "Missing JSON body.");
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const {value, done} = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_BODY) {
        void reader.cancel().catch(() => {});
        throw tooLarge();
      }
      chunks.push(value);
    }
    const parsed = JSON.parse(new TextDecoder("utf-8", {fatal:true}).decode(Buffer.concat(chunks)));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
    return parsed;
  } catch (e) {
    if (e instanceof RequestError) throw e;
    throw new RequestError(400, "Invalid JSON request.");
  } finally {
    reader.releaseLock();
  }
}
