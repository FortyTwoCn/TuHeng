import {
  AITaskRegistry,
  AIProviderConfig,
  AIModelConfig,
  AITaskParameters,
  AISnapshot,
  aiConfigurationError,
  type AITaskKey,
  type GradingRequest,
} from '@tuheng/contracts';
import type { DataPort } from './entities';

export { AITaskRegistry } from '@tuheng/contracts';
export function requiredGradingCapabilities(input: GradingRequest) {
  return {
    text: true as const,
    images:
      input.question.assets.length + input.reference.assets.length + input.submissionAssets.length >
      0,
  };
}
/** Read-only diagnosis shared by configuration management and invocation planning. */
export function aiRouteDiagnostic(
  provider:
    | { enabled: boolean; archived: boolean; credentialConfigured: boolean; config: unknown }
    | undefined,
  model: { enabled: boolean; archived: boolean; config: unknown } | undefined,
  binding: { enabled: boolean; parameters: unknown } | undefined,
  requiresImages = false,
): string | null {
  if (!binding?.enabled) return 'AI_BINDING_NOT_CONFIGURED';
  if (!model?.enabled || model.archived) return 'AI_MODEL_DISABLED';
  if (!provider?.enabled || provider.archived) return 'AI_PROVIDER_DISABLED';
  if (!provider.credentialConfigured) return 'AI_CREDENTIAL_NOT_CONFIGURED';
  const pc = AIProviderConfig.safeParse(provider.config),
    mc = AIModelConfig.safeParse(model.config),
    parameters = AITaskParameters.safeParse(binding.parameters);
  if (!pc.success || !mc.success || !parameters.success) return 'AI_CONFIGURATION_INVALID';
  return aiConfigurationError(pc.data, mc.data, parameters.data, requiresImages);
}
export async function planAIInvocation(
  tx: DataPort,
  taskKey: Extract<AITaskKey, 'grading.assignment' | 'grading.selftest'>,
  request: GradingRequest,
) {
  return planAITaskInvocation(tx, taskKey, {
    ...requiredGradingCapabilities(request),
    promptVersion: request.promptVersion,
    strategyVersion: request.strategyVersion,
  });
}
export async function planAITaskInvocation(
  tx: DataPort,
  taskKey: AITaskKey,
  request: { images?: boolean; promptVersion: string; strategyVersion: string },
): Promise<{ snapshot: AISnapshot | null; errorCode: string | null }> {
  const binding = (
    await tx.list('aITaskBindingVersion', { taskKey }, { orderBy: 'version', desc: true, take: 1 })
  )[0];
  if (!binding?.enabled) return { snapshot: null, errorCode: 'AI_BINDING_NOT_CONFIGURED' };
  const modelRow = await tx.get('aIModel', binding.modelId);
  if (!modelRow?.enabled || modelRow.archived)
    return { snapshot: null, errorCode: 'AI_MODEL_DISABLED' };
  const providerRow = await tx.get('aIProvider', modelRow.providerId);
  if (!providerRow?.enabled || providerRow.archived)
    return { snapshot: null, errorCode: 'AI_PROVIDER_DISABLED' };
  const pv = (
    await tx.list('aIProviderVersion', {
      providerId: providerRow.id,
      version: providerRow.currentVersion,
    })
  )[0];
  const mv = (
    await tx.list('aIModelVersion', { modelId: modelRow.id, version: modelRow.currentVersion })
  )[0];
  if (!pv?.secretId || !mv) return { snapshot: null, errorCode: 'AI_CREDENTIAL_NOT_CONFIGURED' };
  const provider = AIProviderConfig.safeParse(pv.config),
    model = AIModelConfig.safeParse(mv.config),
    parameters = AITaskParameters.safeParse(binding.parameters);
  if (!provider.success || !model.success || !parameters.success)
    return { snapshot: null, errorCode: 'AI_CONFIGURATION_INVALID' };
  const required = {
    text: true as const,
    images: AITaskRegistry[taskKey].requiresImages || !!request.images,
  };
  const errorCode = aiRouteDiagnostic(
    { ...providerRow, credentialConfigured: !!pv.secretId, config: provider.data },
    { ...modelRow, config: model.data },
    { ...binding, parameters: parameters.data },
    required.images,
  );
  if (errorCode) return { snapshot: null, errorCode };
  return {
    errorCode: null,
    snapshot: AISnapshot.parse({
      schemaVersion: 'tuheng.ai/1',
      taskKey,
      bindingId: binding.id,
      bindingVersion: binding.version,
      providerId: providerRow.id,
      providerVersionId: pv.id,
      providerVersion: pv.version,
      modelId: modelRow.id,
      modelVersionId: mv.id,
      modelVersion: mv.version,
      secretId: pv.secretId,
      provider: provider.data,
      model: model.data,
      parameters: parameters.data,
      required,
      capabilityCheck: 'PASSED',
      promptVersion: request.promptVersion,
      strategyVersion: request.strategyVersion,
    }),
  };
}
