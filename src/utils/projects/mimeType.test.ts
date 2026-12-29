import { describe, expect, it } from "vitest";
import { detectMimeType } from "./mimeType";

const bytes = (...values: number[]): Uint8Array => Uint8Array.from(values);

describe("detectMimeType", () => {
    it("detects PNG from magic bytes", () => {
        expect(
            detectMimeType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)),
        ).toBe("image/png");
    });

    it("detects JPEG from magic bytes", () => {
        expect(detectMimeType(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe(
            "image/jpeg",
        );
    });

    it("detects GIF from magic bytes", () => {
        const gif87a = new TextEncoder().encode("GIF87a");
        const gif89a = new TextEncoder().encode("GIF89a");
        expect(detectMimeType(gif87a)).toBe("image/gif");
        expect(detectMimeType(gif89a)).toBe("image/gif");
    });

    it("detects WebP from magic bytes", () => {
        const header = new TextEncoder().encode("RIFF0000WEBPVP8 ");
        expect(detectMimeType(header)).toBe("image/webp");
    });

    it("returns undefined for anything else", () => {
        expect(detectMimeType(bytes(1, 2, 3))).toBeUndefined();
        expect(detectMimeType(bytes())).toBeUndefined();
        expect(
            detectMimeType(new TextEncoder().encode("<svg></svg>")),
        ).toBeUndefined();
    });
});
