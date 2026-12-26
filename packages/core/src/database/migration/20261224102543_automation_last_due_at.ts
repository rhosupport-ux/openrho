import type { DatabaseMigration } from "../migration.js"

const migration: DatabaseMigration.Migration = {
  id: "20261224102543_automation_last_due_at",
  statements: [`ALTER TABLE \`automation\` ADD \`last_due_at\` integer;`],
}

export default migration
