# qwen-code迁移到cline完整文档

## 1. 概述

本文档详细记录了将qwen-code功能从kilocode迁移到cline的全过程，包括配置、认证、调用和实现细节，以便按照此文档将功能迁移到cline中。同时补充gemini-cli的Project ID需求分析。

## 2. qwen-code配置分析

### 2.1 Provider配置结构

```typescript
// packages/types/src/provider-settings.ts
const qwenCodeSchema = apiModelIdProviderModelSchema.extend({
	qwenCodeOAuthPath: z.string().optional(),
})

// packages/types/src/providers/qwen-code.ts
export type QwenCodeProvider = {
	id: "qwen-code"
	apiKey?: string
	baseUrl?: string
	model: QwenCodeModelId
}
```

### 2.2 模型定义

```typescript
// packages/types/src/providers/qwen-code.ts
export const qwenCodeModels = {
	"qwen3-coder-plus": {
		id: "qwen3-coder-plus",
		name: "Qwen3 Coder Plus",
		provider: "qwen-code" as ProviderName,
		contextWindow: 1000000,
		maxTokens: 65536,
		supportsPromptCache: false,
	},
	"qwen3-coder-flash": {
		id: "qwen3-coder-flash",
		name: "Qwen3 Coder Flash",
		provider: "qwen-code" as ProviderName,
		contextWindow: 1000000,
		maxTokens: 65536,
		supportsPromptCache: false,
	},
} as const
```

### 2.3 Web界面配置

```typescript
// webview-ui/src/components/settings/providers/QwenCode.tsx
export const QwenCode = ({ apiConfiguration, setApiConfigurationField }: QwenCodeProps) => {
	// OAuth路径配置输入框
	// 描述和说明链接
}
```

## 3. 认证流程实现

### 3.1 OAuth2认证机制

```typescript
// src/api/providers/qwen-code.ts
interface QwenOAuthCredentials {
	access_token: string
	refresh_token: string
	token_type: string
	expiry_date: number
	resource_url?: string
}

// 常量定义
const QWEN_OAUTH_BASE_URL = "https://chat.qwen.ai"
const QWEN_OAUTH_TOKEN_ENDPOINT = `${QWEN_OAUTH_BASE_URL}/api/v1/oauth2/token`
const QWEN_OAUTH_CLIENT_ID = "f0304373b74a44d2b584a3fb70ca9e56"
const QWEN_DIR = ".qwen"
const QWEN_CREDENTIAL_FILENAME = "oauth_creds.json"
```

### 3.2 凭证管理

```typescript
private async loadCachedQwenCredentials(): Promise<QwenOAuthCredentials> {
  try {
    const keyFile = getQwenCachedCredentialPath()
    const credsStr = await fs.readFile(keyFile, "utf-8")
    return JSON.parse(credsStr)
  } catch (error) {
    console.error(`Error reading or parsing credentials file at ${getQwenCachedCredentialPath()}`)
    throw new Error(t("common:errors.qwenCode.oauthLoadFailed", { error }))
  }
}

private async refreshAccessToken(credentials: QwenOAuthCredentials): Promise<QwenOAuthCredentials> {
  // 刷新访问令牌逻辑
  // 更新本地凭证文件
}

private isTokenValid(credentials: QwenOAuthCredentials): boolean {
  // 令牌有效性检查（30秒缓冲区）
}
```

## 4. API调用实现

### 4.1 OpenAI兼容API

```typescript
export class QwenCodeHandler extends BaseProvider implements SingleCompletionHandler {
	private client: OpenAI

	constructor(options: ApiHandlerOptions) {
		super()
		this.options = options
		this.client = new OpenAI({
			apiKey: "dummy-key-will-be-replaced",
			baseURL: "https://dashscope.aliyuncs.com/compatible-mode/v1",
			defaultHeaders: DEFAULT_HEADERS,
		})
	}

	private async ensureAuthenticated(): Promise<void> {
		// 确保认证状态
		// 更新client的apiKey和baseURL
	}
}
```

### 4.2 流式消息处理

```typescript
override async *createMessage(
  systemPrompt: string,
  messages: Anthropic.Messages.MessageParam[],
  metadata?: ApiHandlerCreateMessageMetadata,
): ApiStream {
  await this.ensureAuthenticated()

  // 转换消息格式为OpenAI兼容格式
  const convertedMessages = [systemMessage, ...convertToOpenAiMessages(messages)]

  // 构建请求参数
  const requestOptions: OpenAI.Chat.Completions.ChatCompletionCreateParamsStreaming = {
    model: modelId,
    temperature: this.options.modelTemperature ?? 0,
    messages: convertedMessages,
    stream: true,
    stream_options: { include_usage: true },
  }

  // 调用API并处理流式响应
  const stream = await this.callApiWithRetry(() => this.client!.chat.completions.create(requestOptions))

  // 处理响应流
  for await (const apiChunk of stream) {
    // 处理文本内容和使用情况
  }
}
```

### 4.3 单次完成调用

```typescript
async completePrompt(prompt: string): Promise<string> {
  await this.ensureAuthenticated()

  const { id: modelId, info: modelInfo } = this.getModel()

  const requestOptions: OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming = {
    model: modelId,
    messages: [{ role: "user", content: prompt }],
  }

  const response = await this.callApiWithRetry(() => this.client!.chat.completions.create(requestOptions))

  return response.choices[0]?.message.content || ""
}
```

## 5. 错误处理和重试机制

### 5.1 API调用重试

```typescript
private async callApiWithRetry<T>(apiCall: () => Promise<T>): Promise<T> {
  try {
    return await apiCall()
  } catch (error: any) {
    if (error.status === 401) {
      // 401错误时刷新令牌并重试
      this.credentials = await this.refreshAccessToken(this.credentials!)
      this.client.apiKey = this.credentials.access_token
      this.client.baseURL = this.getBaseUrl(this.credentials)
      return await apiCall()
    } else {
      throw error
    }
  }
}
```

### 5.2 基础URL处理

```typescript
private getBaseUrl(creds: QwenOAuthCredentials): string {
  let baseUrl = creds.resource_url || "https://dashscope.aliyuncs.com/compatible-mode/v1"
  if (!baseUrl.startsWith("http://") && !baseUrl.startsWith("https://")) {
    baseUrl = `https://${baseUrl}`
  }
  return baseUrl.endsWith("/v1") ? baseUrl : `${baseUrl}/v1`
}
```

## 6. cline迁移实现方案

### 6.1 目录结构

```
cline/
├── src/
│   ├── api/
│   │   ├── providers/
│   │   │   └── qwen-code.ts
│   │   └── index.ts
│   └── webview-ui/
│       └── src/
│           └── components/
│               └── settings/
│                   └── providers/
│                       └── QwenCode.tsx
├── packages/
│   └── types/
│       └── src/
│           ├── provider-settings.ts
│           └── providers/
│               └── qwen-code.ts
```

### 6.2 核心实现步骤

#### 步骤1: 添加Provider名称

```typescript
// packages/types/src/provider-settings.ts
export const providerNames = [
	// ... existing providers
	"qwen-code", // 添加qwen-code
] as const
```

#### 步骤2: 定义Provider Schema

```typescript
// packages/types/src/provider-settings.ts
const qwenCodeSchema = apiModelIdProviderModelSchema.extend({
	qwenCodeOAuthPath: z.string().optional(),
})
```

#### 步骤3: 添加模型定义

```typescript
// packages/types/src/providers/qwen-code.ts
export const qwenCodeModels = {
	"qwen3-coder-plus": {
		/* 模型信息 */
	},
	"qwen3-coder-flash": {
		/* 模型信息 */
	},
}
```

#### 步骤4: 实现API处理器

```typescript
// src/api/providers/qwen-code.ts
export class QwenCodeHandler extends BaseProvider implements SingleCompletionHandler {
	// 实现所有必要方法
}
```

#### 步骤5: 注册处理器

```typescript
// src/api/index.ts
import { QwenCodeHandler } from "./providers/qwen-code"

export function buildApiHandler(configuration: ProviderSettings): ApiHandler {
	const { apiProvider, ...options } = configuration

	switch (apiProvider) {
		// ... existing cases
		case "qwen-code":
			return new QwenCodeHandler(options)
		// ... other cases
	}
}
```

#### 步骤6: 添加Web界面组件

```typescript
// webview-ui/src/components/settings/providers/QwenCode.tsx
export const QwenCode = ({ apiConfiguration, setApiConfigurationField }: QwenCodeProps) => {
	// 实现配置界面
}
```

## 7. gemini-cli Project ID需求分析

### 7.1 Project ID需求概述

gemini-cli需要Project ID来与Google Cloud Code Assist API进行交互。Project ID用于标识用户在Google Cloud上的项目资源。

### 7.2 Project ID获取方式

#### 方式1: 显式配置

```typescript
// 通过配置参数直接提供Project ID
const customHandler = new GeminiCliHandler({
	apiModelId: geminiCliDefaultModelId,
	geminiCliProjectId: "custom-project", // 直接配置Project ID
})
```

#### 方式2: 环境变量

```typescript
// 从环境变量获取Project ID
const projectId = process.env.GOOGLE_CLOUD_PROJECT ?? "default"
```

#### 方式3: .env文件

```typescript
// 从.gemini/.env文件中读取
const envPath = this.options.geminiCliOAuthPath || path.join(os.homedir(), ".gemini", ".env")
const { parsed } = dotenvx.config({ path: envPath })
const projectId = parsed?.GOOGLE_CLOUD_PROJECT
```

#### 方式4: API自动发现

```typescript
// 通过API调用自动发现Project ID
const loadRequest = {
	cloudaicompanionProject: initialProjectId,
	metadata: clientMetadata,
}
const loadResponse = await this.callEndpoint("loadCodeAssist", loadRequest)
const discoveredProjectId = loadResponse.cloudaicompanionProject
```

### 7.3 Project ID处理逻辑

```typescript
private async discoverProjectId(): Promise<string> {
  // 1. 检查显式配置的Project ID
  if (this.options.geminiCliProjectId) {
    this.projectId = this.options.geminiCliProjectId
    return this.projectId
  }

  // 2. 检查已缓存的Project ID
  if (this.projectId) {
    return this.projectId
  }

  // 3. 从.env文件读取
  const envPath = this.options.geminiCliOAuthPath || path.join(os.homedir(), ".gemini", ".env")
  const { parsed } = dotenvx.config({ path: envPath })
 if (parsed?.GOOGLE_CLOUD_PROJECT) {
    this.projectId = parsed.GOOGLE_CLOUD_PROJECT
    return this.projectId
  }

  // 4. 从环境变量获取
  const initialProjectId = process.env.GOOGLE_CLOUD_PROJECT ?? "default"

  // 5. 通过API调用发现
  const loadRequest = {
    cloudaicompanionProject: initialProjectId,
    metadata: clientMetadata,
  }

  const loadResponse = await this.callEndpoint("loadCodeAssist", loadRequest)
  if (loadResponse.cloudaicompanionProject) {
    this.projectId = loadResponse.cloudaicompanionProject
    return this.projectId as string
  }

  // 6. 如果没有项目，则进行onboarding
 // ... onboarding逻辑
}
```

### 7.4 Project ID在API调用中的使用

```typescript
async *createMessage(
  systemInstruction: string,
  messages: Anthropic.Messages.MessageParam[],
  metadata?: ApiHandlerCreateMessageMetadata,
): ApiStream {
  await this.ensureAuthenticated()
  const projectId = await this.discoverProjectId() // 获取Project ID

  // 在API请求中使用Project ID
  const requestBody: any = {
    model: model,
    project: projectId, // 使用Project ID
    request: {
      contents: [
        {
          role: "user",
          parts: [{ text: systemInstruction }],
        },
        ...contents,
      ],
      // ... 其他配置
    },
  }
}
```

## 8. 具体的代码迁移计划和步骤

### 8.1 迁移前准备

#### 8.1.1 环境检查

- [ ] 确认cline项目结构完整性
- [ ] 检查依赖包是否包含必要的SDK（OpenAI SDK等）
- [ ] 验证构建系统配置

#### 8.1.2 代码分析

- [ ] 分析现有API提供者的实现模式
- [ ] 确认BaseProvider的接口要求
- [ ] 检查类型定义的一致性

### 8.2 核心代码迁移

#### 8.2.1 类型定义迁移

```mermaid
graph TD
    A[创建qwen-code.ts] --> B[定义qwenCodeModels]
    B --> C[定义QwenCodeModelId类型]
    C --> D[定义QwenCodeProvider接口]
    D --> E[添加模型信息函数]
```

**文件**: `packages/types/src/providers/qwen-code.ts`

- [ ] 创建模型定义对象 `qwenCodeModels`
- [ ] 定义类型 `QwenCodeModelId`
- [ ] 定义接口 `QwenCodeProvider`
- [ ] 实现模型信息获取函数 `getQwenCodeModelInfo`
- [ ] 添加模型验证函数 `isQwenCodeModel`

#### 8.2.2 配置管理迁移

**文件**: `packages/types/src/provider-settings.ts`

- [ ] 在 `providerNames` 数组中添加 `"qwen-code"`
- [ ] 定义 `qwenCodeSchema` 配置模式
- [ ] 在 discriminated union 中注册 schema
- [ ] 在 providerSettingsSchema 中扩展字段

#### 8.2.3 API处理器实现

**文件**: `src/api/providers/qwen-code.ts`

- [ ] 创建 `QwenCodeHandler` 类继承 `BaseProvider`
- [ ] 实现构造函数和初始化逻辑
- [ ] 实现 OAuth2 认证相关方法
- [ ] 实现 `createMessage` 流式处理方法
- [ ] 实现 `completePrompt` 单次完成方法
- [ ] 实现 `getModel` 模型信息方法
- [ ] 实现 `countTokens` 令牌计数方法
- [ ] 添加错误处理和重试机制

#### 8.2.4 处理器注册

**文件**: `src/api/index.ts`

- [ ] 导入 `QwenCodeHandler`
- [ ] 在 `buildApiHandler` 函数中添加 `"qwen-code"` 分支

### 8.3 Web界面迁移

#### 8.3.1 设置组件

**文件**: `webview-ui/src/components/settings/providers/QwenCode.tsx`

- [ ] 创建 React 组件 `QwenCode`
- [ ] 实现 OAuth 路径配置输入框
- [ ] 添加描述文本和链接
- [ ] 实现国际化支持

#### 8.3.2 国际化支持

- [ ] 在相关语言文件中添加 qwen-code 的翻译文本
- [ ] 添加 OAuth 路径相关的提示信息

### 8.4 测试和验证

#### 8.4.1 单元测试

- [ ] 为 `QwenCodeHandler` 编写单元测试
- [ ] 测试认证流程
- [ ] 测试 API 调用
- [ ] 测试错误处理

#### 8.4.2 集成测试

- [ ] 测试配置管理
- [ ] 测试模型选择
- [ ] 测试流式响应处理

### 8.5 文档和部署

#### 8.5.1 文档更新

- [ ] 更新 API 文档
- [ ] 添加使用说明
- [ ] 更新配置指南

#### 8.5.2 部署验证

- [ ] 本地构建测试
- [ ] 功能验证
- [ ] 性能测试

### 8.6 迁移时间估算

```mermaid
gantt
    title qwen-code迁移到cline的时间计划
    dateFormat  YYYY-MM-DD
    section 准备阶段
    环境检查 :done, des1, 2025-01-01, 1d
    代码分析 :done, des2, 2025-01-02, 2d

    section 核心迁移
    类型定义 :active, 2025-01-04, 2d
    配置管理 : 2025-01-06, 1d
    API处理器 : 2025-01-07, 3d
    处理器注册 : 2025-01-10, 1d

    section 界面迁移
    Web组件 : 2025-01-11, 2d
    国际化 : 2025-01-13, 1d

    section 测试验证
    单元测试 : 2025-01-14, 2d
    集成测试 : 2025-01-16, 2d

    section 文档部署
    文档更新 : 2025-01-18, 1d
    部署验证 : 2025-01-19, 1d
```

### 8.7 风险评估和应对措施

#### 8.7.1 技术风险

- **风险**: OAuth2认证流程在cline环境中可能不兼容
- **应对**: 提前验证认证流程，准备备选方案

- **风险**: OpenAI SDK版本冲突
- **应对**: 检查依赖版本，必要时进行适配

#### 8.7.2 集成风险

- **风险**: 与现有API提供者的配置管理冲突
- **应对**: 仔细检查配置schema，确保唯一性

- **风险**: 流式处理与cline现有机制不兼容
- **应对**: 参考其他提供者的实现模式

### 8.8 验收标准

#### 8.8.1 功能验收

- [ ] qwen-code提供者能正确注册和使用
- [ ] OAuth2认证流程正常工作
- [ ] API调用能正确处理请求和响应
- [ ] 流式响应能正确显示在界面中

#### 8.8.2 性能验收

- [ ] API调用响应时间在可接受范围内
- [ ] 内存使用合理
- [ ] 错误处理机制完善

#### 8.8.3 用户体验

- [ ] 配置界面友好易用
- [ ] 错误提示清晰明确
- [ ] 国际化支持完整
