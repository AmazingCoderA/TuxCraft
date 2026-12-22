import type {
  BedrockBuild,
  CapeItem,
  Modpack,
  NewsItem,
  SkinItem,
  ThemeId,
  Version,
} from "./types";

export const THEMES: { id: ThemeId; label: string; colors: [string, string] }[] = [
  { id: "midnight", label: "Midnight", colors: ["#7c6cff", "#33d6ff"] },
  { id: "aurora", label: "Aurora", colors: ["#34e3a0", "#4aa8ff"] },
  { id: "cyber", label: "Cyber", colors: ["#ff2ea6", "#22d3ee"] },
  { id: "sunset", label: "Sunset", colors: ["#ff7a3d", "#ff3d7f"] },
  { id: "candy", label: "Candy", colors: ["#ff6bcb", "#8b7bff"] },
  { id: "mono", label: "Mono", colors: ["#e6e6ea", "#8f8f99"] },
  { id: "forest", label: "Forest", colors: ["#7bd66b", "#d9c66a"] },
  { id: "ocean", label: "Ocean", colors: ["#36b6ff", "#5ef0d0"] },
];

export const ACCENTS = [
  "#7c6cff",
  "#33d6ff",
  "#34e3a0",
  "#ff2ea6",
  "#ff7a3d",
  "#ffd447",
  "#ff5d5d",
  "#b57cff",
];

export const VERSIONS: Version[] = [
  {
    id: "1.21.11",
    name: "1.21.11",
    edition: "java",
    tag: "Release",
    date: "Dec 12, 2026",
    size: "412 MB",
    blurb: "Bundled assets, newest world-gen tweaks and performance patches.",
    loader: "Vanilla",
  },
  {
    id: "1.20.1",
    name: "1.20.1",
    edition: "java",
    tag: "Release",
    date: "Jun 12, 2023",
    size: "298 MB",
    blurb: "The modding sweet spot. Forge, Fabric and NeoForge ready.",
    loader: "Fabric",
  },
  {
    id: "1.20.4",
    name: "1.20.4",
    edition: "java",
    tag: "Release",
    date: "Dec 7, 2023",
    size: "301 MB",
    blurb: "Armored paws update with polished datapack support.",
    loader: "NeoForge",
  },
  {
    id: "1.19.2",
    name: "1.19.2",
    edition: "java",
    tag: "Release",
    date: "Aug 5, 2022",
    size: "276 MB",
    blurb: "Deep Dark era. Still the home of many classic packs.",
    loader: "Forge",
  },
  {
    id: "26.3",
    name: "26.3",
    edition: "java",
    tag: "Snapshot",
    date: "Dec 18, 2026",
    size: "438 MB",
    blurb: "Experimental build — expects frequent crashes and fresh ideas.",
    loader: "Vanilla",
  },
  {
    id: "bedrock-1.21.80",
    name: "Bedrock 1.21.80",
    edition: "bedrock",
    tag: "Bedrock",
    date: "Dec 10, 2026",
    size: "1.1 GB",
    blurb: "Cross-play ready Bedrock runtime with marketplace support.",
    loader: "Bedrock",
  },
];

/** Mojang-style version manifest (mock). Mirrors version_manifest_v2.json fields. */
export const MOJANG_MANIFEST = {
  source: "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json",
  latest: { release: "1.21.11", snapshot: "26.3" },
  versions: VERSIONS.filter((v) => v.edition === "java").map((v) => ({
    id: v.name,
    type: v.tag === "Snapshot" ? "snapshot" : "release",
    releaseTime: v.date,
    size: v.size,
    loader: v.loader,
  })),
};

export const NEWS: NewsItem[] = [
  {
    id: "n1",
    tag: "Release",
    title: "Minecraft 1.21.11 is out",
    excerpt: "Bundle of joy: new copper blocks, faster chunk loading and a reworked recipe book.",
    date: "2 days ago",
    gradient: "linear-gradient(135deg,#7c6cff,#33d6ff)",
  },
  {
    id: "n2",
    tag: "TuxCraft",
    title: "TuxCraft 0.1 prototype",
    excerpt: "Glass UI, eight themes, live launch simulation. This is only the beginning.",
    date: "Today",
    gradient: "linear-gradient(135deg,#ff2ea6,#ff7a3d)",
  },
  {
    id: "n3",
    tag: "Modding",
    title: "Create 6 goes vertical",
    excerpt: "Kinetic contraptions meet the new schematic printer. Modpack authors rejoice.",
    date: "5 days ago",
    gradient: "linear-gradient(135deg,#34e3a0,#4aa8ff)",
  },
];

export const RECENT = [
  { id: "r1", name: "1.20.1 · Fabric", detail: "Survival SMP", when: "Yesterday", minutes: 142 },
  { id: "r2", name: "Better MC [FORGE]", detail: "Modpack", when: "3 days ago", minutes: 87 },
  { id: "r3", name: "1.21.11 · Vanilla", detail: "Creative testing", when: "Last week", minutes: 35 },
];

export const MODPACKS: Modpack[] = [
  {
    id: "rlcraft",
    name: "RLCraft",
    author: "Shivaxi",
    downloads: "31.2M",
    mcVersion: "1.12.2",
    loader: "Forge",
    size: "1.8 GB",
    blurb: "Brutal survival. Dragons, hypothermia and absolutely no mercy.",
    gradient: "linear-gradient(135deg,#5b1d1d,#c2410c 55%,#f59e0b)",
  },
  {
    id: "better-mc",
    name: "Better MC",
    author: "Luna Pixel Studios",
    downloads: "18.7M",
    mcVersion: "1.20.1",
    loader: "Fabric",
    size: "2.4 GB",
    blurb: "Vanilla-plus with 300 mods, quests and beautiful biomes.",
    gradient: "linear-gradient(135deg,#14532d,#22c55e 55%,#a3e635)",
  },
  {
    id: "create-above",
    name: "Create: Above and Beyond",
    author: "Create Team",
    downloads: "9.4M",
    mcVersion: "1.18.2",
    loader: "Forge",
    size: "1.3 GB",
    blurb: "Automate everything. Then automate the automation.",
    gradient: "linear-gradient(135deg,#422006,#f59e0b 60%,#fde68a)",
  },
  {
    id: "fabulously",
    name: "Fabulously Optimized",
    author: "Robotkoer",
    downloads: "7.1M",
    mcVersion: "1.21.11",
    loader: "Fabric",
    size: "48 MB",
    blurb: "Vanilla feel at 10x the framerate. The sane choice.",
    gradient: "linear-gradient(135deg,#0c4a6e,#0ea5e9 55%,#67e8f9)",
  },
];

export const SKINS: SkinItem[] = [
  { id: "s1", name: "Ember Knight", author: "pixel_forge", gradient: "linear-gradient(160deg,#3b0d0d,#ef4444)" },
  { id: "s2", name: "Frost Walker", author: "northwind", gradient: "linear-gradient(160deg,#082f49,#38bdf8)" },
  { id: "s3", name: "Moss Golem", author: "bryophyta", gradient: "linear-gradient(160deg,#14301a,#4ade80)" },
  { id: "s4", name: "Neon Runner", author: "synthkid", gradient: "linear-gradient(160deg,#1e1b4b,#a855f7)" },
  { id: "s5", name: "Desert Nomad", author: "dunewalker", gradient: "linear-gradient(160deg,#451a03,#fbbf24)" },
  { id: "s6", name: "Deep Diver", author: "abyssal", gradient: "linear-gradient(160deg,#042f2e,#2dd4bf)" },
  { id: "s7", name: "Rose Quartz", author: "gemcutter", gradient: "linear-gradient(160deg,#4c0519,#fb7185)" },
  { id: "s8", name: "Void Walker", author: "nullptr", gradient: "linear-gradient(160deg,#09090b,#6b7280)" },
];

export const CAPES: CapeItem[] = [
  { id: "none", name: "No cape", gradient: "linear-gradient(135deg,#1f2937,#374151)" },
  { id: "migrator", name: "Migrator", gradient: "linear-gradient(135deg,#b45309,#fbbf24)" },
  { id: "cherry", name: "Cherry Blossom", gradient: "linear-gradient(135deg,#831843,#f9a8d4)" },
  { id: "tuxcraft", name: "TuxCraft Founder", gradient: "linear-gradient(135deg,#4c1d95,#7c6cff,#33d6ff)" },
  { id: "mojang", name: "Classic Mojang", gradient: "linear-gradient(135deg,#991b1b,#dc2626)" },
];

export const BEDROCK_BUILDS: BedrockBuild[] = [
  { id: "b1", build: "1.21.80", channel: "Release", date: "Dec 10, 2026", size: "1.1 GB", notes: "Cross-play stable, marketplace refresh." },
  { id: "b2", build: "1.21.70", channel: "Release", date: "Nov 18, 2026", size: "1.0 GB", notes: "Copper golem fixes, realm performance." },
  { id: "b3", build: "1.21.90.21", channel: "Preview", date: "Dec 17, 2026", size: "1.2 GB", notes: "Experimental mob AI, not for daily play." },
  { id: "b4", build: "1.21.60", channel: "Release", date: "Oct 22, 2026", size: "980 MB", notes: "Stability patch for controller input." },
];

export const NOTIFICATIONS = [
  { id: "n1", title: "1.21.11 installed", body: "Ready to launch whenever you are.", time: "2m" },
  { id: "n2", title: "Modpack update", body: "Better MC 28.4 is available.", time: "1h" },
  { id: "n3", title: "TuxCraft tip", body: "Press the theme button to cycle looks instantly.", time: "3h" },
];

export const LANGS = ["Русский", "English"];
