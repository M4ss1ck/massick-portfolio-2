import { describe, expect, it } from "vitest";
import { repoNameToTitle } from "./repoNameToTitle";

describe("repoNameToTitle", () => {
    it("splits on hyphens and capitalises each word", () => {
        expect(repoNameToTitle("my-cool-app")).toBe("My Cool App");
    });

    it("splits on underscores too", () => {
        expect(repoNameToTitle("my_cool_app")).toBe("My Cool App");
        expect(repoNameToTitle("my-cool_app")).toBe("My Cool App");
    });

    it("keeps the rest of each word as is", () => {
        expect(repoNameToTitle("my-API-app")).toBe("My API App");
        expect(repoNameToTitle("myApp")).toBe("MyApp");
    });

    it("handles dots as plain characters", () => {
        expect(repoNameToTitle("next.js")).toBe("Next.js");
    });
});
