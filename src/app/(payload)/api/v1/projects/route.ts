import config from "@payload-config";
import { getPayload } from "payload";

import { authorize } from "@/utils/projects/authorize";
import {
    applyProjectDraft,
    planProjectDraft,
    summarizePlan,
} from "@/utils/projects/createProjectDraft";
import { ProjectDraftError } from "@/utils/projects/errors";
import {
    parseDraftRequest,
    parseDryRun,
} from "@/utils/projects/parseDraftRequest";

export const maxDuration = 60;

const errorResponse = (error: unknown): Response => {
    if (error instanceof ProjectDraftError) {
        return Response.json(
            {
                error: {
                    code: error.code,
                    message: error.message,
                    ...error.details,
                },
            },
            {
                status: error.status,
                headers:
                    error.code === "unauthorized"
                        ? { "WWW-Authenticate": "Bearer" }
                        : undefined,
            },
        );
    }

    console.error("POST /api/v1/projects failed", error);
    return Response.json(
        {
            error: {
                code: "internal_error",
                message: "Unexpected error, see the server logs",
            },
        },
        { status: 500 },
    );
};

export const POST = async (request: Request): Promise<Response> => {
    try {
        authorize(
            request.headers.get("authorization"),
            process.env.PROJECTS_API_KEY,
        );

        const url = new URL(request.url);
        const dryRun = parseDryRun(url.searchParams);
        const input = await parseDraftRequest(request);

        const payload = await getPayload({ config });
        const plan = await planProjectDraft(payload, input);
        if (dryRun) {
            return Response.json({ dryRun: true, plan: summarizePlan(plan) });
        }

        const result = await applyProjectDraft(payload, plan, {
            serverUrl: process.env.NEXT_PUBLIC_SERVER_URL || url.origin,
        });
        payload.logger.info(
            `Created project draft ${result.id} for ${plan.url} via the API`,
        );
        return Response.json(result, { status: 201 });
    } catch (error) {
        return errorResponse(error);
    }
};
