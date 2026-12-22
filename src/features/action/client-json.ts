const JSON_HEADERS = { accept: "application/json", "content-type": "application/json" } as const;

export async function readPayload(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

export function jsonErrorMessage(payload: unknown): string {
  return payload &&
    typeof payload === "object" &&
    "error" in payload &&
    payload.error &&
    typeof payload.error === "object" &&
    "message" in payload.error &&
    typeof payload.error.message === "string"
    ? payload.error.message
    : "Something went wrong. Try again.";
}

export async function readJson(response: Response): Promise<unknown> {
  const payload = await readPayload(response);
  if (response.ok && payload && typeof payload === "object" && "ok" in payload && payload.ok === true && "data" in payload) {
    return payload.data;
  }
  throw new Error(jsonErrorMessage(payload));
}

export async function postJsonResponse(url: string, body: unknown): Promise<Response> {
  return fetch(url, {
    method: "POST",
    headers: JSON_HEADERS,
    body: JSON.stringify(body),
  });
}

export async function postJson(url: string, body: unknown): Promise<unknown> {
  return readJson(await postJsonResponse(url, body));
}

export async function sendJson(url: string, method: "PATCH" | "DELETE", body?: unknown): Promise<unknown> {
  const response = await fetch(url, {
    method,
    headers: JSON_HEADERS,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return readJson(response);
}
