import type { DatabaseMigration } from "../migration.js"

const migration: DatabaseMigration.Migration = {
  id: "20261225212511_keep_running",
  statements: [`ALTER TABLE \`automation\` ADD \`away\` text;`, `ALTER TABLE \`session_v2\` ADD \`away\` text;`],
}

export default migration
