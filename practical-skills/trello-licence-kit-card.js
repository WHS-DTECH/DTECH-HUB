"use strict";

const TRELLO_LICENCE_KIT_CARD = {
    id: "trello-licence-kit",
    title: "Trello Licence Kit",
    summary: "Set up a private Trello board with TODO, DOING and DONE lists, ready for a new school year.",
    yearLevel: "MiddleDTECH",
    area: "Project Management",
    status: "active",
    href: "/practical-skills/trello-licence-kit.html",
    imageUrl: "",
    cardLabel: "LICENCE KIT",
    visual: {
        icon: "TR",
        palette: "linear-gradient(135deg, #173858 0%, #246b78 54%, #4fa38d 100%)"
    }
};

function withTrelloLicenceKitCard(cards) {
    const existing = cards.find((card) => card.id === TRELLO_LICENCE_KIT_CARD.id);
    if (!existing) return [...cards, { ...TRELLO_LICENCE_KIT_CARD, visual: { ...TRELLO_LICENCE_KIT_CARD.visual } }];

    return cards.map((card) => card === existing
        ? {
            ...TRELLO_LICENCE_KIT_CARD,
            ...card,
            title: TRELLO_LICENCE_KIT_CARD.title,
            href: TRELLO_LICENCE_KIT_CARD.href,
            cardLabel: TRELLO_LICENCE_KIT_CARD.cardLabel,
            visual: {
                ...TRELLO_LICENCE_KIT_CARD.visual,
                ...card.visual,
                palette: TRELLO_LICENCE_KIT_CARD.visual.palette
            }
        }
        : card);
}

module.exports = { TRELLO_LICENCE_KIT_CARD, withTrelloLicenceKitCard };
