import { GoogleGenAI, Type } from "@google/genai";
import { GeminiResponse } from '../types';

// Initialize Gemini Client
const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });

export const analyzeProjectAndGenerateConfig = async (
  packageJson: string,
  viteConfig: string,
  appName: string
): Promise<GeminiResponse> => {
  
  const modelId = "gemini-3-pro-preview"; // Using the powerful model for coding tasks
  
  const prompt = `
    我有一个 React 项目 (Vite)。我想通过 Electron 把它打包成一个 Windows 桌面应用 (.exe)。
    我的目标是生成两种格式：
    1. 标准安装包 (NSIS Installer)
    2. 免安装便携版 (Portable .exe)
    
    1. 这是当前的 package.json:
    ${packageJson}

    2. 这是当前的 vite.config.ts (或 js):
    ${viteConfig}
    
    请生成以下内容，并严格按照 JSON schema 返回：
    1. 一个健壮的 'electron/main.js' (JavaScript)。需处理 createWindow，开发模式加载 localhost，生产模式加载 file:// index.html。
    2. **重要**: 修改后的 'vite.config.ts'。必须添加或修改 "base": "./" 属性。这是 Electron 加载白屏问题的关键修复。保留原有的插件配置。
    3. 'package.json' 的更新部分：scripts, devDependencies, 和 electron-builder 配置。
    4. 操作指南 (Markdown)。

    注意：
    - 'scripts' 必须是 key-value 对象数组。
    - 'devDependencies' 必须是 packageName-version 对象数组。
    - 'buildConfigJson' 是 electron-builder 配置的 JSON 字符串。请确保配置兼容同时生成 NSIS 和 Portable 版本。
  `;

  try {
    const response = await ai.models.generateContent({
      model: modelId,
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            electronMain: {
              type: Type.STRING,
              description: "Electron 主进程文件的完整 JavaScript 代码。"
            },
            viteConfig: {
              type: Type.STRING,
              description: "修改后的 vite.config.ts 内容，必须包含 base: './'。"
            },
            packageJsonUpdates: {
              type: Type.OBJECT,
              properties: {
                scripts: { 
                    type: Type.ARRAY, 
                    description: "要添加的新 npm 脚本",
                    items: {
                        type: Type.OBJECT,
                        properties: {
                            key: { type: Type.STRING },
                            value: { type: Type.STRING }
                        },
                        required: ["key", "value"]
                    }
                },
                devDependencies: { 
                    type: Type.ARRAY, 
                    description: "要添加的开发依赖",
                    items: {
                        type: Type.OBJECT,
                        properties: {
                            packageName: { type: Type.STRING },
                            version: { type: Type.STRING }
                        },
                        required: ["packageName", "version"]
                    }
                },
                main: { type: Type.STRING, description: "入口文件路径，通常是 electron/main.js" },
                buildConfigJson: { type: Type.STRING, description: "Electron builder 配置对象的 JSON 字符串" }
              },
              required: ["scripts", "devDependencies", "main", "buildConfigJson"]
            },
            instructions: {
              type: Type.STRING,
              description: "给用户的中文操作说明 (Markdown)。"
            }
          },
          required: ["electronMain", "viteConfig", "packageJsonUpdates", "instructions"]
        }
      }
    });

    const text = response.text;
    if (!text) throw new Error("Gemini 没有返回响应");
    
    const rawData = JSON.parse(text);

    // Transform the array-based KVs back to Objects
    const scripts: Record<string, string> = {};
    if (Array.isArray(rawData.packageJsonUpdates.scripts)) {
        rawData.packageJsonUpdates.scripts.forEach((s: any) => {
            scripts[s.key] = s.value;
        });
    }

    const devDependencies: Record<string, string> = {};
    if (Array.isArray(rawData.packageJsonUpdates.devDependencies)) {
        rawData.packageJsonUpdates.devDependencies.forEach((d: any) => {
            devDependencies[d.packageName] = d.version;
        });
    }

    let build = {};
    try {
        build = JSON.parse(rawData.packageJsonUpdates.buildConfigJson || "{}");
    } catch (e) {
        console.warn("Failed to parse build config JSON", e);
    }

    return {
        electronMain: rawData.electronMain,
        viteConfig: rawData.viteConfig,
        packageJsonUpdates: {
            scripts,
            devDependencies,
            main: rawData.packageJsonUpdates.main,
            build
        },
        instructions: rawData.instructions
    };

  } catch (error) {
    console.error("Gemini 分析失败:", error);
    return {
      electronMain: "// 生成代码出错。请检查 API Key 或重试。",
      packageJsonUpdates: {
          scripts: {},
          devDependencies: {}
      },
      instructions: "生成说明时出错，请检查控制台日志。"
    };
  }
};

export const generateMobileConfig = async (packageJson: string): Promise<string> => {
    const modelId = "gemini-3-pro-preview";
    const prompt = `
      分析这个 package.json 文件:
      ${packageJson}

      请提供一个适合将此 React 项目转换为 Android/iOS 应用的 'capacitor.config.json' 文件内容。
      只返回纯 JSON 内容。
    `;

    const response = await ai.models.generateContent({
      model: modelId,
      contents: prompt,
    });

    return response.text || "{}";
}

export const generateWebServerConfig = async (packageJson: string, viteConfig: string): Promise<{dockerfile: string, nginxConf: string}> => {
  const modelId = "gemini-3-pro-preview";
  const prompt = `
    我有一个 React (Vite) 项目。
    Package.json: ${packageJson}
    
    我需要将其部署到 Linux Web 服务器上。请生成两个配置文件：
    1. 'Dockerfile': 使用多阶段构建 (Multi-stage build)。
       - 第一阶段使用 node:lts-alpine 进行 'npm install' 和 'npm run build'。
       - 第二阶段使用 nginx:alpine，将构建产物复制到 nginx 目录。
    2. 'nginx.conf': 
       - 监听 80 端口。
       - 关键：配置 'try_files $uri $uri/ /index.html' 以支持 React Router (SPA 模式)，防止刷新 404。
  `;

  try {
    const response = await ai.models.generateContent({
      model: modelId,
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            dockerfile: { type: Type.STRING, description: "完整的 Dockerfile 内容" },
            nginxConf: { type: Type.STRING, description: "完整的 nginx.conf 内容" }
          },
          required: ["dockerfile", "nginxConf"]
        }
      }
    });

    const data = JSON.parse(response.text || "{}");
    return {
      dockerfile: data.dockerfile || "# Error generating Dockerfile",
      nginxConf: data.nginxConf || "# Error generating Nginx config"
    };
  } catch (e) {
    console.error("Web config generation failed", e);
    return { dockerfile: "", nginxConf: "" };
  }
};