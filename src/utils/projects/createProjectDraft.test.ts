import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SerializedEditorState } from "@payloadcms/richtext-lexical/lexical";
import type { Payload } from "payload";
import sharp from "sharp";
import {
    createProjectDraft,
    planProjectDraft,
    summarizePlan,
    type ProjectDraftInput,
} from "./createProjectDraft";

type AnyArgs = Record<string, unknown> & { collection: string };

const PNG_BYTES = Uint8Array.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0,
]);

const jsonResponse = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
        status,
        headers: { "Content-Type": "application/json" },
    });

const defaultMetadata = {
    name: "my-cool-app",
    description: "Repo description",
    homepage: "https://example.com",
    topics: ["react", "typescript"],
    created_at: "2024-01-02T03:04:05Z",
    html_url: "https://github.com/owner/my-cool-app",
};

const createFakeFetch = (
    options: {
        metadata?: Record<string, unknown>;
        apiStatus?: number;
        coverStatus?: number;
    } = {},
) =>
    vi.fn<typeof fetch>(async (input) => {
        const url =
            typeof input === "string"
                ? input
                : input instanceof URL
                  ? input.href
                  : input.url;
        if (url.startsWith("https://api.github.com/")) {
            return jsonResponse(
                options.metadata ?? defaultMetadata,
                options.apiStatus ?? 200,
            );
        }
        if (url.startsWith("https://opengraph.githubassets.com/")) {
            return new Response(PNG_BYTES, {
                status: options.coverStatus ?? 200,
                headers: { "Content-Type": "image/png" },
            });
        }
        return new Response("not found", { status: 404 });
    });

type FakePayloadOptions = {
    existingProjects?: { id: number }[];
    existingTags?: { id: number; name: string }[];
    failOnEsUpdate?: Error;
    failOnProjectCreate?: Error;
    failOnDelete?: Error;
};

const createFakePayload = (options: FakePayloadOptions = {}) => {
    const calls = {
        find: [] as AnyArgs[],
        create: [] as AnyArgs[],
        update: [] as AnyArgs[],
        delete: [] as AnyArgs[],
    };
    const ids = { tag: 500, media: 600, project: 700 };

    const payload = {
        config: {},
        logger: { error: vi.fn() },
        find: vi.fn(async (args: AnyArgs) => {
            calls.find.push(args);
            if (args.collection === "projects") {
                const where = args.where as { id?: { in: number[] } };
                if (where.id) {
                    return {
                        docs: where.id.in
                            .filter((id) => id < 100)
                            .map((id) => ({ id })),
                    };
                }
                return { docs: options.existingProjects ?? [] };
            }
            if (args.collection === "tags") {
                return { docs: options.existingTags ?? [] };
            }
            return { docs: [] };
        }),
        create: vi.fn(async (args: AnyArgs) => {
            calls.create.push(args);
            if (args.collection === "tags") {
                ids.tag += 1;
                const data = args.data as { name: string };
                return { id: ids.tag, name: data.name };
            }
            if (args.collection === "media") {
                ids.media += 1;
                return { id: ids.media };
            }
            if (args.collection === "projects") {
                if (options.failOnProjectCreate) {
                    throw options.failOnProjectCreate;
                }
                ids.project += 1;
                return { id: ids.project };
            }
            return { id: 1 };
        }),
        update: vi.fn(async (args: AnyArgs) => {
            calls.update.push(args);
            if (options.failOnEsUpdate) {
                throw options.failOnEsUpdate;
            }
            return { id: args.id };
        }),
        delete: vi.fn(async (args: AnyArgs) => {
            calls.delete.push(args);
            if (options.failOnDelete) {
                throw options.failOnDelete;
            }
            return { docs: [] };
        }),
    };

    return { payload: payload as unknown as Payload, calls };
};

const createFakeConvert = () =>
    vi.fn(async (_payload: Payload, markdown: string) => {
        return {
            root: {
                type: "root",
                children: [],
                version: 1,
                direction: null,
                format: "",
                indent: 0,
                markdown,
            },
        } as unknown as SerializedEditorState;
    });

const baseInput = (
    overrides: Partial<ProjectDraftInput> = {},
): ProjectDraftInput => ({
    repoUrl: "https://github.com/owner/my-cool-app",
    en: { markdown: "# English" },
    es: { markdown: "# Espanol" },
    ...overrides,
});

const findCreate = (calls: AnyArgs[], collection: string) =>
    calls.find((call) => call.collection === collection);

describe("planProjectDraft", () => {
    beforeEach(() => {
        vi.stubEnv("NEXT_PUBLIC_SERVER_URL", undefined);
        vi.stubEnv("GITHUB_TOKEN", undefined);
    });

    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it("maps metadata and content into a plan without writing or fetching the cover", async () => {
        const { payload, calls } = createFakePayload();
        const fetchFn = createFakeFetch();
        const convertMarkdown = createFakeConvert();

        const plan = await planProjectDraft(payload, baseInput(), {
            fetch: fetchFn,
            convertMarkdown,
        });

        expect(plan.url).toBe("https://github.com/owner/my-cool-app");
        expect(plan.en.title).toBe("My Cool App");
        expect(plan.en.description).toBe("Repo description");
        expect(plan.es.title).toBe("My Cool App");
        expect(plan.es.description).toBeUndefined();
        expect(plan.demo).toBe("https://example.com");
        expect(plan.publishedDate).toBe("2024-01-02T03:04:05Z");
        expect(plan.isFavorite).toBe(false);
        expect(plan.relatedProjectIds).toEqual([]);
        expect(plan.tags).toEqual({
            reuse: [],
            create: ["react", "typescript"],
        });
        expect(plan.cover).toEqual({
            source: "github-og",
            url: "https://opengraph.githubassets.com/1/owner/my-cool-app",
        });
        expect(
            (plan.en.content as unknown as { root: { markdown: string } }).root
                .markdown,
        ).toBe("# English");
        expect(
            (plan.es.content as unknown as { root: { markdown: string } }).root
                .markdown,
        ).toBe("# Espanol");
        expect(convertMarkdown).toHaveBeenCalledTimes(2);
        expect(convertMarkdown.mock.calls[0][1]).toBe("# English");
        expect(convertMarkdown.mock.calls[1][1]).toBe("# Espanol");

        expect(calls.find[0]).toEqual({
            collection: "projects",
            where: { url: { equals: "https://github.com/owner/my-cool-app" } },
            depth: 0,
            draft: true,
            overrideAccess: true,
        });
        expect(calls.find[1]).toEqual({
            collection: "tags",
            pagination: false,
        });
        expect(calls.create).toEqual([]);
        expect(calls.update).toEqual([]);
        expect(calls.delete).toEqual([]);
        expect(fetchFn).toHaveBeenCalledTimes(1);
        expect(String(fetchFn.mock.calls[0][0])).toBe(
            "https://api.github.com/repos/owner/my-cool-app",
        );
    });

    it("throws a duplicate error naming the existing id unless force is set", async () => {
        const { payload, calls } = createFakePayload({
            existingProjects: [{ id: 42 }],
        });
        const deps = {
            fetch: createFakeFetch(),
            convertMarkdown: createFakeConvert(),
        };

        await expect(
            planProjectDraft(payload, baseInput(), deps),
        ).rejects.toThrow(/already exists.*42/);
        expect(calls.create).toEqual([]);
    });

    it("continues past a duplicate when force is set", async () => {
        const { payload } = createFakePayload({
            existingProjects: [{ id: 42 }],
        });

        const plan = await planProjectDraft(payload, baseInput({ force: true }), {
            fetch: createFakeFetch(),
            convertMarkdown: createFakeConvert(),
        });

        expect(plan.url).toBe("https://github.com/owner/my-cool-app");
    });

    it("throws a readable error when GitHub returns 404", async () => {
        const { payload } = createFakePayload();

        await expect(
            planProjectDraft(payload, baseInput(), {
                fetch: createFakeFetch({ apiStatus: 404 }),
                convertMarkdown: createFakeConvert(),
            }),
        ).rejects.toThrow(
            "GitHub repo owner/my-cool-app not found or private: set GITHUB_TOKEN",
        );
    });

    it("reuses tags case-insensitively and creates only unmatched tags", async () => {
        const { payload } = createFakePayload({
            existingTags: [
                { id: 1, name: "Next.js" },
                { id: 2, name: "TypeScript" },
                { id: 3, name: "React Native" },
            ],
        });

        const plan = await planProjectDraft(
            payload,
            baseInput({ tags: ["TypeScript", "React Native", "Brand New"] }),
            {
                fetch: createFakeFetch({
                    metadata: {
                        ...defaultMetadata,
                        topics: ["nextjs", "typescript", "react-native"],
                    },
                }),
                convertMarkdown: createFakeConvert(),
            },
        );

        expect(plan.tags).toEqual({
            reuse: [
                { id: 1, name: "Next.js" },
                { id: 2, name: "TypeScript" },
                { id: 3, name: "React Native" },
            ],
            create: ["Brand New"],
        });
    });

    it("falls back to the title-cased repo name when a locale title is missing", async () => {
        const { payload } = createFakePayload();
        const deps = {
            fetch: createFakeFetch(),
            convertMarkdown: createFakeConvert(),
        };

        const fallback = await planProjectDraft(payload, baseInput(), deps);
        expect(fallback.en.title).toBe("My Cool App");
        expect(fallback.es.title).toBe("My Cool App");

        const custom = await planProjectDraft(
            payload,
            baseInput({
                en: { title: "English title", markdown: "# English" },
                es: { markdown: "# Espanol" },
            }),
            deps,
        );
        expect(custom.en.title).toBe("English title");
        expect(custom.es.title).toBe("My Cool App");
    });

    it("plans an uploaded cover from its bytes and maps input overrides", async () => {
        const { payload } = createFakePayload();
        const fetchFn = createFakeFetch();
        const png = await sharp({
            create: { width: 2, height: 2, channels: 3, background: "#fff" },
        })
            .png()
            .toBuffer();

        const plan = await planProjectDraft(
            payload,
            baseInput({
                cover: { data: png, filename: "shot.jpg" },
                demo: "https://demo.example.com",
                publishedDate: "2025-05-06T00:00:00.000Z",
                isFavorite: true,
                relatedProjectIds: [7, 8],
            }),
            { fetch: fetchFn, convertMarkdown: createFakeConvert() },
        );

        expect(plan.cover).toMatchObject({
            source: "upload",
            mimetype: "image/png",
            filename: "shot.png",
        });
        expect(summarizePlan(plan).cover).toEqual({
            source: "upload",
            mimetype: "image/png",
            filename: "shot.png",
            bytes: png.length,
        });
        expect(plan.demo).toBe("https://demo.example.com");
        expect(plan.publishedDate).toBe("2025-05-06T00:00:00.000Z");
        expect(plan.isFavorite).toBe(true);
        expect(plan.relatedProjectIds).toEqual([7, 8]);
        expect(fetchFn).toHaveBeenCalledTimes(1);
    });

    it.each([
        ["text named as a PNG", Buffer.from("hello")],
        ["a PNG signature with a broken body", Buffer.from(PNG_BYTES)],
    ])("rejects a cover that is %s", async (_name, data) => {
        const { payload } = createFakePayload();

        await expect(
            planProjectDraft(
                payload,
                baseInput({ cover: { data, filename: "a.png" } }),
                {
                    fetch: createFakeFetch(),
                    convertMarkdown: createFakeConvert(),
                },
            ),
        ).rejects.toMatchObject({ code: "unsupported_media_type" });
    });

    it("rejects related projects that do not exist", async () => {
        const { payload } = createFakePayload();

        await expect(
            planProjectDraft(
                payload,
                baseInput({ relatedProjectIds: [7, 999] }),
                {
                    fetch: createFakeFetch(),
                    convertMarkdown: createFakeConvert(),
                },
            ),
        ).rejects.toMatchObject({
            code: "invalid_request",
            message: "Related projects not found: 999",
        });
    });
});

describe("createProjectDraft", () => {
    beforeEach(() => {
        vi.stubEnv("NEXT_PUBLIC_SERVER_URL", undefined);
        vi.stubEnv("GITHUB_TOKEN", undefined);
    });

    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it("creates the project as an English draft and then updates the Spanish locale", async () => {
        const { payload, calls } = createFakePayload();
        const fetchFn = createFakeFetch({
            metadata: { ...defaultMetadata, topics: [] },
        });
        const convertMarkdown = createFakeConvert();

        const result = await createProjectDraft(payload, baseInput(), {
            fetch: fetchFn,
            convertMarkdown,
        });

        const tagCreates = calls.create.filter(
            (call) => call.collection === "tags",
        );
        expect(tagCreates).toEqual([]);

        const mediaCreate = findCreate(calls.create, "media");
        expect(mediaCreate?.data).toEqual({ alt: "My Cool App cover" });
        const file = mediaCreate?.file as {
            data: Buffer;
            mimetype: string;
            name: string;
            size: number;
        };
        expect(file.mimetype).toBe("image/png");
        expect(file.name).toBe("owner-my-cool-app-cover.png");
        expect(file.size).toBe(PNG_BYTES.length);
        expect(Buffer.from(PNG_BYTES).equals(file.data)).toBe(true);

        const projectCreate = findCreate(calls.create, "projects");
        expect(projectCreate?.locale).toBe("en");
        expect(projectCreate?.draft).toBe(true);
        const data = projectCreate?.data as Record<string, unknown>;
        expect(data._status).toBe("draft");
        expect(data.title).toBe("My Cool App");
        expect(data.description).toBe("Repo description");
        expect(data.url).toBe("https://github.com/owner/my-cool-app");
        expect(data.coverImage).toBe(601);
        expect(data.demo).toBe("https://example.com");
        expect(data.publishedDate).toBe("2024-01-02T03:04:05Z");
        expect(data.isFavorite).toBe(false);
        expect(data.relatedProjects).toEqual([]);
        expect(data.tags).toEqual([]);
        expect(data.content).toBe(
            await convertMarkdown.mock.results[0].value,
        );
        expect(JSON.stringify(calls.create)).not.toContain('"published"');

        expect(calls.update).toHaveLength(1);
        const esUpdate = calls.update[0];
        expect(esUpdate.collection).toBe("projects");
        expect(esUpdate.id).toBe(701);
        expect(esUpdate.locale).toBe("es");
        expect(esUpdate.draft).toBe(true);
        const esData = esUpdate.data as Record<string, unknown>;
        expect(esData.title).toBe("My Cool App");
        expect("description" in esData).toBe(false);
        expect(esData.content).toBe(
            await convertMarkdown.mock.results[1].value,
        );
        expect(JSON.stringify(calls.update)).not.toContain('"published"');

        expect(result).toEqual({
            id: 701,
            adminUrl:
                "http://localhost:3000/admin/collections/projects/701",
            created: { tags: [], mediaId: 601 },
        });
        expect(calls.delete).toEqual([]);
    });

    it("never copies the English description into Spanish, but keeps an explicit Spanish one", async () => {
        const { payload, calls } = createFakePayload();

        await createProjectDraft(
            payload,
            baseInput({
                en: { description: "English description", markdown: "# English" },
                es: { markdown: "# Espanol" },
            }),
            {
                fetch: createFakeFetch({
                    metadata: { ...defaultMetadata, topics: [] },
                }),
                convertMarkdown: createFakeConvert(),
            },
        );

        const firstProjectCreate = findCreate(calls.create, "projects");
        expect(
            (firstProjectCreate?.data as Record<string, unknown>).description,
        ).toBe("English description");
        const firstEsUpdate = calls.update[0];
        expect(
            "description" in (firstEsUpdate.data as Record<string, unknown>),
        ).toBe(false);

        const second = createFakePayload();
        await createProjectDraft(
            second.payload,
            baseInput({
                en: { description: "English description", markdown: "# English" },
                es: { description: "Descripcion", markdown: "# Espanol" },
            }),
            {
                fetch: createFakeFetch({
                    metadata: { ...defaultMetadata, topics: [] },
                }),
                convertMarkdown: createFakeConvert(),
            },
        );

        expect(
            (second.calls.update[0].data as Record<string, unknown>)
                .description,
        ).toBe("Descripcion");
    });

    it("reuses matched tags, creates new ones, and reports only the created tag names", async () => {
        const { payload, calls } = createFakePayload({
            existingTags: [{ id: 1, name: "Next.js" }],
        });

        const result = await createProjectDraft(
            payload,
            baseInput({ tags: ["Brand New"] }),
            {
                fetch: createFakeFetch({
                    metadata: { ...defaultMetadata, topics: ["nextjs"] },
                }),
                convertMarkdown: createFakeConvert(),
            },
        );

        const tagCreates = calls.create.filter(
            (call) => call.collection === "tags",
        );
        expect(tagCreates).toHaveLength(1);
        expect(tagCreates[0].data).toEqual({ name: "Brand New" });

        const projectCreate = findCreate(calls.create, "projects");
        expect(
            (projectCreate?.data as Record<string, unknown>).tags,
        ).toEqual([1, 501]);
        expect(result.created.tags).toEqual(["Brand New"]);
        expect(result.created.mediaId).toBe(601);
    });

    it("rolls back project, media and new tags, and rethrows the original error when the Spanish update fails", async () => {
        const boom = new Error("spanish update failed");
        const { payload, calls } = createFakePayload({ failOnEsUpdate: boom });

        await expect(
            createProjectDraft(payload, baseInput({ tags: ["New Tag"] }), {
                fetch: createFakeFetch({
                    metadata: { ...defaultMetadata, topics: [] },
                }),
                convertMarkdown: createFakeConvert(),
            }),
        ).rejects.toBe(boom);

        const tagCreates = calls.create.filter(
            (call) => call.collection === "tags",
        );
        expect(tagCreates).toHaveLength(1);
        expect(calls.delete).toEqual([
            { collection: "projects", id: 701, overrideAccess: true },
            { collection: "media", id: 601, overrideAccess: true },
            { collection: "tags", id: 501, overrideAccess: true },
        ]);
    });

    it("keeps the original error and logs when the rollback itself fails", async () => {
        const boom = new Error("spanish update failed");
        const { payload, calls } = createFakePayload({
            failOnEsUpdate: boom,
            failOnDelete: new Error("delete failed"),
        });

        await expect(
            createProjectDraft(payload, baseInput({ tags: ["New Tag"] }), {
                fetch: createFakeFetch({
                    metadata: { ...defaultMetadata, topics: [] },
                }),
                convertMarkdown: createFakeConvert(),
            }),
        ).rejects.toBe(boom);

        expect(calls.delete).toHaveLength(3);
        expect(payload.logger.error).toHaveBeenCalledTimes(3);
    });

    it("writes nothing when the GitHub cover cannot be downloaded", async () => {
        const { payload, calls } = createFakePayload();

        await expect(
            createProjectDraft(payload, baseInput(), {
                fetch: createFakeFetch({ coverStatus: 500 }),
                convertMarkdown: createFakeConvert(),
            }),
        ).rejects.toMatchObject({ code: "upstream_failure" });

        expect(calls.create).toEqual([]);
    });

    it("never deletes a reused tag", async () => {
        const { payload, calls } = createFakePayload({
            existingTags: [{ id: 1, name: "React" }],
            failOnProjectCreate: new Error("boom"),
        });

        await expect(
            createProjectDraft(payload, baseInput(), {
                fetch: createFakeFetch({
                    metadata: { ...defaultMetadata, topics: ["react"] },
                }),
                convertMarkdown: createFakeConvert(),
            }),
        ).rejects.toThrow("boom");

        expect(findCreate(calls.delete, "tags")).toBeUndefined();
    });

    it("deletes the media and rethrows when creating the project fails", async () => {
        const boom = new Error("project create failed");
        const { payload, calls } = createFakePayload({
            failOnProjectCreate: boom,
        });

        await expect(
            createProjectDraft(payload, baseInput(), {
                fetch: createFakeFetch({
                    metadata: { ...defaultMetadata, topics: [] },
                }),
                convertMarkdown: createFakeConvert(),
            }),
        ).rejects.toBe(boom);

        expect(calls.delete).toEqual([
            { collection: "media", id: 601, overrideAccess: true },
        ]);
    });

    it("builds the admin URL from NEXT_PUBLIC_SERVER_URL", async () => {
        vi.stubEnv("NEXT_PUBLIC_SERVER_URL", "https://portfolio.example.com");
        const { payload } = createFakePayload();

        const result = await createProjectDraft(payload, baseInput(), {
            fetch: createFakeFetch({
                metadata: { ...defaultMetadata, topics: [] },
            }),
            convertMarkdown: createFakeConvert(),
        });

        expect(result.adminUrl).toBe(
            "https://portfolio.example.com/admin/collections/projects/701",
        );
    });
});
