export type Page =
  | "home"
  | "versions"
  | "accounts"
  | "skins"
  | "modpacks"
  | "bedrock"
  | "settings";

export type Edition = "java" | "bedrock";
export type AccountType = "offline" | "microsoft";

export interface Account {
  id: string;
  name: string;
  type: AccountType;
  color: string;
  uuid?: string;
  skinUrl?: string | null;
  capeUrl?: string | null;
}

export type ThemeId =
  | "midnight"
  | "aurora"
  | "cyber"
  | "sunset"
  | "candy"
  | "mono"
  | "forest"
  | "ocean";

export interface Version {
  id: string;
  name: string;
  edition: Edition;
  tag: "Release" | "Snapshot" | "Bedrock";
  date: string;
  size: string;
  blurb: string;
  loader?: string;
}

export interface Settings {
  ramMin: number;
  ramMax: number;
  javaPath: string;
  proxyHost: string;
  proxyPort: string;
  proxyType: "http" | "socks5";
  language: string;
  animations: boolean;
  discordRpc: boolean;
  closeOnPlay: boolean;
  autoUpdate: boolean;
  cfApiKey: string;
}

export interface LaunchState {
  versionId: string;
  name: string;
  edition: Edition;
  progress: number;
  stage: string;
}

export interface TaskState {
  label: string;
  stage: string;
  progress: number;
  kind: "modpack" | "download" | "prepare";
  icon?: string | null;
}

export interface Modpack {
  id: string;
  name: string;
  author: string;
  downloads: string;
  mcVersion: string;
  loader: string;
  size: string;
  blurb: string;
  gradient: string;
}

export interface NewsItem {
  id: string;
  tag: string;
  title: string;
  excerpt: string;
  date: string;
  gradient: string;
}

export interface SkinItem {
  id: string;
  name: string;
  author: string;
  gradient: string;
}

export interface CapeItem {
  id: string;
  name: string;
  gradient: string;
}

export interface BedrockBuild {
  id: string;
  build: string;
  channel: string;
  date: string;
  size: string;
  notes: string;
}

export interface ModFile {
  file: string;
  size: number;
  enabled: boolean;
}
