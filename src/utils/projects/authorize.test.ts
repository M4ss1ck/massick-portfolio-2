import { describe, expect, it } from "vitest";
import { authorize } from "./authorize";

describe("authorize", () => {
    it("accepts the exact key as a bearer token", () => {
        expect(() => authorize("Bearer s3cret", "s3cret")).not.toThrow();
        expect(() => authorize("bearer s3cret", "s3cret")).not.toThrow();
    });

    it.each([
        ["no header", null],
        ["empty header", ""],
        ["empty token", "Bearer "],
        ["wrong key", "Bearer nope"],
        ["key prefix", "Bearer s3cre"],
        ["missing scheme", "s3cret"],
        ["other scheme", "Basic s3cret"],
    ])("rejects %s", (_name, header) => {
        expect(() => authorize(header, "s3cret")).toThrow(
            expect.objectContaining({ code: "unauthorized", status: 401 }),
        );
    });

    it.each([undefined, "", "  "])(
        "refuses everything when the key is %j",
        (key) => {
            for (const header of [null, "Bearer ", "Bearer undefined"]) {
                expect(() => authorize(header, key)).toThrow(
                    expect.objectContaining({
                        code: "not_configured",
                        status: 503,
                    }),
                );
            }
        },
    );
});
