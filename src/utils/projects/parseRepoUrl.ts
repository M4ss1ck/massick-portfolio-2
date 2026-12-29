import { ProjectDraftError } from "./errors";

export const parseRepoUrl = (
    input: string,
): { owner: string; repo: string; url: string } => {
    let parsed: URL;
    try {
        parsed = new URL(input.trim());
    } catch {
        throw new ProjectDraftError(
            "invalid_request",
            `Invalid GitHub repo URL: "${input}"`,
        );
    }

    const host = parsed.hostname.toLowerCase();
    if (host !== "github.com" && host !== "www.github.com") {
        throw new ProjectDraftError(
            "invalid_request",
            `Only github.com repo URLs are supported, got host "${parsed.hostname}"`,
        );
    }

    const segments = parsed.pathname.split("/").filter(Boolean);
    const owner = segments[0];
    let repo = segments[1];
    if (repo?.endsWith(".git")) {
        repo = repo.slice(0, -4);
    }

    if (!owner || !repo || segments.length > 2) {
        throw new ProjectDraftError(
            "invalid_request",
            `GitHub repo URL must include an owner and a repo: "${input}"`,
        );
    }

    return {
        owner,
        repo,
        url: `https://github.com/${owner}/${repo}`,
    };
};
