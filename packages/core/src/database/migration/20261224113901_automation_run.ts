import type { DatabaseMigration } from "../migration.js"

const migration: DatabaseMigration.Migration = {
  id: "20261224113901_automation_run",
  statements: [
    `
        CREATE TABLE \`automation_run\` (
          \`automation_id\` text NOT NULL,
          \`run\` integer NOT NULL,
          \`at\` integer NOT NULL,
          \`outcome\` text NOT NULL,
          \`session_id\` text,
          \`message_id\` text,
          \`usage_known\` integer DEFAULT false NOT NULL,
          \`tokens_input\` integer DEFAULT 0 NOT NULL,
          \`tokens_output\` integer DEFAULT 0 NOT NULL,
          \`tokens_reasoning\` integer DEFAULT 0 NOT NULL,
          \`tokens_cache_read\` integer DEFAULT 0 NOT NULL,
          \`tokens_cache_write\` integer DEFAULT 0 NOT NULL,
          \`cost\` real DEFAULT 0 NOT NULL,
          \`time_updated\` integer NOT NULL,
          CONSTRAINT \`automation_run_pk\` PRIMARY KEY(\`automation_id\`, \`run\`)
        );
      `,
    `CREATE INDEX \`automation_run_at_idx\` ON \`automation_run\` (\`automation_id\`,\`at\`);`,
    `CREATE INDEX \`automation_run_unknown_idx\` ON \`automation_run\` (\`automation_id\`) WHERE "automation_run"."usage_known" = 0;`,
  ],
}

export default migration
