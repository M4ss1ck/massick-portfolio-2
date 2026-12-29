import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    getPayload: vi.fn(),
    planProjectDraft: vi.fn(),
    applyProjectDraft: vi.fn(),
    info: vi.fn(),
}));

vi.mock("@payload-config", () => ({ default: {} }));
vi.mock("payload", () => ({ getPayload: mocks.getPayload }));
vi.mock("@/utils/projects/createProjectDraft", () => ({
    planProjectDraft: mocks.planProjectDraft,
    applyProjectDraft: mocks.applyProjectDraft,
    summarizePlan: () => ({ summary: true }),
}));

import { ProjectDraftError } from "@/utils/projects/errors";
import { POST } from "./route";

const send = (query = "", authorization = "Bearer key") => {
    const body = new FormData();
    body.append("repoUrl", "https://github.com/owner/repo");
    body.append("en", "# English");
    body.append("es", "# Espanol");
    return POST(
        new Request(`https://site.example.com/api/v1/projects${query}`, {
            method: "POST",
            headers: { authorization },
            body,
        }),
    );
};

describe("POST /api/v1/projects", () => {
    beforeEach(() => {
        vi.stubEnv("PROJECTS_API_KEY", "key");
        vi.stubEnv("NEXT_PUBLIC_SERVER_URL", undefined);
        mocks.getPayload.mockResolvedValue({ logger: { info: mocks.info } });
        mocks.planProjectDraft.mockResolvedValue({
            url: "https://github.com/owner/repo",
        });
        mocks.applyProjectDraft.mockResolvedValue({ id: 7 });
    });

    afterEach(() => {
        vi.unstubAllEnvs();
        vi.restoreAllMocks();
        Object.values(mocks).forEach((mock) => mock.mockReset());
    });

    it("creates a draft and logs its ID", async () => {
        const response = await send();

        expect(response.status).toBe(201);
        expect(await response.json()).toEqual({ id: 7 });
        expect(mocks.applyProjectDraft.mock.calls[0][2]).toEqual({
            serverUrl: "https://site.example.com",
        });
        expect(mocks.info).toHaveBeenCalledWith(
            expect.stringContaining("draft 7"),
        );
    });

    it("returns the plan without applying it on a dry run", async () => {
        const response = await send("?dryRun=true");

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({
            dryRun: true,
            plan: { summary: true },
        });
        expect(mocks.applyProjectDraft).not.toHaveBeenCalled();
    });

    it("rejects a wrong key before touching Payload", async () => {
        const response = await send("", "Bearer nope");

        expect(response.status).toBe(401);
        expect(response.headers.get("www-authenticate")).toBe("Bearer");
        expect(mocks.getPayload).not.toHaveBeenCalled();
    });

    it("returns typed errors with their details", async () => {
        mocks.planProjectDraft.mockRejectedValue(
            new ProjectDraftError("duplicate_project", "exists", {
                existingIds: [3],
            }),
        );

        const response = await send();

        expect(response.status).toBe(409);
        expect(await response.json()).toEqual({
            error: {
                code: "duplicate_project",
                message: "exists",
                existingIds: [3],
            },
        });
    });

    it("hides unexpected errors from the caller and logs them", async () => {
        const log = vi.spyOn(console, "error").mockImplementation(() => {});
        const boom = new Error("connection to db.internal refused");
        mocks.applyProjectDraft.mockRejectedValue(boom);

        const response = await send();

        expect(response.status).toBe(500);
        expect(await response.text()).not.toContain("db.internal");
        expect(log).toHaveBeenCalledWith(expect.any(String), boom);
    });
});
