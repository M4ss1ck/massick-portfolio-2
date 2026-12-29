import { describe, expect, it, vi } from "vitest";
import { fetchRepoMetadata } from "./github";

const jsonResponse = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
        status,
        headers: { "Content-Type": "application/json" },
    });

describe("fetchRepoMetadata", () => {
    it("requests the repo and maps the metadata", async () => {
        const fetchFn = vi.fn<typeof fetch>(async () =>
            jsonResponse({
                name: "next.js",
                description: "The React framework",
                homepage: "https://nextjs.org",
                topics: ["react", "nextjs"],
                created_at: "2020-01-01T00:00:00Z",
                html_url: "https://github.com/vercel/next.js",
            }),
        );

        const result = await fetchRepoMetadata(
            fetchFn,
            "vercel",
            "next.js",
        );

        expect(fetchFn).toHaveBeenCalledTimes(1);
        const [url, init] = fetchFn.mock.calls[0];
        expect(url).toBe("https://api.github.com/repos/vercel/next.js");
        expect(init?.method).toBe("GET");
        expect(init?.headers).toEqual({
            Accept: "application/vnd.github+json",
        });
        expect(result).toEqual({
            name: "next.js",
            description: "The React framework",
            homepage: "https://nextjs.org",
            topics: ["react", "nextjs"],
            created_at: "2020-01-01T00:00:00Z",
            html_url: "https://github.com/vercel/next.js",
        });
    });

    it("sends a bearer token only when given", async () => {
        const fetchFn = vi.fn<typeof fetch>(async () => jsonResponse({ name: "repo" }));

        await fetchRepoMetadata(fetchFn, "owner", "repo", "secret");

        const [, init] = fetchFn.mock.calls[0];
        expect(init?.headers).toEqual({
            Accept: "application/vnd.github+json",
            Authorization: "Bearer secret",
        });
    });

    it("defaults missing topics to an empty array and allows null fields", async () => {
        const fetchFn = vi.fn<typeof fetch>(async () =>
            jsonResponse({
                name: "repo",
                description: null,
                homepage: null,
                created_at: "2024-01-01T00:00:00Z",
                html_url: "https://github.com/owner/repo",
            }),
        );

        const result = await fetchRepoMetadata(fetchFn, "owner", "repo");

        expect(result.description).toBeNull();
        expect(result.homepage).toBeNull();
        expect(result.topics).toEqual([]);
    });

    it("throws a readable error on 404", async () => {
        const fetchFn = vi.fn<typeof fetch>(async () =>
            jsonResponse({ message: "Not Found" }, 404),
        );

        await expect(
            fetchRepoMetadata(fetchFn, "owner", "missing"),
        ).rejects.toThrow(
            "GitHub repo owner/missing not found or private: set GITHUB_TOKEN",
        );
    });

    it("throws an error including the status on other failures", async () => {
        const fetchFn = vi.fn<typeof fetch>(async () =>
            jsonResponse({ message: "Server Error" }, 500),
        );

        await expect(
            fetchRepoMetadata(fetchFn, "owner", "repo"),
        ).rejects.toThrow(/500/);
    });

    it("reports an unreachable GitHub as an upstream failure", async () => {
        const fetchFn = vi.fn<typeof fetch>(async () => {
            throw new TypeError("fetch failed");
        });

        await expect(
            fetchRepoMetadata(fetchFn, "owner", "repo"),
        ).rejects.toMatchObject({ code: "upstream_failure", status: 502 });
    });
});
