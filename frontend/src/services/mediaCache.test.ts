import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  acquireMedia,
  cachedMediaUrl,
  clearMediaCache,
  MAX_UNUSED_MEDIA_BYTES,
} from "./mediaCache";

const fetchMock = vi.fn();
const revoke = vi.fn();
let created = 0;

/** A download answering with a file of the given size. */
function answerWith(size: number) {
  fetchMock.mockResolvedValue({
    ok: true,
    status: 200,
    blob: () => Promise.resolve({ size } as Blob),
  });
}

async function view(src: string) {
  const media = acquireMedia(src);
  await media.loading;
  return media;
}

beforeEach(() => {
  created = 0;
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal(
    "URL",
    Object.assign(URL, {
      createObjectURL: () => `blob:${(created += 1)}`,
      revokeObjectURL: revoke,
    }),
  );
});

afterEach(() => {
  clearMediaCache();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  fetchMock.mockReset();
});

describe("mediaCache", () => {
  it("downloads a file once for everything that shows it", async () => {
    answerWith(10);

    const [first, second] = await Promise.all([
      acquireMedia("/api/media/a").loading,
      acquireMedia("/api/media/a").loading,
    ]);

    expect(first).toBe(second);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("keeps a small file ready after it was closed", async () => {
    answerWith(10);
    (await view("/api/media/a")).release();

    expect(cachedMediaUrl("/api/media/a")).toBe("blob:1");
    expect(revoke).not.toHaveBeenCalled();
  });

  it("frees the least recently used files above the limit", async () => {
    answerWith(MAX_UNUSED_MEDIA_BYTES / 2);
    (await view("/api/media/a")).release();
    (await view("/api/media/b")).release();
    (await view("/api/media/a")).release();
    (await view("/api/media/c")).release();

    expect(cachedMediaUrl("/api/media/b")).toBeUndefined();
    expect(revoke.mock.calls).toEqual([["blob:2"]]);
    expect(cachedMediaUrl("/api/media/a")).toBe("blob:1");
    expect(cachedMediaUrl("/api/media/c")).toBe("blob:3");
  });

  it("never frees a file that is still shown", async () => {
    answerWith(MAX_UNUSED_MEDIA_BYTES + 1);
    const shown = await view("/api/media/a");
    const alsoShown = await view("/api/media/a");
    shown.release();
    shown.release();
    expect(revoke).not.toHaveBeenCalled();

    alsoShown.release();
    expect(revoke).toHaveBeenCalledWith("blob:1");
  });

  it("tries again after a failed download", async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 503 });
    await expect(acquireMedia("/api/media/a").loading).rejects.toThrow("503");

    answerWith(10);
    await expect(acquireMedia("/api/media/a").loading).resolves.toBe("blob:1");
  });

  it("frees everything on logout, also what is still downloading", async () => {
    answerWith(10);
    await view("/api/media/a");
    const late = acquireMedia("/api/media/b").loading;
    clearMediaCache();

    await expect(late).rejects.toThrow();
    expect(revoke.mock.calls).toEqual([["blob:1"]]);
    expect(created).toBe(1);
    expect(cachedMediaUrl("/api/media/a")).toBeUndefined();
    expect(cachedMediaUrl("/api/media/b")).toBeUndefined();
  });
});
