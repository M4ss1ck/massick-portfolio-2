export type RepoMetadata = {
    name: string;
    description: string | null;
    homepage: string | null;
    topics: string[];
    created_at: string;
    html_url: string;
};

export const fetchRepoMetadata = async (
    fetchFn: typeof fetch,
    owner: string,
    repo: string,
    token?: string,
): Promise<RepoMetadata> => {
    const headers: Record<string, string> = {
        Accept: "application/vnd.github+json",
    };
    if (token) {
        headers.Authorization = `Bearer ${token}`;
    }

    const response = await fetchFn(
        `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
        {
            method: "GET",
            headers,
        },
    );

    if (response.status === 404) {
        throw new Error(
            `GitHub repo ${owner}/${repo} not found or private: set GITHUB_TOKEN`,
        );
    }

    if (!response.ok) {
        throw new Error(
            `GitHub API request for ${owner}/${repo} failed with status ${response.status}`,
        );
    }

    const data = (await response.json()) as {
        name?: string;
        description?: string | null;
        homepage?: string | null;
        topics?: string[];
        created_at?: string;
        html_url?: string;
    };

    return {
        name: data.name ?? repo,
        description: data.description ?? null,
        homepage: data.homepage ?? null,
        topics: data.topics ?? [],
        created_at: data.created_at ?? "",
        html_url: data.html_url ?? `https://github.com/${owner}/${repo}`,
    };
};
