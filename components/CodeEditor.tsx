import React from 'react';

interface CodeEditorProps {
  content: string;
  fileName: string;
}

export const CodeEditor: React.FC<CodeEditorProps> = ({ content, fileName }) => {
  return (
    <div className="flex flex-col h-full bg-gray-900">
      <div className="bg-gray-800 px-4 py-2 text-xs text-gray-400 border-b border-gray-700 font-mono flex justify-between">
        <span>{fileName}</span>
        <span>只读模式</span>
      </div>
      <div className="flex-1 overflow-auto p-4">
        <pre className="font-mono text-sm text-gray-300 leading-relaxed">
          <code>{content}</code>
        </pre>
      </div>
    </div>
  );
};