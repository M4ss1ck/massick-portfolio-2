import type { CollectionConfig } from "payload";

export const Projects: CollectionConfig = {
    slug: "projects",
    admin: {
        useAsTitle: "title",
    },
    versions: {
        drafts: true,
    },
    access: {
        // Admins see drafts; anonymous visitors only see published docs.
        read: ({ req }) =>
            req.user ? true : { _status: { equals: "published" } },
    },
    fields: [
        {
            name: "title",
            label: "Title",
            type: "text",
            required: true,
            localized: true,
        },
        {
            name: "description",
            label: "Description",
            type: "textarea",
            localized: true,
        },
        {
            name: "url",
            label: "URL",
            type: "text",
        },
        {
            name: "coverImage",
            label: "Cover Image",
            type: "upload",
            relationTo: "media",
            required: false,
        },
        {
            name: "demo",
            label: "Demo",
            type: "text",
        },
        {
            name: "content",
            type: "richText",
            localized: true,
        },
        {
            name: "tags",
            label: "Tags",
            type: "relationship",
            relationTo: "tags",
            hasMany: true,
            admin: {
                position: "sidebar",
                allowCreate: true,
            },
        },
        {
            name: "publishedDate",
            type: "date",
            admin: {
                position: "sidebar",
            },
        },
        {
            name: "isFavorite",
            label: "Favorite",
            type: "checkbox",
            defaultValue: false,
        },
        {
            name: "relatedProjects",
            type: "relationship",
            relationTo: "projects",
            hasMany: true,
            admin: {
                position: "sidebar",
            },
            filterOptions: ({ id }) => {
                return {
                    id: {
                        not_in: [id],
                    },
                };
            },
        },
    ],
};
