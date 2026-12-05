import { invoke } from "@tauri-apps/api/core";

export type AuthMode = "cloud" | "dc";

export interface RepoConfig {
  path: string;
  integration_branch: string;
}

export interface ProjectConfig {
  id: string;
  name: string;
  base_url: string;
  auth: AuthMode;
  email: string | null;
  jql: string;
  repos: RepoConfig[];
}

export interface Settings {
  projects: ProjectConfig[];
}

export const getSettings = () => invoke<Settings>("settings_get");
export const saveSettings = (settings: Settings) =>
  invoke<void>("settings_save", { settings });
export const setToken = (projectId: string, token: string) =>
  invoke<void>("token_set", { projectId, token });
export const clearToken = (projectId: string) =>
  invoke<void>("token_clear", { projectId });
export const tokenPresent = (projectId: string) =>
  invoke<boolean>("token_present", { projectId });
export const testConnection = (projectId: string) =>
  invoke<string>("jira_test_connection", { projectId });
