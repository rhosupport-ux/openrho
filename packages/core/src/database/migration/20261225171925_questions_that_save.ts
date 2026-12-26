import type { DatabaseMigration } from "../migration.js"

const migration: DatabaseMigration.Migration = {
  id: "20261225171925_questions_that_save",
  statements: [
    `
        CREATE TABLE \`question\` (
          \`id\` text PRIMARY KEY,
          \`revision\` integer DEFAULT 0 NOT NULL,
          \`state\` text NOT NULL,
          \`by\` text NOT NULL,
          \`session_id\` text,
          \`source\` text,
          \`part\` integer DEFAULT 0 NOT NULL,
          \`words\` text NOT NULL,
          \`words_key\` text NOT NULL,
          \`why\` text,
          \`advice\` text,
          \`choices\` text,
          \`multiple\` integer DEFAULT false NOT NULL,
          \`here\` integer DEFAULT true NOT NULL,
          \`answer\` text,
          \`answered_by\` text,
          \`time_asked\` integer NOT NULL,
          \`time_answered\` integer,
          \`time_created\` integer NOT NULL,
          \`time_updated\` integer NOT NULL,
          CONSTRAINT \`fk_question_session_id_session_v2_id_fk\` FOREIGN KEY (\`session_id\`) REFERENCES \`session_v2\`(\`id\`) ON DELETE CASCADE
        );
      `,
    `CREATE UNIQUE INDEX \`question_session_words_idx\` ON \`question\` (\`session_id\`,\`words_key\`);`,
    `CREATE INDEX \`question_source_idx\` ON \`question\` (\`source\`);`,
    `CREATE INDEX \`question_state_idx\` ON \`question\` (\`state\`);`,
  ],
}

export default migration
