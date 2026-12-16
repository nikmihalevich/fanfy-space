CREATE TABLE "TagSave" (
  "storyId" uuid NOT NULL REFERENCES "StoryClassification"("storyId") ON DELETE RESTRICT ON UPDATE CASCADE,
  "requestKey" uuid NOT NULL,
  "fingerprint" text NOT NULL,
  PRIMARY KEY ("storyId", "requestKey")
);
