import { ChoicePayload, FillBlankPayload } from '@tuheng/contracts';
import type { Draft } from './model';
import { type z } from 'zod';
import {
  type PhotoAnalysis,
  type QuestionAICommand,
  type QuestionDrawingPair,
  type QuestionExplanation,
} from '@tuheng/contracts';

type Results = {
  'photo-analyze': z.infer<typeof PhotoAnalysis>;
  'photo-geometry': z.infer<typeof QuestionDrawingPair>;
  'image-to-svg': { stemSvg: string };
  explain: { explanation: QuestionExplanation };
  animation: { explanation: QuestionExplanation };
};
const messages: Record<string, string> = {
  CHAPTER_ALREADY_EXISTS: '此章节已存在，请从列表选择',
  KNOWLEDGE_ALREADY_EXISTS: '此章节已有同名知识点',
  CHAPTER_UNAVAILABLE: '请先选择可用章节',
  DUPLICATE_RECORD: '此名称已存在，请刷新列表',
  QUESTION_IMAGE_REQUIRED: '请选择 JPG 或 PNG 图片',
  INVALID_INPUT: '请补全本步骤的题目和标准答案',
  ASSET_FORBIDDEN: '当前操作范围无法读取该图片',
};
export async function questionRequest<T>(
  path: string,
  data?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch('/api/questions' + path, {
      method: data === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json', 'x-tuheng-realm': 'STAFF' },
      body: JSON.stringify(data),
      signal,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw Error('网络连接中断，请重试此步骤');
  }
  const body = await response.json().catch(() => {
    throw Error('服务暂时不可用，请重试此步骤');
  });
  if (!response.ok) throw Error(body.message ?? messages[body.error] ?? '题库请求失败，请重试');
  return body;
}
export function questionAI<C extends QuestionAICommand>(cmd: C) {
  return questionRequest<
    Results[C['action']] & { modelName: string; invocationId: string; warnings: string[] }
  >('/ai', cmd);
}

export function explanationCommand(
  d: Draft,
  schoolId?: string | null,
): Extract<QuestionAICommand, { action: 'animation' | 'explain' }> {
  const text = { title: d.title.trim(), content: d.content.trim(), schoolId };
  if (!text.title || !text.content) throw Error('请先填写题目名称和题目要求');
  if (d.questionFormat === 'DRAWING') {
    if (!d.geometryDocument || !d.answerGeometryDocument)
      throw Error('请先绘制题目图形和标准答案图形');
    return {
      ...text,
      action: 'animation',
      geometryDocument: d.geometryDocument,
      answerGeometryDocument: d.answerGeometryDocument,
      continueOnProblem: d.continueOnProblem,
      studentEditorType: d.studentEditorType,
    };
  }
  const p = (d.questionFormat === 'CHOICE' ? ChoicePayload : FillBlankPayload).safeParse(
    d.objectivePayload,
  );
  if (!p.success) throw Error('请先补全选项或空位，并确认每个标准答案');
  return { ...text, action: 'explain', questionFormat: d.questionFormat, objectivePayload: p.data };
}
