const STATUS_BY_CODE = {
    invalid_request: 400,
    unauthorized: 401,
    repo_not_found: 404,
    duplicate_project: 409,
    cover_too_large: 413,
    unsupported_media_type: 415,
    upstream_failure: 502,
    not_configured: 503,
} as const;

export type ProjectDraftErrorCode = keyof typeof STATUS_BY_CODE;

export class ProjectDraftError extends Error {
    readonly status: number;

    constructor(
        readonly code: ProjectDraftErrorCode,
        message: string,
        readonly details: Record<string, unknown> = {},
    ) {
        super(message);
        this.name = "ProjectDraftError";
        this.status = STATUS_BY_CODE[code];
    }
}
