import { describe, expect, it } from "vitest";
import { matchTags, tagKey } from "./tags";

describe("tagKey", () => {
    it("lowercases and removes spaces, dots, hyphens and underscores", () => {
        expect(tagKey("Next.js")).toBe("nextjs");
        expect(tagKey("React Native")).toBe("reactnative");
        expect(tagKey("react-native")).toBe("reactnative");
        expect(tagKey("Tailwind_CSS")).toBe("tailwindcss");
        expect(tagKey("TypeScript")).toBe("typescript");
    });
});

describe("matchTags", () => {
    it("reuses existing tags for equivalent keys", () => {
        const existing = [
            { id: 1, name: "Next.js" },
            { id: 2, name: "TypeScript" },
            { id: 3, name: "React Native" },
        ];

        expect(
            matchTags(["nextjs", "typescript", "react-native"], existing),
        ).toEqual({
            reuse: existing,
            create: [],
        });
    });

    it("creates tags that do not match anything", () => {
        const existing = [{ id: 1, name: "Next.js" }];

        expect(matchTags(["nextjs", "brand-new"], existing)).toEqual({
            reuse: [{ id: 1, name: "Next.js" }],
            create: ["brand-new"],
        });
    });

    it("dedupes wanted tags case-insensitively, keeping the first spelling", () => {
        const existing = [{ id: 1, name: "Next.js" }];

        expect(
            matchTags(["React Native", "react-native", "react native"], existing),
        ).toEqual({
            reuse: [],
            create: ["React Native"],
        });
    });

    it("dedupes duplicates against existing tags too", () => {
        const existing = [{ id: 1, name: "Next.js" }];

        expect(matchTags(["nextjs", "Next.js", "NEXTJS"], existing)).toEqual({
            reuse: [{ id: 1, name: "Next.js" }],
            create: [],
        });
    });
});
