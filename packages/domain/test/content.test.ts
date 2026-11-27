import { describe, expect, it } from "vitest";
import { extractHashtags, mimeCompatible, rankScore, sniffMime, trendingScore } from "../src";

const bytes = (...b: number[]) => new Uint8Array([...b, ...new Array(16).fill(0)]);

describe("sniffMime", () => {
  it("recognises containers by magic bytes", () => {
    expect(sniffMime(bytes(0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d))).toBe("video/mp4");
    expect(sniffMime(bytes(0, 0, 0, 0x14, 0x66, 0x74, 0x79, 0x70, 0x71, 0x74, 0x20, 0x20))).toBe("video/quicktime");
    expect(sniffMime(bytes(0x1a, 0x45, 0xdf, 0xa3))).toBe("video/webm");
    expect(sniffMime(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe("image/jpeg");
    expect(sniffMime(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))).toBe("image/png");
    expect(sniffMime(bytes(0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50))).toBe("image/webp");
  });
  it("rejects unknown or disguised content", () => {
    expect(sniffMime(new TextEncoder().encode("<script>alert(1)</script>"))).toBeNull();
    expect(sniffMime(bytes(0x4d, 0x5a))).toBeNull(); // Windows executable
  });
  it("treats mp4 and quicktime as compatible", () => {
    expect(mimeCompatible("video/quicktime", "video/mp4")).toBe(true);
    expect(mimeCompatible("video/webm", "video/mp4")).toBe(false);
  });
});

describe("extractHashtags", () => {
  it("extracts unique lower-case tags, including non-Latin scripts", () => {
    expect(extractHashtags("Fresh #Flatbread and #flatbread #DubaiFood!")).toEqual(["flatbread", "dubaifood"]);
    expect(extractHashtags("#São_Paulo #مطبخ")).toEqual(["são_paulo", "مطبخ"]);
  });
  it("ignores emails, anchors and single characters", () => {
    expect(extractHashtags("mail me a#b or see page#section, #a")).toEqual([]);
  });
  it("caps at 12 tags", () => {
    expect(extractHashtags(Array.from({ length: 20 }, (_, i) => `#tag${i}`).join(" "))).toHaveLength(12);
  });
});

describe("ranking", () => {
  const now = new Date("2026-11-28T12:00:00Z");
  const base = { views: 100, likes: 10, comments: 2, saves: 1, shares: 0 };
  it("prefers fresher content at equal engagement", () => {
    const fresh = rankScore({ ...base, publishedAt: new Date("2026-11-28T10:00:00Z") }, now);
    const old = rankScore({ ...base, publishedAt: new Date("2026-11-20T10:00:00Z") }, now);
    expect(fresh).toBeGreaterThan(old);
  });
  it("rewards engagement with diminishing returns", () => {
    const t = new Date("2026-11-28T00:00:00Z");
    const a = rankScore({ ...base, likes: 10, publishedAt: t }, now);
    const b = rankScore({ ...base, likes: 1000, publishedAt: t }, now);
    expect(b).toBeGreaterThan(a);
    expect(b / a).toBeLessThan(5);
  });
  it("applies follow and interest boosts", () => {
    const t = new Date("2026-11-28T00:00:00Z");
    expect(rankScore({ ...base, publishedAt: t, followed: true, interestMatch: true }, now)).toBeGreaterThan(rankScore({ ...base, publishedAt: t }, now));
  });
  it("trending favours recent velocity", () => {
    expect(trendingScore({ ...base, likes: 50, publishedAt: new Date("2026-11-28T08:00:00Z") }, now))
      .toBeGreaterThan(trendingScore({ ...base, likes: 50, publishedAt: new Date("2026-11-24T08:00:00Z") }, now));
  });
});
