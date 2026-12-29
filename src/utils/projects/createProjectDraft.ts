import path from "node:path";
import {
    convertMarkdownToLexical,
    editorConfigFactory,
} from "@payloadcms/richtext-lexical";
import type { SerializedEditorState } from "@payloadcms/richtext-lexical/lexical";
import type { Payload } from "payload";
import sharp from "sharp";
import type { Project } from "@/payload-types";
import { ProjectDraftError } from "./errors";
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
    cover?: { data: Buffer; filename: string };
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
        | {
              source: "upload";
              data: Buffer;
              mimetype: string;
              filename: string;
          }
        | { source: "github-og"; url: string };
};

export type ProjectDraftResult = {
    id: number;
    adminUrl: string;
    created: { tags: string[]; mediaId: number };
};

export type ProjectDraftDeps = {
    fetch?: typeof fetch;
    serverUrl?: string;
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

const planUploadedCover = async (
    cover: NonNullable<ProjectDraftInput["cover"]>,
): Promise<ProjectDraftPlan["cover"]> => {
    const mimetype = detectMimeType(cover.data);
    const readable = await sharp(cover.data)
        .metadata()
        .then(() => true, () => false);
    if (!mimetype || !readable) {
        throw new ProjectDraftError(
            "unsupported_media_type",
            `"cover" must be a readable PNG, JPEG, GIF or WebP image`,
        );
    }
    const basename = path.parse(cover.filename).name || "cover";
    return {
        source: "upload",
        data: cover.data,
        mimetype,
        filename: `${basename}${EXTENSION_BY_MIME[mimetype]}`,
    };
};

const downloadCover = async (
    fetchFn: typeof fetch,
    url: string,
): Promise<{ data: Buffer; mimetype: string; filename: string }> => {
    let data: Buffer;
    try {
        const response = await fetchFn(url, {
            signal: AbortSignal.timeout(15_000),
        });
        if (!response.ok) {
            throw new Error(`status ${response.status}`);
        }
        data = Buffer.from(await response.arrayBuffer());
    } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        throw new ProjectDraftError(
            "upstream_failure",
            `Failed to download cover image from ${url}: ${reason}`,
        );
    }

    const mimetype = detectMimeType(data);
    if (!mimetype) {
        throw new ProjectDraftError(
            "upstream_failure",
            `GitHub did not return an image for ${url}`,
        );
    }
    return { data, mimetype, filename: githubCoverFilename(url, mimetype) };
};

export const planProjectDraft = async (
    payload: Payload,
    input: ProjectDraftInput,
    deps?: ProjectDraftDeps,
): Promise<ProjectDraftPlan> => {
    const { owner, repo, url } = parseRepoUrl(input.repoUrl);

    const relatedProjectIds = input.relatedProjectIds ?? [];
    const [duplicates, existingTags, related] = await Promise.all([
        payload.find({
            collection: "projects",
            where: { url: { equals: url } },
            depth: 0,
            draft: true,
            overrideAccess: true,
        }),
        payload.find({
            collection: "tags",
            pagination: false,
        }),
        relatedProjectIds.length > 0
            ? payload.find({
                  collection: "projects",
                  where: { id: { in: relatedProjectIds } },
                  depth: 0,
                  draft: true,
                  overrideAccess: true,
                  pagination: false,
              })
            : { docs: [] },
    ]);
    if (duplicates.docs.length > 0 && !input.force) {
        const existingIds = duplicates.docs.map((doc) => doc.id);
        throw new ProjectDraftError(
            "duplicate_project",
            `A project with url "${url}" already exists (id: ${existingIds.join(", ")}). Pass force to create a duplicate.`,
            { existingIds },
        );
    }

    const foundIds = new Set(related.docs.map((doc) => doc.id));
    const missingIds = relatedProjectIds.filter((id) => !foundIds.has(id));
    if (missingIds.length > 0) {
        throw new ProjectDraftError(
            "invalid_request",
            `Related projects not found: ${missingIds.join(", ")}`,
        );
    }

    const cover: ProjectDraftPlan["cover"] = input.cover
        ? await planUploadedCover(input.cover)
        : {
              source: "github-og",
              url: `https://opengraph.githubassets.com/1/${owner}/${repo}`,
          };

    const fetchFn = deps?.fetch ?? fetch;
    const metadata = await fetchRepoMetadata(
        fetchFn,
        owner,
        repo,
        process.env.GITHUB_TOKEN,
    );

    const fallbackTitle = repoNameToTitle(metadata.name);
    const tags = matchTags(
        [...metadata.topics, ...(input.tags ?? [])],
        existingTags.docs,
    );

    const convertMarkdown = deps?.convertMarkdown ?? defaultConvertMarkdown;
    const enContent = await convertMarkdown(payload, input.en.markdown);
    const esContent = await convertMarkdown(payload, input.es.markdown);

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
        relatedProjectIds,
        tags,
        cover,
    };
};

const countBlocks = (
    content: SerializedEditorState,
): Record<string, number> => {
    const counts: Record<string, number> = {};
    for (const { type } of content.root.children) {
        counts[type] = (counts[type] ?? 0) + 1;
    }
    return counts;
};

export const summarizePlan = (plan: ProjectDraftPlan) => ({
    ...plan,
    en: { ...plan.en, content: countBlocks(plan.en.content) },
    es: { ...plan.es, content: countBlocks(plan.es.content) },
    tags: {
        reuse: plan.tags.reuse.map(({ id, name }) => ({ id, name })),
        create: plan.tags.create,
    },
    cover:
        plan.cover.source === "upload"
            ? {
                  source: plan.cover.source,
                  filename: plan.cover.filename,
                  mimetype: plan.cover.mimetype,
                  bytes: plan.cover.data.length,
              }
            : plan.cover,
});

export const applyProjectDraft = async (
    payload: Payload,
    plan: ProjectDraftPlan,
    deps?: ProjectDraftDeps,
): Promise<ProjectDraftResult> => {
    const fetchFn = deps?.fetch ?? fetch;
    const tagIds = plan.tags.reuse.map((tag) => tag.id);
    const createdTags: { id: number; name: string }[] = [];
    let projectId: number | undefined;
    let mediaId: number | undefined;

    const remove = async (
        collection: "projects" | "media" | "tags",
        id: number,
    ): Promise<void> => {
        try {
            await payload.delete({ collection, id, overrideAccess: true });
        } catch (err) {
            payload.logger.error({
                err,
                msg: `Rollback left ${collection} ${id} behind`,
            });
        }
    };

    try {
        const { data, mimetype, filename } =
            plan.cover.source === "upload"
                ? plan.cover
                : await downloadCover(fetchFn, plan.cover.url);

        for (const name of plan.tags.create) {
            const tag = await payload.create({
                collection: "tags",
                data: { name },
            });
            tagIds.push(tag.id);
            createdTags.push({ id: tag.id, name });
        }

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
            deps?.serverUrl ??
            process.env.NEXT_PUBLIC_SERVER_URL ??
            "http://localhost:3000";
        return {
            id: projectId,
            adminUrl: `${serverUrl}/admin/collections/projects/${projectId}`,
            created: { tags: createdTags.map((tag) => tag.name), mediaId },
        };
    } catch (error) {
        if (projectId !== undefined) {
            await remove("projects", projectId);
        }
        if (mediaId !== undefined) {
            await remove("media", mediaId);
        }
        for (const tag of createdTags) {
            await remove("tags", tag.id);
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
