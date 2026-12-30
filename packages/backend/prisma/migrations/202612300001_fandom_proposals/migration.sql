ALTER TABLE "TagProposal"
  DROP CONSTRAINT "TagProposal_kind_check",
  DROP CONSTRAINT "TagProposal_text_check",
  DROP CONSTRAINT "TagProposal_exactKey_key",
  ADD CONSTRAINT "TagProposal_text_check" CHECK (
    length(btrim(text)) BETWEEN 1 AND CASE WHEN kind='tag' THEN 50 ELSE 200 END
  ),
  ADD CONSTRAINT "TagProposal_kind_exactKey_key" UNIQUE (kind, "exactKey");
