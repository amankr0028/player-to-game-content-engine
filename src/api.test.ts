import { afterEach, describe, expect, it, vi } from "vitest";
import { generateWithProvider } from "./api";
import { defaultProfile } from "./types";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("provider API client", () => {
  it("does not send a profile when the server has no configured provider", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true, providerConfigured: false }), {
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(generateWithProvider(defaultProfile)).rejects.toThrow("not configured");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe("/api/health");
  });
});
