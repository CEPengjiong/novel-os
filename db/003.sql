-- 每个编辑窗口和每次编辑独立。关闭后留下序号以拒绝迟到的写请求。
CREATE TABLE recovery (
 project TEXT NOT NULL REFERENCES projects,
 slot TEXT NOT NULL, seq INTEGER NOT NULL CHECK(seq>=1),
 item TEXT, base INTEGER, kind TEXT, title TEXT, body TEXT, story TEXT,
 updated INTEGER NOT NULL, closed INTEGER NOT NULL DEFAULT 0 CHECK(closed IN (0,1)),
 PRIMARY KEY(project,slot),
 FOREIGN KEY(project,item,base) REFERENCES revisions(project,item,rev),
 CHECK(closed=1 OR (kind IN ('chapter','person','world','outline') AND title IS NOT NULL AND body IS NOT NULL
 AND ((item IS NULL AND base=0) OR (item IS NOT NULL AND base>0))))
) STRICT;
CREATE INDEX recovery_by_date ON recovery(project,closed,updated);
PRAGMA user_version=3;
