import { describe, expect, it } from "vitest";
import { parseRepoUrl } from "./parseRepoUrl";

describe("parseRepoUrl", () => {
    it("parses a standard GitHub repo URL", () => {
        expect(parseRepoUrl("https://github.com/M4ss1ck/massick-portfolio")).toEqual({
            owner: "M4ss1ck",
            repo: "massick-portfolio",
            url: "https://github.com/M4ss1ck/massick-portfolio",
        });
    });

    it("strips a trailing slash and a trailing .git", () => {
        expect(parseRepoUrl("https://github.com/owner/repo/")).toEqual({
            owner: "owner",
            repo: "repo",
            url: "https://github.com/owner/repo",
        });
        expect(parseRepoUrl("https://github.com/owner/repo.git")).toEqual({
            owner: "owner",
            repo: "repo",
            url: "https://github.com/owner/repo",
        });
        expect(parseRepoUrl("https://github.com/owner/repo.git/")).toEqual({
            owner: "owner",
            repo: "repo",
            url: "https://github.com/owner/repo",
        });
    });

    it("accepts www.github.com and normalizes the stored url", () => {
        expect(parseRepoUrl("https://www.github.com/owner/repo")).toEqual({
            owner: "owner",
            repo: "repo",
            url: "https://github.com/owner/repo",
        });
    });

    it("rejects non-GitHub hosts", () => {
        expect(() => parseRepoUrl("https://gitlab.com/owner/repo")).toThrow(
            /github\.com/i,
        );
        expect(() => parseRepoUrl("https://notgithub.com/owner/repo")).toThrow(
            /github\.com/i,
        );
    });

    it("rejects URLs without an owner and repo", () => {
        expect(() => parseRepoUrl("https://github.com/owner")).toThrow(
            /owner.*repo|repo/i,
        );
        expect(() => parseRepoUrl("https://github.com/")).toThrow(
            /owner.*repo|repo/i,
        );
    });

    it("rejects strings that are not URLs", () => {
        expect(() => parseRepoUrl("not a url")).toThrow();
    });
});
