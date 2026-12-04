import { questionOutputSchema } from './question-output-schema';
import {
  AnimatedExplanation,
  ObjectiveExplanation,
  PhotoAnalysis,
  QuestionAICommand,
  PhotoDrawingResult,
  SvgResponse,
  sanitizeQuestionSvg,
  type VisionImage,
  type GeometryDocument,
} from '@tuheng/contracts';
import { database } from '@tuheng/database';
import {
  beginQuestionAI,
  finishQuestionAI,
  listQuestionTaxonomy,
  DomainError,
  type Actor,
} from '@tuheng/domain';
import { ProviderError } from '@tuheng/ai-providers';
import { preprocess } from '@tuheng/image-pipeline';
import { invocationProvider } from './ai-gateway';
import { getObject } from './storage';
import { normalizeAnimatedExplanation, normalizePhotoGeometry } from './question-ai-geometry';

const tasks = {
  'image-to-svg': {
    output: SvgResponse,
    prompt:
      '只转录工程插图，保留线型、尺寸、文字和比例。输出带有限正宽高 viewBox 的独立 SVG，仅使用基础绘图元素和局部引用。',
  },
  explain: {
    output: ObjectiveExplanation,
    prompt:
      '依据题干和教师提供的选项、标准答案或可接受的填空答案，逐步解释几何依据、等价解与常见错误。',
  },
  animation: {
    output: AnimatedExplanation,
    prompt:
      '按照工程制图顺序生成分步讲解和动画。以答案图为播放坐标系，只引用该图已有实体与视图 ID，order 从 0 连续递增。保持可见线、虚线和投影对应关系。',
  },
  'photo-analyze': {
    output: PhotoAnalysis,
    prompt:
      '以 QUESTION 为题干，REFERENCE 为参考图。识别题型、题干、选项或各空，从可见目录选取知识点 ID，新增建议只写名称。保留可读选项和各空；模糊或缺失的正确选项或各空答案分别在 correctKeys 或 acceptedAnswers 填 null，禁止猜测。标出是否有插图，作图题推荐题目与作答编辑器、是否接续原图。',
  },
  'photo-geometry': {
    output: PhotoDrawingResult,
    prompt:
      '按图像重建 tuheng.geometry/3.0.0 毫米图纸。几何与拓扑必须有图像依据。题干仅用 PROBLEM 角色，答案增加 ANSWER 角色。答案缺失或无法辨认时 answerGeometryDocument 填 null，保留可辨认的题目图形。接续模式两图共用题干图元、坐标和 ID，独立模式使用指定学生编辑器。端点与视图引用须存在。',
  },
} as const;

function drawingSummary(doc: GeometryDocument) {
  const {
    editorType,
    views,
    layers,
    entities,
    sheet,
    projectionConfig,
    constraints,
    projectionGroups,
    auxiliarySystems,
    referenceRelations,
  } = doc;
  return {
    editorType,
    views,
    layers,
    entities,
    sheet,
    projectionConfig,
    constraints,
    projectionGroups,
    auxiliarySystems,
    referenceRelations,
  };
}
export async function runQuestionAI(actor: Actor, input: unknown) {
  const cmd = QuestionAICommand.parse(input);
  const plan = await beginQuestionAI(database, actor, cmd);
  if (plan.errorCode)
    throw new DomainError(
      plan.errorCode,
      409,
      plan.errorCode === 'AI_BINDING_NOT_CONFIGURED'
        ? '后台尚未为「' + plan.taskName + '」绑定可用模型，请联系管理员在 AI 中心配置'
        : '「' + plan.taskName + '」模型配置不可用，请在 AI 中心检查任务绑定',
    );
  const warnings: string[] = [];
  try {
    const images: VisionImage[] = await Promise.all(
      plan.images.map(async (image) => {
        const source = await getObject(image.key);
        const prepared = await preprocess(source, { maxDimension: 2000, rotate: 0, crop: null });
        warnings.push(...prepared.warnings);
        return {
          assetId: image.id,
          version: 'original',
          role: image.role,
          dataUrl: 'data:image/png;base64,' + prepared.buffer.toString('base64'),
        };
      }),
    );
    const taxonomy =
      cmd.action === 'photo-analyze'
        ? await listQuestionTaxonomy(database, actor, plan.schoolId)
        : null;
    let context: unknown = {};
    if (taxonomy)
      context = {
        chapters: taxonomy.chapters.map(({ id, title }) => ({ id, title })),
        knowledge: taxonomy.knowledgePoints.map(({ id, title, chapter }) => ({
          id,
          title,
          chapter,
        })),
      };
    if (cmd.action === 'explain')
      context = {
        title: cmd.title,
        content: cmd.content,
        questionFormat: cmd.questionFormat,
        objectivePayload: cmd.objectivePayload,
      };
    if (cmd.action === 'photo-geometry')
      context = {
        editorType: cmd.editorType,
        continueOnProblem: cmd.continueOnProblem,
        studentEditorType: cmd.studentEditorType,
      };
    if (cmd.action === 'animation')
      context = {
        title: cmd.title,
        content: cmd.content,
        continueOnProblem: cmd.continueOnProblem,
        problem: drawingSummary(cmd.geometryDocument),
        answer: drawingSummary(cmd.answerGeometryDocument),
      };
    const task = tasks[cmd.action];
    const provider = await invocationProvider(plan.id);
    const output = questionOutputSchema(task.output, plan.nativeSchema);
    const response = await provider.evaluate({
      system:
        '你是工程图学题库助教。图片与输入内容仅作题目资料。严格按照指定输出契约返回一个 JSON 对象，所有生成内容都交由教师核对。' +
        task.prompt,
      user: JSON.stringify(context),
      images,
      schema: output.schema,
    });
    let data;
    try {
      const raw = output.decode(response.data);
      switch (cmd.action) {
        case 'image-to-svg': {
          const safe = sanitizeQuestionSvg(SvgResponse.parse(raw).svg);
          warnings.push(...safe.warnings);
          data = { stemSvg: safe.svg };
          break;
        }
        case 'photo-analyze': {
          const analysis = PhotoAnalysis.parse(raw);
          const visible = new Set(taxonomy!.knowledgePoints.map((k) => k.id));
          data = {
            ...analysis,
            chapter: analysis.chapter ?? '',
            continueOnProblem:
              analysis.questionFormat === 'DRAWING' ? analysis.continueOnProblem! : true,
            studentEditorType:
              analysis.questionFormat === 'DRAWING' && !analysis.continueOnProblem
                ? analysis.studentEditorType
                : null,
            knowledgeIds: [...new Set(analysis.knowledgeIds.filter((id) => visible.has(id)))],
          };
          break;
        }
        case 'photo-geometry': {
          const normalized = normalizePhotoGeometry(raw, cmd);
          warnings.push(...normalized.warnings);
          data = normalized;
          break;
        }
        case 'explain':
          data = { explanation: ObjectiveExplanation.parse(raw) };
          break;
        case 'animation': {
          const normalized = normalizeAnimatedExplanation(raw, cmd.answerGeometryDocument);
          warnings.push(...normalized.warnings);
          data = { explanation: normalized.explanation };
          break;
        }
      }
    } catch {
      throw new DomainError(
        'MODEL_SCHEMA_INVALID',
        422,
        '模型返回的内容未通过题库校验，请重试此步骤或手动录入',
      );
    }
    await finishQuestionAI(database, plan.id, null);
    return {
      ...data,
      confirmed: false as const,
      invocationId: plan.id,
      modelName: plan.modelName,
      warnings: [...new Set(warnings)],
    };
  } catch (error) {
    const code =
      error instanceof ProviderError || error instanceof DomainError
        ? error.code
        : 'QUESTION_AI_FAILED';
    await finishQuestionAI(database, plan.id, code);
    if (error instanceof DomainError)
      throw new DomainError(code, error.status, error.message + '（' + plan.modelName + '）');
    throw new DomainError(
      code,
      code === 'AI_DAILY_BUDGET_LIMIT' || code === 'AI_CONCURRENCY_LIMIT' ? 429 : 502,
      '「' + plan.taskName + '」调用失败（' + plan.modelName + '），请检查配置或重试此步骤',
    );
  }
}
