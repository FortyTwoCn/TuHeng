-- AlterTable
ALTER TABLE "KnowledgePoint" ADD COLUMN     "chapterId" TEXT,
ADD COLUMN     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "createdById" TEXT,
ADD COLUMN     "schoolId" TEXT;

-- AlterTable
ALTER TABLE "QuestionVersion" ADD COLUMN     "answerGeometryDocument" JSONB,
ADD COLUMN     "continueOnProblem" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "explanation" JSONB,
ADD COLUMN     "objectivePayload" JSONB,
ADD COLUMN     "questionFormat" TEXT NOT NULL DEFAULT 'DRAWING',
ADD COLUMN     "stemSvg" TEXT,
ADD COLUMN     "studentEditorType" TEXT;

-- AlterTable
ALTER TABLE "Submission" ADD COLUMN     "draftObjectiveAnswer" JSONB;

-- AlterTable
ALTER TABLE "SubmissionAttempt" ADD COLUMN     "objectiveAnswer" JSONB;

-- CreateTable
CREATE TABLE "QuestionChapter" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "schoolId" TEXT,
    "createdById" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QuestionChapter_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "QuestionChapter_schoolId_sortOrder_idx" ON "QuestionChapter"("schoolId", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "QuestionChapter_schoolId_title_key" ON "QuestionChapter"("schoolId", "title");

-- CreateIndex
CREATE INDEX "KnowledgePoint_chapterId_idx" ON "KnowledgePoint"("chapterId");

-- CreateIndex
CREATE UNIQUE INDEX "KnowledgePoint_schoolId_chapterId_title_key" ON "KnowledgePoint"("schoolId", "chapterId", "title");

-- CreateIndex
CREATE INDEX "Question_visibility_active_idx" ON "Question"("visibility", "active");

-- CreateIndex
CREATE INDEX "Question_schoolId_visibility_active_idx" ON "Question"("schoolId", "visibility", "active");

-- AddForeignKey
ALTER TABLE "QuestionChapter" ADD CONSTRAINT "QuestionChapter_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuestionChapter" ADD CONSTRAINT "QuestionChapter_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KnowledgePoint" ADD CONSTRAINT "KnowledgePoint_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KnowledgePoint" ADD CONSTRAINT "KnowledgePoint_chapterId_fkey" FOREIGN KEY ("chapterId") REFERENCES "QuestionChapter"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KnowledgePoint" ADD CONSTRAINT "KnowledgePoint_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- PostgreSQL treats NULLs as distinct in a compound unique constraint.
CREATE UNIQUE INDEX "QuestionChapter_public_title_key" ON "QuestionChapter" ("title") WHERE "schoolId" IS NULL;
CREATE UNIQUE INDEX "KnowledgePoint_public_created_title_key" ON "KnowledgePoint" ("chapterId", "title")
  WHERE "schoolId" IS NULL AND "createdById" IS NOT NULL;

INSERT INTO "QuestionChapter" ("id", "title")
SELECT 'legacy-chapter-' || md5("chapter"), "chapter"
FROM "KnowledgePoint" WHERE btrim("chapter") <> '' GROUP BY "chapter";
UPDATE "KnowledgePoint" AS k SET "chapterId" = c."id"
FROM "QuestionChapter" AS c WHERE c."schoolId" IS NULL AND k."chapter" = c."title";

-- Previously unrecognised visibility values keep the owner's access only.
UPDATE "Question" SET "visibility" = 'PRIVATE' WHERE "visibility" NOT IN ('PRIVATE', 'SCHOOL', 'PUBLIC')
  OR "selfTest" OR ("schoolId" IS NULL AND "visibility" = 'SCHOOL');
ALTER TABLE "Question" ADD CONSTRAINT "Question_visibility_check" CHECK
  ("visibility" IN ('PRIVATE', 'SCHOOL', 'PUBLIC') AND ("visibility" <> 'SCHOOL' OR "schoolId" IS NOT NULL)
   AND (NOT "selfTest" OR "visibility" = 'PRIVATE'));
ALTER TABLE "QuestionVersion" ADD CONSTRAINT "QuestionVersion_format_check" CHECK ("questionFormat" IN ('CHOICE', 'FILL_BLANK', 'DRAWING'));
