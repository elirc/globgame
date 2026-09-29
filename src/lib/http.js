import { createHash, timingSafeEqual, randomUUID } from "node:crypto";
import { InputError } from "./puzzles/validation.js";
export function requireAuthor(request) {
  const configured = process.env.GLOBS_AUTHOR_TOKEN;
  if (
    !configured ||
    configured.length < 32 ||
    /change|replace|example|placeholder/i.test(configured)
  )
    throw new InputError(
      "Puzzle authoring is not configured. Set a generated author token on the server.",
      503,
    );
  const supplied = request.headers.get("authorization") ?? "";
  if (supplied.length > 512 || !supplied.startsWith("Bearer "))
    throw new InputError("Author token required.", 401);
  const hash = (value) => createHash("sha256").update(value).digest();
  if (!timingSafeEqual(hash(supplied.slice(7)), hash(configured)))
    throw new InputError("Author token is invalid.", 401);
  const origin = request.headers.get("origin");
  // Next may rewrite request.url to an internal hostname. Browsers send the
  // public authority in Host; do not compare their Origin with the internal URL.
  const requestUrl = new URL(request.url);
  const publicOrigin = `${requestUrl.protocol}//${request.headers.get("host") || requestUrl.host}`;
  if (origin && origin !== publicOrigin)
    throw new InputError("Cross-origin authoring is not allowed.", 403);
}
export async function readJson(request) {
  if (
    !(request.headers.get("content-type") ?? "")
      .toLowerCase()
      .startsWith("application/json")
  )
    throw new InputError("Use application/json.", 415);
  if (Number(request.headers.get("content-length")) > 32768)
    throw new InputError("Request exceeds 32 KiB.", 413);
  if (!request.body) throw new InputError("JSON body is required.");
  const reader = request.body.getReader();
  let bytes = 0;
  const chunks = [];
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 32768) {
        await reader.cancel();
        throw new InputError("Request exceeds 32 KiB.", 413);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new InputError("Body is not valid JSON.");
  }
}
export function respond(body, status = 200, headers = {}) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store", ...headers },
  });
}
export async function handle(request, work, { author = true } = {}) {
  const requestId = randomUUID();
  try {
    if (author) requireAuthor(request);
    const response = await work();
    response.headers.set("X-Request-Id", requestId);
    return response;
  } catch (error) {
    const status =
      error instanceof InputError
        ? error.status
        : error.code === "P2002"
          ? 409
          : error.code === "P2003"
            ? 409
            : 503;
    const message =
      error instanceof InputError
        ? error.message
        : error.code === "P2002"
          ? "A puzzle already occupies this locale, size and date."
          : error.code === "P2003"
            ? "Related records prevent this operation."
            : "The puzzle store is unavailable. Try again after checking the local database.";
    if (status >= 500)
      console.error(
        JSON.stringify({ event: "puzzle_request_failed", requestId, status }),
      );
    return respond({ error: message, requestId }, status, {
      "X-Request-Id": requestId,
    });
  }
}
