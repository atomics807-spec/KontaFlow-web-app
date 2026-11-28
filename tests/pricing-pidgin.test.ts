import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { en as siteEn } from "@/lib/content/en";
import { fr as siteFr } from "@/lib/content/fr";
import { pcm as sitePcm } from "@/lib/content/pcm";
import { en as dictionaryEn } from "@/lib/i18n/dictionaries/en";
import { fr as dictionaryFr } from "@/lib/i18n/dictionaries/fr";
import { pcm as dictionaryPcm } from "@/lib/i18n/dictionaries/pcm";

const PIDGIN_SECTIONS = [
  "dashboard",
  "transactions",
  "admin",
  "settings",
  "onboarding",
  "common",
  "finance",
  "reports",
  "advisor",
  "plans",
  "marketing",
  "pages",
  "easy",
];

const INTENTIONAL_ENGLISH = new Set([
  "onboarding.businessPlaceholder",
  "marketing.pricingFeature3",
  "pages.contact.infoHoursValue",
]);

function identicalSentences(
  english: unknown,
  pidgin: unknown,
  path: string[] = [],
): string[] {
  if (typeof english === "string" && typeof pidgin === "string") {
    return english === pidgin && english.trim().split(/\s+/).length >= 4
      ? [path.join(".")]
      : [];
  }
  if (
    english &&
    pidgin &&
    typeof english === "object" &&
    typeof pidgin === "object" &&
    !Array.isArray(english) &&
    !Array.isArray(pidgin)
  ) {
    return Object.keys(english).flatMap((key) =>
      identicalSentences(
        (english as Record<string, unknown>)[key],
        (pidgin as Record<string, unknown>)[key],
        [...path, key],
      ),
    );
  }
  return [];
}

const priceByCode = (content: typeof siteEn, code: "growth" | "scale") => {
  const plan = content.home.subscription.tiers.find((tier) => tier.name.toLowerCase() === code);
  return plan?.price;
};

describe("Pidgin locale coverage", () => {
  it("does not fall back to the English dictionary with object spread", () => {
    const source = readFileSync(
      join(process.cwd(), "src/lib/i18n/dictionaries/pcm.ts"),
      "utf8",
    );
    expect(source).not.toMatch(/\.\.\.en\./);
  });

  it("does not leave full English sentences in core workspace screens", () => {
    const leftover = identicalSentences(dictionaryEn, dictionaryPcm).filter((path) => {
      const section = path.split(".")[0];
      return PIDGIN_SECTIONS.includes(section) && !INTENTIONAL_ENGLISH.has(path);
    });
    expect(leftover).toEqual([]);
  });

  it("translates dashboard, ledger, admin and marketing surfaces", () => {
    expect(dictionaryPcm.dashboard.subtitle).not.toBe(dictionaryEn.dashboard.subtitle);
    expect(dictionaryPcm.transactions.subtitle).not.toBe(dictionaryEn.transactions.subtitle);
    expect(dictionaryPcm.admin.overviewLead).not.toBe(dictionaryEn.admin.overviewLead);
    expect(dictionaryPcm.settings.membersSubtitle).not.toBe(dictionaryEn.settings.membersSubtitle);
    expect(dictionaryPcm.marketing.navFeatures).not.toBe(dictionaryEn.marketing.navFeatures);
    expect(dictionaryPcm.easy.guideOpen).not.toBe(dictionaryEn.easy.guideOpen);
    expect(sitePcm.home.hero.title).not.toBe(siteEn.home.hero.title);
    expect(sitePcm.home.solution.ledgerNote).not.toBe(siteEn.home.solution.ledgerNote);
    expect(sitePcm.home.position.points[0]?.title).toBe("Cash and mobile money for one place");
    expect(sitePcm.features.sections[1]?.cards?.[0]?.title).toBe("Web and app wey you fit install");
  });
});

describe("Growth and Scale catalogue pricing", () => {
  it.each([
    ["English", siteEn],
    ["French", siteFr],
    ["Pidgin", sitePcm],
  ])("shows 300 and 700 FCFA in %s marketing copy", (_label, content) => {
    expect(priceByCode(content, "growth")).toBe("300");
    expect(priceByCode(content, "scale")).toBe("700");
  });

  it.each([
    ["English", dictionaryEn],
    ["French", dictionaryFr],
    ["Pidgin", dictionaryPcm],
  ])("shows 300 and 700 FCFA in %s pricing labels", (_label, dictionary) => {
    expect(dictionary.marketing.pricingGrowthPrice).toBe("300");
    expect(dictionary.marketing.pricingScalePrice).toBe("700");
  });
});
