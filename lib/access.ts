// The supplied start commands bind Next.js to the loopback interface.
export function checkLocalOrigin(request: Request, configured = process.env.CHAT_ORIGIN) {
  let local: URL;
  try {
    local = new URL(configured || "");
    if (!["127.0.0.1", "localhost", "[::1]"].includes(local.hostname) || local.origin !== configured) throw new Error();
  } catch {
    return Response.json({error:"Configure CHAT_ORIGIN with the local chatbot address."}, {status:503});
  }
  const origin = request.headers.get("origin");
  if (request.headers.get("host") !== local.host || (origin && origin !== local.origin)) {
    return Response.json({error:"Use the configured local chatbot address."}, {status:403});
  }
  return null;
}
