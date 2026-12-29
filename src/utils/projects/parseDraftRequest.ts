import type { ProjectDraftInput } from "./createProjectDraft";
import { ProjectDraftError } from "./errors";

export const MAX_COVER_BYTES = 4_000_000;
const MAX_BODY_BYTES = 4_500_000;
const MAX_POSTGRES_INT = 2_147_483_647;

const REPEATABLE_FIELDS = new Set(["tag", "related"]);
const FIELDS = new Set([
    "repoUrl",
    "en",
    "es",
    "enTitle",
    "esTitle",
    "enDescription",
    "esDescription",
    "demo",
    "tag",
    "cover",
    "favorite",
    "date",
    "related",
    "force",
]);

const invalid = (message: string): ProjectDraftError =>
    new ProjectDraftError("invalid_request", message);

const parseBoolean = (name: string, value: string | undefined): boolean => {
    if (value === undefined || value === "false") {
        return false;
    }
    if (value === "true") {
        return true;
    }
    throw invalid(`"${name}" must be true or false, got "${value}"`);
};

export const parseDryRun = (params: URLSearchParams): boolean => {
    for (const name of params.keys()) {
        if (name !== "dryRun") {
            throw invalid(`Unknown query parameter "${name}"`);
        }
    }
    const values = params.getAll("dryRun");
    if (values.length > 1) {
        throw invalid(`"dryRun" was sent more than once`);
    }
    return parseBoolean("dryRun", values[0]);
};

const textField = (form: FormData, name: string): string | undefined => {
    const value = form.get(name);
    if (value === null) {
        return undefined;
    }
    if (typeof value !== "string") {
        throw invalid(`"${name}" must be text, not a file`);
    }
    return value.trim() || undefined;
};

const textFields = (form: FormData, name: string): string[] =>
    form.getAll(name).map((value) => {
        if (typeof value !== "string" || !value.trim()) {
            throw invalid(`"${name}" must be non-empty text`);
        }
        return value.trim();
    });

const markdownField = async (form: FormData, name: string): Promise<string> => {
    const value = form.get(name);
    const markdown =
        value instanceof File ? await value.text() : (value ?? undefined);
    if (!markdown?.trim()) {
        throw invalid(`"${name}" is required and must contain Markdown`);
    }
    if (
        typeof value === "string" &&
        /^\S+\.(md|markdown)$/i.test(value.trim())
    ) {
        throw invalid(
            `"${name}" is a file name, not Markdown: with curl use -F ${name}=@${value.trim()}`,
        );
    }
    return markdown;
};

const dateField = (form: FormData): string | undefined => {
    const value = textField(form, "date");
    if (value === undefined) {
        return undefined;
    }
    // Noon UTC keeps the same calendar day in every timezone the site renders in.
    const date = new Date(`${value}T12:00:00.000Z`);
    if (
        !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
        Number.isNaN(date.getTime()) ||
        date.toISOString().slice(0, 10) !== value
    ) {
        throw invalid(
            `"date" must be a real date as YYYY-MM-DD, got "${value}"`,
        );
    }
    return date.toISOString();
};

const demoField = (form: FormData): string | undefined => {
    const value = textField(form, "demo");
    if (value === undefined) {
        return undefined;
    }
    if (!/^https?:\/\//i.test(value) || !URL.canParse(value)) {
        throw invalid(`"demo" must be an http(s) URL, got "${value}"`);
    }
    return value;
};

const relatedField = (form: FormData): number[] => {
    const ids = textFields(form, "related").map((value) => {
        const id = Number(value);
        if (!/^\d+$/.test(value) || id < 1 || id > MAX_POSTGRES_INT) {
            throw invalid(`"related" must be a project ID, got "${value}"`);
        }
        return id;
    });
    return [...new Set(ids)];
};

const coverField = async (
    form: FormData,
): Promise<ProjectDraftInput["cover"]> => {
    const value = form.get("cover");
    if (value === null) {
        return undefined;
    }
    if (typeof value === "string") {
        throw invalid(
            `"cover" must be a file: with curl use -F cover=@image.png`,
        );
    }
    if (value.size > MAX_COVER_BYTES) {
        throw new ProjectDraftError(
            "cover_too_large",
            `"cover" is ${value.size} bytes, the limit is ${MAX_COVER_BYTES}`,
        );
    }
    return {
        data: Buffer.from(await value.arrayBuffer()),
        filename: value.name,
    };
};

export const parseDraftRequest = async (
    request: Request,
): Promise<ProjectDraftInput> => {
    const contentType = request.headers.get("content-type") ?? "";
    if (!/^multipart\/form-data\s*(;|$)/i.test(contentType)) {
        throw new ProjectDraftError(
            "unsupported_media_type",
            "Send the request body as multipart/form-data",
        );
    }
    if (Number(request.headers.get("content-length")) > MAX_BODY_BYTES) {
        throw new ProjectDraftError(
            "cover_too_large",
            `The request body is over ${MAX_BODY_BYTES} bytes`,
        );
    }

    let form: FormData;
    try {
        form = await request.formData();
    } catch {
        throw invalid("The multipart body could not be parsed");
    }

    for (const name of new Set(form.keys())) {
        if (!FIELDS.has(name)) {
            throw invalid(`Unknown field "${name}"`);
        }
        if (!REPEATABLE_FIELDS.has(name) && form.getAll(name).length > 1) {
            throw invalid(`"${name}" was sent more than once`);
        }
    }

    const repoUrl = textField(form, "repoUrl");
    if (!repoUrl) {
        throw invalid(`"repoUrl" is required`);
    }

    return {
        repoUrl,
        en: {
            title: textField(form, "enTitle"),
            description: textField(form, "enDescription"),
            markdown: await markdownField(form, "en"),
        },
        es: {
            title: textField(form, "esTitle"),
            description: textField(form, "esDescription"),
            markdown: await markdownField(form, "es"),
        },
        demo: demoField(form),
        tags: textFields(form, "tag"),
        cover: await coverField(form),
        isFavorite: parseBoolean("favorite", textField(form, "favorite")),
        publishedDate: dateField(form),
        relatedProjectIds: relatedField(form),
        force: parseBoolean("force", textField(form, "force")),
    };
};
