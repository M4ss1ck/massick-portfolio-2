import { createHash, timingSafeEqual } from "node:crypto";
import { ProjectDraftError } from "./errors";

const digest = (value: string): Buffer =>
    createHash("sha256").update(value).digest();

export const authorize = (
    authorization: string | null,
    expectedKey: string | undefined,
): void => {
    const key = expectedKey?.trim();
    if (!key) {
        throw new ProjectDraftError(
            "not_configured",
            "PROJECTS_API_KEY is not set on this deployment",
        );
    }

    const token = authorization?.match(/^Bearer +(\S+)$/i)?.[1] ?? "";
    if (!timingSafeEqual(digest(token), digest(key))) {
        throw new ProjectDraftError(
            "unauthorized",
            "Missing or invalid API key: send Authorization: Bearer <PROJECTS_API_KEY>",
        );
    }
};
