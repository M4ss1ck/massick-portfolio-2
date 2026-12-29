import { describe, expect, it } from "vitest";
import {
    MAX_COVER_BYTES,
    parseDraftRequest,
    parseDryRun,
} from "./parseDraftRequest";

type Field = [string, string | File];

const REQUIRED: Field[] = [
    ["repoUrl", "https://github.com/owner/repo"],
    ["en", new File(["# English"], "en.md")],
    ["es", "# Espanol"],
];

const requestWith = (fields: Field[]): Request => {
    const body = new FormData();
    for (const [name, value] of fields) {
        body.append(name, value);
    }
    return new Request("http://localhost/api/v1/projects", {
        method: "POST",
        body,
    });
};

const parseWith = (...extra: Field[]) =>
    parseDraftRequest(requestWith([...REQUIRED, ...extra]));

describe("parseDraftRequest", () => {
    it("accepts Markdown as a file or as text and applies defaults", async () => {
        expect(await parseWith()).toEqual({
            repoUrl: "https://github.com/owner/repo",
            en: { markdown: "# English" },
            es: { markdown: "# Espanol" },
            tags: [],
            isFavorite: false,
            relatedProjectIds: [],
            force: false,
        });
    });

    it("maps every optional field", async () => {
        const input = await parseWith(
            ["enTitle", "Title"],
            ["esTitle", "Titulo"],
            ["enDescription", "Desc"],
            ["esDescription", "Descripcion"],
            ["demo", "https://demo.example.com"],
            ["tag", "CLI"],
            ["tag", "Next.js"],
            ["cover", new File(["png"], "cover.png")],
            ["favorite", "true"],
            ["date", "2024-02-29"],
            ["related", "7"],
            ["related", "8"],
            ["related", "7"],
            ["force", "true"],
        );

        expect(input).toEqual({
            repoUrl: "https://github.com/owner/repo",
            en: { title: "Title", description: "Desc", markdown: "# English" },
            es: {
                title: "Titulo",
                description: "Descripcion",
                markdown: "# Espanol",
            },
            demo: "https://demo.example.com",
            tags: ["CLI", "Next.js"],
            cover: { data: Buffer.from("png"), filename: "cover.png" },
            isFavorite: true,
            publishedDate: "2024-02-29T12:00:00.000Z",
            relatedProjectIds: [7, 8],
            force: true,
        });
    });

    it.each(["repoUrl", "en", "es"])("requires %s", async (name) => {
        const fields = REQUIRED.filter(([field]) => field !== name);
        for (const request of [
            requestWith(fields),
            requestWith([...fields, [name, "  "]]),
        ]) {
            await expect(parseDraftRequest(request)).rejects.toMatchObject({
                code: "invalid_request",
                message: expect.stringContaining(`"${name}"`),
            });
        }
    });

    it.each<Field>([
        ["title", "unknown field"],
        ["repoUrl", "https://github.com/owner/other"],
        ["favorite", "yes"],
        ["force", "1"],
        ["date", "2024-02-30"],
        ["date", "2024-2-3"],
        ["date", "yesterday"],
        ["demo", "javascript:alert(1)"],
        ["demo", "example.com"],
        ["related", "abc"],
        ["related", "0"],
        ["related", "1.5"],
        ["related", "99999999999"],
        ["tag", " "],
        ["cover", "cover.png"],
        ["enTitle", new File(["x"], "title.txt")],
    ])("rejects %s=%s", async (name, value) => {
        await expect(parseWith([name, value])).rejects.toMatchObject({
            code: "invalid_request",
            message: expect.stringContaining(`"${name}"`),
        });
    });

    it("catches a curl call that forgot the @ before a Markdown file", async () => {
        const request = requestWith([
            REQUIRED[0],
            ["en", "en.md"],
            REQUIRED[2],
        ]);

        await expect(parseDraftRequest(request)).rejects.toThrow(
            "-F en=@en.md",
        );
    });

    it("accepts a cover at the limit and rejects one byte more", async () => {
        const cover = (size: number): Field => [
            "cover",
            new File([new Uint8Array(size)], "cover.png"),
        ];

        await expect(parseWith(cover(MAX_COVER_BYTES))).resolves.toBeDefined();
        await expect(
            parseWith(cover(MAX_COVER_BYTES + 1)),
        ).rejects.toMatchObject({ code: "cover_too_large", status: 413 });
    });

    it("rejects an oversized body from its content-length", async () => {
        const request = new Request("http://localhost", {
            method: "POST",
            headers: {
                "content-type": "multipart/form-data; boundary=x",
                "content-length": "4500001",
            },
            body: "x",
        });

        await expect(parseDraftRequest(request)).rejects.toMatchObject({
            code: "cover_too_large",
        });
    });

    it("rejects bodies that are not valid multipart", async () => {
        const send = (contentType: string) =>
            parseDraftRequest(
                new Request("http://localhost", {
                    method: "POST",
                    headers: { "content-type": contentType },
                    body: "{}",
                }),
            );

        await expect(send("application/json")).rejects.toMatchObject({
            code: "unsupported_media_type",
            status: 415,
        });
        await expect(
            send("multipart/form-data; boundary=x"),
        ).rejects.toMatchObject({ code: "invalid_request" });
    });
});

describe("parseDryRun", () => {
    it.each([
        ["", false],
        ["dryRun=false", false],
        ["dryRun=true", true],
    ])("reads %j as %s", (query, expected) => {
        expect(parseDryRun(new URLSearchParams(query))).toBe(expected);
    });

    it.each(["dryrun=true", "dryRun=1", "dryRun", "dryRun=true&dryRun=false"])(
        "rejects %j instead of creating a draft",
        (query) => {
            expect(() => parseDryRun(new URLSearchParams(query))).toThrow(
                expect.objectContaining({ code: "invalid_request" }),
            );
        },
    );
});
