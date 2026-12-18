import { beforeAll, describe, expect, it } from "vitest";
import { buildConfig, type Config } from "payload";
import {
    convertMarkdownToLexical,
    editorConfigFactory,
    lexicalEditor,
} from "@payloadcms/richtext-lexical";

type AssertNode = {
    type: string;
    tag?: string;
    listType?: string;
    fields?: { url?: string };
    children?: AssertNode[];
};

describe("markdown conversion", () => {
    let editorConfig: Awaited<
        ReturnType<typeof editorConfigFactory.default>
    >;

    beforeAll(async () => {
        const unusedDb: Config["db"] = {
            defaultIDType: "number",
            init: () => {
                throw new Error("No database connection in this test");
            },
        };
        const config = await buildConfig({
            secret: "test-secret",
            editor: lexicalEditor(),
            collections: [],
            db: unusedDb,
        });
        editorConfig = await editorConfigFactory.default({ config });
    });

    it("converts a heading, a paragraph, a list and a link into Lexical nodes", () => {
        const state = convertMarkdownToLexical({
            editorConfig,
            markdown: [
                "# Title",
                "",
                "A paragraph with a [link](https://example.com).",
                "",
                "- first",
                "- second",
            ].join("\n"),
        });
        const root = state.root as unknown as { children: AssertNode[] };
        const types = root.children.map((node) => node.type);
        expect(types).toEqual(["heading", "paragraph", "list"]);

        const heading = root.children[0];
        expect(heading.type).toBe("heading");
        expect(heading.tag).toBe("h1");

        const paragraph = root.children[1];
        expect(paragraph.type).toBe("paragraph");
        const link = paragraph.children?.find((node) => node.type === "link");
        expect(link).toBeDefined();
        expect(link?.fields?.url).toBe("https://example.com");

        const list = root.children[2];
        expect(list.type).toBe("list");
        expect(list.listType).toBe("bullet");
        expect(list.children?.map((node) => node.type)).toEqual([
            "listitem",
            "listitem",
        ]);
    });
});
