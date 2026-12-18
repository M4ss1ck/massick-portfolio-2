import { readFile } from "node:fs/promises";
import path from "node:path";
import {
    convertMarkdownToLexical,
    editorConfigFactory,
} from "@payloadcms/richtext-lexical";
import type { SerializedEditorState } from "@payloadcms/richtext-lexical/lexical";
import type { Payload } from "payload";
import type { Project } from "@/payload-types";
import { fetchRepoMetadata } from "./github";
import { detectMimeType } from "./mimeType";
import { parseRepoUrl } from "./parseRepoUrl";
import { repoNameToTitle } from "./repoNameToTitle";
import { matchTags } from "./tags";

export type ProjectDraftInput = {
    repoUrl: string;
    en: { title?: string; description?: string; markdown: string };
    es: { title?: string; description?: string; markdown: string };
    demo?: string;
    tags?: string[];
    coverImagePath?: string;
    isFavorite?: boolean;
    publishedDate?: string;
    relatedProjectIds?: number[];
    force?: boolean;
};

export type ProjectDraftLocaleFields = {
    title: string;
    description: string | undefined;
    content: SerializedEditorState;
};

export type ProjectDraftPlan = {
    url: string;
    en: ProjectDraftLocaleFields;
    es: ProjectDraftLocaleFields;
    demo: string | undefined;
    publishedDate: string | undefined;
    isFavorite: boolean;
    relatedProjectIds: number[];
    tags: {
        reuse: { id: number; name: string }[];
        create: string[];
    };
    cover:
        | { source: "file"; path: string }
        | { source: "github-og"; url: string };
};

export type ProjectDraftResult = {
    id: number;
    adminUrl: string;
    created: { tags: string[]; mediaId: number };
};

export type ProjectDraftDeps = {
    fetch?: typeof fetch;
    convertMarkdown?: (
        payload: Payload,
        markdown: string,
    ) => Promise<SerializedEditorState>;
};

type ProjectContent = NonNullable<Project["content"]>;

const toProjectContent = (content: SerializedEditorState): ProjectContent =>
    content as unknown as ProjectContent;

const EXTENSION_BY_MIME: Record<string, string> = {
    "image/gif": ".gif",
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
};

const defaultConvertMarkdown = async (
    payload: Payload,
    markdown: string,
): Promise<SerializedEditorState> => {
    const editorConfig = await editorConfigFactory.default({
        config: payload.config,
    });
    return convertMarkdownToLexical({ editorConfig, markdown });
};

const githubCoverFilename = (coverUrl: string, mimetype: string): string => {
    const segments = new URL(coverUrl).pathname.split("/").filter(Boolean);
    const owner = segments[segments.length - 2] ?? "github";
    const repo = segments[segments.length - 1] ?? "repo";
    const extension = EXTENSION_BY_MIME[mimetype] ?? "";
    return `${owner}-${repo}-cover${extension}`;
};

export const planProjectDraft = async (
    payload: Payload,
    input: ProjectDraftInput,
    deps?: ProjectDraftDeps,
): Promise<ProjectDraftPlan> => {
    const { owner, repo, url } = parseRepoUrl(input.repoUrl);

    const duplicates = await payload.find({
        collection: "projects",
        where: { url: { equals: url } },
        draft: true,
        overrideAccess: true,
    });
    if (duplicates.docs.length > 0 && !input.force) {
        const existingIds = duplicates.docs.map((doc) => doc.id).join(", ");
        throw new Error(
            `A project with url "${url}" already exists (id: ${existingIds}). Pass force to create a duplicate.`,
        );
    }

    const fetchFn = deps?.fetch ?? fetch;
    const metadata = await fetchRepoMetadata(
        fetchFn,
        owner,
        repo,
        process.env.GITHUB_TOKEN,
    );

    const fallbackTitle = repoNameToTitle(metadata.name);
    const existingTags = await payload.find({
        collection: "tags",
        pagination: false,
    });
    const tags = matchTags(
        [...metadata.topics, ...(input.tags ?? [])],
        existingTags.docs,
    );

    const convertMarkdown = deps?.convertMarkdown ?? defaultConvertMarkdown;
    const enContent = await convertMarkdown(payload, input.en.markdown);
    const esContent = await convertMarkdown(payload, input.es.markdown);

    const cover: ProjectDraftPlan["cover"] = input.coverImagePath
        ? { source: "file", path: input.coverImagePath }
        : {
              source: "github-og",
              url: `https://opengraph.githubassets.com/1/${owner}/${repo}`,
          };

    return {
        url,
        en: {
            title: input.en.title || fallbackTitle,
            description: input.en.description || metadata.description || undefined,
            content: enContent,
        },
        es: {
            title: input.es.title || fallbackTitle,
            description: input.es.description || undefined,
            content: esContent,
        },
        demo: input.demo ?? (metadata.homepage || undefined),
        publishedDate: input.publishedDate ?? (metadata.created_at || undefined),
        isFavorite: input.isFavorite ?? false,
        relatedProjectIds: input.relatedProjectIds ?? [],
        tags,
        cover,
    };
};

export const applyProjectDraft = async (
    payload: Payload,
    plan: ProjectDraftPlan,
    deps?: ProjectDraftDeps,
): Promise<ProjectDraftResult> => {
    const fetchFn = deps?.fetch ?? fetch;
    const tagIds = plan.tags.reuse.map((tag) => tag.id);
    const createdTags: string[] = [];

    for (const name of plan.tags.create) {
        const tag = await payload.create({
            collection: "tags",
            data: { name },
        });
        tagIds.push(tag.id);
        createdTags.push(name);
    }

    // Newly created tags stay in the database if a later step fails.
    // Pre-existing tags are never deleted.
    let projectId: number | undefined;
    let mediaId: number | undefined;
    try {
        const source =
            plan.cover.source === "file"
                ? plan.cover.path
                : plan.cover.url;
        let data: Buffer;
        if (plan.cover.source === "file") {
            data = await readFile(source);
        } else {
            const response = await fetchFn(source);
            if (!response.ok) {
                throw new Error(
                    `Failed to download cover image from ${source}: status ${response.status}`,
                );
            }
            data = Buffer.from(await response.arrayBuffer());
        }

        const mimetype = detectMimeType(
            data,
            plan.cover.source === "file" ? path.basename(source) : undefined,
        );
        const filename =
            plan.cover.source === "file"
                ? path.basename(source)
                : githubCoverFilename(source, mimetype);

        const media = await payload.create({
            collection: "media",
            data: { alt: `${plan.en.title} cover` },
            file: {
                data,
                mimetype,
                name: filename,
                size: data.length,
            },
        });
        mediaId = media.id;

        const project = await payload.create({
            collection: "projects",
            locale: "en",
            draft: true,
            data: {
                title: plan.en.title,
                description: plan.en.description,
                url: plan.url,
                coverImage: mediaId,
                demo: plan.demo,
                content: toProjectContent(plan.en.content),
                tags: tagIds,
                publishedDate: plan.publishedDate,
                isFavorite: plan.isFavorite,
                relatedProjects: plan.relatedProjectIds,
                _status: "draft",
            },
        });
        projectId = project.id;

        await payload.update({
            collection: "projects",
            id: projectId,
            locale: "es",
            draft: true,
            data: {
                title: plan.es.title,
                ...(plan.es.description !== undefined
                    ? { description: plan.es.description }
                    : {}),
                content: toProjectContent(plan.es.content),
            },
        });

        const serverUrl =
            process.env.NEXT_PUBLIC_SERVER_URL ?? "http://localhost:3000";
        return {
            id: projectId,
            adminUrl: `${serverUrl}/admin/collections/projects/${projectId}`,
            created: { tags: createdTags, mediaId },
        };
    } catch (error) {
        if (projectId !== undefined) {
            await payload
                .delete({
                    collection: "projects",
                    id: projectId,
                    overrideAccess: true,
                })
                .catch(() => undefined);
        }
        if (mediaId !== undefined) {
            await payload
                .delete({
                    collection: "media",
                    id: mediaId,
                    overrideAccess: true,
                })
                .catch(() => undefined);
        }
        throw error;
    }
};

export const createProjectDraft = async (
    payload: Payload,
    input: ProjectDraftInput,
    deps?: ProjectDraftDeps,
): Promise<ProjectDraftResult> => {
    const plan = await planProjectDraft(payload, input, deps);
    return applyProjectDraft(payload, plan, deps);
};
