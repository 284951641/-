import React, { useState } from 'react';
import { FileNode } from '../types';
import { Folder, FileText, ChevronRight, ChevronDown, Image as ImageIcon, Code } from 'lucide-react';

interface FileTreeProps {
  nodes: FileNode[];
  onSelectFile: (path: string) => void;
  selectedPath: string | null;
}

const FileTreeNode: React.FC<{ node: FileNode; onSelect: (path: string) => void; selectedPath: string | null; depth: number }> = ({ node, onSelect, selectedPath, depth }) => {
  const [isOpen, setIsOpen] = useState(false);
  
  const isSelected = selectedPath === node.path;
  const paddingLeft = `${depth * 12 + 12}px`;

  const getIcon = () => {
    if (node.type === 'directory') return isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />;
    if (node.name.endsWith('.tsx') || node.name.endsWith('.ts') || node.name.endsWith('.js')) return <Code size={14} className="text-blue-400" />;
    if (node.name.endsWith('.json')) return <FileText size={14} className="text-yellow-400" />;
    if (node.name.match(/\.(png|jpg|svg)$/)) return <ImageIcon size={14} className="text-purple-400" />;
    return <FileText size={14} className="text-gray-400" />;
  };

  const handleClick = () => {
    if (node.type === 'directory') {
      setIsOpen(!isOpen);
    } else {
      onSelect(node.path);
    }
  };

  return (
    <div className="select-none">
      <div
        onClick={handleClick}
        className={`flex items-center py-1 px-2 cursor-pointer hover:bg-gray-800 text-sm ${isSelected ? 'bg-blue-900/50 text-blue-200' : 'text-gray-300'}`}
        style={{ paddingLeft }}
      >
        <span className="mr-2 opacity-70">{getIcon()}</span>
        {node.type === 'directory' && <Folder size={14} className="mr-2 text-blue-300" />}
        <span className="truncate">{node.name}</span>
      </div>
      {isOpen && node.children && (
        <div>
          {node.children.map((child) => (
            <FileTreeNode key={child.path} node={child} onSelect={onSelect} selectedPath={selectedPath} depth={depth + 1} />
          ))}
        </div>
      )}
    </div>
  );
};

export const FileTree: React.FC<FileTreeProps> = ({ nodes, onSelectFile, selectedPath }) => {
  return (
    <div className="flex flex-col h-full overflow-y-auto pb-4">
      {nodes.map((node) => (
        <FileTreeNode key={node.path} node={node} onSelect={onSelectFile} selectedPath={selectedPath} depth={0} />
      ))}
    </div>
  );
};