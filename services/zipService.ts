import JSZip from 'jszip';
import { FileNode, ProcessedProject } from '../types';

export const extractZip = async (file: File): Promise<ProcessedProject> => {
  const zip = new JSZip();
  const contents = await zip.loadAsync(file);
  const files: Record<string, string> = {};
  const binaryFiles: Record<string, ArrayBuffer> = {};

  // Iterate over files
  const entries = Object.keys(contents.files);
  
  for (const filename of entries) {
    const fileData = contents.files[filename];
    if (fileData.dir) continue;

    // Simple heuristic for text files
    const isText = filename.match(/\.(txt|md|json|js|jsx|ts|tsx|css|html|svg|gitignore|env.*)$/i);

    if (isText) {
      files[filename] = await fileData.async('string');
    } else {
      binaryFiles[filename] = await fileData.async('arraybuffer');
    }
  }

  return {
    files,
    binaryFiles,
    originalZipName: file.name.replace('.zip', ''),
  };
};

export const buildFileTree = (paths: string[]): FileNode[] => {
  const root: FileNode[] = [];

  paths.forEach((path) => {
    const parts = path.split('/');
    let currentLevel = root;

    parts.forEach((part, index) => {
      const isFile = index === parts.length - 1;
      const existingPath = currentLevel.find((node) => node.name === part);

      if (existingPath) {
        if (!isFile && existingPath.children) {
          currentLevel = existingPath.children;
        }
      } else {
        const newNode: FileNode = {
          name: part,
          path: parts.slice(0, index + 1).join('/'),
          type: isFile ? 'file' : 'directory',
          children: isFile ? undefined : [],
        };
        currentLevel.push(newNode);
        if (!isFile && newNode.children) {
          currentLevel = newNode.children;
        }
      }
    });
  });

  return root;
};

export const createDeployableZip = async (
  originalProject: ProcessedProject,
  newFiles: Record<string, string>,
  platform: 'WINDOWS' | 'MOBILE' | 'WEB'
): Promise<Blob> => {
  const zip = new JSZip();

  // Add original text files
  Object.entries(originalProject.files).forEach(([path, content]) => {
    // Don't overwrite if we have a new version of this file (e.g. package.json)
    if (!newFiles[path]) {
      zip.file(path, content);
    }
  });

  // Add original binary files
  Object.entries(originalProject.binaryFiles).forEach(([path, content]) => {
    zip.file(path, content);
  });

  // Add generated files
  Object.entries(newFiles).forEach(([path, content]) => {
    zip.file(path, content);
  });

  return await zip.generateAsync({ type: 'blob' });
};