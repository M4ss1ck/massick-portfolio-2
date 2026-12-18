export const tagKey = (value: string): string =>
    value.toLowerCase().replace(/[ .\-_]/g, "");

export const matchTags = (
    wanted: string[],
    existing: { id: number; name: string }[],
): { reuse: { id: number; name: string }[]; create: string[] } => {
    const seen = new Set<string>();
    const reuse: { id: number; name: string }[] = [];
    const create: string[] = [];

    for (const name of wanted) {
        const key = tagKey(name);
        if (!key || seen.has(key)) {
            continue;
        }
        seen.add(key);

        const match = existing.find((tag) => tagKey(tag.name) === key);
        if (match) {
            reuse.push(match);
        } else {
            create.push(name);
        }
    }

    return { reuse, create };
};
