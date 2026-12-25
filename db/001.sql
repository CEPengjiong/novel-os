-- NOVEL OS / 新库迁移 001，在 BEGIN IMMEDIATE 内运行。每条复合外键包含作品 ID。
CREATE TABLE projects (
 project TEXT PRIMARY KEY, name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 100),
 created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0,1))
) STRICT;
CREATE TABLE items (
 project TEXT NOT NULL REFERENCES projects, item TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('contract','world','person','faction','power','outline','volume','chapter','clue','source')),
 parent TEXT, ordinal INTEGER CHECK(ordinal>0), branch TEXT NOT NULL DEFAULT 'main',
 access TEXT NOT NULL DEFAULT 'private' CHECK(access IN ('private','shared')),
 PRIMARY KEY(project,item), FOREIGN KEY(project,parent) REFERENCES items(project,item),
 CHECK(parent IS NULL OR parent<>item)
) STRICT;
CREATE INDEX item_tree ON items(project,branch,parent,ordinal);
CREATE TABLE revisions (
 project TEXT NOT NULL, item TEXT NOT NULL, rev INTEGER NOT NULL CHECK(rev>=1),
 base INTEGER, title TEXT NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 160),
 body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 100000),
 origin TEXT NOT NULL CHECK(origin IN ('draft','restore','import')),
 created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(project,item,rev),
 FOREIGN KEY(project,item) REFERENCES items,
 FOREIGN KEY(project,item,base) REFERENCES revisions,
 CHECK((rev=1 AND base IS NULL) OR (rev>1 AND base IS NOT NULL AND base=rev-1))
) STRICT;
CREATE TRIGGER rev_no_update BEFORE UPDATE ON revisions BEGIN SELECT RAISE(ABORT,'APPEND_ONLY'); END;
CREATE TRIGGER rev_no_delete BEFORE DELETE ON revisions BEGIN SELECT RAISE(ABORT,'APPEND_ONLY'); END;
CREATE TABLE decisions (
 project TEXT NOT NULL, item TEXT NOT NULL, rev INTEGER NOT NULL, seq INTEGER NOT NULL CHECK(seq>0),
 result TEXT NOT NULL CHECK(result IN ('approve','partial','revise','defer','reject')),
 note TEXT NOT NULL, actor TEXT NOT NULL CHECK(actor='author'), created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(project,item,rev,seq), UNIQUE(project,item,rev,seq,result),
 FOREIGN KEY(project,item,rev) REFERENCES revisions
) STRICT;
CREATE TRIGGER decision_no_update BEFORE UPDATE ON decisions BEGIN SELECT RAISE(ABORT,'APPEND_ONLY'); END;
CREATE TRIGGER decision_no_delete BEFORE DELETE ON decisions BEGIN SELECT RAISE(ABORT,'APPEND_ONLY'); END;
CREATE TABLE canon (
 project TEXT NOT NULL, item TEXT NOT NULL, rev INTEGER NOT NULL, seq INTEGER NOT NULL,
 result TEXT NOT NULL DEFAULT 'approve' CHECK(result='approve'), PRIMARY KEY(project,item),
 FOREIGN KEY(project,item,rev,seq,result) REFERENCES decisions(project,item,rev,seq,result)
) STRICT;
CREATE TABLE receipts (
 project TEXT NOT NULL REFERENCES projects, request TEXT NOT NULL, fingerprint TEXT NOT NULL,
 response TEXT NOT NULL CHECK(json_valid(response)), PRIMARY KEY(project,request)
) STRICT;
-- 双层记忆的依据是已批准的确切版本。读取时与 canon 再联结，保留过期记录。
CREATE TABLE memories (
 project TEXT NOT NULL, item TEXT NOT NULL, rev INTEGER NOT NULL, seq INTEGER NOT NULL,
 result TEXT NOT NULL DEFAULT 'approve' CHECK(result='approve'),
 summary TEXT NOT NULL, ending TEXT NOT NULL, open_threads TEXT NOT NULL CHECK(json_valid(open_threads)),
 PRIMARY KEY(project,item,rev), FOREIGN KEY(project,item,rev,seq,result) REFERENCES decisions(project,item,rev,seq,result)
) STRICT;
CREATE TABLE facts (
 project TEXT NOT NULL, fact TEXT NOT NULL, item TEXT NOT NULL, rev INTEGER NOT NULL,
 subject TEXT NOT NULL, object TEXT, predicate TEXT NOT NULL, before_value TEXT, after_value TEXT NOT NULL,
 story_time TEXT, evidence TEXT NOT NULL CHECK(length(evidence)>0), visibility TEXT NOT NULL CHECK(visibility IN ('author','reader','character')),
 knower TEXT, certainty TEXT NOT NULL CHECK(certainty IN ('confirmed','claim','inference')),
 PRIMARY KEY(project,fact), FOREIGN KEY(project,item,rev) REFERENCES memories,
 FOREIGN KEY(project,subject) REFERENCES items, FOREIGN KEY(project,object) REFERENCES items,
 FOREIGN KEY(project,knower) REFERENCES items, CHECK((visibility='character')=(knower IS NOT NULL))
) STRICT;
CREATE INDEX fact_lookup ON facts(project,subject,predicate,story_time);
CREATE TABLE chunks (
 id INTEGER PRIMARY KEY, project TEXT NOT NULL, item TEXT NOT NULL, rev INTEGER NOT NULL,
 pos INTEGER NOT NULL CHECK(pos>=0), text TEXT NOT NULL, UNIQUE(project,item,rev,pos),
 FOREIGN KEY(project,item,rev) REFERENCES revisions
) STRICT;
CREATE VIRTUAL TABLE keywords USING fts5(text,tokenize='trigram case_sensitive 1');
CREATE TRIGGER index_insert AFTER INSERT ON chunks BEGIN INSERT INTO keywords(rowid,text) VALUES(new.id,new.text); END;
CREATE TRIGGER index_delete AFTER DELETE ON chunks BEGIN DELETE FROM keywords WHERE rowid=old.id; END;
CREATE TRIGGER chunk_no_update BEFORE UPDATE ON chunks BEGIN SELECT RAISE(ABORT,'REINDEX_REQUIRED'); END;
CREATE TABLE vectors (
 chunk INTEGER NOT NULL REFERENCES chunks ON DELETE CASCADE, model TEXT NOT NULL,
 dim INTEGER NOT NULL CHECK(dim>0), embedding BLOB NOT NULL CHECK(length(embedding)=dim*4), PRIMARY KEY(chunk,model)
) STRICT;
CREATE TABLE jobs (
 project TEXT NOT NULL, item TEXT NOT NULL, rev INTEGER NOT NULL, job TEXT NOT NULL CHECK(job IN ('memory','embed','review')),
 state TEXT NOT NULL CHECK(state IN ('queued','running','done','failed','stale')), last_error TEXT,
 PRIMARY KEY(project,item,rev,job), FOREIGN KEY(project,item,rev) REFERENCES revisions
) STRICT;
PRAGMA user_version=1;
