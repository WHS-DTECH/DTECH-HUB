"use strict";

const KIT_ID = "kit-virtual-reality-setup";
const KIT_CONTENT = {
    kitId: KIT_ID,
    customKit: true,
    publicationLive: false,
    identity: { name: "Virtual Reality Setup Licence Kit", skillArea: "Application Setups", status: "active", yearLevel: "All Years" },
    theme: { color: "#2f8f61", accent: "#ffd166", icon: "VR" },
    bannerTitle: "Virtual Reality Setup Licence Kit",
    bannerSubtitle: "Get ready to use Meta Horizon Link with a Unity VR project.",
    instructions: "Activity 2 is still being planned. This kit is not yet ready for students.",
    teacherNotes: "Activity 2 is to be confirmed. Finish the instructions before making this kit Live.",
    learning: {
        whatStudentsWillLearn: "Open Meta Horizon Link and sign in with help from the teacher.",
        whyThisMatters: "Meta Horizon Link is used when working with Unity VR projects and the headset."
    },
    completion: {
        evidenceRequired: "To be confirmed when the remaining activities are ready.",
        successCriteria: "To be confirmed."
    },
    worksheets: [
        { number: 1, activity: "Sign in to Meta Horizon Link", establishes: "Open the app and sign in with the teacher's help." },
        { number: 2, activity: "Activity 2 - To be confirmed", establishes: "Instructions are being planned." }
    ],
    activities: [
        {
            title: "Sign in to Meta Horizon Link",
            completionMode: "manual",
            taskBrief: {
                challenge: "Open Meta Horizon Link on your school computer and sign in with Miss Pringle's help.",
                evidenceRequired: "Check that you have reached the app after signing in. The teacher provides the login code."
            },
            blocks: [
                { id: "vr-open", kind: "tasks", title: "Step 1 - Open Meta Horizon Link",
                    text: "Open the Windows Start menu.\nSearch for Meta Horizon Link and open the app. It is installed on the school computers.\nIf you cannot find it, ask Miss Pringle for help." },
                { id: "vr-sign-in", kind: "tasks", title: "Step 2 - Sign in",
                    text: "On the login page, enter vanessapringle@westlandhigh.school.nz.\nFollow the sign-in prompts.\nWhen a code is requested, ask Miss Pringle to give it to you and enter it where prompted." },
                { id: "vr-check", kind: "text", title: "Step 3 - Check you are in",
                    text: "Check that you can see Meta Horizon Link after signing in. If you cannot sign in, ask Miss Pringle for help.\n\nMeta Horizon Link is used when working with a Unity VR project and the VR headset. This activity only covers signing in; instructions for using the project with the headset will be added later." }
            ]
        },
        {
            title: "Activity 2 - To be confirmed",
            completionMode: "manual",
            blocks: [{ id: "vr-coming-soon", kind: "text", title: "Coming later",
                text: "This activity has not been decided yet. Your teacher will add the instructions later." }]
        }
    ],
    questions: [],
    images: []
};

function createVirtualRealityKitSeed({ hasDatabase, pool, ensureSchema, memoryContent, registerKit, readLibrary, syncLibrary }) {
    let ready;
    return function ensureVirtualRealityKit() {
        if (!ready) ready = (async () => {
            let content;
            if (hasDatabase) {
                await ensureSchema();
                await pool.query(`INSERT INTO practical_skills_kit_content (kit_id, content)
                    VALUES ($1, $2::jsonb) ON CONFLICT (kit_id) DO NOTHING`, [KIT_ID, JSON.stringify(KIT_CONTENT)]);
                const result = await pool.query("SELECT content FROM practical_skills_kit_content WHERE kit_id = $1", [KIT_ID]);
                content = result.rows[0]?.content;
                if (!content) throw new Error("Virtual Reality Setup kit could not be loaded after seeding.");
            } else {
                if (!memoryContent.has(KIT_ID)) memoryContent.set(KIT_ID, structuredClone(KIT_CONTENT));
                content = memoryContent.get(KIT_ID);
            }
            registerKit(KIT_ID);
            if (!content.deletedAt && !(await readLibrary()).some((card) => card.id === KIT_ID)) {
                await syncLibrary(KIT_ID, content);
            }
        })().catch((error) => { ready = null; throw error; });
        return ready;
    };
}

module.exports = { KIT_ID, KIT_CONTENT, createVirtualRealityKitSeed };
