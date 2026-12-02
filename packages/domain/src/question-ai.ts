import { questionAITask, type QuestionAICommand } from '@tuheng/contracts';
import { AITaskRegistry, planAITaskInvocation } from './ai-routing';
import type { Actor, DataPort } from './entities';
import { questionBankScope } from './question-access';
import { canReadAsset } from './queries';
import { ensure } from './policy';

export async function questionAIReadiness(db: DataPort, actor: Actor, selectedSchool?: string) {
  await questionBankScope(db, actor, selectedSchool);
  return Promise.all(
    Object.values(questionAITask).map(async (key) => {
      const { snapshot } = await planAITaskInvocation(db, key, {
        promptVersion: key + '/1',
        strategyVersion: 'question-bank/1',
      });
      return {
        key,
        name: AITaskRegistry[key].name,
        ready: !!snapshot,
        modelName: snapshot?.model.model ?? null,
      };
    }),
  );
}

export async function beginQuestionAI(db: DataPort, actor: Actor, cmd: QuestionAICommand) {
  return db.transaction(async (tx) => {
    const schoolId = await questionBankScope(tx, actor, cmd.schoolId);
    const taskKey = questionAITask[cmd.action];
    const imageIds =
      'questionAssetId' in cmd
        ? [
            cmd.questionAssetId,
            ...('answerAssetId' in cmd && cmd.answerAssetId ? [cmd.answerAssetId] : []),
          ]
        : [];
    const images = await Promise.all(
      imageIds.map(async (id, i) => {
        const asset = await canReadAsset(tx, actor, id, schoolId);
        ensure(
          ['QUESTION', 'REFERENCE'].includes(asset.purpose) &&
            ['image/jpeg', 'image/png'].includes(asset.mime),
          'QUESTION_IMAGE_REQUIRED',
        );
        if (asset.state === 'STAGED') {
          const session =
            asset.uploadSessionId && (await tx.get('assetUploadSession', asset.uploadSessionId));
          ensure(
            session &&
              session.ownerId === actor.id &&
              session.targetSchoolId === schoolId &&
              (session.target.kind === 'QUESTION' || session.target.kind === 'REFERENCE') &&
              !session.target.selfTest,
            'ASSET_FORBIDDEN',
            403,
          );
        } else {
          ensure(
            asset.storageContext?.kind === 'QUESTION' && !asset.storageContext.selfTest,
            'ASSET_FORBIDDEN',
            403,
          );
          if (asset.storageContext.schoolId !== schoolId) {
            const refs = await tx.questionVersionsUsingAsset(id);
            let authorized = false;
            for (const v of refs) {
              if (!v.confirmed || !v.reference.verified || !v.assetIds.includes(id)) continue;
              const q = await tx.get('question', v.questionId);
              if (q?.active && !q.selfTest && q.visibility === 'PUBLIC') {
                authorized = true;
                break;
              }
            }
            ensure(authorized, 'ASSET_FORBIDDEN', 403);
          }
        }
        return {
          id: asset.id,
          key: asset.objectKey,
          role: i === 0 ? ('QUESTION' as const) : ('REFERENCE' as const),
        };
      }),
    );
    const { snapshot, errorCode } = await planAITaskInvocation(tx, taskKey, {
      promptVersion: taskKey + '/1',
      strategyVersion: 'question-bank/1',
    });
    const invocation = await tx.create('aIInvocation', {
      taskKey,
      schoolId,
      actorId: actor.id,
      resourceId: imageIds[0] ?? crypto.randomUUID(),
      ...(snapshot ? { snapshot } : {}),
      status: snapshot ? 'QUEUED' : 'BLOCKED_CONFIG',
      errorCode,
    });
    return {
      id: invocation.id,
      images,
      errorCode,
      taskName: AITaskRegistry[taskKey].name,
      modelName: snapshot?.model.model ?? null,
      nativeSchema: snapshot?.parameters.outputMode === 'json_schema',
      schoolId,
    };
  });
}
export async function finishQuestionAI(db: DataPort, id: string, errorCode: string | null) {
  await db.update('aIInvocation', id, {
    status: errorCode ? 'FAILED' : 'SUCCEEDED',
    errorCode,
    finishedAt: new Date(),
  });
}
