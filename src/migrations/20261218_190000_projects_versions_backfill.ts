import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

// With drafts enabled, Payload's admin list and draft reads query "_projects_v"
// (the latest version of each document), not "projects". The projects_drafts
// migration added that table but left it empty, so every project that existed
// before it was missing from the admin list. Only projects saved afterwards
// appeared.
//
// This gives each project that has no version a single latest version that
// mirrors its current row. It is what Payload would write the first time the
// project is saved, so nothing changes for visitors: the public API still
// reads "projects". Projects that already have versions are left alone, which
// also makes a second run a no-op.
//
// Only inserts. "projects", "projects_locales" and "projects_rels" are read.
export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   WITH inserted AS (
    INSERT INTO "_projects_v" (
      "parent_id",
      "version_url",
      "version_cover_image_id",
      "version_demo",
      "version_published_date",
      "version_is_favorite",
      "version_updated_at",
      "version_created_at",
      "version__status",
      "created_at",
      "updated_at",
      "latest"
    )
    SELECT
      p."id",
      p."url",
      p."cover_image_id",
      p."demo",
      p."published_date",
      p."is_favorite",
      p."updated_at",
      p."created_at",
      COALESCE(p."_status"::text, 'draft')::"public"."enum__projects_v_version_status",
      p."updated_at",
      p."updated_at",
      true
    FROM "projects" p
    WHERE NOT EXISTS (
      SELECT 1 FROM "_projects_v" v WHERE v."parent_id" = p."id"
    )
    RETURNING "id", "parent_id"
  ), inserted_locales AS (
    INSERT INTO "_projects_v_locales" (
      "version_title",
      "version_description",
      "version_content",
      "_locale",
      "_parent_id"
    )
    SELECT
      l."title",
      l."description",
      l."content",
      l."_locale",
      i."id"
    FROM inserted i
    JOIN "projects_locales" l ON l."_parent_id" = i."parent_id"
    RETURNING 1
  )
  INSERT INTO "_projects_v_rels" (
    "order",
    "parent_id",
    "path",
    "tags_id",
    "projects_id"
  )
  SELECT
    r."order",
    i."id",
    'version.' || r."path",
    r."tags_id",
    r."projects_id"
  FROM inserted i
  JOIN "projects_rels" r ON r."parent_id" = i."parent_id"
  ORDER BY r."id";`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  // Intentionally empty. The backfilled versions are indistinguishable from
  // versions Payload wrote itself, so removing them could delete real history.
  // Rolling back projects_drafts drops "_projects_v" and its children anyway.
}
