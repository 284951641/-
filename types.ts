export interface FileNode {
  name: string;
  path: string;
  content?: string | ArrayBuffer;
  type: 'file' | 'directory';
  children?: FileNode[];
}

export interface ProcessedProject {
  files: Record<string, string>; // Path -> Content (Text files only for editing)
  binaryFiles: Record<string, ArrayBuffer>; // Path -> Content (Images, etc)
  originalZipName: string;
}

export enum AppPlatform {
  WINDOWS = 'WINDOWS',
  MOBILE = 'MOBILE',
  WEB = 'WEB'
}

export interface BuildConfig {
  appName: string;
  description: string;
  version: string;
  mainEntry: string;
}

export interface GeminiResponse {
  electronMain: string;
  viteConfig?: string;
  packageJsonUpdates: Record<string, any>;
  instructions: string;
}