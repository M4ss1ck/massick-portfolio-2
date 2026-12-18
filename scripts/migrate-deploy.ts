// Runs pending Payload migrations during a production deploy (`pnpm build`).
// Skipped everywhere except Vercel production, so previews and local builds
// never touch a shared database.
//
// Why a script instead of plain `payload migrate`: a database that ever ran
// Payload in dev mode holds a marker row (name 'dev', batch -1). `migrate` then
// asks an interactive question and, when cancelled, exits 0, which would let
// the build deploy without migrating. We clear only that marker, run the
// migrations, and exit non-zero on any failure so the deploy is rejected.
import config from "@payload-config";
import { getPayload } from "payload";
import { sql as drizzleSql } from "@payloadcms/db-postgres";

const main = async (): Promise<void> => {
    if (process.env.VERCEL_ENV !== "production") {
        console.log("Not a production deploy, skipping migrations.");
        return;
    }

    const payload = await getPayload({ config });
    const db = payload.db as unknown as {
        drizzle: { execute: (q: unknown) => Promise<unknown> };
        migrate: () => Promise<void>;
    };

    await db.drizzle.execute(
        drizzleSql`DO $$ BEGIN
            IF to_regclass('public.payload_migrations') IS NOT NULL THEN
                DELETE FROM payload_migrations WHERE name = 'dev' AND batch = -1;
            END IF;
        END $$`,
    );
    await db.migrate();
    console.log("Migrations done.");
};

main()
    .then(() => process.exit(0))
    .catch((error: unknown) => {
        console.error(error instanceof Error ? error.message : error);
        process.exit(1);
    });
