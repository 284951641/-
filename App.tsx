import React, { useState, useMemo } from 'react';
import { Upload, Package, Monitor, Smartphone, Download, FileCode, Loader2, AlertCircle } from 'lucide-react';
import { extractZip, buildFileTree, createDeployableZip } from './services/zipService';
import { analyzeProjectAndGenerateConfig, generateMobileConfig } from './services/geminiService';
import { ProcessedProject, FileNode, AppPlatform } from './types';
import { FileTree } from './components/FileTree';
import { CodeEditor } from './components/CodeEditor';

// Utility to trigger download
const saveBlob = (blob: Blob, fileName: string) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
};

export default function App() {
  const [project, setProject] = useState<ProcessedProject | null>(null);
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [conversionStatus, setConversionStatus] = useState<string>("");
  const [activeTab, setActiveTab] = useState<'editor' | 'converter'>('converter');

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      setIsProcessing(true);
      setConversionStatus("正在解析 ZIP 文件...");
      try {
        const processed = await extractZip(e.target.files[0]);
        setProject(processed);
        // Select first file usually package.json or readme
        const firstFile = Object.keys(processed.files).find(f => f.toLowerCase().includes('readme')) || Object.keys(processed.files)[0];
        if (firstFile) setSelectedFile(firstFile);
        setActiveTab('converter');
      } catch (err) {
        console.error(err);
        alert("解析 ZIP 文件失败");
      } finally {
        setIsProcessing(false);
        setConversionStatus("");
      }
    }
  };

  const fileNodes = useMemo(() => {
    if (!project) return [];
    return buildFileTree(Object.keys({ ...project.files, ...project.binaryFiles }).sort());
  }, [project]);

  const handleConvertToExe = async () => {
    if (!project) return;
    
    const packageJsonPath = Object.keys(project.files).find(k => k.endsWith('package.json'));
    if (!packageJsonPath) {
      alert("未找到 package.json。请确保这是一个有效的 Node 项目。");
      return;
    }

    // Find Vite Config
    const viteConfigPath = Object.keys(project.files).find(k => k.match(/vite\.config\.(js|ts)$/));
    const viteConfigContent = viteConfigPath ? project.files[viteConfigPath] : "";

    setIsProcessing(true);
    setConversionStatus("正在请求 Gemini 3 Pro 优化构建配置...");

    try {
      const packageJsonContent = project.files[packageJsonPath];
      const result = await analyzeProjectAndGenerateConfig(packageJsonContent, viteConfigContent, project.originalZipName);

      setConversionStatus("正在应用更改...");
      
      // Prepare new file structure
      const newFiles: Record<string, string> = {};

      // 1. Add electron main process
      newFiles['electron/main.js'] = result.electronMain;

      // 2. Update Vite Config (CRITICAL FOR BLANK SCREEN FIX)
      if (viteConfigPath && result.viteConfig) {
          newFiles[viteConfigPath] = result.viteConfig;
      } else if (viteConfigPath && viteConfigContent) {
          // Fallback: If Gemini didn't return config, try to inject base manually
          if (!viteConfigContent.includes("base:")) {
             const newConfig = viteConfigContent.replace("defineConfig({", "defineConfig({ base: './',");
             newFiles[viteConfigPath] = newConfig;
          }
      }

      // 3. Merge package.json
      const originalPackageJson = JSON.parse(packageJsonContent);

      // FIX: Sanitize package name for npm/electron-builder compatibility
      let safeName = (originalPackageJson.name || "my-app")
        .toLowerCase()
        .replace(/[^a-z0-9-]/g, "-") 
        .replace(/-+/g, "-")         
        .replace(/^-|-$/g, "");      

      if (!safeName || safeName.length < 2) {
        safeName = "ai-app-" + Math.floor(Math.random() * 10000);
      }

      const safeAppId = `com.example.${safeName.replace(/-/g, '')}`;

      const newPackageJson = {
        ...originalPackageJson,
        name: safeName, 
        productName: originalPackageJson.name || "My AI App", 
        main: "electron/main.js", 
        description: originalPackageJson.description || "由 AppPackager AI 转换",
        scripts: {
          ...originalPackageJson.scripts,
          ...result.packageJsonUpdates.scripts,
          "dist": "electron-builder"
        },
        devDependencies: {
          ...originalPackageJson.devDependencies,
          ...result.packageJsonUpdates.devDependencies,
          "electron": "^28.2.0",
          "electron-builder": "^24.9.1",
          "rimraf": "^5.0.5"
        },
        build: {
           ...(result.packageJsonUpdates.build || {}),
           "appId": safeAppId,
           "productName": originalPackageJson.name || "My AI App",
           "directories": { "output": "release" },
           "files": ["dist/**/*", "electron/**/*", "package.json"],
           "win": {
              ...(result.packageJsonUpdates.build?.win || {}),
              "target": ["nsis", "portable"]
           },
           "portable": {
             "artifactName": "${productName} ${version} Portable.${ext}"
           }
        }
      };

      newFiles[packageJsonPath] = JSON.stringify(newPackageJson, null, 2);

      // 4. Inject .npmrc
      newFiles['.npmrc'] = `registry=https://registry.npmmirror.com/
electron_mirror=https://npmmirror.com/mirrors/electron/
electron_builder_binaries_mirror=https://npmmirror.com/mirrors/electron-builder-binaries/
`;

      // 5. Add Windows Batch Script with Auto-Admin and Mirrors
      const batLines = [
        "@echo off",
        "chcp 65001 >nul",
        "",
        ":: ========================================================",
        "::  Auto-Elevation to Administrator",
        "::  Required for 'electron-builder' to create symbolic links",
        ":: ========================================================",
        "net session >nul 2>&1",
        "if %errorLevel% neq 0 (",
        "    echo Requesting Administrator privileges...",
        "    powershell -Command \"Start-Process -FilePath '%~f0' -Verb RunAs\"",
        "    exit /b",
        ")",
        "",
        "cd /d \"%~dp0\"",
        "setlocal",
        "",
        "echo ==========================================",
        "echo    AppPackager AI - Windows Build Tool",
        "echo ==========================================",
        "echo.",
        "echo [Step 0] Configuring network mirrors for China...",
        "set ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/",
        "set ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/",
        "echo Mirrors set: npmmirror.com",
        "echo.",
        "echo [1/3] Installing dependencies...",
        "call npm install --registry=https://registry.npmmirror.com",
        "if %errorlevel% neq 0 (",
        "    echo.",
        "    echo [ERROR] npm install failed. Please check your internet connection.",
        "    pause",
        "    exit /b 1",
        ")",
        "echo.",
        "echo [2/3] Building React App...",
        "call npm run build",
        "if %errorlevel% neq 0 (",
        "    echo.",
        "    echo [ERROR] React Build failed. Check the error messages above.",
        "    pause",
        "    exit /b 1",
        ")",
        "echo.",
        "echo [3/3] Packaging Windows .exe (Installer & Portable)...",
        "call npm run dist",
        "if %errorlevel% neq 0 (",
        "    echo.",
        "    echo [ERROR] Packaging failed.",
        "    pause",
        "    exit /b 1",
        ")",
        "echo.",
        "echo ==========================================",
        "echo SUCCESS! Files are in the 'release' folder.",
        "echo.",
        "echo You will find two versions:",
        "echo 1. Installer:  %safeName% Setup ... .exe",
        "echo 2. Portable:   %safeName% ... Portable.exe  (No install needed)",
        "echo ==========================================",
        "pause"
      ];
      
      newFiles['BUILD_EXE.bat'] = batLines.join("\r\n");

      // 6. README
      newFiles['BUILD_README.md'] = result.instructions;

      setConversionStatus("正在重新打包 ZIP...");
      const blob = await createDeployableZip(project, newFiles, 'WINDOWS');
      saveBlob(blob, `${safeName}-WINDOWS-READY.zip`);

    } catch (error) {
      console.error(error);
      alert("转换失败，请查看控制台。");
    } finally {
      setIsProcessing(false);
      setConversionStatus("");
    }
  };

  const handleConvertToMobile = async () => {
    if (!project) return;
    const packageJsonPath = Object.keys(project.files).find(k => k.endsWith('package.json'));
    if (!packageJsonPath) return;

    setIsProcessing(true);
    setConversionStatus("正在通过 Gemini 生成 Capacitor 配置...");

    try {
      const packageJsonContent = project.files[packageJsonPath];
      const capacitorConfig = await generateMobileConfig(packageJsonContent);
      
      const newFiles: Record<string, string> = {};
      newFiles['capacitor.config.json'] = capacitorConfig;
      
       newFiles['BUILD_MOBILE.sh'] = `
#!/bin/bash
echo "正在配置 Capacitor 环境..."
npm install @capacitor/core @capacitor/cli @capacitor/android @capacitor/ios
npx cap init "${project.originalZipName}" "com.example.app" --web-dir dist
echo "构建 Web 资源..."
npm run build
echo "添加 Android 平台..."
npx cap add android
echo "正在同步..."
npx cap sync
echo "完成！请使用以下命令打开 Android Studio: npx cap open android"
      `;

      const blob = await createDeployableZip(project, newFiles, 'MOBILE');
      saveBlob(blob, `${project.originalZipName}-MOBILE-READY.zip`);
    } catch(e) {
        console.error(e);
        alert("移动端转换失败");
    } finally {
        setIsProcessing(false);
        setConversionStatus("");
    }
  };

  if (!project) {
    return (
      <div className="flex flex-col items-center justify-center h-full bg-gray-950 relative overflow-hidden">
        {/* Background decoration */}
        <div className="absolute top-0 left-0 w-full h-full overflow-hidden z-0 opacity-20 pointer-events-none">
          <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-blue-600 rounded-full blur-3xl mix-blend-screen filter"></div>
          <div className="absolute bottom-1/4 right-1/4 w-96 h-96 bg-purple-600 rounded-full blur-3xl mix-blend-screen filter"></div>
        </div>

        <div className="z-10 text-center max-w-2xl px-6">
          <div className="mb-8 inline-block p-4 bg-gray-900 rounded-2xl shadow-2xl border border-gray-800">
            <Package size={64} className="text-blue-500" />
          </div>
          <h1 className="text-4xl md:text-6xl font-bold text-white mb-4 tracking-tight">
            AppPackager <span className="text-blue-500">AI</span>
          </h1>
          <p className="text-gray-400 text-lg mb-12">
            将 Gemini 生成的 React 源码 ZIP 一键转换为可部署的 <span className="text-white">Windows .exe</span> 程序和 <span className="text-white">手机 App</span>。
            <br/>我们使用 Gemini 3 Pro 为您自动编写构建配置。
          </p>

          <label className="group relative flex flex-col items-center justify-center w-full h-48 border-2 border-gray-700 border-dashed rounded-2xl cursor-pointer hover:bg-gray-900 hover:border-blue-500 transition-all duration-300">
            <div className="flex flex-col items-center justify-center pt-5 pb-6">
              {isProcessing ? (
                <Loader2 className="w-10 h-10 text-blue-500 animate-spin mb-3" />
              ) : (
                <Upload className="w-10 h-10 text-gray-400 mb-3 group-hover:text-blue-400 transition-colors" />
              )}
              <p className="mb-2 text-sm text-gray-400">
                {isProcessing ? (
                  <span className="font-semibold text-blue-400">{conversionStatus}</span>
                ) : (
                  <>
                    <span className="font-semibold text-white">点击上传</span> 或将文件拖放到此处
                  </>
                )}
              </p>
              <p className="text-xs text-gray-500">支持 Gemini 生成的 .zip (React/Vite)</p>
            </div>
            <input 
                type="file" 
                className="hidden" 
                accept=".zip" 
                onChange={handleFileUpload} 
                disabled={isProcessing}
            />
          </label>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full bg-gray-900 text-white font-sans">
      {/* Sidebar */}
      <div className="w-64 bg-gray-900 border-r border-gray-800 flex flex-col">
        <div className="p-4 border-b border-gray-800 flex items-center space-x-2">
            <Package className="text-blue-500" size={20}/>
            <h2 className="font-bold truncate text-sm">{project.originalZipName}</h2>
        </div>
        <div className="flex-1 overflow-hidden pt-2">
            <FileTree 
                nodes={fileNodes} 
                onSelectFile={(path) => {
                    setSelectedFile(path);
                    setActiveTab('editor');
                }} 
                selectedPath={selectedFile}
            />
        </div>
        <div className="p-4 border-t border-gray-800 text-xs text-gray-500">
            找到 {Object.keys(project.files).length} 个文件
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 bg-gray-950">
        {/* Toolbar */}
        <div className="h-14 border-b border-gray-800 bg-gray-900 flex items-center px-4 justify-between">
            <div className="flex space-x-4">
                <button 
                    onClick={() => setActiveTab('editor')}
                    className={`flex items-center space-x-2 px-3 py-1.5 rounded-md text-sm transition-colors ${activeTab === 'editor' ? 'bg-gray-800 text-white' : 'text-gray-400 hover:text-white'}`}
                >
                    <FileCode size={16} />
                    <span>查看代码</span>
                </button>
                <button 
                    onClick={() => setActiveTab('converter')}
                    className={`flex items-center space-x-2 px-3 py-1.5 rounded-md text-sm transition-colors ${activeTab === 'converter' ? 'bg-blue-900/30 text-blue-400 border border-blue-900/50' : 'text-gray-400 hover:text-white'}`}
                >
                    <Monitor size={16} />
                    <span>构建与导出</span>
                </button>
            </div>
            
            {isProcessing && (
                 <div className="flex items-center space-x-2 text-sm text-blue-400">
                    <Loader2 className="animate-spin" size={16} />
                    <span>{conversionStatus}</span>
                 </div>
            )}
        </div>

        <div className="flex-1 overflow-hidden relative">
            {activeTab === 'editor' ? (
                selectedFile ? (
                    project.files[selectedFile] ? (
                        <CodeEditor fileName={selectedFile} content={project.files[selectedFile]} />
                    ) : (
                        <div className="flex items-center justify-center h-full text-gray-500 flex-col">
                            <Monitor size={48} className="mb-4 opacity-20" />
                            <p>不支持预览二进制文件。</p>
                        </div>
                    )
                ) : (
                    <div className="flex items-center justify-center h-full text-gray-500">请选择一个文件</div>
                )
            ) : (
                <div className="p-8 max-w-4xl mx-auto h-full overflow-y-auto">
                    <div className="mb-8">
                        <h2 className="text-2xl font-bold mb-2">部署您的应用</h2>
                        <p className="text-gray-400">
                            由于浏览器无法直接编译二进制文件，AppPackager AI 使用 Gemini 自动将所需的构建配置注入到您的项目中。
                            下载“准备就绪”的 ZIP 包，解压后，运行我们为您准备的脚本即可生成最终应用。
                        </p>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        {/* Windows Card */}
                        <div className="bg-gray-900 border border-gray-800 rounded-xl p-6 hover:border-blue-500/50 transition-all group relative overflow-hidden">
                            <div className="absolute top-0 right-0 p-4 opacity-10 group-hover:opacity-20 transition-opacity">
                                <Monitor size={120} />
                            </div>
                            <div className="relative z-10">
                                <div className="w-12 h-12 bg-blue-900/30 rounded-lg flex items-center justify-center mb-4 text-blue-400">
                                    <Monitor size={24} />
                                </div>
                                <h3 className="text-xl font-semibold mb-2">Windows 桌面版 (.exe)</h3>
                                <ul className="text-sm text-gray-400 space-y-2 mb-6">
                                    <li className="flex items-center"><span className="w-1.5 h-1.5 bg-blue-500 rounded-full mr-2"></span>同时生成<b>安装版</b>和<b>免安装便携版</b></li>
                                    <li className="flex items-center"><span className="w-1.5 h-1.5 bg-blue-500 rounded-full mr-2"></span>注入 Electron 中间件</li>
                                    <li className="flex items-center"><span className="w-1.5 h-1.5 bg-blue-500 rounded-full mr-2"></span>包含一键构建脚本 (.bat)</li>
                                </ul>
                                <button 
                                    onClick={handleConvertToExe}
                                    disabled={isProcessing}
                                    className="w-full py-2.5 bg-blue-600 hover:bg-blue-500 text-white rounded-lg font-medium transition-colors flex items-center justify-center space-x-2 disabled:opacity-50 disabled:cursor-not-allowed"
                                >
                                    <Download size={18} />
                                    <span>下载 Windows 构建包</span>
                                </button>
                            </div>
                        </div>

                        {/* Mobile Card */}
                        <div className="bg-gray-900 border border-gray-800 rounded-xl p-6 hover:border-purple-500/50 transition-all group relative overflow-hidden">
                            <div className="absolute top-0 right-0 p-4 opacity-10 group-hover:opacity-20 transition-opacity">
                                <Smartphone size={120} />
                            </div>
                            <div className="relative z-10">
                                <div className="w-12 h-12 bg-purple-900/30 rounded-lg flex items-center justify-center mb-4 text-purple-400">
                                    <Smartphone size={24} />
                                </div>
                                <h3 className="text-xl font-semibold mb-2">移动端 (Android/iOS)</h3>
                                <ul className="text-sm text-gray-400 space-y-2 mb-6">
                                    <li className="flex items-center"><span className="w-1.5 h-1.5 bg-purple-500 rounded-full mr-2"></span>注入 Capacitor 桥接</li>
                                    <li className="flex items-center"><span className="w-1.5 h-1.5 bg-purple-500 rounded-full mr-2"></span>配置 Android/iOS 目标</li>
                                    <li className="flex items-center"><span className="w-1.5 h-1.5 bg-purple-500 rounded-full mr-2"></span>为应用商店发布做准备</li>
                                </ul>
                                <button 
                                    onClick={handleConvertToMobile}
                                    disabled={isProcessing}
                                    className="w-full py-2.5 bg-gray-800 hover:bg-gray-700 text-white rounded-lg font-medium transition-colors flex items-center justify-center space-x-2 disabled:opacity-50 disabled:cursor-not-allowed"
                                >
                                    <Download size={18} />
                                    <span>下载移动端构建包</span>
                                </button>
                            </div>
                        </div>
                    </div>

                    <div className="mt-8 p-4 bg-yellow-900/20 border border-yellow-900/50 rounded-lg flex items-start space-x-3">
                        <AlertCircle className="text-yellow-500 shrink-0 mt-0.5" size={20} />
                        <div className="text-sm text-yellow-200/80">
                            <strong>注意：</strong> 下载转换后的 ZIP 并解压后，您需要运行其中包含的脚本。
                            您的电脑上必须安装 <a href="https://nodejs.org/" target="_blank" rel="noreferrer" className="underline hover:text-yellow-100">Node.js</a> 才能执行最终的编译步骤。
                            <br/><br/>
                            <span className="text-yellow-100 font-semibold">Windows 用户重要提示：</span> 
                            <ul className="list-disc list-inside ml-1 mt-1 space-y-1">
                                <li>脚本将自动请求<strong>管理员权限</strong>，这是为了解决 electron-builder 在 Windows 上解压工具时遇到的符号链接(Symbolic Link)错误。</li>
                                <li>已自动配置国内镜像源(npmmirror)，解决网络卡顿。</li>
                            </ul>
                        </div>
                    </div>
                </div>
            )}
        </div>
      </div>
    </div>
  );
}