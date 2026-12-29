# Massick Portfolio

This is a portfolio project built with Next.js, showcasing various projects and skills.

It is live at [massick.dev](https://massick.dev).

## Features

- Built with Next.js
- TypeScript
- Tailwind CSS
- Payload CMS
- Easy deployment on Vercel

## Quick Start

First, you need to set up a PostgreSQL database. On local development, you can use Docker:

```bash
docker run --name my-postgres-db -e POSTGRES_PASSWORD=mysecretpassword -p 5432:5432 -d postgres
```

Then, create a `.env` file in the root of the project with the following content:

```bash
DATABASE_URL=DATABASE_URI=postgres://postgres:mysecretpassword@localhost:5432/postgres
PAYLOAD_SECRET=your-secret
```

To run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

## Adding a project

`POST /api/v1/projects` creates a bilingual project **draft** from a GitHub repo. Review and publish it from `/admin`; the response includes the draft's admin URL.

Generate a key with `openssl rand -hex 32` and set it as `PROJECTS_API_KEY` on the server. Without it the endpoint answers 503. Set `GITHUB_TOKEN` too: unauthenticated GitHub requests are limited to 60 per hour, and private repos return 404.

Preview first. `?dryRun=true` returns the plan and writes nothing:

```bash
export API=http://localhost:3000 PROJECTS_API_KEY=your-key

curl -sS "$API/api/v1/projects?dryRun=true" \
  -H "Authorization: Bearer $PROJECTS_API_KEY" \
  --form-string repoUrl=https://github.com/owner/repo \
  -F en=@en.md \
  -F es=@es.md
```

Then create the draft, here with some optional fields:

```bash
curl -sS "$API/api/v1/projects" \
  -H "Authorization: Bearer $PROJECTS_API_KEY" \
  --form-string repoUrl=https://github.com/owner/repo \
  -F en=@en.md \
  -F es=@es.md \
  --form-string "esDescription=Una descripción corta" \
  --form-string tag=CLI \
  --form-string tag=TypeScript \
  -F cover=@cover.png
```

The body is `multipart/form-data`. Unknown fields are rejected.

| Field                            | Default             | Notes                                                  |
| -------------------------------- | ------------------- | ------------------------------------------------------ |
| `repoUrl`                        | required            | `https://github.com/owner/repo`                        |
| `en`, `es`                       | required            | Markdown, as a file or as text                         |
| `enTitle`, `esTitle`             | repo name           |                                                        |
| `enDescription`, `esDescription` | see notes           | English uses the repo description, Spanish stays empty |
| `demo`                           | repo homepage       | http(s) URL                                            |
| `tag`                            | none                | Repeatable, added to the repo topics                   |
| `cover`                          | GitHub social image | PNG, JPEG, GIF or WebP, up to 4 MB                     |
| `favorite`                       | `false`             | `true` or `false`                                      |
| `date`                           | repo creation date  | `YYYY-MM-DD`                                           |
| `related`                        | none                | Existing project ID, repeatable                        |
| `force`                          | `false`             | `true` allows a second project with the same repo URL  |

A created draft returns 201 with `{ "id", "adminUrl", "created": { "tags", "mediaId" } }`. Errors return `{ "error": { "code", "message" } }`:

| Status | Code                     | Cause                                                     |
| ------ | ------------------------ | --------------------------------------------------------- |
| 400    | `invalid_request`        | Missing, malformed or unknown field                       |
| 401    | `unauthorized`           | Missing or wrong key                                      |
| 404    | `repo_not_found`         | Repo does not exist, or is private without `GITHUB_TOKEN` |
| 409    | `duplicate_project`      | Repo URL already used; `existingIds` lists the projects   |
| 413    | `cover_too_large`        | Cover over 4 MB, or whole body over 4.5 MB                |
| 415    | `unsupported_media_type` | Cover is not a supported image, or body is not multipart  |
| 500    | `internal_error`         | Unexpected failure, details in the server logs            |
| 502    | `upstream_failure`       | GitHub failed or could not be reached                     |
| 503    | `not_configured`         | `PROJECTS_API_KEY` is not set                             |

On Vercel, bodies over 4.5 MB are rejected by the platform before reaching the app, so that 413 is not JSON.

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out the [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
