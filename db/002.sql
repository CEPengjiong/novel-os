-- 记录随章节版本一同提交。原有不可变触发器覆盖新列。
ALTER TABLE revisions ADD COLUMN story TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(story) AND length(story)<=24000);
PRAGMA user_version=2;
