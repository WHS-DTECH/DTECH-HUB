"use strict";

const fs = require("node:fs/promises");
const path = require("node:path");
const seedFile = path.join(__dirname, "library.json");
const statuses = ["active", "planning", "archive"];
const cardTypes = ["strand", "unit", "lesson", "activity", "job"];

function validLink(value, allowEmpty = false) {
    if (!value) return allowEmpty;
    if (value.startsWith("/") && !value.startsWith("//") && !/[\\\s]/.test(value)) return true;
    try {
        const url = new URL(value);
        return ["http:", "https:"].includes(url.protocol);
    } catch {
        return false;
    }
}

function normalizeCards(cards) {
    if (!Array.isArray(cards)) throw new Error("A cards array is required.");
    const ids = new Set();
    return cards.map((card, index) => {
        const text = (value, limit) => {
            if (value != null && typeof value !== "string") throw new Error(`Card ${index + 1} fields must be text.`);
            const result = (value || "").trim();
            if (result.length > limit) throw new Error(`Card ${index + 1} has a field that is too long.`);
            return result;
        };
        const title = text(card?.title, 120);
        const summary = text(card?.summary, 600);
        const id = text(card?.id, 120) || title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
        const href = text(card?.href, 300);
        const imageUrl = text(card?.imageUrl, 300);
        const status = text(card?.status, 20) || "active";
        const cardType = text(card?.cardType, 20) || "strand";
        if (!title || !summary || !id) throw new Error(`Card ${index + 1} requires a title and summary.`);
        if (ids.has(id)) throw new Error(`Duplicate card ID: ${id}`);
        if (!statuses.includes(status)) throw new Error(`Card ${index + 1} has an invalid status.`);
        if (!cardTypes.includes(cardType)) throw new Error(`Card ${index + 1} has an invalid card type.`);
        if (!validLink(href, true) || !validLink(imageUrl, true)) throw new Error(`Card ${index + 1} links must be site paths or HTTP(S) URLs.`);
        ids.add(id);
        const normalized = {
            id, title, summary, href, imageUrl, status, cardType,
            yearLevel: text(card?.yearLevel, 60) || "All Years",
            area: text(card?.area, 60) || "Learning Pathways",
            visual: { icon: text(card?.visual?.icon, 12) || "LP" }
        };
        if (cardType === "job") {
            const clientEnabled = card?.client?.enabled === true;
            const clientName = clientEnabled ? text(card?.client?.name, 120) : "";
            const clientEmail = clientEnabled ? text(card?.client?.email, 254).toLowerCase() : "";
            if (clientEnabled && (!clientName || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(clientEmail))) {
                throw new Error(`Card ${index + 1} needs a client name and valid email address.`);
            }
            normalized.client = {
                enabled: clientEnabled,
                name: clientName,
                email: clientEmail,
                onsite: clientEnabled ? card?.client?.onsite !== false : true
            };
        }
        const strand = text(card?.strand, 120);
        if (cardType === "unit" && strand) normalized.strand = strand;
        if (cardType === "lesson") {
            const unit = text(card?.unit, 120);
            if (unit) normalized.unit = unit;
            const sequence = Number(card?.sequence);
            if (Number.isInteger(sequence) && sequence > 0 && sequence < 1000) normalized.sequence = sequence;
        }
        if (cardType === "activity") {
            const lesson = text(card?.lesson, 120);
            if (lesson) normalized.lesson = lesson;
            const sequence = Number(card?.sequence);
            if (Number.isInteger(sequence) && sequence > 0 && sequence < 1000) normalized.sequence = sequence;
        }
        return normalized;
    });
}

function registerLearningPathways(app, { pool, hasDatabase, requireAdminAccess, requireActivityWriteAccess = requireAdminAccess }) {
    async function ensureSchema() {
        await pool.query(`CREATE TABLE IF NOT EXISTS learning_pathways_library_store (
            id TEXT PRIMARY KEY, cards JSONB NOT NULL DEFAULT '[]'::jsonb,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )`);
        await pool.query(`ALTER TABLE learning_pathways_library_store
            ADD COLUMN IF NOT EXISTS seed_version INTEGER NOT NULL DEFAULT 0`);
    }

    async function readCards() {
        if (!hasDatabase) return normalizeCards(JSON.parse(await fs.readFile(seedFile, "utf8")));
        await ensureSchema();
        const seed = normalizeCards(JSON.parse(await fs.readFile(seedFile, "utf8")));
        await pool.query(`INSERT INTO learning_pathways_library_store (id, cards, seed_version) VALUES ('default', $1::jsonb, 28)
            ON CONFLICT (id) DO NOTHING`, [JSON.stringify(seed)]);
        // Add the curriculum starter cards once without replacing existing cards or restoring later deletions.
        await pool.query(`UPDATE learning_pathways_library_store AS library
            SET cards = library.cards || COALESCE((
                SELECT jsonb_agg(starter.card)
                FROM jsonb_array_elements($1::jsonb) AS starter(card)
                WHERE NOT EXISTS (
                    SELECT 1 FROM jsonb_array_elements(library.cards) AS existing(card)
                    WHERE existing.card ->> 'id' = starter.card ->> 'id'
                )
            ), '[]'::jsonb), seed_version = 1, updated_at = NOW()
            WHERE id = 'default' AND seed_version < 1`, [JSON.stringify(seed)]);
        const combined = seed.find((card) => card.id === "programming-and-algorithms");
        await pool.query(`UPDATE learning_pathways_library_store AS library
            SET cards = COALESCE((
                SELECT jsonb_agg(existing.card ORDER BY existing.position)
                FROM jsonb_array_elements(library.cards) WITH ORDINALITY AS existing(card, position)
                WHERE existing.card ->> 'id' NOT IN ('programming', 'algorithms')
            ), '[]'::jsonb) || CASE
                WHEN EXISTS (
                    SELECT 1 FROM jsonb_array_elements(library.cards) AS existing(card)
                    WHERE existing.card ->> 'id' IN ('programming', 'algorithms')
                ) AND NOT EXISTS (
                    SELECT 1 FROM jsonb_array_elements(library.cards) AS existing(card)
                    WHERE existing.card ->> 'id' = 'programming-and-algorithms'
                ) THEN $1::jsonb ELSE '[]'::jsonb END,
                seed_version = 2, updated_at = NOW()
            WHERE id = 'default' AND seed_version < 2`, [JSON.stringify([combined])]);
        await pool.query(`UPDATE learning_pathways_library_store AS library
            SET cards = COALESCE((
                SELECT jsonb_agg(CASE WHEN existing.card ->> 'id' = 'data'
                    THEN existing.card || '{"title":"Data and Information","area":"Data and Information"}'::jsonb
                    ELSE existing.card END ORDER BY existing.position)
                FROM jsonb_array_elements(library.cards) WITH ORDINALITY AS existing(card, position)
            ), '[]'::jsonb), seed_version = 3, updated_at = NOW()
            WHERE id = 'default' AND seed_version < 3`);
        await pool.query(`UPDATE learning_pathways_library_store AS library
            SET cards = COALESCE((
                SELECT jsonb_agg(existing.card ORDER BY existing.position)
                FROM jsonb_array_elements(library.cards) WITH ORDINALITY AS existing(card, position)
                WHERE existing.card ->> 'id' <> 'design-and-innovation'
            ), '[]'::jsonb), seed_version = 4, updated_at = NOW()
            WHERE id = 'default' AND seed_version < 4`);
        await pool.query(`UPDATE learning_pathways_library_store AS library
            SET cards = COALESCE((
                SELECT jsonb_agg(CASE WHEN existing.card ->> 'id' = 'digital-systems'
                    AND COALESCE(existing.card ->> 'href', '') = ''
                    THEN existing.card || '{"href":"/learning-pathways/digital-systems.html"}'::jsonb
                    ELSE existing.card END ORDER BY existing.position)
                FROM jsonb_array_elements(library.cards) WITH ORDINALITY AS existing(card, position)
            ), '[]'::jsonb), seed_version = 5, updated_at = NOW()
            WHERE id = 'default' AND seed_version < 5`);
        const curriculumLinks = {
            "programming-and-algorithms": "/learning-pathways/programming-and-algorithms.html",
            "data": "/learning-pathways/data-and-information.html",
            "digital-citizenship": "/learning-pathways/digital-citizenship.html",
            "systems-and-control": "/learning-pathways/systems-and-control.html"
        };
        await pool.query(`UPDATE learning_pathways_library_store AS library
            SET cards = COALESCE((
                SELECT jsonb_agg(CASE WHEN $1::jsonb ? (existing.card ->> 'id')
                    AND COALESCE(existing.card ->> 'href', '') = ''
                    THEN existing.card || jsonb_build_object('href', $1::jsonb ->> (existing.card ->> 'id'))
                    ELSE existing.card END ORDER BY existing.position)
                FROM jsonb_array_elements(library.cards) WITH ORDINALITY AS existing(card, position)
            ), '[]'::jsonb), seed_version = 6, updated_at = NOW()
            WHERE id = 'default' AND seed_version < 6`, [JSON.stringify(curriculumLinks)]);
        // Add the Digital Systems unit cards once; later admin deletions are not restored.
        const units = seed.filter((card) => card.cardType === "unit" && card.id !== "project-management");
        await pool.query(`UPDATE learning_pathways_library_store AS library
            SET cards = library.cards || COALESCE((
                SELECT jsonb_agg(unit.card)
                FROM jsonb_array_elements($1::jsonb) AS unit(card)
                WHERE NOT EXISTS (
                    SELECT 1 FROM jsonb_array_elements(library.cards) AS existing(card)
                    WHERE existing.card ->> 'id' = unit.card ->> 'id'
                )
            ), '[]'::jsonb), seed_version = 7, updated_at = NOW()
            WHERE id = 'default' AND seed_version < 7`, [JSON.stringify(units)]);
        // Link a still-blank Binary & Data unit card to its Unit Plan page once.
        await pool.query(`UPDATE learning_pathways_library_store AS library
            SET cards = COALESCE((
                SELECT jsonb_agg(CASE WHEN existing.card ->> 'id' = 'binary-and-data'
                    AND COALESCE(existing.card ->> 'href', '') = ''
                    THEN existing.card || '{"href":"/learning-pathways/binary-and-data.html"}'::jsonb
                    ELSE existing.card END ORDER BY existing.position)
                FROM jsonb_array_elements(library.cards) WITH ORDINALITY AS existing(card, position)
            ), '[]'::jsonb), seed_version = 8, updated_at = NOW()
            WHERE id = 'default' AND seed_version < 8`);
        // Add the Binary & Data lesson cards once; later admin deletions are not restored.
        const lessons = seed.filter((card) => card.cardType === "lesson");
        await pool.query(`UPDATE learning_pathways_library_store AS library
            SET cards = library.cards || COALESCE((
                SELECT jsonb_agg(lesson.card)
                FROM jsonb_array_elements($1::jsonb) AS lesson(card)
                WHERE NOT EXISTS (
                    SELECT 1 FROM jsonb_array_elements(library.cards) AS existing(card)
                    WHERE existing.card ->> 'id' = lesson.card ->> 'id'
                )
            ), '[]'::jsonb), seed_version = 9, updated_at = NOW()
            WHERE id = 'default' AND seed_version < 9`, [JSON.stringify(lessons.filter((card) => card.unit === "binary-and-data"))]);
        // Link a still-blank Binary Piano lesson card to its Lesson page once.
        await pool.query(`UPDATE learning_pathways_library_store AS library
            SET cards = COALESCE((
                SELECT jsonb_agg(CASE WHEN existing.card ->> 'id' = 'lesson-binary-piano'
                    AND COALESCE(existing.card ->> 'href', '') = ''
                    THEN existing.card || '{"href":"/learning-pathways/lesson-binary-piano.html"}'::jsonb
                    ELSE existing.card END ORDER BY existing.position)
                FROM jsonb_array_elements(library.cards) WITH ORDINALITY AS existing(card, position)
            ), '[]'::jsonb), seed_version = 10, updated_at = NOW()
            WHERE id = 'default' AND seed_version < 10`);
        // Add the Lesson Activity cards once; later admin deletions are not restored.
        const activities = seed.filter((card) => card.cardType === "activity");
        await pool.query(`UPDATE learning_pathways_library_store AS library
            SET cards = library.cards || COALESCE((
                SELECT jsonb_agg(activity.card)
                FROM jsonb_array_elements($1::jsonb) AS activity(card)
                WHERE NOT EXISTS (
                    SELECT 1 FROM jsonb_array_elements(library.cards) AS existing(card)
                    WHERE existing.card ->> 'id' = activity.card ->> 'id'
                )
            ), '[]'::jsonb), seed_version = 11, updated_at = NOW()
            WHERE id = 'default' AND seed_version < 11`,
        [JSON.stringify(activities.filter((card) => !["activity-representing-images", "activity-trello-status", "activity-recover-google-docs-version", "activity-backup-and-recovery", "activity-test-files-folders-kit"].includes(card.id)))]);
        // Link a still-blank Encoding Binary lesson card to its Lesson page once.
        await pool.query(`UPDATE learning_pathways_library_store AS library
            SET cards = COALESCE((
                SELECT jsonb_agg(CASE WHEN existing.card ->> 'id' = 'lesson-encoding-binary'
                    AND COALESCE(existing.card ->> 'href', '') = ''
                    THEN existing.card || '{"href":"/learning-pathways/lesson-encoding-binary.html"}'::jsonb
                    ELSE existing.card END ORDER BY existing.position)
                FROM jsonb_array_elements(library.cards) WITH ORDINALITY AS existing(card, position)
            ), '[]'::jsonb), seed_version = 12, updated_at = NOW()
            WHERE id = 'default' AND seed_version < 12`);
        // Add the Encoding Binary activity card once; later admin deletions are not restored.
        const encodingActivity = activities.filter((card) => card.id === "activity-encoding-binary");
        await pool.query(`UPDATE learning_pathways_library_store AS library
            SET cards = library.cards || COALESCE((
                SELECT jsonb_agg(activity.card)
                FROM jsonb_array_elements($1::jsonb) AS activity(card)
                WHERE NOT EXISTS (
                    SELECT 1 FROM jsonb_array_elements(library.cards) AS existing(card)
                    WHERE existing.card ->> 'id' = activity.card ->> 'id'
                )
            ), '[]'::jsonb), seed_version = 13, updated_at = NOW()
            WHERE id = 'default' AND seed_version < 13`, [JSON.stringify(encodingActivity)]);
        // Add the Year 9 Digital Technology strand cards once; later admin deletions are not restored.
        const year9Strands = seed.filter((card) => card.cardType === "strand" && card.id.startsWith("year-9-"));
        await pool.query(`UPDATE learning_pathways_library_store AS library
            SET cards = library.cards || COALESCE((
                SELECT jsonb_agg(strand.card)
                FROM jsonb_array_elements($1::jsonb) AS strand(card)
                WHERE NOT EXISTS (
                    SELECT 1 FROM jsonb_array_elements(library.cards) AS existing(card)
                    WHERE existing.card ->> 'id' = strand.card ->> 'id'
                )
            ), '[]'::jsonb), seed_version = 14, updated_at = NOW()
            WHERE id = 'default' AND seed_version < 14`, [JSON.stringify(year9Strands)]);
        // Keep the established ID and edited metadata; remove the duplicate only once.
        await pool.query(`UPDATE learning_pathways_library_store AS library
            SET cards = COALESCE((
                SELECT jsonb_agg(
                    CASE
                        WHEN item.card ->> 'id' = 'programming-and-algorithms'
                            THEN item.card || jsonb_build_object('yearLevel', $1::jsonb ->> 'yearLevel', 'href', $1::jsonb ->> 'href')
                        WHEN item.card ->> 'id' = 'year-9-programming'
                            THEN item.card || jsonb_build_object('id', 'programming-and-algorithms',
                                'title', $1::jsonb ->> 'title', 'area', $1::jsonb ->> 'area',
                                'yearLevel', $1::jsonb ->> 'yearLevel', 'href', $1::jsonb ->> 'href')
                        WHEN item.card ->> 'cardType' = 'unit' AND item.card ->> 'strand' = 'year-9-programming'
                            THEN item.card || jsonb_build_object('strand', 'programming-and-algorithms')
                        ELSE item.card
                    END ORDER BY item.ordinality)
                FROM jsonb_array_elements(library.cards) WITH ORDINALITY AS item(card, ordinality)
                WHERE item.card ->> 'id' <> 'year-9-programming' OR NOT EXISTS (
                    SELECT 1 FROM jsonb_array_elements(library.cards) AS existing(card)
                    WHERE existing.card ->> 'id' = 'programming-and-algorithms'
                )
            ), '[]'::jsonb), seed_version = 15, updated_at = NOW()
            WHERE id = 'default' AND seed_version < 15`, [JSON.stringify(combined)]);
        // Add theory notes once without restoring deleted activities or replacing edited metadata.
        const numberSystemActivity = activities.filter((card) => card.id === "activity-number-system");
        await pool.query(`UPDATE learning_pathways_library_store AS library
            SET cards = COALESCE((
                SELECT jsonb_agg(CASE WHEN existing.card ->> 'id' = 'activity-build-your-binary-piano'
                    AND existing.card ->> 'sequence' = '1'
                    THEN existing.card || '{"sequence":2}'::jsonb || CASE
                        WHEN existing.card #>> '{visual,icon}' = 'A1'
                            THEN jsonb_build_object('visual', (existing.card -> 'visual') || '{"icon":"A2"}'::jsonb)
                        ELSE '{}'::jsonb END
                    ELSE existing.card END ORDER BY existing.position)
                FROM jsonb_array_elements(library.cards) WITH ORDINALITY AS existing(card, position)
            ), '[]'::jsonb) || COALESCE((
                SELECT jsonb_agg(activity.card)
                FROM jsonb_array_elements($1::jsonb) AS activity(card)
                WHERE NOT EXISTS (
                    SELECT 1 FROM jsonb_array_elements(library.cards) AS existing(card)
                    WHERE existing.card ->> 'id' = activity.card ->> 'id'
                ) AND EXISTS (
                    SELECT 1 FROM jsonb_array_elements(library.cards) AS lesson(card)
                    WHERE lesson.card ->> 'id' = 'lesson-binary-piano'
                        AND lesson.card ->> 'cardType' = 'lesson'
                ) AND EXISTS (
                    SELECT 1 FROM jsonb_array_elements(library.cards) AS unit(card)
                    WHERE unit.card ->> 'id' = 'binary-and-data'
                        AND unit.card ->> 'cardType' = 'unit'
                )
            ), '[]'::jsonb), seed_version = 16, updated_at = NOW()
            WHERE id = 'default' AND seed_version < 16`, [JSON.stringify(numberSystemActivity)]);
        // Link a still-blank Decoding Binary lesson without replacing custom links.
        await pool.query(`UPDATE learning_pathways_library_store AS library
            SET cards = COALESCE((
                SELECT jsonb_agg(CASE WHEN existing.card ->> 'id' = 'lesson-decoding-binary'
                    AND COALESCE(existing.card ->> 'href', '') = ''
                    THEN existing.card || '{"href":"/learning-pathways/lesson-decoding-binary.html"}'::jsonb
                    ELSE existing.card END ORDER BY existing.position)
                FROM jsonb_array_elements(library.cards) WITH ORDINALITY AS existing(card, position)
            ), '[]'::jsonb), seed_version = 17, updated_at = NOW()
            WHERE id = 'default' AND seed_version < 17`);
        // Add the Decoding Binary activity once if its unit and lesson still exist.
        const decodingActivity = activities.filter((card) => card.id === "activity-decoding-binary");
        await pool.query(`UPDATE learning_pathways_library_store AS library
            SET cards = library.cards || COALESCE((
                SELECT jsonb_agg(activity.card)
                FROM jsonb_array_elements($1::jsonb) AS activity(card)
                WHERE NOT EXISTS (
                    SELECT 1 FROM jsonb_array_elements(library.cards) AS existing(card)
                    WHERE existing.card ->> 'id' = activity.card ->> 'id'
                ) AND EXISTS (
                    SELECT 1 FROM jsonb_array_elements(library.cards) AS lesson(card)
                    WHERE lesson.card ->> 'id' = 'lesson-decoding-binary' AND lesson.card ->> 'cardType' = 'lesson'
                ) AND EXISTS (
                    SELECT 1 FROM jsonb_array_elements(library.cards) AS unit(card)
                    WHERE unit.card ->> 'id' = 'binary-and-data' AND unit.card ->> 'cardType' = 'unit'
                )
            ), '[]'::jsonb), seed_version = 18, updated_at = NOW()
            WHERE id = 'default' AND seed_version < 18`, [JSON.stringify(decodingActivity)]);
        // Link a still-blank Representing Images lesson without replacing custom links.
        await pool.query(`UPDATE learning_pathways_library_store AS library
            SET cards = COALESCE((
                SELECT jsonb_agg(CASE WHEN existing.card ->> 'id' = 'lesson-representing-images'
                    AND COALESCE(existing.card ->> 'href', '') = ''
                    THEN existing.card || '{"href":"/learning-pathways/lesson-representing-images.html"}'::jsonb
                    ELSE existing.card END ORDER BY existing.position)
                FROM jsonb_array_elements(library.cards) WITH ORDINALITY AS existing(card, position)
            ), '[]'::jsonb), seed_version = 19, updated_at = NOW()
            WHERE id = 'default' AND seed_version < 19`);
        // Add the image activity once if its unit and lesson still exist.
        const imageActivity = activities.filter((card) => card.id === "activity-representing-images");
        await pool.query(`UPDATE learning_pathways_library_store AS library
            SET cards = library.cards || COALESCE((
                SELECT jsonb_agg(activity.card)
                FROM jsonb_array_elements($1::jsonb) AS activity(card)
                WHERE NOT EXISTS (
                    SELECT 1 FROM jsonb_array_elements(library.cards) AS existing(card)
                    WHERE existing.card ->> 'id' = activity.card ->> 'id'
                ) AND EXISTS (
                    SELECT 1 FROM jsonb_array_elements(library.cards) AS lesson(card)
                    WHERE lesson.card ->> 'id' = 'lesson-representing-images' AND lesson.card ->> 'cardType' = 'lesson'
                ) AND EXISTS (
                    SELECT 1 FROM jsonb_array_elements(library.cards) AS unit(card)
                    WHERE unit.card ->> 'id' = 'binary-and-data' AND unit.card ->> 'cardType' = 'unit'
                )
            ), '[]'::jsonb), seed_version = 20, updated_at = NOW()
            WHERE id = 'default' AND seed_version < 20`, [JSON.stringify(imageActivity)]);
        // Add the MiddleDTECH Project Management unit once without restoring later deletions.
        const projectManagementUnit = seed.filter((card) => card.id === "project-management" && card.cardType === "unit");
        await pool.query(`UPDATE learning_pathways_library_store AS library
            SET cards = library.cards || COALESCE((
                SELECT jsonb_agg(unit.card)
                FROM jsonb_array_elements($1::jsonb) AS unit(card)
                WHERE NOT EXISTS (
                    SELECT 1 FROM jsonb_array_elements(library.cards) AS existing(card)
                    WHERE existing.card ->> 'id' = unit.card ->> 'id'
                )
            ), '[]'::jsonb), seed_version = 21, updated_at = NOW()
            WHERE id = 'default' AND seed_version < 21`, [JSON.stringify(projectManagementUnit)]);
        // Add the Trello status activity once when its Project Management unit exists.
        const trelloStatusActivity = activities.filter((card) => card.id === "activity-trello-status");
        await pool.query(`UPDATE learning_pathways_library_store AS library
            SET cards = library.cards || COALESCE((
                SELECT jsonb_agg(activity.card)
                FROM jsonb_array_elements($1::jsonb) AS activity(card)
                WHERE NOT EXISTS (
                    SELECT 1 FROM jsonb_array_elements(library.cards) AS existing(card)
                    WHERE existing.card ->> 'id' = activity.card ->> 'id'
                ) AND EXISTS (
                    SELECT 1 FROM jsonb_array_elements(library.cards) AS unit(card)
                    WHERE unit.card ->> 'id' = 'project-management' AND unit.card ->> 'cardType' = 'unit'
                )
            ), '[]'::jsonb), seed_version = 22, updated_at = NOW()
            WHERE id = 'default' AND seed_version < 22`, [JSON.stringify(trelloStatusActivity)]);
        // Add the version-history activity once when its Project Management unit exists.
        const versionHistoryActivity = activities.filter((card) => card.id === "activity-recover-google-docs-version");
        await pool.query(`UPDATE learning_pathways_library_store AS library
            SET cards = library.cards || COALESCE((
                SELECT jsonb_agg(activity.card)
                FROM jsonb_array_elements($1::jsonb) AS activity(card)
                WHERE NOT EXISTS (
                    SELECT 1 FROM jsonb_array_elements(library.cards) AS existing(card)
                    WHERE existing.card ->> 'id' = activity.card ->> 'id'
                ) AND EXISTS (
                    SELECT 1 FROM jsonb_array_elements(library.cards) AS unit(card)
                    WHERE unit.card ->> 'id' = 'project-management' AND unit.card ->> 'cardType' = 'unit'
                )
            ), '[]'::jsonb), seed_version = 23, updated_at = NOW()
            WHERE id = 'default' AND seed_version < 23`, [JSON.stringify(versionHistoryActivity)]);
        // Add the backup activity once when its Project Management unit exists.
        const backupActivity = activities.filter((card) => card.id === "activity-backup-and-recovery");
        await pool.query(`UPDATE learning_pathways_library_store AS library
            SET cards = library.cards || COALESCE((
                SELECT jsonb_agg(activity.card)
                FROM jsonb_array_elements($1::jsonb) AS activity(card)
                WHERE NOT EXISTS (
                    SELECT 1 FROM jsonb_array_elements(library.cards) AS existing(card)
                    WHERE existing.card ->> 'id' = activity.card ->> 'id'
                ) AND EXISTS (
                    SELECT 1 FROM jsonb_array_elements(library.cards) AS unit(card)
                    WHERE unit.card ->> 'id' = 'project-management' AND unit.card ->> 'cardType' = 'unit'
                )
            ), '[]'::jsonb), seed_version = 24, updated_at = NOW()
            WHERE id = 'default' AND seed_version < 24`, [JSON.stringify(backupActivity)]);
        // Update only the original backup activity title and summary, preserving edits and deletions.
        await pool.query(`UPDATE learning_pathways_library_store AS library
            SET cards = COALESCE((
                SELECT jsonb_agg(
                    CASE WHEN existing.card ->> 'id' = 'activity-backup-and-recovery' THEN
                        existing.card
                        || CASE WHEN existing.card ->> 'title' = 'Backup and Recovery Activity'
                            THEN jsonb_build_object('title', 'Set Up and Test Cloud Backup') ELSE '{}'::jsonb END
                        || CASE WHEN existing.card ->> 'summary' = 'Back up a working file in Google Drive and OneDrive, reopen the copies, and share evidence.'
                            THEN jsonb_build_object('summary', 'Check OneDrive and test Google Drive backup and recovery for a Minecraft world or Unity project.') ELSE '{}'::jsonb END
                    ELSE existing.card END ORDER BY existing.position)
                FROM jsonb_array_elements(library.cards) WITH ORDINALITY AS existing(card, position)
            ), '[]'::jsonb), seed_version = 25, updated_at = NOW()
            WHERE id = 'default' AND seed_version < 25`);
        // Rename the unedited backup activity without replacing custom metadata or restoring deletions.
        await pool.query(`UPDATE learning_pathways_library_store AS library
            SET cards = COALESCE((
                SELECT jsonb_agg(
                    CASE WHEN existing.card ->> 'id' = 'activity-backup-and-recovery' THEN
                        existing.card
                        || CASE WHEN existing.card ->> 'title' = 'Set Up and Test Cloud Backup'
                            THEN jsonb_build_object('title', 'Setup backup') ELSE '{}'::jsonb END
                        || CASE WHEN existing.card ->> 'summary' = 'Check OneDrive and test Google Drive backup and recovery for a Minecraft world or Unity project.'
                            THEN jsonb_build_object('summary', 'Check OneDrive and set up Google Drive backup with the Minecraft Player Kit or Unity Setup Kit.') ELSE '{}'::jsonb END
                    ELSE existing.card END ORDER BY existing.position)
                FROM jsonb_array_elements(library.cards) WITH ORDINALITY AS existing(card, position)
            ), '[]'::jsonb), seed_version = 26, updated_at = NOW()
            WHERE id = 'default' AND seed_version < 26`);
        // Add the kit-testing activity and move the default backup sequence to Part 3.
        const kitTestingActivity = activities.filter((card) => card.id === "activity-test-files-folders-kit");
        await pool.query(`UPDATE learning_pathways_library_store AS library
            SET cards = COALESCE((
                SELECT jsonb_agg(
                    CASE WHEN existing.card ->> 'id' = 'activity-backup-and-recovery'
                        AND existing.card ->> 'cardType' = 'activity'
                        AND existing.card ->> 'lesson' = 'lesson-project-management-backups'
                        AND existing.card -> 'sequence' = '2'::jsonb
                    THEN existing.card || '{"sequence":3}'::jsonb
                    ELSE existing.card END ORDER BY existing.position)
                FROM jsonb_array_elements(library.cards) WITH ORDINALITY AS existing(card, position)
            ), '[]'::jsonb) || COALESCE((
                SELECT jsonb_agg(activity.card)
                FROM jsonb_array_elements($1::jsonb) AS activity(card)
                WHERE NOT EXISTS (
                    SELECT 1 FROM jsonb_array_elements(library.cards) AS existing(card)
                    WHERE existing.card ->> 'id' = activity.card ->> 'id'
                ) AND EXISTS (
                    SELECT 1 FROM jsonb_array_elements(library.cards) AS unit(card)
                    WHERE unit.card ->> 'id' = 'project-management' AND unit.card ->> 'cardType' = 'unit'
                )
            ), '[]'::jsonb), seed_version = 27, updated_at = NOW()
            WHERE id = 'default' AND seed_version < 27`, [JSON.stringify(kitTestingActivity)]);
        // Add the missing Project Management lesson parents once, without overwriting edits.
        const projectLessons = lessons.filter((card) => card.unit === "project-management");
        await pool.query(`UPDATE learning_pathways_library_store AS library
            SET cards = library.cards || COALESCE((
                SELECT jsonb_agg(lesson.card)
                FROM jsonb_array_elements($1::jsonb) AS lesson(card)
                WHERE NOT EXISTS (
                    SELECT 1 FROM jsonb_array_elements(library.cards) AS existing(card)
                    WHERE existing.card ->> 'id' = lesson.card ->> 'id'
                ) AND EXISTS (
                    SELECT 1 FROM jsonb_array_elements(library.cards) AS unit(card)
                    WHERE unit.card ->> 'id' = 'project-management' AND unit.card ->> 'cardType' = 'unit'
                )
            ), '[]'::jsonb), seed_version = 28, updated_at = NOW()
            WHERE id = 'default' AND seed_version < 28`, [JSON.stringify(projectLessons)]);
        const initialized = await pool.query("SELECT cards FROM learning_pathways_library_store WHERE id = 'default'");
        return normalizeCards(initialized.rows[0].cards);
    }

    async function writeCards(cards) {
        if (!hasDatabase) {
            await fs.writeFile(seedFile, `${JSON.stringify(cards, null, 2)}\n`, "utf8");
            return;
        }
        await readCards();
        await pool.query(`INSERT INTO learning_pathways_library_store (id, cards, seed_version) VALUES ('default', $1::jsonb, 28)
            ON CONFLICT (id) DO UPDATE SET cards = EXCLUDED.cards, seed_version = 28, updated_at = NOW()`, [JSON.stringify(cards)]);
    }

    const load = (admin) => async (_req, res) => {
        try {
            const cards = await readCards();
            res.set("Cache-Control", "no-store");
            res.json(admin ? { cards } : cards);
        } catch (error) {
            console.error("Could not load Learning Pathways library", error);
            res.status(500).json({ error: "Could not load Learning Pathways. Please try again." });
        }
    };
    app.get("/learning-pathways/library.json", load(false));
    app.get("/api/learning-pathways/library", load(false));
    app.get("/api/admin/learning-pathways/library", requireAdminAccess, load(true));
    app.post("/api/learning-pathways/jobs", requireActivityWriteAccess, async (req, res) => {
        const title = String(req.body?.title || "").trim();
        const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 100);
        if (!title || !String(req.body?.summary || "").trim() || !slug) {
            res.status(400).json({ error: "A job title and summary are required." });
            return;
        }

        let card;
        try {
            card = normalizeCards([{
                id: `middle-job-${slug}`,
                title,
                summary: req.body.summary,
                href: req.body?.href || "",
                imageUrl: req.body?.imageUrl || "",
                status: req.body?.status || "active",
                cardType: "job",
                yearLevel: "MiddleDTECH",
                area: "Jobs",
                client: req.body?.client,
                visual: { icon: req.body?.icon || "JB" }
            }])[0];
        } catch (error) {
            res.status(400).json({ error: error.message || "The job card is invalid." });
            return;
        }

        try {
            const cards = await readCards();
            if (cards.some((existing) => existing.id === card.id)) {
                res.status(409).json({ error: "A Jobs card with that title already exists." });
                return;
            }
            await writeCards([...cards, card]);
            res.status(201).json({ ok: true, card });
        } catch (error) {
            console.error("Could not save MiddleDTECH Jobs card", error);
            res.status(500).json({ error: "Could not save the Jobs card." });
        }
    });
    app.put("/api/admin/learning-pathways/library", requireAdminAccess, async (req, res) => {
        let cards;
        try {
            cards = normalizeCards(req.body?.cards);
        } catch (error) {
            res.status(400).json({ error: error.message });
            return;
        }
        try {
            await writeCards(cards);
            res.json({ ok: true, cards, count: cards.length });
        } catch (error) {
            console.error("Could not publish Learning Pathways library", error);
            res.status(500).json({ error: "Could not publish Learning Pathways. Your changes have not been saved." });
        }
    });
}

module.exports = { registerLearningPathways, normalizeCards };
