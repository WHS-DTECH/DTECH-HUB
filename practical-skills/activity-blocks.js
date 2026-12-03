(function (root, factory) {
    if (typeof module === "object" && module.exports) module.exports = factory();
    else root.ActivityBlocks = factory();
})(typeof window === "object" ? window : globalThis, () => {
    "use strict";
    const types = {
        text: "Text / Instructions", image: "Image", tasks: "Task List", question: "Question",
        link: "Website Link", studentlink: "Student Add a Link", resource: "Resource File", checkbox: "Checkbox", table: "Table",
        wordsearch: "Word Search", document: "Create Document", crossword: "Crossword", schoollicence: "School Licence Viewer"
    };
    const interactive = ["question", "checkbox", "wordsearch", "crossword", "document", "table", "studentlink"];
    const escape = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    function safeUrl(value) {
        try {
            const url = new URL(value);
            return url.protocol === "https:" && !url.username && !url.password ? url.href : "";
        } catch (_) { return ""; }
    }
    function specialised(activity) {
        return Boolean(activity?.assessmentId || activity?.assessment || activity?.identityLessonVersion ||
            activity?.questionAutoMarkAssessmentId || activity?.researchReport || activity?.loginSites);
    }
    function studentUrl(value, driveOnly = false, driveFolderOnly = false) {
        const url = typeof value === "string" && value.trim().length <= 5000 ? safeUrl(value.trim()) : "";
        if (url && driveFolderOnly) {
            const parsed = new URL(url);
            return parsed.origin === "https://drive.google.com" &&
                /^\/drive\/(?:u\/\d+\/)?folders\/[A-Za-z0-9_-]+\/?$/.test(parsed.pathname) ? url : "";
        }
        return url && (!driveOnly || ["drive.google.com", "docs.google.com"].includes(new URL(url).hostname)) ? url : "";
    }
    function initialBlocks(activity, index, content) {
        if (Array.isArray(activity.blocks)) return activity.blocks;
        if (specialised(activity)) return [];
        const questions = activity.questions || (index === 0 ? content.questions : []) || [];
        const images = activity.images || (index === 0 ? content.images : []) || [];
        return [
            ...images.map((image, i) => ({ ...image, id: `legacy-image-${i}`, kind: "image" })),
            ...questions.map((q, i) => ({ ...q, id: `legacy-q-${i}`, kind: "question", questionType: q.type || "short-answer",
                responseKey: index ? `${index}-${q.id}` : q.id, title: q.heading || "", text: q.prompt, required: true }))
        ];
    }
    function entries(block) {
        return String(block.entries || "").split(/\r?\n/).filter((s) => s.trim()).map((line) => {
            const [word, ...clue] = line.split("|");
            return { word: word.trim().toUpperCase(), clue: clue.join("|").trim() };
        });
    }
    function savedAnswers(activity, index, responses) {
        const saved = responses?.[`${index}-blocks`];
        const answers = saved && typeof saved === "object" && !Array.isArray(saved) ? { ...saved } : {};
        for (const b of activity.blocks || []) {
            if (b.responseKey && answers[b.id] === undefined && responses?.[b.responseKey] !== undefined) answers[b.id] = responses[b.responseKey];
        }
        return answers;
    }
    // OneDrive submissions reject Google links; Rattlesnakes also collects the earlier Google Docs copy.
    const RETIRED_PASSAGE_CHECKS = new Set(["rattlesnakes-v1", "weathering-storm-v1", "bibliography-v1"]);
    const GOOGLE_LINK_MESSAGE = "This is a Google Drive link. Save this document in your OneDrive (Documents > JuniorDTECH > Word Processing) and paste its OneDrive sharing link instead.";
    const TEACHER_SHARE_MESSAGE = "Link saved. Select Share with teacher and allow Google Drive access so your teacher can open it.";
    // Google Drive file or folder links are shared with the teacher by ID; other links (OneDrive, websites) are not.
    function teacherShareKey(value) {
        const safe = studentUrl(value);
        if (!safe) return "";
        const folder = studentUrl(safe, true, true) && new URL(safe).pathname.match(/\/folders\/([A-Za-z0-9_-]+)/)?.[1];
        if (folder) return `google-file:${folder}`;
        const key = documentLinkKey(safe);
        return key.startsWith("google-file:") ? key : "";
    }
    function needsSharedLinks(activity, answers) {
        return (activity?.blocks || []).some((b) => b.kind === "studentlink" && b.teacherShare === true && teacherShareKey(answers?.[b.id]));
    }
    // Every student link field shares Google links with the teacher, except OneDrive-only fields and
    // review links that have their own submit flow (Google Drawings, Blueprint Mission). teacherShare: false opts out.
    function withTeacherShareLinks(content) {
        let changed = false;
        const activities = (content?.activities || []).map((activity) => {
            if (!Array.isArray(activity?.blocks)) return activity;
            const review = activity.documentCheck ? reviewLinkBlock(activity) : null;
            let touched = false;
            const blocks = activity.blocks.map((b) => {
                if (b.kind !== "studentlink" || b.teacherShare !== undefined || b === review || (b.noGoogleLinks ?? activity.noGoogleLinks)) return b;
                touched = true;
                return { ...b, teacherShare: true };
            });
            if (!touched) return activity;
            changed = true;
            return { ...activity, blocks };
        });
        return changed ? { ...content, activities } : content;
    }
    function isGoogleLink(value) {
        const safe = studentUrl(value);
        if (!safe) return false;
        const host = new URL(safe).hostname.toLowerCase();
        return /(^|\.)(google\.com|googleusercontent\.com)$/.test(host) || host === "goo.gl";
    }
    function withFilesFoldersLinks(content, kitId) {
        return withTeacherShareLinks(withFilesFoldersKit(content, kitId));
    }
    function withFilesFoldersKit(content, kitId) {
        content = withBlueprintReview(withGoogleDrawingsLinks(content), kitId);
        if (!/files\s*(?:&|and)\s*folders/i.test(String(content?.identity?.name || content?.bannerTitle || ""))) return content;
        let changed = false;
        const activities = [...(content.activities || [])];
        (content.worksheets || []).forEach((worksheet, index) => {
            if (!worksheet || worksheet.hidden || worksheet.mergedInto !== undefined) return;
            const activity = activities[index] || {};
            let blocks = initialBlocks(activity, index, content);
            if (!blocks.some((b) => b.kind === "studentlink")) blocks = [...blocks, {
                id: `files-folders-link-${index}`, kind: "studentlink", required: true,
                title: `Share your link for ${worksheet.activity || activity.title || `Activity ${index + 1}`}`,
                text: "Paste the OneDrive sharing link to your document or PDF, not a local Windows file path or a Google Drive link. Share it so your teacher can open it. Use a different file for each activity."
            }];
            if (index === 0 && /^rattlesnakes$/i.test(String(worksheet.activity || "").trim())) {
                const google = blocks.find((b) => b.kind === "studentlink" &&
                    b.id !== "rattlesnakes-onedrive-link" && !/onedrive/i.test(b.title || ""));
                const onedrive = blocks.find((b) => b.kind === "studentlink" &&
                    (b.id === "rattlesnakes-onedrive-link" || /onedrive/i.test(b.title || "")));
                if (google) {
                    const update = (block, fields) => Object.entries(fields).every(([key, value]) => block[key] === value)
                        ? block : { ...block, ...fields };
                    blocks = blocks.map((b) => b === google ? update(b, {
                        title: "Share the Google Docs link for Rattlesnakes",
                        text: "Share your Google Docs document so your teacher can open it, then paste its Google sharing link here.",
                        required: true, driveOnly: true, driveFolderOnly: false, noGoogleLinks: false, teacherShare: true
                    }) : b);
                    const submission = update(onedrive || { id: "rattlesnakes-onedrive-link", kind: "studentlink" }, {
                        title: "Share the OneDrive link for Rattlesnakes",
                        text: "Save your completed Rattlesnakes Word document in OneDrive. Share it so your teacher can open it, then paste its OneDrive sharing link here.",
                        required: true, driveOnly: false, driveFolderOnly: false, noGoogleLinks: true
                    });
                    const withoutSubmission = blocks.filter((b) => b !== onedrive);
                    const wordIndex = withoutSubmission.findIndex((b) => /using\s+ms\s+word/i.test(b.title || ""));
                    const position = wordIndex >= 0 ? wordIndex + 1 : withoutSubmission.length;
                    const next = [...withoutSubmission.slice(0, position), submission, ...withoutSubmission.slice(position)];
                    if (next.length !== blocks.length || next.some((b, i) => b !== blocks[i])) blocks = next;
                }
            }
            blocks = blocks.map((b) => b.kind === "studentlink" && (!b.required || (b.driveOnly && b.teacherShare !== true))
                ? { ...b, required: true, ...(b.driveOnly ? { teacherShare: true } : {}) } : b);
            const { documentCheck: previousCheck, ...rest } = activity;
            const documentCheck = RETIRED_PASSAGE_CHECKS.has(previousCheck) ? undefined : previousCheck;
            if (activity.completionMode !== "auto" || activity.uniqueDocumentLinks !== true || activity.noGoogleLinks !== true ||
                previousCheck !== documentCheck ||
                !activity.blocks || blocks.length !== activity.blocks.length || blocks.some((b, i) => b !== activity.blocks[i])) {
                changed = true;
                activities[index] = { ...rest, blocks, completionMode: "auto", uniqueDocumentLinks: true, noGoogleLinks: true,
                    ...(documentCheck ? { documentCheck } : {}) };
            }
        });
        return changed ? { ...content, activities } : content;
    }
    // Teacher-ticked: students Submit a link; only a teacher approval receipt earns the tick.
    const GOOGLE_DRAWING_POLICY = "google-drawing-teacher-v1";
    const BLUEPRINT_REVIEW_POLICY = "blueprint-slideshow-teacher-v1";
    const BLUEPRINT_LINK_ID = "blueprint-slideshow-link";
    const STORYBOARD_LINK_ID = "blueprint-storyboard-link";
    const STORYBOARD_CONFIRM_ID = "blueprint-storyboard-confirm";
    function storyboardPrefill(content, index, responses, submission) {
        const blueprintIndex = (content.activities || []).findIndex((activity) => activity?.documentCheck === BLUEPRINT_REVIEW_POLICY);
        const original = blueprintIndex < 0 ? "" : savedAnswers(content.activities[blueprintIndex], blueprintIndex, responses)[BLUEPRINT_LINK_ID];
        const link = studentUrl(original, true);
        const key = `${index}-blocks`;
        const saved = responses[key];
        const answers = saved && typeof saved === "object" && !Array.isArray(saved) ? saved : null;
        const prefilled = Boolean(link && !String(answers?.[STORYBOARD_LINK_ID] ?? "").trim());
        if (prefilled) responses[key] = { ...answers, [STORYBOARD_LINK_ID]: link };
        return { link, prefilled };
    }
    function withBlueprintStoryboard(content, kitId) {
        if (kitId !== "kit-minecraft-builder-kit") return content;
        const index = (content.worksheets || []).findIndex((worksheet) =>
            !worksheet?.hidden && worksheet?.mergedInto === undefined &&
            String(worksheet?.activity || "").trim().toLowerCase() === "famous building challenge");
        const activity = content.activities?.[index];
        if (!activity || !Array.isArray(activity.blocks)) return content;
        const steps = [
            "Prepare your building: Open your Minecraft world and your original Blueprint Slideshow. Decide which parts of your building you want to show.",
            "Capture your building: Take a sequence of screenshots showing the important features of your completed Minecraft construction. If working in a team, include the areas each team member contributed to.",
            "Create your storyboard: Add your screenshots to the end of your Blueprint Slideshow. Arrange them in the order you intend to visit them during your video walkthrough. Label the screenshots to identify the building features and who contributed to them.",
            "Record your walkthrough: Use your storyboard to guide your video tour. Move around your building while recording the screen. If working in a team, show the contributions of every team member.",
            "Save your video: Save the recording in your Google Drive-backed Videos folder.",
            "Export your world: Export the latest version of your Minecraft construction as a .mcworld file.",
            "Share your work: Check that your teacher can access your updated Blueprint Slideshow, video walkthrough and exported Minecraft world.",
            "Submit your evidence: Paste all three Google Drive share links into the Licence Kit, then select Share with teacher under each link."
        ].join("\n");
        const teamText = "Your team may share a Blueprint Slideshow, Minecraft world and walkthrough video, provided each student's contribution is identified and shown.\n\nEvery team member must submit all three links in their own activity.";
        const change = (block, values) => Object.entries(values).every(([key, value]) => block[key] === value)
            ? block : { ...block, ...values };
        let blocks = activity.blocks.map((block) =>
            block.kind === "tasks" && /^your steps$/i.test(block.title || "") ? change(block, { text: steps, boldHeadings: true }) :
            block.kind === "text" && /^working in a team\?$/i.test(block.title || "") ? change(block, { text: teamText }) :
            block.kind === "studentlink" && block.driveOnly && !block.driveFolderOnly ? change(block, { teacherShare: true }) : block);
        const additions = [
            { id: STORYBOARD_LINK_ID, kind: "studentlink", title: "Updated Blueprint Slideshow share link",
                text: "Paste the Google sharing link to your updated Blueprint Slideshow, then select Share with teacher.",
                required: true, driveOnly: true, teacherShare: true },
            { id: STORYBOARD_CONFIRM_ID, kind: "checkbox", title: "Storyboard confirmation",
                text: "I have added and labelled my building screenshots at the end of the Blueprint Slideshow.", required: true }
        ];
        for (const addition of additions) {
            const existing = blocks.find((block) => block.id === addition.id);
            if (existing) blocks = blocks.map((block) => block === existing ? change(block, addition) : block);
            else {
                const position = blocks.findIndex((block) => block.kind === "studentlink" && block.id !== STORYBOARD_LINK_ID);
                const at = position < 0 ? blocks.length : position;
                blocks = [...blocks.slice(0, at), addition, ...blocks.slice(at)];
            }
        }
        const brief = activity.taskBrief || {};
        const evidence = "Submit three Google Drive share links: your updated Blueprint Slideshow, Minecraft video walkthrough and latest exported .mcworld file. Confirm that you updated the slideshow.";
        const taskBrief = brief.evidenceRequired === evidence ? brief : { ...brief, evidenceRequired: evidence };
        if (activity.completionMode === "auto" && !activity.uniqueDocumentLinks && !activity.noGoogleLinks && taskBrief === activity.taskBrief &&
            blocks.length === activity.blocks.length && blocks.every((block, i) => block === activity.blocks[i])) return content;
        const activities = [...content.activities];
        activities[index] = { ...activity, taskBrief, blocks, completionMode: "auto",
            uniqueDocumentLinks: false, noGoogleLinks: false };
        return { ...content, activities };
    }
    function withBlueprintReview(content, kitId) {
        if (kitId !== "kit-minecraft-builder-kit") return content;
        content = withBlueprintStoryboard(content, kitId);
        const activities = [...(content?.activities || [])];
        let changed = false;
        (content?.worksheets || []).forEach((worksheet, index) => {
            const activity = activities[index];
            if (!worksheet || worksheet.hidden || worksheet.mergedInto !== undefined ||
                !activity?.blocks?.some((block) => block.kind === "studentlink" && block.id === BLUEPRINT_LINK_ID)) return;
            const text = "Paste your Google Slides link, then select Submit to Teacher and allow Google Drive permission. The slideshow is shared with the DTECH Lead Teacher as a viewer. Your teacher confirms the slideshow. This activity completes automatically when the slideshow is confirmed and your own team details are ready.";
            const blocks = activity.blocks.map((block) => block.id === BLUEPRINT_LINK_ID && (!block.required || block.text !== text)
                ? { ...block, text, required: true } : block);
            if (activity.documentCheck === BLUEPRINT_REVIEW_POLICY && activity.completionMode === "auto" &&
                activity.submissionSubject === "The Blueprint Mission" && activity.shareLinkCompletion === undefined &&
                blocks.every((block, i) => block === activity.blocks[i])) return;
            const { shareLinkCompletion: _linkOnly, ...rest } = activity;
            activities[index] = { ...rest, blocks, completionMode: "auto", documentCheck: BLUEPRINT_REVIEW_POLICY,
                submissionSubject: "The Blueprint Mission" };
            changed = true;
        });
        return changed ? { ...content, activities } : content;
    }
    function reviewLinkBlock(activity) {
        return activity?.blocks?.find((block) => block.kind === "studentlink" &&
            (activity.documentCheck !== BLUEPRINT_REVIEW_POLICY || block.id === BLUEPRINT_LINK_ID));
    }
    const asset = (name) => `https://dtech-hub2.onrender.com/practical-skills/images/${name}`;
    const drawingGuides = {
        ship: { flag: "shipShapesReferenceVersion", subject: "ship", similar: "a sailing ship with a hull, masts and sails",
            parts: "the hull, sails, masts, flag and sea",
            image: { id: "ship-shapes-reference", kind: "image", title: "Ship reference picture", url: asset("ship-reference.png"),
                alt: "A sailing ship with a dark hull, two masts, several sails, a flag, lightning bolts and a starburst-shaped sea.",
                caption: "Use this ship as your reference. Create your own similar drawing using Insert > Shape." },
            tasks: { id: "ship-shapes-instructions", title: "Build your ship with shapes" } },
        tv: { flag: "tvReferenceVersion", subject: "TV", similar: "a retro TV with a screen, aerials, controls and a stand",
            parts: "the TV body, screen, aerials, buttons, screen picture, cabinet doors and stand",
            image: { id: "tv-reference", kind: "image", title: "TV reference picture", url: asset("tv-reference.png"),
                alt: "A black-and-white retro television with two aerials, control buttons and a cabinet stand. The screen shows three camels in a desert scene.",
                caption: "Use this TV picture as the reference for your Google Drawing." },
            tasks: { id: "tv-shapes-instructions", title: "Build your TV with shapes" } },
        "flower pot": { flag: "flowerPotReferenceVersion", subject: "flower pot", similar: "a pot of flowers with stems and petals",
            parts: "the pot, saucer, stems, leaves, petals, flower centres, bee and caterpillar",
            image: { id: "flower-pot-reference", kind: "image", title: "Flower Pot reference picture", url: asset("flower-pot-reference.png"),
                alt: "A black-and-white drawing of a dark flower pot holding many daisy-like flowers, with a small bee and a smiling caterpillar.",
                caption: "Use this flower pot as the reference for your Google Drawing." },
            tasks: { id: "flower-pot-shapes-instructions", title: "Build your flower pot with shapes" } }
    };
    function drawingTasks(guide) {
        return { ...guide.tasks, kind: "tasks", text: [
            `Open Google Drawings and create your own ${guide.subject} similar to the reference picture.`,
            `Use Insert > Shape to build the main parts: ${guide.parts}. Resize, rotate and layer the shapes to fit your design.`,
            "Give your shapes fill colours. You can use lines for extra details, but do not build the whole picture with the Line tool only.",
            "Do not paste or insert the reference picture or any other image. Your drawing must contain your own separate, editable shapes.",
            `Make it look like ${guide.similar}. It does not need to be an exact copy.`,
            "Share your finished Google Drawing so your teacher can open it, paste its Share Link below, then press Submit. Your teacher reviews your drawing and marks it Completed."
        ].join("\n") };
    }
    const DRAWING_LINK_TEXT = "Paste the HTTPS sharing link to your finished Google Drawing. Set sharing so your teacher can open it, then press Submit. Use a different drawing for each activity.";
    function withGoogleDrawingsLinks(content) {
        if (!/^google\s+drawings\s+kit$/i.test(String(content?.identity?.name || content?.bannerTitle || "").trim())) return content;
        const activities = [...(content.activities || [])];
        let changed = false;
        (content.worksheets || []).forEach((worksheet, index) => {
            const guide = drawingGuides[String(worksheet?.activity || "").trim().toLowerCase().replace(/\s+/g, " ")];
            if (!guide || worksheet.hidden || worksheet.mergedInto !== undefined) return;
            const activity = activities[index] || {};
            let blocks = initialBlocks(activity, index, content);
            const upgrade = activity.drawingCheckVersion !== 2;
            if (upgrade) {
                blocks = blocks.map((block) => block.kind === "studentlink" && /Check my drawing/.test(block.text || "")
                    ? { ...block, text: DRAWING_LINK_TEXT } : block);
                if (!activity[guide.flag] && !blocks.some((block) => block.id === guide.image.id)) blocks = [guide.image, ...blocks];
                const tasks = drawingTasks(guide);
                const existing = blocks.findIndex((block) => block.id === tasks.id);
                if (existing >= 0) blocks = blocks.map((block, i) => i === existing ? { ...block, ...tasks } : block);
                else {
                    const after = blocks.findIndex((block) => block.id === guide.image.id) + 1;
                    blocks = [...blocks.slice(0, after), tasks, ...blocks.slice(after)];
                }
            }
            if (!blocks.some((block) => block.kind === "studentlink")) blocks = [...blocks, {
                id: `google-drawings-share-link-${index}`, kind: "studentlink", required: true,
                title: `${worksheet.activity} Share Link`, text: DRAWING_LINK_TEXT
            }];
            blocks = blocks.map((block) => {
                const required = block.kind === "studentlink";
                return Boolean(block.required) === required ? block : { ...block, required };
            });
            const submissionSubject = `Google Drawing - ${String(worksheet.activity).trim()}`;
            if (upgrade || activity.completionMode !== "auto" || activity.documentCheck !== GOOGLE_DRAWING_POLICY ||
                activity.uniqueDocumentLinks !== true || activity.shareLinkCompletion !== undefined || activity[guide.flag] !== 1 ||
                activity.submissionSubject !== submissionSubject ||
                !activity.blocks || blocks.length !== activity.blocks.length || blocks.some((block, i) => block !== activity.blocks[i])) {
                const { shareLinkCompletion: _linkOnly, ...rest } = activity;
                activities[index] = { ...rest, blocks, completionMode: "auto", documentCheck: GOOGLE_DRAWING_POLICY,
                    uniqueDocumentLinks: true, drawingCheckVersion: 2, submissionSubject, [guide.flag]: 1 };
                changed = true;
            }
        });
        return changed ? { ...content, activities } : content;
    }
    function documentLinkKey(value) {
        const safe = studentUrl(value);
        if (!safe) return "";
        const url = new URL(safe);
        if (["docs.google.com", "drive.google.com"].includes(url.hostname)) {
            const id = url.pathname.match(/\/d\/([a-zA-Z0-9_-]+)(?:\/|$)/)?.[1] ||
                (/^\/(?:open|uc)$/.test(url.pathname) ? url.searchParams.get("id") : "");
            if (id) return `google-file:${id}`;
        }
        if (url.hostname.endsWith(".sharepoint.com") || ["onedrive.live.com", "1drv.ms"].includes(url.hostname)) {
            const id = url.searchParams.get("sourcedoc") || url.searchParams.get("resid") || url.searchParams.get("id");
            if (id) return `${url.hostname}:file:${id.toLowerCase().replace(/[{}]/g, "")}`;
        }
        return `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
    }
    function publicActivity(activity) {
        if (!activity || !Array.isArray(activity.blocks)) return activity;
        return { ...activity, blocks: activity.blocks.map((block) => {
            if (block.kind !== "schoollicence") return block;
            const { licenceValue, ...visible } = block;
            return visible;
        }) };
    }
    function puzzle(block) {
        const words = entries(block);
        const size = block.kind === "crossword" ? 31 : 18;
        const grid = Array.from({ length: size }, () => Array(size).fill(""));
        const directions = Array.from({ length: size }, () => Array(size).fill(0));
        const placed = [];
        words.forEach((entry, i) => {
            let best = null;
            for (let direction = 0; direction < 2; direction += 1) {
                const dr = direction, dc = 1 - direction;
                for (let r = 0; r < size; r += 1) for (let c = 0; c < size; c += 1) {
                    if (r + dr * (entry.word.length - 1) >= size || c + dc * (entry.word.length - 1) >= size) continue;
                    let crossings = 0, valid = true;
                    const cells = [];
                    for (let k = 0; k < entry.word.length; k += 1) {
                        const row = r + dr * k, col = c + dc * k;
                        cells.push([row, col]);
                        if (grid[row][col]) {
                            if (grid[row][col] !== entry.word[k]) { valid = false; break; }
                            if (block.kind === "crossword" && (directions[row][col] & (1 << direction))) { valid = false; break; }
                            crossings += 1;
                        } else if (block.kind === "crossword") {
                            const neighbours = dr ? [[row, col - 1], [row, col + 1]] : [[row - 1, col], [row + 1, col]];
                            if (neighbours.some(([nr, nc]) => grid[nr]?.[nc])) { valid = false; break; }
                        }
                    }
                    if (block.kind === "crossword" && (grid[r - dr]?.[c - dc] || grid[r + dr * entry.word.length]?.[c + dc * entry.word.length])) valid = false;
                    if (!valid || crossings === entry.word.length) continue;
                    const rank = crossings * 10000 - r * 40 - c + (direction === i % 2 ? 1 : 0);
                    if (!best || rank > best.rank) best = { cells, rank, direction };
                }
            }
            if (!best) throw new Error(`Could not place "${entry.word}". Use fewer or shorter puzzle words.`);
            best.cells.forEach(([r, c], k) => { grid[r][c] = entry.word[k]; directions[r][c] |= 1 << best.direction; });
            placed.push({ ...entry, cells: best.cells, direction: best.direction ? "Down" : "Across", number: i + 1 });
        });
        let rows = size, cols = size;
        if (block.kind === "wordsearch") {
            for (let r = 0; r < size; r += 1) for (let c = 0; c < size; c += 1) if (!grid[r][c]) grid[r][c] = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"[(r * 7 + c * 11 + 3) % 26];
        } else {
            rows = Math.max(1, ...placed.flatMap((p) => p.cells.map(([r]) => r + 1)));
            cols = Math.max(1, ...placed.flatMap((p) => p.cells.map(([, c]) => c + 1)));
            const starts = [...new Set(placed.map((p) => p.cells[0].join("-")))].sort((a, b) => {
                const [ar, ac] = a.split("-").map(Number), [br, bc] = b.split("-").map(Number);
                return ar - br || ac - bc;
            });
            placed.forEach((p) => { p.number = starts.indexOf(p.cells[0].join("-")) + 1; });
        }
        return { grid: grid.slice(0, rows).map((row) => row.slice(0, cols)), placed };
    }
    function validate(activity) {
        if (activity.unityEditor !== undefined) {
            const config = activity.unityEditor;
            if (!config || typeof config !== "object" || Array.isArray(config) ||
                typeof config.version !== "string" || !config.version.trim() || config.version.length > 200 ||
                (config.folderName !== undefined && (typeof config.folderName !== "string" || config.folderName.length > 200)) ||
                ["modules", "notes"].some((key) => config[key] !== undefined &&
                    (typeof config[key] !== "string" || config[key].length > 10000))) {
                throw new Error("Unity Editor settings need a version and optional folder name (up to 200 characters each) and optional modules and notes (up to 10,000 characters each).");
            }
        }
        if (activity.completionMode !== undefined && !["manual", "auto"].includes(activity.completionMode)) throw new Error("Choose manual or automatic activity completion.");
        if (activity.blocks === undefined) {
            if (activity.completionMode === "auto") throw new Error("Automatic completion requires content blocks.");
            return;
        }
        if (!Array.isArray(activity.blocks)) throw new Error("Content blocks must be a list.");
        if (activity.blocks.length > 60) throw new Error("Use at most 60 content blocks per activity.");
        const ids = new Set();
        for (const b of activity.blocks) {
            if (!b || typeof b.kind !== "string" || !Object.hasOwn(types, b.kind) || typeof b.id !== "string" || !/^[a-zA-Z0-9_-]{1,90}$/.test(b.id) ||
                ["__proto__", "constructor", "prototype"].includes(b.id) || ids.has(b.id)) throw new Error("Content blocks need unique valid IDs and supported types.");
            ids.add(b.id);
            if (b.kind === "schoollicence") {
                if (!["serial", "instructions"].includes(b.activationMethod)) throw new Error("Choose serial number or activation instructions for the school licence.");
                if (b.licenceValue !== undefined && (typeof b.licenceValue !== "string" || b.licenceValue.length > 10000)) throw new Error("School licence information must be text of at most 10,000 characters.");
            }
            for (const key of ["title", "text", "url", "alt", "caption", "attribution", "entries", "fileName", "responseKey"]) {
                if (b[key] !== undefined && (typeof b[key] !== "string" || b[key].length > (key === "text" ? 20000 : 5000))) throw new Error(`${types[b.kind]}: ${key} must be text within the size limit.`);
            }
            for (const key of ["required", "editable", "numbered", "driveOnly", "driveFolderOnly", "noGoogleLinks", "teacherShare"]) if (b[key] !== undefined && typeof b[key] !== "boolean") throw new Error("Block options must be true or false.");
            if (["link", "resource", "image"].includes(b.kind) && !safeUrl(b.url)) throw new Error(`${types[b.kind]}: enter a full HTTPS link.`);
            if (b.kind === "image" && !String(b.alt || "").trim()) throw new Error("Images need alternative text.");
            if (b.kind === "document" && (!safeUrl(b.url) || !/^https:\/\/docs\.google\.com\/document\/(?:u\/\d+\/)?d\/[a-zA-Z0-9_-]{20,}(?:[/?#]|$)/.test(b.url || ""))) throw new Error("Create Document needs a Google Docs template link.");
            if (["wordsearch", "crossword"].includes(b.kind)) {
                const list = entries(b);
                if (!list.length || list.length > 15 || list.some((e) => !/^[A-Z]{2,15}$/.test(e.word)) ||
                    new Set(list.map((e) => e.word)).size !== list.length) throw new Error("Puzzles need 1–15 unique words, each 2–15 letters (A–Z).");
                if (b.kind === "crossword" && list.some((e) => !e.clue)) throw new Error("Each crossword answer needs a clue: ANSWER | Clue.");
                puzzle(b);
            }
            if (b.kind === "table") {
                const rows = String(b.text || "").split(/\r?\n/).filter((line) => line.trim());
                if (!rows.length || rows.length > 30 || rows.some((line) => line.split("|").length > 10)) throw new Error("Tables need 1–30 rows and at most 10 columns, separated by |.");
                const width = rows[0].split("|").length;
                if (rows.some((line) => line.split("|").length !== width) || rows[0].split("|").some((cell) => !cell.trim())) throw new Error("Use a heading for every table column and the same number of columns in each row.");
                const answerRows = Number(b.rows ?? 3);
                if (b.editable && (!Number.isInteger(answerRows) || answerRows < 1 || answerRows > 15)) throw new Error("Editable tables need 1–15 answer rows.");
            }
            if (["text", "tasks", "checkbox"].includes(b.kind) && !String(b.text || "").trim()) throw new Error(`${types[b.kind]} needs text.`);
            if (b.kind === "question" && !String(b.text || "").trim()) throw new Error("Questions need a prompt.");
            if (b.kind === "question" && !["short-answer", "multiple-choice", "checklist"].includes(b.questionType)) throw new Error("Choose a supported question answer type.");
            if (b.kind === "question" && b.questionType !== "short-answer" &&
                (!Array.isArray(b.options) || !b.options.length || b.options.length > 50 ||
                    b.options.some((s) => typeof s !== "string" || !s.trim() || s.length > 2000) || new Set(b.options).size !== b.options.length)) throw new Error("Choice questions need 1–50 unique text options.");
        }
        if (activity.completionMode === "auto" && !specialised(activity) &&
            !activity.blocks.some((b) => b.required && interactive.includes(b.kind) && (b.kind !== "table" || b.editable))) {
            throw new Error("Automatic tick needs at least one required question, checkbox, puzzle, editable table, document or student link block.");
        }
    }
    function grade(activity, answers, documents = {}, context = {}) {
        const required = (activity.blocks || []).filter((b) => b.required && interactive.includes(b.kind) && (b.kind !== "table" || b.editable));
        const results = required.map((b) => {
            const value = answers?.[b.id];
            let passed = false;
            let message;
            let unshared = false;
            if (b.kind === "studentlink") passed = Boolean(studentUrl(value, b.driveOnly, b.driveFolderOnly));
            if (b.kind === "studentlink" && passed && (b.noGoogleLinks ?? activity.noGoogleLinks) && isGoogleLink(value)) {
                passed = false;
                message = GOOGLE_LINK_MESSAGE;
            }
            if (b.kind === "studentlink" && passed && activity.uniqueDocumentLinks) {
                const key = documentLinkKey(value);
                const duplicateHere = (activity.blocks || []).some((other) =>
                    other.kind === "studentlink" && other.id !== b.id && documentLinkKey(answers?.[other.id]) === key);
                const duplicateElsewhere = (context.content?.activities || []).some((other, index) => {
                    const worksheet = context.content.worksheets?.[index];
                    if (!other || index === Number(context.index) || !worksheet || worksheet.hidden || worksheet.mergedInto !== undefined) return false;
                    const saved = savedAnswers(other, index, context.responses);
                    return (other?.blocks || []).some((link) => link.kind === "studentlink" && documentLinkKey(saved[link.id]) === key);
                });
                if (!context.content || duplicateHere || duplicateElsewhere) {
                    passed = false;
                    message = !context.content ? "The whole kit must be checked before awarding this tick."
                        : "This file is also linked in another activity. Submit a different document or PDF for each activity.";
                }
            }
            if (b.kind === "studentlink" && passed && b.teacherShare === true && teacherShareKey(value)) {
                const key = teacherShareKey(value), shared = context.sharedLinks;
                const isShared = Boolean(shared && (typeof shared.has === "function" ? shared.has(key) : shared.includes?.(key)));
                // Links already accepted in a completed activity keep counting until the student changes them.
                const earlier = !isShared && context.previouslyCompleted === true && context.previousAnswers?.[b.id] === value;
                passed = isShared || earlier;
                if (!passed) message = TEACHER_SHARE_MESSAGE;
                if (earlier) unshared = true;
            }
            if (b.kind === "studentlink" && passed && activity.documentCheck &&
                b === reviewLinkBlock(activity)) {
                const receipt = context.documentVerification;
                passed = receipt?.passed === true && receipt.policy === activity.documentCheck &&
                    receipt.documentKey === documentLinkKey(value);
                if (!passed) message = receipt?.feedback?.message ||
                    (activity.documentCheck === GOOGLE_DRAWING_POLICY
                        ? "Link saved. Press Submit so your teacher can review your drawing and mark it Completed."
                        : activity.documentCheck === BLUEPRINT_REVIEW_POLICY
                            ? "Link saved. Select Submit to Teacher so your slideshow can be confirmed. The activity also needs your own team details."
                        : "Link saved. Use Check my document to check your typed text, or ask your teacher to review it.");
            }
            if (b.kind === "checkbox") passed = value === true;
            if (b.kind === "question") passed = b.questionType === "checklist"
                ? Array.isArray(value) && b.options.every((option) => value.includes(option))
                : b.questionType === "multiple-choice" ? b.options.includes(value) : typeof value === "string" && Boolean(value.trim());
            if (b.kind === "document") passed = Boolean(documents[b.id]);
            if (b.kind === "table") {
                const cols = String(b.text).split(/\r?\n/).filter((s) => s.trim())[0].split("|").length;
                passed = Array.isArray(value) && value.length === Number(b.rows || 3) &&
                    value.every((row) => Array.isArray(row) && row.length === cols && row.every((cell) => typeof cell === "string" && cell.trim()));
            }
            if (b.kind === "crossword") {
                const { placed } = puzzle(b);
                passed = placed.every((p) => p.cells.every(([r, c], i) => String(value?.[`${r}-${c}`] || "").toUpperCase() === p.word[i]));
            }
            if (b.kind === "wordsearch") {
                const { grid } = puzzle(b);
                const selected = Array.isArray(value) ? value : [];
                passed = entries(b).every(({ word }) => selected.some((pair) => {
                    if (!Array.isArray(pair) || pair.length !== 2 || !pair.every((p) => Array.isArray(p) && p.length === 2 && p.every(Number.isInteger))) return false;
                    const [[r, c], [er, ec]] = pair;
                    if ([r, er].some((n) => n < 0 || n >= grid.length) || [c, ec].some((n) => n < 0 || n >= grid[0].length)) return false;
                    if (r !== er && c !== ec || Math.max(Math.abs(er - r), Math.abs(ec - c)) + 1 !== word.length) return false;
                    const dr = Math.sign(er - r), dc = Math.sign(ec - c);
                    const text = Array.from(word, (_, i) => grid[r + dr * i]?.[c + dc * i] || "").join("");
                    return text === word || [...text].reverse().join("") === word;
                }));
            }
            return { id: b.id, passed, ...(message ? { message } : {}), ...(unshared ? { unshared } : {}) };
        });
        return { passed: required.length > 0 && results.every((r) => r.passed), results };
    }
    return { types, interactive, escape, safeUrl, studentUrl, specialised, initialBlocks, savedAnswers, publicActivity, entries, puzzle, validate, grade,
        withFilesFoldersLinks, withGoogleDrawingsLinks, withTeacherShareLinks, documentLinkKey, teacherShareKey, reviewLinkBlock, isGoogleLink, GOOGLE_LINK_MESSAGE, TEACHER_SHARE_MESSAGE, needsSharedLinks,
        STORYBOARD_LINK_ID, STORYBOARD_CONFIRM_ID, storyboardPrefill,
        GOOGLE_DRAWING_POLICY, BLUEPRINT_REVIEW_POLICY };
});
