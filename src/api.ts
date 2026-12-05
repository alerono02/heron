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

export interface TaskFilter {
  mine_only: boolean;
  project: string | null;
  board: string | null;
  query: string | null;
}

export interface TaskRow {
  id: string;
  key: string;
  project_id: string;
  title: string;
  status: string;
  status_category: string;
  updated: string;
  has_branch: boolean;
  mr_num: string | null;
  mr_target: string | null;
  is_mine: boolean;
}

export interface SyncReport {
  project_id: string;
  fetched: number;
  updated: number;
  error: string | null;
}

export interface TaskDetail {
  row: TaskRow;
  description: string;
  epic_key: string | null;
  epic_summary: string | null;
  fields: [string, string][];
  events: { kind: string; from_value: string | null; to_value: string | null; author: string | null; at: string }[];
  links: { kind: string; reference: string; title: string | null }[];
}

export const listTasks = (filter: TaskFilter) =>
  invoke<TaskRow[]>("tasks_list", { filter });
export const syncNow = () => invoke<SyncReport[]>("sync_now");
export const getTask = (taskId: string) =>
  invoke<TaskDetail | null>("task_get", { taskId });

export interface Transition {
  id: string;
  name: string;
  to_status: string;
}

export const taskTransitions = (taskId: string) =>
  invoke<Transition[]>("task_transitions", { taskId });
export const taskTransition = (taskId: string, transitionId: string) =>
  invoke<void>("task_transition", { taskId, transitionId });

export const getDraft = (taskId: string) =>
  invoke<string | null>("comment_draft_get", { taskId });
export const saveDraft = (taskId: string, text: string) =>
  invoke<void>("comment_draft_save", { taskId, text });
export const sendComment = (taskId: string, text: string) =>
  invoke<void>("comment_send", { taskId, text });
