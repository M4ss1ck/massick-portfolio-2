import * as migration_20261218_163156_baseline from './20261218_163156_baseline';
import * as migration_20261218_163212_projects_drafts from './20261218_163212_projects_drafts';
import * as migration_20261218_190000_projects_versions_backfill from './20261218_190000_projects_versions_backfill';

export const migrations = [
  {
    up: migration_20261218_163156_baseline.up,
    down: migration_20261218_163156_baseline.down,
    name: '20261218_163156_baseline',
  },
  {
    up: migration_20261218_163212_projects_drafts.up,
    down: migration_20261218_163212_projects_drafts.down,
    name: '20261218_163212_projects_drafts',
  },
  {
    up: migration_20261218_190000_projects_versions_backfill.up,
    down: migration_20261218_190000_projects_versions_backfill.down,
    name: '20261218_190000_projects_versions_backfill'
  },
];
