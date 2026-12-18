// CLI that creates a bilingual project draft in Payload from a GitHub repo.
//
// Usage:
//   pnpm add-project <repoUrl> --en <en.md> --es <es.md> [options]
//
// Required:
//   --en <file>              English Markdown file
//   --es <file>              Spanish Markdown file
//
// Options:
//   --en-title <text>        English title (default: repo name)
//   --es-title <text>        Spanish title (default: repo name)
//   --en-description <text>  English description (default: repo description)
//   --es-description <text>  Spanish description
//   --demo <url>             Demo URL (default: repo homepage)
//   --tag <name>             Extra tag, repeatable
//   --cover <path>           Local cover image (default: GitHub OG image)
//   --favorite               Mark the project as favorite
//   --date <YYYY-MM-DD>      Published date (default: repo created_at)
//   --related <id>           Related project ID, repeatable
//   --force                  Allow a duplicate project url
//   --dry-run                Fetch GitHub, resolve tags, convert Markdown, print
//                            the plan, and write nothing
//
// Environment:
//   GITHUB_TOKEN             Optional. Raises the GitHub API limit from 60 req/h.
//
// Agent workflow:
//   1. Write the project copy into en.md and es.md.
//   2. Run the command with --dry-run and show the plan to the user.
//   3. Run the same command without --dry-run to create the draft.
//   4. Open the printed admin URL, review, and publish.

import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";

import config from "@payload-config";
import { getPayload } from "payload";

import {
    applyProjectDraft,
    planProjectDraft,
    type ProjectDraftInput,
    type ProjectDraftPlan,
} from "@/utils/projects/createProjectDraft";

const USAGE = `Usage:
  pnpm add-project <repoUrl> --en <file.md> --es <file.md> [options]

Required:
  --en <file>              English Markdown file
  --es <file>              Spanish Markdown file

Options:
  --en-title <text>        English title (default: repo name)
  --es-title <text>        Spanish title (default: repo name)
  --en-description <text>  English description (default: repo description)
  --es-description <text>  Spanish description
  --demo <url>             Demo URL (default: GitHub homepage)
  --tag <name>             Extra tag, repeatable
  --cover <path>           Local cover image (default: GitHub OG image)
  --favorite               Mark the project as favorite
  --date <YYYY-MM-DD>      Published date (default: repo created_at)
  --related <id>           Related project ID, repeatable
  --force                  Allow a duplicate project url
  --dry-run                Print the plan without writing anything

Environment:
  GITHUB_TOKEN             Optional. Raises the GitHub API limit from 60 req/h.`;

const usageError = (message: string): never => {
    console.error(message);
    console.error(`\n${USAGE}`);
    return process.exit(2);
};

const readMarkdown = async (flag: string, filePath: string): Promise<string> => {
    try {
        return await readFile(filePath, "utf8");
    } catch {
        return usageError(`Cannot read ${flag} file: ${filePath}`);
    }
};

const parseCliInput = async (): Promise<{
    input: ProjectDraftInput;
    dryRun: boolean;
}> => {
    let parsed;
    try {
        parsed = parseArgs({
            allowPositionals: true,
            options: {
                en: { type: "string" },
                es: { type: "string" },
                "en-title": { type: "string" },
                "es-title": { type: "string" },
                "en-description": { type: "string" },
                "es-description": { type: "string" },
                demo: { type: "string" },
                tag: { type: "string", multiple: true },
                cover: { type: "string" },
                favorite: { type: "boolean" },
                date: { type: "string" },
                related: { type: "string", multiple: true },
                force: { type: "boolean" },
                "dry-run": { type: "boolean" },
            },
        });
    } catch (error) {
        return usageError(
            error instanceof Error ? error.message : String(error),
        );
    }

    const { values, positionals } = parsed;

    if (positionals.length === 0) {
        usageError("Missing <repoUrl>.");
    }
    if (positionals.length > 1) {
        usageError(`Unexpected argument: ${positionals[1]}`);
    }
    const repoUrl = positionals[0];

    const enPath = values.en || usageError("Missing required --en <file.md>.");
    const esPath = values.es || usageError("Missing required --es <file.md>.");

    const enMarkdown = await readMarkdown("--en", enPath);
    const esMarkdown = await readMarkdown("--es", esPath);

    const relatedProjectIds = (values.related ?? []).map((value) => {
        const id = Number(value);
        if (Number.isNaN(id)) {
            usageError(`Invalid --related id: ${value}`);
        }
        return id;
    });

    return {
        dryRun: values["dry-run"] ?? false,
        input: {
            repoUrl,
            en: {
                title: values["en-title"],
                description: values["en-description"],
                markdown: enMarkdown,
            },
            es: {
                title: values["es-title"],
                description: values["es-description"],
                markdown: esMarkdown,
            },
            demo: values.demo,
            tags: values.tag,
            coverImagePath: values.cover,
            isFavorite: values.favorite,
            publishedDate: values.date,
            relatedProjectIds,
            force: values.force,
        },
    };
};

const describeContent = (content: ProjectDraftPlan["en"]["content"]): string => {
    const nodes = content.root.children as { type?: string }[];
    if (nodes.length === 0) {
        return "empty";
    }

    const counts = new Map<string, number>();
    for (const node of nodes) {
        const type = node.type ?? "unknown";
        counts.set(type, (counts.get(type) ?? 0) + 1);
    }

    return [...counts.entries()]
        .map(([type, count]) => `${count} ${type}`)
        .join(", ");
};

const printPlan = (plan: ProjectDraftPlan): void => {
    console.log("Dry run: nothing was written.");
    console.log("");
    console.log(`URL: ${plan.url}`);
    console.log(`Title (en): ${plan.en.title}`);
    console.log(`Description (en): ${plan.en.description ?? "(none)"}`);
    console.log(`Title (es): ${plan.es.title}`);
    console.log(`Description (es): ${plan.es.description ?? "(none)"}`);
    console.log(`Demo: ${plan.demo ?? "(none)"}`);
    console.log(`Published date: ${plan.publishedDate ?? "(none)"}`);
    console.log(`Favorite: ${plan.isFavorite ? "yes" : "no"}`);
    console.log(
        `Related project IDs: ${
            plan.relatedProjectIds.length > 0
                ? plan.relatedProjectIds.join(", ")
                : "(none)"
        }`,
    );
    console.log(
        `Tags to reuse: ${
            plan.tags.reuse.length > 0
                ? plan.tags.reuse
                      .map((tag) => `${tag.name} (id ${tag.id})`)
                      .join(", ")
                : "(none)"
        }`,
    );
    console.log(
        `Tags to create: ${
            plan.tags.create.length > 0
                ? plan.tags.create.join(", ")
                : "(none)"
        }`,
    );
    console.log(
        `Cover: ${
            plan.cover.source === "file"
                ? `file ${plan.cover.path}`
                : `GitHub OG ${plan.cover.url}`
        }`,
    );
    console.log(`Content blocks (en): ${describeContent(plan.en.content)}`);
    console.log(`Content blocks (es): ${describeContent(plan.es.content)}`);
};

const main = async (): Promise<void> => {
    const { input, dryRun } = await parseCliInput();

    const payload = await getPayload({ config });
    const plan = await planProjectDraft(payload, input);

    if (dryRun) {
        printPlan(plan);
        process.exit(0);
    }

    const result = await applyProjectDraft(payload, plan);
    console.log(`Draft ID: ${result.id}`);
    console.log(`Admin URL: ${result.adminUrl}`);
    console.log(
        `Created tags: ${
            result.created.tags.length > 0
                ? result.created.tags.join(", ")
                : "(none)"
        }`,
    );
    process.exit(0);
};

main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(message);
    if (process.env.DEBUG && error instanceof Error && error.stack) {
        console.error(error.stack);
    }
    process.exit(1);
});
