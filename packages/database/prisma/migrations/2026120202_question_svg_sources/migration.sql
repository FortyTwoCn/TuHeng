-- Old versions omit privateStemAssetIds. The source manifest is part of the versioned reference.
CREATE INDEX "QuestionVersion_private_stem_assets_idx"
  ON "QuestionVersion" USING GIN (("reference" #> '{privateStemAssetIds}'::text[]));
