import type { ProviderKey, ProviderOption } from "@ai-studio/contracts";
import type { Env } from "../env.js";
import type { ProviderAdapter } from "./base.js";
import { DashScopeProvider } from "./dashscope.js";
import { MockProvider } from "./mock.js";

export type ProviderMap = Map<ProviderKey, ProviderAdapter>;

/**
 * 启动时构建全部可用 provider：key 为逻辑名（前端下拉提交值），
 * 实例 name 取 env PROVIDER_MOCK / PROVIDER_DASHSCOPE 的值。
 * dashscope 仅在配置了 DASHSCOPE_API_KEY 时构建（缺 key 不构建、不退出）。
 */
export function buildProviders(env: Env): ProviderMap {
  const providers: ProviderMap = new Map();
  providers.set("mock", new MockProvider(env.PROVIDER_MOCK));
  if (env.DASHSCOPE_API_KEY) {
    providers.set(
      "dashscope",
      new DashScopeProvider({
        name: env.PROVIDER_DASHSCOPE,
        apiKey: env.DASHSCOPE_API_KEY,
        storageDir: env.STORAGE_DIR,
        cassetteDir: env.CASSETTE_DIR,
        cassetteMode: env.CASSETTE_MODE,
        baseUrl: env.DASHSCOPE_BASE_URL,
      }),
    );
  }
  return providers;
}

/** 前端下拉选项：available 表示实例是否已构建（dashscope 缺 key 为 false） */
export function providerOptions(env: Env, providers: ProviderMap): ProviderOption[] {
  return [
    { key: "mock", name: env.PROVIDER_MOCK, available: providers.has("mock") },
    { key: "dashscope", name: env.PROVIDER_DASHSCOPE, available: providers.has("dashscope") },
  ];
}

/** 按实例 name 解析（ProviderRef.provider 存的是实例 name）；poll/cancel 路由用 */
export function providerByName(providers: ProviderMap, name: string): ProviderAdapter | undefined {
  for (const p of providers.values()) if (p.name === name) return p;
  return undefined;
}
