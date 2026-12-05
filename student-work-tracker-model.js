"use strict";

(function (root, factory) {
    if (typeof module === "object" && module.exports) module.exports = factory();
    else root.StudentWorkTrackerModel = factory();
})(typeof globalThis === "object" ? globalThis : this, function () {
const DIGITAL_OUTCOME_DESCRIPTION_TASKS = [
    "Description - Google Slides: Describe the Digital Outcome: What is it, who is it for, and what should it do?",
    "Identify the target audience or end user for this outcome.",
    "Explain how the outcome will be developed.",
    "State how success will be measured or evaluated.",
    "What Tools and Techniques will be used?"
];
const STUDENT_SUMMARY_GROUPS = [
    { key: "overall", label: "Overall" },
    { key: "digital_outcome", label: "Digital Outcome" },
    { key: "achieved", label: "Achieved" },
    { key: "merit", label: "Merit" },
    { key: "excellence", label: "Excellence" }
];
const DIGITAL_MEDIA_TRACKER_CRITERIA = {
    "91893": [
        "Achieved: Using appropriate tools and techniques for the purpose and end users.",
        "Achieved: Applying appropriate data integrity and testing procedures.",
        "Achieved: Using relevant conventions for the media type.",
        "Achieved: Explaining relevant implications.",
        "Merit: Using information from testing procedures to improve the quality of the outcome.",
        "Merit: Applying relevant conventions to improve the quality of the outcome.",
        "Merit: Addressing relevant implications.",
        "Excellence: Iterative improvement throughout the design, development and testing process to produce a high-quality outcome.",
        "Excellence: Using efficient tools and techniques in the outcome's production."
    ],
    "91903": [
        "Achieved: Applying appropriate tools and techniques to meet the purpose and end-user requirements.",
        "Achieved: Applying appropriate data integrity and testing procedures.",
        "Achieved: Applying user experience principles relevant to the purpose of the outcome.",
        "Achieved: Addressing relevant implications.",
        "Merit: Using information from testing procedures to improve the quality of the digital media outcome.",
        "Merit: Applying user experience principles to improve the quality of the digital media outcome.",
        "Excellence: Iterative improvement throughout the design, development and testing process to produce a high-quality outcome.",
        "Excellence: Using efficient tools and techniques in the outcome's production."
    ]
};

function normalizeEmail(value) {
    return String(value || "").trim().toLowerCase();
}

function formatNameFromEmail(email) {
    const localPart = String(email || "").trim().toLowerCase().split("@")[0] || "";
    const parts = localPart
        .split(/[^a-z0-9]+/)
        .map((part) => part.trim())
        .filter(Boolean);

    if (!parts.length) {
        return String(email || "").trim();
    }

    return parts
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join(" ");
}

function toArray(value) {
    if (Array.isArray(value)) {
        return value.map((item) => String(item || "").trim()).filter(Boolean);
    }

    const raw = String(value || "").trim();
    if (!raw) return [];

    if ((raw.startsWith("[") && raw.endsWith("]")) || (raw.startsWith("\"") && raw.endsWith("\""))) {
        try {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) {
                return parsed.map((item) => String(item || "").trim()).filter(Boolean);
            }
        } catch (_error) {
        }
    }

    return raw.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}

function normalizeTaskTopicRows(value) {
    const rows = toArray(value);
    const bulletSplitRegex = /[\u2022\u25CF\u25E6\u25AA\u2023\u2043\u00B7\u2219]/;
    const expanded = rows
        .flatMap((line) => {
            const text = String(line || "").trim();
            if (!text) return [];

            if (!bulletSplitRegex.test(text)) {
                return [text];
            }

            const parts = text
                .split(bulletSplitRegex)
                .map((segment) => String(segment || "").trim())
                .filter(Boolean);

            if (!parts.length) return [];
            const startsWithBullet = /^[\s\u2022\u25CF\u25E6\u25AA\u2023\u2043\u00B7\u2219]/.test(text);
            return startsWithBullet ? parts : parts.slice(1);
        })
        .map((row) => row.replace(/^(Achieved|Merit|Excellence)\s*:\s*/i, "").replace(/^[\-*]\s*/, "").trim())
        .filter(Boolean);

    const seen = new Set();
    const unique = [];
    expanded.forEach((row) => {
        const key = row.toLowerCase();
        if (seen.has(key)) return;
        seen.add(key);
        unique.push(row);
    });

    return unique;
}

function extractPrimaryStandardNumber(activity) {
    const rows = toArray(activity?.standard_details || activity?.standardDetails || activity?.assessment_focus || activity?.assessmentFocus);
    for (const row of rows) {
        const match = String(row || "").match(/\b\d{4,6}\b/);
        if (match?.[0]) {
            return match[0];
        }
    }
    return "task-topic";
}

function extractStandardNumbers(activity) {
    const rows = toArray(activity?.standard_details || activity?.standardDetails || activity?.assessment_focus || activity?.assessmentFocus);
    const seen = new Set();
    const output = [];

    rows.forEach((row) => {
        const matches = String(row || "").match(/\b\d{4,6}\b/g) || [];
        matches.forEach((match) => {
            const key = String(match || "").trim();
            if (!key || seen.has(key)) return;
            seen.add(key);
            output.push(key);
        });
    });

    const primary = extractPrimaryStandardNumber(activity);
    if (primary && !seen.has(primary)) {
        output.unshift(primary);
    }

    return output;
}

function normalizeTrackerStandardValue(value) {
    const match = String(value || "").match(/\b\d{4,6}\b/);
    return match?.[0] || "";
}

function mergeTrackerStandardNumbers(...sources) {
    const seen = new Set();
    const output = [];
    sources.flat().forEach((value) => {
        const standard = normalizeTrackerStandardValue(value);
        if (!standard || seen.has(standard)) return;
        seen.add(standard);
        output.push(standard);
    });
    return output;
}

function normalizeTaskTopicText(value) {
    return String(value || "")
        .replace(/[\u2022\u25CF\u25E6\u25AA\u2023\u2043\u00B7\u2219]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

function stripTaskTopicLevel(value) {
    return normalizeTaskTopicText(value).replace(/^(Achieved|Merit|Excellence):\s*/i, "").trim();
}

function findAcknowledgedChecklistStep(evidenceRows, taskTopic, standardNumbers) {
    const rows = Array.isArray(evidenceRows) ? evidenceRows : [];
    const topicKey = stripTaskTopicLevel(taskTopic).toLowerCase();
    if (!topicKey) return null;

    const candidateStandards = ["digital-outcome", ...(Array.isArray(standardNumbers) ? standardNumbers : [])]
        .map((standard) => String(standard || "").trim())
        .filter(Boolean);

    for (const standard of candidateStandards) {
        const row = rows.find((item) => String(item?.standard || "").trim() === standard);
        const steps = Array.isArray(row?.steps) ? row.steps : [];
        const step = steps.find((item) => stripTaskTopicLevel(item?.text).toLowerCase() === topicKey);
        if (step) {
            return { done: Boolean(step.done), standardKey: standard };
        }
    }

    return null;
}

function getTaskTopicGroup(topic) {
    const text = normalizeTaskTopicText(topic).toLowerCase();

    if (!text) return "other";

    if (text.startsWith("achieved:")) return "achieved";
    if (text.startsWith("merit:")) return "merit";
    if (text.startsWith("excellence:")) return "excellence";

    if (
        /describe\s+the\s+digital\s+outcome|description\s*-\s*google\s+slides|target\s+audience|success\s+will\s+be\s+measured|outcome\s+will\s+be\s+developed|what\s+tools\s+and\s+techniques\s+will\s+be\s+used/.test(text)
    ) {
        return "digital_outcome";
    }

    if (
        /effectively\s+using\s+project\s+management|trialling\s+multiple\s+components|using\s+information\s+appropriately\s+from\s+testing|addressing\s+relevant\s+implications/.test(text)
    ) {
        return "merit";
    }

    if (/discussing\s+how\s+the\s+information\s+from\s+planning|high-\s*quality\s+outcome/.test(text)) {
        return "excellence";
    }

    if (
        /using\s+appropriate\s+project\s+management|decompos|key\s+features\s+or\s+requirements|trialling\s+the\s+components|testing\s+that\s+the\s+digital\s+technologies\s+outcome\s+functions|explaining\s+relevant\s+implications/.test(text)
    ) {
        return "achieved";
    }

    return "other";
}

function getTaskTopicSubRank(topic, group) {
    const text = normalizeTaskTopicText(topic).toLowerCase();

    const orderMaps = {
        digital_outcome: [
            /description\s*-\s*google\s+slides|describe\s+the\s+digital\s+outcome/,
            /identify\s+the\s+target\s+audience/,
            /explain\s+how\s+the\s+outcome\s+will\s+be\s+developed/,
            /state\s+how\s+success\s+will\s+be\s+measured/,
            /what\s+tools\s+and\s+techniques\s+will\s+be\s+used/
        ],
        achieved: [
            /using\s+appropriate\s+project\s+management/,
            /decompos/,
            /key\s+features\s+or\s+requirements/,
            /trialling\s+the\s+components/,
            /testing\s+that\s+the\s+digital\s+technologies\s+outcome\s+functions/,
            /explaining\s+relevant\s+implications/
        ],
        merit: [
            /effectively\s+using\s+project\s+management/,
            /trialling\s+multiple\s+components/,
            /using\s+information\s+appropriately\s+from\s+testing/,
            /addressing\s+relevant\s+implications/
        ],
        excellence: [
            /discussing\s+how\s+the\s+information\s+from\s+planning/
        ]
    };

    const patterns = orderMaps[group] || [];
    const index = patterns.findIndex((pattern) => pattern.test(text));
    return index >= 0 ? index + 1 : 999;
}

function compareTaskTopics(leftTopic, rightTopic) {
    const groupOrder = {
        digital_outcome: 1,
        achieved: 2,
        merit: 3,
        excellence: 4,
        other: 5
    };

    const leftGroup = getTaskTopicGroup(leftTopic);
    const rightGroup = getTaskTopicGroup(rightTopic);
    const leftGroupRank = groupOrder[leftGroup] || 99;
    const rightGroupRank = groupOrder[rightGroup] || 99;

    if (leftGroupRank !== rightGroupRank) {
        return leftGroupRank - rightGroupRank;
    }

    const leftSub = getTaskTopicSubRank(leftTopic, leftGroup);
    const rightSub = getTaskTopicSubRank(rightTopic, rightGroup);
    if (leftSub !== rightSub) {
        return leftSub - rightSub;
    }

    return String(leftTopic || "").localeCompare(String(rightTopic || ""));
}

function buildTaskTopicSubmissionStandardKey(taskTopicTitle, standardNumber = "") {
    const topicSlug = normalizeTaskTopicText(taskTopicTitle)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
    const standardSlug = String(standardNumber || "task-topic")
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");

    return `task-topic:${standardSlug || "task-topic"}:${topicSlug || "topic"}`;
}

function toSafeExternalUrl(value) {
    const raw = String(value || "").trim();
    if (!raw) return "";

    try {
        const parsed = new URL(raw);
        return /^https?:$/i.test(parsed.protocol) ? parsed.toString() : "";
    } catch (_error) {
        return "";
    }
}

function parseTaskTopicEvidence(evidenceRows, standardKey) {
    const sourceRows = Array.isArray(evidenceRows) ? evidenceRows : [];
    const row = sourceRows.find((item) => String(item?.standard || "").trim() === standardKey);
    const result = {
        googleSlidesUrl: "",
        submittedAt: "",
        submitted: false,
        links: []
    };

    if (!row || !Array.isArray(row.steps)) {
        return result;
    }

    const pushLink = (label, url) => {
        const safe = toSafeExternalUrl(url);
        if (!safe) return;
        if (result.links.some((item) => item.url === safe)) return;
        result.links.push({ label, url: safe });
    };

    row.steps.forEach((step) => {
        const text = String(step?.text || "").trim();
        if (!text) return;

        if (text.startsWith("GOOGLE_SLIDES_URL|")) {
            const slidesUrl = toSafeExternalUrl(text.slice("GOOGLE_SLIDES_URL|".length).trim());
            if (slidesUrl) {
                result.googleSlidesUrl = slidesUrl;
                pushLink("Google Slides", slidesUrl);
            }
            return;
        }

        if (text.startsWith("LINK|")) {
            const link = toSafeExternalUrl(text.slice("LINK|".length).trim());
            if (/docs\.google\.com\/presentation/i.test(link) && !result.googleSlidesUrl) {
                result.googleSlidesUrl = link;
            }
            if (link) {
                if (/trello\.com/i.test(link)) {
                    pushLink("Trello", link);
                } else if (/(onedrive\.live\.com|1drv\.ms|sharepoint\.com)/i.test(link)) {
                    pushLink("OneDrive", link);
                } else if (/drive\.google\.com/i.test(link)) {
                    pushLink("Google Drive", link);
                } else {
                    pushLink("Evidence Link", link);
                }
            }
            return;
        }

        if (text.startsWith("TRELLO_CARD_URL|")) {
            pushLink("Trello", text.slice("TRELLO_CARD_URL|".length).trim());
            return;
        }

        if (text.startsWith("ONEDRIVE_PROJECT_FOLDER_URL|")) {
            pushLink("OneDrive", text.slice("ONEDRIVE_PROJECT_FOLDER_URL|".length).trim());
            return;
        }

        if (text.startsWith("GOOGLE_DRIVE_PROJECT_FOLDER_URL|")) {
            pushLink("Google Drive", text.slice("GOOGLE_DRIVE_PROJECT_FOLDER_URL|".length).trim());
            return;
        }

        if (text.startsWith("MEDIA_ASSET_FOLDER_URL|")) {
            pushLink("Asset Folder", text.slice("MEDIA_ASSET_FOLDER_URL|".length).trim());
            return;
        }

        if (text.startsWith("HAPARA_SUBMITTED_AT|")) {
            result.submittedAt = text.slice("HAPARA_SUBMITTED_AT|".length).trim();
            result.submitted = Boolean(result.submittedAt);
            return;
        }

        if (text.startsWith("SUBMITTED_AT|")) {
            if (!result.submittedAt) {
                result.submittedAt = text.slice("SUBMITTED_AT|".length).trim();
            }
            if (result.submittedAt) {
                result.submitted = true;
            }
            return;
        }

        if (text.startsWith("HAPARA_ACK|")) {
            const value = text.slice("HAPARA_ACK|".length).trim().toLowerCase();
            if (value === "true" || value === "1" || value === "yes") {
                result.submitted = true;
            }
        }
    });

    return result;
}

function inferGlobalWorkLinksFromEvidenceRows(evidenceRows) {
    const rows = Array.isArray(evidenceRows) ? evidenceRows : [];
    const links = [];
    const seen = new Set();

    const pushLink = (label, url) => {
        const safeUrl = toSafeExternalUrl(url);
        if (!safeUrl || seen.has(safeUrl)) return;
        seen.add(safeUrl);
        links.push({ label, url: safeUrl });
    };

    rows.forEach((row) => {
        const steps = Array.isArray(row?.steps) ? row.steps : [];
        steps.forEach((step) => {
            const text = String(step?.text || "").trim();
            if (!text) return;

            if (text.startsWith("TRELLO_CARD_URL|")) {
                pushLink("Trello", text.slice("TRELLO_CARD_URL|".length).trim());
                return;
            }

            if (text.startsWith("ONEDRIVE_PROJECT_FOLDER_URL|")) {
                pushLink("OneDrive", text.slice("ONEDRIVE_PROJECT_FOLDER_URL|".length).trim());
                return;
            }

            if (text.startsWith("GOOGLE_DRIVE_PROJECT_FOLDER_URL|")) {
                pushLink("Google Drive", text.slice("GOOGLE_DRIVE_PROJECT_FOLDER_URL|".length).trim());
                return;
            }

            if (text.startsWith("GITHUB_REPO_URL|")) {
                pushLink("GitHub", text.slice("GITHUB_REPO_URL|".length).trim());
                return;
            }

            if (text.startsWith("MEDIA_ASSET_FOLDER_URL|")) {
                pushLink("Asset Folder", text.slice("MEDIA_ASSET_FOLDER_URL|".length).trim());
                return;
            }

            if (text.startsWith("LINK|")) {
                const rawLink = text.slice("LINK|".length).trim();
                if (/trello\.com/i.test(rawLink)) {
                    pushLink("Trello", rawLink);
                    return;
                }
                if (/(onedrive\.live\.com|1drv\.ms|sharepoint\.com)/i.test(rawLink)) {
                    pushLink("OneDrive", rawLink);
                    return;
                }
                if (/drive\.google\.com/i.test(rawLink)) {
                    pushLink("Google Drive", rawLink);
                    return;
                }
                if (/(github\.com|gist\.github\.com|raw\.githubusercontent\.com)/i.test(rawLink)) {
                    pushLink("GitHub", rawLink);
                    return;
                }
            }

            if (/trello\.com/i.test(text)) {
                const match = text.match(/https?:\/\/[^\s)]+/i);
                if (match?.[0]) {
                    pushLink("Trello", match[0]);
                    return;
                }
            }

            if (/(onedrive\.live\.com|1drv\.ms|sharepoint\.com)/i.test(text)) {
                const match = text.match(/https?:\/\/[^\s)]+/i);
                if (match?.[0]) {
                    pushLink("OneDrive", match[0]);
                }
                return;
            }

            if (/drive\.google\.com/i.test(text)) {
                const match = text.match(/https?:\/\/[^\s)]+/i);
                if (match?.[0]) {
                    pushLink("Google Drive", match[0]);
                }
                return;
            }

            if (/(github\.com|gist\.github\.com|raw\.githubusercontent\.com)/i.test(text)) {
                const match = text.match(/https?:\/\/[^\s)]+/i);
                if (match?.[0]) {
                    pushLink("GitHub", match[0]);
                }
            }
        });
    });

    return links;
}

function hasProjectManagementEvidenceCompletion(evidenceRows) {
    const links = inferGlobalWorkLinksFromEvidenceRows(evidenceRows);
    const systems = new Set(links.map((link) => String(link?.label || "").trim().toLowerCase()));
    const hasTrello = systems.has("trello");
    const hasOtherSystem = systems.has("github") || systems.has("onedrive") || systems.has("google drive");
    return hasTrello && hasOtherSystem;
}

function hasEvidenceStepMatching(evidenceRows, pattern) {
    return (Array.isArray(evidenceRows) ? evidenceRows : []).some((row) =>
        (Array.isArray(row?.steps) ? row.steps : []).some((step) => pattern.test(String(step?.text || "")))
    );
}

function hasPersistedDigiMedState(evidenceRows, stateKinds) {
    const kinds = Array.isArray(stateKinds) ? stateKinds : [stateKinds];
    const kindPattern = kinds.map((kind) => String(kind || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).filter(Boolean).join("|");
    return Boolean(kindPattern) && hasEvidenceStepMatching(evidenceRows, new RegExp(`^DIGIMED_STATE\\|(?:${kindPattern})\\|.+\\|true$`, "i"));
}

function hasDigitalMediaCriterionEvidence(taskTopic, evidenceRows) {
    const text = stripTaskTopicLevel(taskTopic).toLowerCase();
    if (/tools and techniques/.test(text) && !/efficient/.test(text)) {
        return getDigiMedToolsTechniquesEvidenceCount(evidenceRows) > 0;
    }
    if (/conventions/.test(text)) {
        const areas = new Set();
        (Array.isArray(evidenceRows) ? evidenceRows : []).forEach((row) => {
            (Array.isArray(row?.steps) ? row.steps : []).forEach((step) => {
                const stepText = String(step?.text || "").trim();
                const acknowledgement = stepText.match(/^CONVENTION_ACK\|(.+)\|true$/i);
                const persistedState = stepText.match(/^DIGIMED_STATE\|(?:conventions|image-conventions|video-conventions)\|(.+)\|true$/i);
                if (acknowledgement?.[1]) areas.add(acknowledgement[1].trim().toLowerCase());
                if (persistedState?.[1]) areas.add(persistedState[1].trim().toLowerCase());
            });
        });
        return areas.size >= 3;
    }
    if (/user experience principles/.test(text)) {
        const areas = new Set();
        (Array.isArray(evidenceRows) ? evidenceRows : []).forEach((row) => {
            (Array.isArray(row?.steps) ? row.steps : []).forEach((step) => {
                const stepText = String(step?.text || "").trim();
                const acknowledgement = stepText.match(/^UX_PRINCIPLE_ACK\|(.+)\|true$/i);
                const persistedState = stepText.match(/^DIGIMED_STATE\|(?:ux-principles|video-ux)\|(.+)\|true$/i);
                if (acknowledgement?.[1]) areas.add(acknowledgement[1].trim().toLowerCase());
                if (persistedState?.[1]) areas.add(persistedState[1].trim().toLowerCase());
            });
        });
        return areas.size >= 3;
    }
    if (/data integrity and testing/.test(text)) return hasPersistedDigiMedState(evidenceRows, ["web-integrity", "image-integrity", "video-integrity"]);
    if (/using information from testing procedures/.test(text)) {
        return hasEvidenceStepMatching(evidenceRows, /^TESTING_FUNCTIONS_COUNT\|(?:[1-9]\d*)\|\d+$/)
            || hasEvidenceStepMatching(evidenceRows, /^TESTING_FUNCTIONS_COUNT\|\d+\|(?:[1-9]\d*)$/);
    }
    return false;
}

function getDigiMedToolsTechniquesEvidenceCount(evidenceRows) {
    const labels = new Set();
    (Array.isArray(evidenceRows) ? evidenceRows : []).forEach((row) => {
        (Array.isArray(row?.steps) ? row.steps : []).forEach((step) => {
            const match = String(step?.text || "").match(/^DIGIMED_TOOLS_TECHNIQUES_ACK\|(.+)\|true$/i);
            if (match?.[1]) labels.add(match[1].trim());
        });
    });
    return labels.size;
}

function getFirstGoogleDriveFolderUrlFromEvidenceRows(evidenceRows) {
    const rows = Array.isArray(evidenceRows) ? evidenceRows : [];
    for (const row of rows) {
        const steps = Array.isArray(row?.steps) ? row.steps : [];
        for (const step of steps) {
            const text = String(step?.text || "").trim();
            if (!text) continue;

            let candidate = "";
            if (text.startsWith("GOOGLE_DRIVE_PROJECT_FOLDER_URL|")) {
                candidate = text.slice("GOOGLE_DRIVE_PROJECT_FOLDER_URL|".length).trim();
            } else if (text.startsWith("LINK|") && /drive\.google\.com/i.test(text)) {
                candidate = text.slice("LINK|".length).trim();
            }

            const safeUrl = toSafeExternalUrl(candidate);
            if (safeUrl && /drive\.google\.com/i.test(safeUrl)) {
                return safeUrl;
            }
        }
    }

    return "";
}

function getProcessFolderUrlFromTemplateCopies(templateCopies) {
    const copies = (Array.isArray(templateCopies) ? templateCopies : [])
        .slice()
        .sort((left, right) => String(right?.copiedAt || "").localeCompare(String(left?.copiedAt || "")));
    for (const copy of copies) {
        const candidate = toSafeExternalUrl(copy?.processAssessmentFolderUrl || copy?.process_assessment_folder_url || "")
            || toSafeExternalUrl(copy?.destinationFolderUrl || copy?.destination_folder_url || "");
        if (candidate && /drive\.google\.com/i.test(candidate)) {
            return candidate;
        }
    }
    return "";
}

function getDigitalOutcomeTemplateId(taskTopic) {
    const text = normalizeTaskTopicText(taskTopic).toLowerCase();
    if (/description\s*-\s*google\s*slides|describe\s+the\s+digital\s+outcome/.test(text)) return "digital-outcome-description";
    if (/identify\s+the\s+target\s+audience|target\s+audience|end\s+user/.test(text)) return "target-audience";
    if (/explain\s+how\s+the\s+outcome\s+will\s+be\s+developed|development\s+steps/.test(text)) return "development-steps";
    if (/success\s+criteria|success\s+will\s+be\s+measured|success\s+will\s+be\s+evaluated/.test(text)) return "project-success-criteria";
    if (/what\s+tools\s+and\s+techniques\s+will\s+be\s+used/.test(text)) return "tools-and-techniques";
    return "";
}

function hasTemplateCopyForDigitalOutcomeTask(templateCopies, taskTopic) {
    const templateId = getDigitalOutcomeTemplateId(taskTopic);
    if (!templateId) return false;
    return (Array.isArray(templateCopies) ? templateCopies : [])
        .some((copy) => String(copy?.templateId || copy?.template_id || "").trim().toLowerCase() === templateId);
}

function hasTaskTopicEvidence(result) {
    if (!result || typeof result !== "object") return false;
    return Boolean(
        result.googleSlidesUrl ||
        result.submitted ||
        result.submittedAt ||
        (Array.isArray(result.links) && result.links.length)
    );
}

function parseTaskTopicEvidenceForActivity(evidenceRows, taskTopic, standardNumbers) {
    const standards = Array.isArray(standardNumbers) ? standardNumbers : [];
    const candidateKeys = [];

    standards.forEach((standardNumber) => {
        const key = buildTaskTopicSubmissionStandardKey(taskTopic, standardNumber);
        if (key && !candidateKeys.includes(key)) {
            candidateKeys.push(key);
        }
    });

    const fallbackKey = buildTaskTopicSubmissionStandardKey(taskTopic, "");
    if (fallbackKey && !candidateKeys.includes(fallbackKey)) {
        candidateKeys.push(fallbackKey);
    }

    for (const standardKey of candidateKeys) {
        const parsed = parseTaskTopicEvidence(evidenceRows, standardKey);
        if (hasTaskTopicEvidence(parsed)) {
            return { evidence: parsed, matchedStandardKey: standardKey };
        }
    }

    const topicSlug = normalizeTaskTopicText(taskTopic)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
    const rows = Array.isArray(evidenceRows) ? evidenceRows : [];
    const wildcardRow = rows.find((row) => {
        const standard = String(row?.standard || "").trim().toLowerCase();
        return standard.startsWith("task-topic:") && standard.endsWith(`:${topicSlug}`);
    });

    if (wildcardRow) {
        const wildcardKey = String(wildcardRow.standard || "").trim();
        const parsed = parseTaskTopicEvidence(evidenceRows, wildcardKey);
        return { evidence: parsed, matchedStandardKey: wildcardKey };
    }

    return {
        evidence: parseTaskTopicEvidence(evidenceRows, candidateKeys[0] || fallbackKey || ""),
        matchedStandardKey: candidateKeys[0] || fallbackKey || ""
    };
}

// Individual records are internal and contain student identities and links; never return them from a source reader.
function buildRecords({ activities = [], interests = [], courseByEmail = new Map(), emailToName = new Map(), origin }) {
    const activitiesById = new Map(activities.map((activity) => [String(activity?.id || "").trim(), activity]));
    const interestRows = interests.map((row) => ({ project_id: row.project_id, students: [row] }));
    const activityDefinitions = new Map();
    const records = [];
    interestRows.forEach((interest) => {
        const activityId = String(interest?.project_id || "").trim();
        const activity = activitiesById.get(activityId);
        if (!activity) return;

        const category = String(activity?.activity_category || "").toLowerCase();
        if (!category.includes("assessment")) return;

        if (!activityDefinitions.has(activityId)) {
            const taskTopics = DIGITAL_OUTCOME_DESCRIPTION_TASKS
                .concat(normalizeTaskTopicRows(activity?.tasks_list || activity?.tasksList))
                .concat(normalizeTaskTopicRows(activity?.achieved || []),
                    normalizeTaskTopicRows(activity?.merit || []), normalizeTaskTopicRows(activity?.excellence || []));
            const uniqueTopicKeys = new Set();
            const uniqueTopics = [];
            taskTopics.forEach((topic) => {
                const key = normalizeTaskTopicText(topic).toLowerCase();
                if (!key || uniqueTopicKeys.has(key)) return;
                uniqueTopicKeys.add(key);
                uniqueTopics.push(topic);
            });
            activityDefinitions.set(activityId, {
                uniqueTopics,
                standardNumbers: extractStandardNumbers(activity),
                primaryStandard: extractPrimaryStandardNumber(activity),
                isProcessAssessment: /process\s+assessment/i.test(String(activity?.name || ""))
            });
        }

        const definition = activityDefinitions.get(activityId);
        const { uniqueTopics } = definition;
        if (!uniqueTopics.length) return;

        const activityStandardNumbers = definition.standardNumbers;
        const isProcessAssessmentActivity = definition.isProcessAssessment;
        const students = Array.isArray(interest?.students) ? interest.students : [];

        students.forEach((student) => {
            const studentEmail = normalizeEmail(student?.email || student?.student_email || "");
            if (!studentEmail) return;

            const processStandard = normalizeTrackerStandardValue(student?.standard_1);
            const projectTaskStandard = normalizeTrackerStandardValue(student?.standard_2);
            const digitalMediaType = String(student?.digital_media_type || student?.digitalMediaType || "").trim();
            const standardNumbers = mergeTrackerStandardNumbers(processStandard, projectTaskStandard, activityStandardNumbers);
            const standardCriteria = !isProcessAssessmentActivity && Array.isArray(DIGITAL_MEDIA_TRACKER_CRITERIA[projectTaskStandard])
                ? DIGITAL_MEDIA_TRACKER_CRITERIA[projectTaskStandard]
                : [];
            const studentTaskTopics = Array.from(new Map(
                [...uniqueTopics, ...standardCriteria]
                    .map((topic) => [stripTaskTopicLevel(topic).toLowerCase(), topic])
            ).values());

            const evidenceRows = Array.isArray(student?.evidence_steps) ? student.evidence_steps : [];
            // Prefer the folder the student's slides were actually copied into (MiddleDTECH uses MDTECH Project).
            const processFolderUrl = getProcessFolderUrlFromTemplateCopies(student?.template_copies || student?.templateCopies)
                || toSafeExternalUrl(student?.process_assessment_folder_url || student?.processAssessmentFolderUrl || "")
                || getFirstGoogleDriveFolderUrlFromEvidenceRows(evidenceRows);
            studentTaskTopics.forEach((taskTopic) => {
                const topicKey = normalizeTaskTopicText(taskTopic).toLowerCase();
                const resolved = parseTaskTopicEvidenceForActivity(evidenceRows, taskTopic, standardNumbers);
                const evidence = resolved.evidence;
                const checklistStep = findAcknowledgedChecklistStep(evidenceRows, taskTopic, standardNumbers);
                const isProjectManagementTopic = topicKey.includes("project management");
                const isVersionControlTopic = topicKey.includes("version control") || topicKey.includes("asset management");
                const digitalMediaEvidenceLinked = hasDigitalMediaCriterionEvidence(taskTopic, evidenceRows);
                const efficientTools = Array.isArray(student?.efficient_tools) ? student.efficient_tools : [];
                const isAdvancedToolsCriterion = /(?:using|applying) appropriate tools and techniques/.test(stripTaskTopicLevel(taskTopic).toLowerCase());
                const isEfficientToolsCriterion = /using efficient tools and techniques/.test(stripTaskTopicLevel(taskTopic).toLowerCase());

                const mergedLinks = [];
                const seenMergedLink = new Set();
                const addMergedLink = (link) => {
                    const url = toSafeExternalUrl(link?.url);
                    const label = String(link?.label || "Link").trim() || "Link";
                    if (!url || seenMergedLink.has(url)) return;
                    seenMergedLink.add(url);
                    mergedLinks.push({ label, url });
                };

                (Array.isArray(evidence.links) ? evidence.links : []).forEach(addMergedLink);
                if (isProjectManagementTopic || isVersionControlTopic) {
                    inferGlobalWorkLinksFromEvidenceRows(evidenceRows).forEach(addMergedLink);
                }

                records.push({
                    taskTopic,
                    topicKey,
                    activityId,
                    activityName: String(activity?.name || "Assessment Task").trim(),
                    activityPrimaryStandard: definition.primaryStandard,
                    courseContextRequired: isAdvancedToolsCriterion &&
                        !["MiddleDTECH", "SeniorDTECH"].includes(courseByEmail.get(studentEmail)),
                    studentEmail,
                    studentName: String(emailToName.get(studentEmail) || formatNameFromEmail(studentEmail) || studentEmail).trim(),
                    standardKey: String(checklistStep?.standardKey || resolved.matchedStandardKey || "").trim(),
                    processStandard,
                    projectTaskStandard,
                    digitalMediaType,
                    processFolderUrl,
                    googleSlidesUrl: evidence.googleSlidesUrl,
                    links: mergedLinks,
                    evidenceLinked: Boolean(evidence.googleSlidesUrl || mergedLinks.length || digitalMediaEvidenceLinked || (isEfficientToolsCriterion && efficientTools.length)),
                    submitted: Boolean(evidence.submitted),
                    // Task List is the completion authority. Other evidence remains visible to teachers,
                    // but must not independently increase the Student Work Tracker completion totals.
                    acknowledged: Boolean(checklistStep?.done),
                    submittedAt: evidence.submittedAt,
                    taskUrl: new URL(`ProjectPages/custom-activity.html?id=${encodeURIComponent(activityId)}&taskTopic=${encodeURIComponent(taskTopic)}`, origin).toString()
                });
            });
        });
    });

    return records;
}


function getStudentSummaryStandardNumber(record, activitiesById = new Map()) {
    const allocatedStandard = normalizeTrackerStandardValue(record?.processStandard);
    if (allocatedStandard) return allocatedStandard;

    const directStandard = String(record?.standardKey || "").trim();
    if (/^\d{4,6}$/.test(directStandard)) return directStandard;
    if (directStandard === "digital-outcome") return "Digital Outcome";

    const keyMatch = String(record?.standardKey || "").match(/task-topic:(\d{4,6})/i);
    if (keyMatch?.[1]) return keyMatch[1];

    const activity = activitiesById.get(String(record?.activityId || "").trim());
    const primary = activity ? extractPrimaryStandardNumber(activity) : record?.activityPrimaryStandard || "task-topic";
    return /^\d{4,6}$/.test(primary) ? primary : "Digital Outcome";
}

function getStudentSummarySectionLabel(record, activitiesById = new Map()) {
    const standard = getStudentSummaryStandardNumber(record, activitiesById);
    const group = getTaskTopicGroup(record?.taskTopic);
    const topic = normalizeTaskTopicText(record?.taskTopic).toLowerCase();

    if (group === "digital_outcome") return "Digital Outcome Topic";

    if (standard === "91897" || standard === "91907") {
        if (group === "achieved") {
            if (/project\s+management|decompos|key\s+features|requirements/.test(topic)) {
                return "Section 1: Project Management & Decomposition";
            }
            if (/trial|test/.test(topic)) {
                return "Section 2: Testing & Trialing";
            }
            if (/relevant\s+implications/.test(topic)) {
                return "Section 3: Relevant Implications";
            }
        }
        if (group === "merit") return "Merit";
        if (group === "excellence") return "Excellence";
    }

    if (standard === "91893" || standard === "91903") {
        if (group === "achieved") return "Section 1: Digital Media";
        if (group === "merit") return "Merit";
        if (group === "excellence") return "Excellence";
    }

    return STUDENT_SUMMARY_GROUPS.find((item) => item.key === group)?.label || "Other";
}


function getStudentSummaryRecordIdentity(record, activitiesById = new Map()) {
    const standard = getStudentSummaryStandardNumber(record, activitiesById);
    const section = getStudentSummarySectionLabel(record, activitiesById);
    const topic = stripTaskTopicLevel(record?.taskTopic).toLowerCase();
    return `${standard}||${section}||${topic}`;
}

function mergeStudentSummaryRecords(existing, incoming) {
    if (!existing) return incoming;

    const links = [];
    const seenUrls = new Set();
    [...(Array.isArray(existing.links) ? existing.links : []), ...(Array.isArray(incoming.links) ? incoming.links : [])].forEach((link) => {
        const url = toSafeExternalUrl(link?.url);
        if (!url || seenUrls.has(url)) return;
        seenUrls.add(url);
        links.push({ label: String(link?.label || "Link").trim() || "Link", url });
    });

    return {
        ...existing,
        ...incoming,
        googleSlidesUrl: existing.googleSlidesUrl || incoming.googleSlidesUrl,
        links,
        submitted: Boolean(existing.submitted || incoming.submitted),
        acknowledged: Boolean(existing.acknowledged || incoming.acknowledged),
        submittedAt: existing.submittedAt || incoming.submittedAt,
        taskUrl: existing.taskUrl || incoming.taskUrl
    };
}

// Counts use the UI's summary identity/merge rules within each activity and task.
// Linked-evidence flags are combined across duplicate rows, as their links already are.
// submissionRange uses only timestamps with explicit offsets; invalidSubmissionDates flags omitted dates.
// courseContextRequired flags course-dependent subtasks; evidenceLinked itself retains the UI's raw-evidence rule.
function aggregate(records) {
    const groups = new Map();
    for (const record of records) {
        const student = normalizeEmail(record?.studentEmail);
        const activityId = String(record?.activityId || "").trim();
        const topic = normalizeTaskTopicText(record?.taskTopic);
        if (!student || !activityId || !topic) throw new TypeError("Tracker records require an activity, task and internal student identity.");
        const key = JSON.stringify([activityId, topic.toLowerCase()]);
        let group = groups.get(key);
        if (!group) {
            group = {
                activityId,
                activityName: String(record.activityName || ""),
                taskTopic: topic,
                courseContextRequired: false,
                invalidSubmissionDates: false,
                dates: [],
                students: new Map()
            };
            groups.set(key, group);
        }
        group.courseContextRequired ||= Boolean(record.courseContextRequired);
        const rawDate = String(record.submittedAt || "").trim();
        if (rawDate) {
            const timestamp = /^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/i.test(rawDate)
                ? new Date(rawDate) : null;
            if (!timestamp || Number.isNaN(timestamp.getTime())) group.invalidSubmissionDates = true;
            else group.dates.push(timestamp.toISOString());
        }
        const identity = JSON.stringify([student, getStudentSummaryRecordIdentity(record)]);
        const existing = group.students.get(identity);
        const merged = mergeStudentSummaryRecords(existing, record);
        group.students.set(identity, {
            ...merged,
            evidenceLinked: Boolean(existing?.evidenceLinked || record.evidenceLinked)
        });
    }
    return Array.from(groups.values()).map((group) => {
        const counts = {
            acknowledged: { true: 0, false: 0 },
            submitted: { true: 0, false: 0 },
            evidenceLinked: { true: 0, false: 0 }
        };
        for (const record of group.students.values()) {
            counts.acknowledged[String(Boolean(record.acknowledged))]++;
            counts.submitted[String(Boolean(record.submitted))]++;
            counts.evidenceLinked[String(hasStudentSummaryEvidence(record))]++;
        }
        group.dates.sort();
        return {
            activityId: group.activityId,
            activityName: group.activityName,
            taskTopic: group.taskTopic,
            counts,
            submissionRange: group.dates.length ? { from: group.dates[0], to: group.dates[group.dates.length - 1] } : null,
            courseContextRequired: group.courseContextRequired,
            invalidSubmissionDates: group.invalidSubmissionDates
        };
    }).sort((a, b) => {
        const left = JSON.stringify([a.activityId, a.taskTopic.toLowerCase()]);
        const right = JSON.stringify([b.activityId, b.taskTopic.toLowerCase()]);
        return left < right ? -1 : left > right ? 1 : 0;
    });
}

function hasStudentSummaryEvidence(record) {
    return Boolean(record?.evidenceLinked || record?.googleSlidesUrl || (Array.isArray(record?.links) && record.links.length));
}

    return { buildRecords, aggregate, getStudentSummaryStandardNumber, getStudentSummarySectionLabel, getStudentSummaryRecordIdentity, mergeStudentSummaryRecords, normalizeEmail, formatNameFromEmail, extractPrimaryStandardNumber, normalizeTaskTopicRows, normalizeTrackerStandardValue, normalizeTaskTopicText, stripTaskTopicLevel, getTaskTopicGroup, compareTaskTopics, toSafeExternalUrl };
});
