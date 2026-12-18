import { PGlite } from "@electric-sql/pglite";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import * as baseline from "@/migrations/20261218_163156_baseline";
import * as drafts from "@/migrations/20261218_163212_projects_drafts";
import * as backfill from "@/migrations/20261218_190000_projects_versions_backfill";

// Runs the real migrations against an in-memory Postgres. The scenario is the
// one production was in after the drafts migration: published projects with
// no rows in "_projects_v", the table Payload's admin list reads when drafts
// are enabled.

type Migration = {
    up: (args: never) => Promise<void>;
    down: (args: never) => Promise<void>;
};

// The migrations are plain `sql` templates with no interpolation, so their text
// is the concatenation of their string chunks. Anything else is a test bug.
type SqlLike = { queryChunks: { value?: string[] }[] };

const toText = (query: SqlLike): string =>
    query.queryChunks
        .map((chunk) => {
            if (!Array.isArray(chunk.value)) {
                throw new Error("Migration SQL with parameters is not supported");
            }
            return chunk.value.join("");
        })
        .join("");

const run = async (
    pg: PGlite,
    migration: Migration,
    direction: "up" | "down" = "up",
) => {
    const db = {
        execute: async (query: SqlLike) => {
            const results = await pg.exec(toText(query));
            return { rows: results[results.length - 1]?.rows ?? [] };
        },
    };
    const payload = { logger: { info: () => undefined } };
    await migration[direction]({ db, payload, req: {} } as never);
};

const rows = async <T = Record<string, unknown>>(
    pg: PGlite,
    sql: string,
): Promise<T[]> => (await pg.query<T>(sql)).rows;

const seedLegacyProjects = async (pg: PGlite) => {
    await pg.exec(`
        INSERT INTO tags (id, name) VALUES (4, 'TypeScript'), (10, 'React');
        INSERT INTO projects (id, url, demo, published_date, is_favorite, created_at, updated_at) VALUES
            (1, 'https://github.com/o/one', 'https://one.dev', '2024-01-02T00:00:00Z', true,  '2024-01-01T00:00:00Z', '2024-02-01T00:00:00Z'),
            (2, 'https://github.com/o/two', NULL,              NULL,                     false, '2024-03-01T00:00:00Z', '2024-03-05T00:00:00Z'),
            (3, NULL,                       NULL,              NULL,                     false, '2024-04-01T00:00:00Z', '2024-04-02T00:00:00Z');
        INSERT INTO projects_locales (_parent_id, _locale, title, description, content) VALUES
            (1, 'en', 'One',  'First',  '{"root":{"children":[]}}'),
            (1, 'es', 'Uno',  'Primero', NULL),
            (2, 'en', 'Two',  NULL,     NULL),
            (3, 'en', 'Three', NULL,    NULL);
        INSERT INTO projects_rels (parent_id, path, "order", tags_id, projects_id) VALUES
            (1, 'tags', 1, 4, NULL),
            (1, 'tags', 2, 10, NULL),
            (1, 'relatedProjects', 1, NULL, 2),
            (2, 'tags', 1, 4, NULL);
    `);
};

describe("projects versions backfill migration", () => {
    let pg: PGlite;

    // The baseline is built once. Every test runs inside a transaction that is
    // rolled back, so the legacy rows, the drafts migration (Postgres DDL is
    // transactional) and the backfill never leak between tests.
    beforeAll(async () => {
        pg = new PGlite();
        await run(pg, baseline);
    }, 60_000);

    afterAll(async () => {
        await pg.close();
    });

    beforeEach(async () => {
        await pg.exec("BEGIN");
        await seedLegacyProjects(pg);
        await run(pg, drafts);
    });

    afterEach(async () => {
        await pg.exec("ROLLBACK");
    });

    // What the admin list shows: one row per project that has a latest version.
    const missingFromAdminList = async () =>
        (
            await rows<{ id: number }>(
                pg,
                `SELECT p.id FROM projects p
                 WHERE NOT EXISTS (
                     SELECT 1 FROM "_projects_v" v
                     WHERE v.parent_id = p.id AND v.latest = true
                 ) ORDER BY p.id`,
            )
        ).map((row) => row.id);

    it("reproduces the bug: after the drafts migration every published project is missing from the admin list", async () => {
        const published = await rows(
            pg,
            `SELECT id FROM projects WHERE _status = 'published'`,
        );
        expect(published).toHaveLength(3);
        expect(await rows(pg, `SELECT id FROM "_projects_v"`)).toEqual([]);
        expect(await missingFromAdminList()).toEqual([1, 2, 3]);
    });

    it("fixes it: no project is missing from the admin list afterwards", async () => {
        await run(pg, backfill);

        expect(await missingFromAdminList()).toEqual([]);
    });

    it("creates exactly one latest version per project, copying every field", async () => {
        await run(pg, backfill);

        const versions = await rows<Record<string, unknown>>(
            pg,
            `SELECT * FROM "_projects_v" ORDER BY parent_id`,
        );
        expect(versions.map((v) => v.parent_id)).toEqual([1, 2, 3]);
        expect(versions.every((v) => v.latest === true)).toBe(true);
        expect(versions.every((v) => v.version__status === "published")).toBe(
            true,
        );
        expect(versions.every((v) => v.snapshot === null)).toBe(true);
        expect(versions.every((v) => v.published_locale === null)).toBe(true);

        const [one] = versions;
        expect(one).toMatchObject({
            version_url: "https://github.com/o/one",
            version_demo: "https://one.dev",
            version_is_favorite: true,
            version_cover_image_id: null,
        });
        expect(
            (one.version_published_date as Date).toISOString(),
        ).toBe("2024-01-02T00:00:00.000Z");
        expect((one.version_created_at as Date).toISOString()).toBe(
            "2024-01-01T00:00:00.000Z",
        );
        expect((one.version_updated_at as Date).toISOString()).toBe(
            "2024-02-01T00:00:00.000Z",
        );
    });

    it("copies the localized fields, including a missing locale as missing", async () => {
        await run(pg, backfill);

        const locales = await rows<Record<string, unknown>>(
            pg,
            `SELECT v.parent_id, l._locale, l.version_title, l.version_description, l.version_content
             FROM "_projects_v_locales" l JOIN "_projects_v" v ON v.id = l._parent_id
             ORDER BY v.parent_id, l._locale`,
        );
        expect(
            locales.map((l) => [l.parent_id, l._locale, l.version_title]),
        ).toEqual([
            [1, "en", "One"],
            [1, "es", "Uno"],
            [2, "en", "Two"],
            [3, "en", "Three"],
        ]);
        expect(locales[0].version_description).toBe("First");
        expect(locales[0].version_content).toEqual({
            root: { children: [] },
        });
        expect(locales[2].version_description).toBeNull();
    });

    it("copies relationships under the version. path", async () => {
        await run(pg, backfill);

        const rels = await rows<Record<string, unknown>>(
            pg,
            `SELECT v.parent_id, r.path, r."order", r.tags_id, r.projects_id
             FROM "_projects_v_rels" r JOIN "_projects_v" v ON v.id = r.parent_id
             ORDER BY v.parent_id, r.path, r."order"`,
        );
        expect(rels).toEqual([
            {
                parent_id: 1,
                path: "version.relatedProjects",
                order: 1,
                tags_id: null,
                projects_id: 2,
            },
            {
                parent_id: 1,
                path: "version.tags",
                order: 1,
                tags_id: 4,
                projects_id: null,
            },
            {
                parent_id: 1,
                path: "version.tags",
                order: 2,
                tags_id: 10,
                projects_id: null,
            },
            {
                parent_id: 2,
                path: "version.tags",
                order: 1,
                tags_id: 4,
                projects_id: null,
            },
        ]);
    });

    it("leaves a project that already has versions untouched (the Omnoku draft)", async () => {
        await pg.exec(`
            INSERT INTO projects (id, url, _status) VALUES (55, 'https://github.com/o/omnoku', 'draft');
            INSERT INTO "_projects_v" (id, parent_id, version_url, version__status, latest)
                VALUES (900, 55, 'https://github.com/o/omnoku', 'draft', false),
                       (901, 55, 'https://github.com/o/omnoku', 'draft', true);
        `);

        await run(pg, backfill);

        const omnoku = await rows<Record<string, unknown>>(
            pg,
            `SELECT id, latest, version__status FROM "_projects_v" WHERE parent_id = 55 ORDER BY id`,
        );
        expect(omnoku).toEqual([
            { id: 900, latest: false, version__status: "draft" },
            { id: 901, latest: true, version__status: "draft" },
        ]);
    });

    it("keeps a draft project a draft", async () => {
        await pg.exec(
            `INSERT INTO projects (id, url, _status) VALUES (60, 'https://github.com/o/draft', 'draft');
             INSERT INTO projects_locales (_parent_id, _locale, title) VALUES (60, 'en', 'Draft');`,
        );

        await run(pg, backfill);

        const [version] = await rows<Record<string, unknown>>(
            pg,
            `SELECT version__status, latest FROM "_projects_v" WHERE parent_id = 60`,
        );
        expect(version).toEqual({ version__status: "draft", latest: true });
    });

    it("treats a project with no status as a draft", async () => {
        await pg.exec(
            `INSERT INTO projects (id, url, _status) VALUES (61, 'https://github.com/o/null', NULL);
             INSERT INTO projects_locales (_parent_id, _locale, title) VALUES (61, 'en', 'No status');`,
        );

        await run(pg, backfill);

        const [version] = await rows<Record<string, unknown>>(
            pg,
            `SELECT version__status FROM "_projects_v" WHERE parent_id = 61`,
        );
        expect(version).toEqual({ version__status: "draft" });
    });

    it("is idempotent: a second run adds nothing", async () => {
        await run(pg, backfill);
        const count = async () => ({
            versions: await rows(pg, `SELECT id FROM "_projects_v"`),
            locales: await rows(pg, `SELECT id FROM "_projects_v_locales"`),
            rels: await rows(pg, `SELECT id FROM "_projects_v_rels"`),
        });
        const first = await count();

        await run(pg, backfill);

        expect(await count()).toEqual(first);
        expect(first.versions).toHaveLength(3);
    });

    it("does not modify the projects tables", async () => {
        const snapshot = async () => ({
            projects: await rows(pg, `SELECT * FROM projects ORDER BY id`),
            locales: await rows(
                pg,
                `SELECT * FROM projects_locales ORDER BY id`,
            ),
            rels: await rows(pg, `SELECT * FROM projects_rels ORDER BY id`),
        });
        const before = await snapshot();

        await run(pg, backfill);

        expect(await snapshot()).toEqual(before);
    });

    it("works on an empty database", async () => {
        await pg.exec(
            `DELETE FROM projects_rels; DELETE FROM projects_locales; DELETE FROM projects;`,
        );

        await run(pg, backfill);

        expect(await rows(pg, `SELECT id FROM "_projects_v"`)).toEqual([]);
    });

    it("down is a safe no-op that keeps the versions", async () => {
        await run(pg, backfill);

        await run(pg, backfill, "down");

        expect(await rows(pg, `SELECT id FROM "_projects_v"`)).toHaveLength(3);
    });
});
