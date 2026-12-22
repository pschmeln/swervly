import { afterEach, describe, expect, it, vi } from "vitest";
import { postJson, readJson, sendJson } from "@/features/action/client-json";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("My Plan client JSON helper", () => {
  it("returns data from an ok { ok: true, data } response", async () => {
    const data = { planId: "p1" };
    await expect(readJson(Response.json({ ok: true, data }))).resolves.toEqual(data);
  });

  it("throws the server error message when the response is not ok", async () => {
    const response = Response.json({ ok: false, error: { message: "Could not save your check-in." } }, { status: 400 });
    await expect(readJson(response)).rejects.toThrow("Could not save your check-in.");
  });

  it("throws the generic message when a non-ok body has no error string", async () => {
    const response = Response.json({ ok: false, error: { message: 12 } }, { status: 500 });
    await expect(readJson(response)).rejects.toThrow("Something went wrong. Try again.");
  });

  it("throws the generic message when JSON is malformed", async () => {
    const response = new Response("not-json", { status: 200, headers: { "content-type": "application/json" } });
    await expect(readJson(response)).rejects.toThrow("Something went wrong. Try again.");
  });

  it("throws the generic message when an ok body is missing data", async () => {
    await expect(readJson(Response.json({ ok: true }))).rejects.toThrow("Something went wrong. Try again.");
  });

  it("posts JSON and returns data on success", async () => {
    const fetchMock = vi.fn(async () => Response.json({ ok: true, data: { saved: true } }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(postJson("/api/action/setup", { step: 1 })).resolves.toEqual({ saved: true });
    expect(fetchMock).toHaveBeenCalledWith("/api/action/setup", {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({ step: 1 }),
    });
  });

  it("lets a network error from fetch reject unchanged", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }),
    );
    await expect(postJson("/api/action/setup", {})).rejects.toThrow("Failed to fetch");
  });

  it("sends PATCH and DELETE through sendJson with the same JSON handling", async () => {
    const fetchMock = vi.fn(async () => Response.json({ ok: true, data: { deleted: true } }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(sendJson("/api/action/tasks/t1", "DELETE")).resolves.toEqual({ deleted: true });
    expect(fetchMock).toHaveBeenCalledWith("/api/action/tasks/t1", {
      method: "DELETE",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: undefined,
    });
  });
});
