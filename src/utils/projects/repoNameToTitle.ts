export const repoNameToTitle = (name: string): string =>
    name
        .split(/[-_]/)
        .filter((part) => part.length > 0)
        .map((part) => part[0].toUpperCase() + part.slice(1))
        .join(" ");
